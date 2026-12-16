import { combineReducers } from "@reduxjs/toolkit";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";
import type { PlanningPolygon } from "./lib/planning-area";
import type { RootState } from "./store";

const calls = vi.hoisted(() => ({
    runs: [] as string[],
    coverage: null as Float64Array | null,
}));
vi.mock("./lib/prepared-mesh-source", async (original) => ({
    ...(await original<typeof import("./lib/prepared-mesh-source")>()),
    builtInCoverageVertices: vi.fn(async () => {
        if (!calls.coverage) throw new Error("offline");
        return { vertices: calls.coverage, profileCandidates: 1 };
    }),
}));
vi.mock("./planner-plans", async (original) => {
    const actual = await original<typeof import("./planner-plans")>();
    return {
        ...actual,
        runLocalPlannerPlan:
            (id: string) =>
            async (
                dispatch: (a: unknown) => unknown,
                getState: () => RootState,
            ) => {
                calls.runs.push(id);
                const plan = getState().plannerPlans.items.find(
                    (p) => p.id === id,
                )!;
                const n = plan.input.maxNodes;
                dispatch({
                    type: "plannerPlans/finished",
                    payload: {
                        id,
                        version: plan.version,
                        nodes: n,
                        links: 0,
                        points: Array.from(
                            { length: n },
                            (_, i) =>
                                [
                                    plan.input.polygon!.coordinates[0][0][0] +
                                        i * 1e-5,
                                    plan.input.polygon!.coordinates[0][0][1],
                                ] as [number, number],
                        ),
                    },
                });
            },
    };
});

const {
    createLocalPlannerPlan,
    plannerPlansReducer,
    tileBudgetChanged,
    updateLocalPlannerPlan,
} = await import("./planner-plans");
const { networkMeshReducer } = await import("./network-mesh");
const { descendantPoints, planOverview, runTiledPlan, tileState } =
    await import("./planner-tiles");

function harness() {
    const reducer = combineReducers({
        plannerPlans: plannerPlansReducer,
        networkMesh: networkMeshReducer,
    });
    let local = reducer(undefined, { type: "init" });
    const getState = () =>
        ({
            ...local,
            workspace: { auth: { userId: null } },
            clientPersistence: { saving: false },
        }) as unknown as RootState;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const dispatch: any = (action: any) =>
        typeof action === "function"
            ? action(dispatch, getState, undefined)
            : ((local = reducer(local, action)), action);
    return { dispatch, getState };
}
const city: PlanningPolygon = {
    type: "Polygon",
    coordinates: [
        [
            [11.52, 48.11],
            [11.6, 48.11],
            [11.6, 48.164],
            [11.52, 48.164],
            [11.52, 48.11],
        ],
    ],
};
beforeEach(() => {
    vi.stubGlobal("crypto", webcrypto);
    vi.stubEnv("VITE_MAPBOX_PUBLIC_TOKEN", "pk.test.token");
    calls.runs = [];
});
afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
});

it("calculates tiles in priority order until the tile budget, continuing where the last run stopped", async () => {
    calls.coverage = null;
    const h = harness(),
        parent = h.dispatch(createLocalPlannerPlan(city, "München", null));
    h.dispatch(
        updateLocalPlannerPlan(parent, {
            ...h.getState().plannerPlans.items[0].input,
            maxNodes: 4,
        }),
    );
    h.dispatch(
        tileBudgetChanged({
            id: parent,
            budget: { totalNodes: 1000, maxTiles: 3 },
        }),
    );
    await h.dispatch(runTiledPlan(parent));
    const state = h.getState().plannerPlans,
        children = state.items.filter((p) => p.parentId === parent);
    expect(children).toHaveLength(3);
    expect(calls.runs).toEqual(children.map((c) => c.id).reverse());
    expect(children.every((c) => c.input.maxNodes === 4)).toBe(true);
    expect(descendantPoints(state.items, parent)).toHaveLength(12);
    expect(state.items.find((p) => p.id === parent)!.tileRun).toMatchObject({
        status: "done",
        done: 3,
        total: 3,
    });
    expect(state.activeId).toBe(parent);
    // Full central tiles first.
    const { tiles } = planOverview(city);
    expect(
        children.every((c) => tiles.find((t) => t.id === c.tileId)!.full),
    ).toBe(true);
    // A second run continues with the next tiles, never recalculating finished ones.
    await h.dispatch(runTiledPlan(parent));
    expect(
        h.getState().plannerPlans.items.filter((p) => p.parentId === parent),
    ).toHaveLength(6);
    expect(new Set(calls.runs).size).toBe(6);
});

it("stops at the node budget and shrinks the last tile's node limit", async () => {
    calls.coverage = null;
    const h = harness(),
        parent = h.dispatch(createLocalPlannerPlan(city, "Budget", null));
    h.dispatch(
        updateLocalPlannerPlan(parent, {
            ...h.getState().plannerPlans.items[0].input,
            maxNodes: 8,
        }),
    );
    h.dispatch(
        tileBudgetChanged({
            id: parent,
            budget: { totalNodes: 20, maxTiles: 10 },
        }),
    );
    await h.dispatch(runTiledPlan(parent));
    const items = h.getState().plannerPlans.items,
        children = items.filter((p) => p.parentId === parent);
    expect(children.map((c) => c.input.maxNodes).sort()).toEqual([4, 8, 8]);
    expect(descendantPoints(items, parent)).toHaveLength(20);
    expect(items.find((p) => p.id === parent)!.tileRun).toMatchObject({
        status: "done",
        message: "Node-Budget erreicht.",
    });
    expect(tileState(items, children[0], false)).toBe("computed");
});

it("puts tiles inside the prepared profile area first", async () => {
    const vertices = new Float64Array(41 * 41 * 2);
    for (let r = 0; r <= 40; r++)
        for (let c = 0; c <= 40; c++) {
            vertices[(r * 41 + c) * 2] = 11.5 + (c / 40) * 0.12;
            vertices[(r * 41 + c) * 2 + 1] = 48.1 + (r / 40) * 0.08;
        }
    calls.coverage = vertices;
    const h = harness(),
        parent = h.dispatch(createLocalPlannerPlan(city, "Profil", null));
    h.dispatch(
        tileBudgetChanged({
            id: parent,
            budget: { totalNodes: 1000, maxTiles: 2 },
        }),
    );
    await h.dispatch(runTiledPlan(parent));
    expect(calls.runs).toHaveLength(2);
    const items = h.getState().plannerPlans.items;
    expect(
        items
            .filter((p) => p.parentId === parent)
            .every((p) => tileState(items, p, true) === "computed"),
    ).toBe(true);
});

it("refuses a batch on coarse country overviews", async () => {
    const h = harness(),
        germany: PlanningPolygon = {
            type: "Polygon",
            coordinates: [
                [
                    [5.8, 47.2],
                    [15.1, 47.2],
                    [15.1, 55.1],
                    [5.8, 55.1],
                    [5.8, 47.2],
                ],
            ],
        },
        parent = h.dispatch(createLocalPlannerPlan(germany, "DE", null));
    expect(planOverview(germany).computable).toBe(false);
    await h.dispatch(runTiledPlan(parent));
    expect(calls.runs).toHaveLength(0);
    expect(
        h.getState().plannerPlans.items.filter((p) => p.parentId === parent),
    ).toHaveLength(0);
});
