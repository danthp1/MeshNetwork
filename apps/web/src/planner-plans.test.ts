import { combineReducers } from "@reduxjs/toolkit";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";
import {
    activateLocalPlannerPlan,
    attachLocalPlannerSource,
    createLocalPlannerPlan,
    plannerPlansReducer,
    plannerPlanResources,
    runLocalPlannerPlan,
    updateLocalPlannerPlan,
} from "./planner-plans";
import { networkMesh, networkMeshReducer } from "./network-mesh";
import type { NetworkResult } from "./network-mesh";
import type { RootState } from "./store";
import { parsePreparedMeshSource } from "./lib/prepared-mesh-source";
import {
    preparedCaseFixture,
    preparedCasePolygon,
} from "../tests/fixtures/client-mesh/prepared-case";
import type { PlanningPolygon } from "./lib/planning-area";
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
    const dispatch: any = (action: any) =>
        typeof action === "function"
            ? action(dispatch, getState, undefined)
            : ((local = reducer(local, action)), action);
    return { dispatch, getState };
}
beforeEach(() => {
    vi.stubGlobal("crypto", webcrypto);
    plannerPlanResources.clear();
    networkMesh.cancel();
});
afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    plannerPlanResources.clear();
    networkMesh.cancel();
});
it("creates a route-independent local planning item and keeps parameter edits separate from the runtime mirror", () => {
    const h = harness(),
        polygon = preparedCasePolygon() as PlanningPolygon,
        id = h.dispatch(createLocalPlannerPlan(polygon, "Meine Planung", null));
    expect(h.getState().plannerPlans.items[0]).toMatchObject({
        id,
        name: "Meine Planung",
        status: "draft",
        nodes: 0,
    });
    h.dispatch(activateLocalPlannerPlan(id));
    const plan = h.getState().plannerPlans.items[0];
    h.dispatch(updateLocalPlannerPlan(id, { ...plan.input, maxNodes: 128 }));
    expect(h.getState().plannerPlans.items[0].input.maxNodes).toBe(128);
    expect(h.getState().networkMesh.input.maxNodes).toBe(128);
    const other = h.dispatch(
        createLocalPlannerPlan(polygon, "Zweite Planung", null),
    );
    h.dispatch(activateLocalPlannerPlan(other));
    expect(
        h.getState().plannerPlans.items.find((p) => p.id === id)?.input
            .maxNodes,
    ).toBe(128);
    expect(
        h.dispatch(createLocalPlannerPlan(polygon, "Fremd", "wrong-owner")),
    ).toBeUndefined();
});
it("keeps source tensors and results outside reducer actions while preserving a result across table/detail navigation", async () => {
    const h = harness(),
        file = preparedCaseFixture(),
        polygon = preparedCasePolygon(file) as PlanningPolygon,
        id = h.dispatch(createLocalPlannerPlan(polygon, "Erste", null));
    h.dispatch(activateLocalPlannerPlan(id));
    const source = await parsePreparedMeshSource(
        JSON.stringify(file),
        new AbortController().signal,
    );
    h.dispatch(attachLocalPlannerSource(id, source));
    h.dispatch(
        updateLocalPlannerPlan(id, {
            ...h.getState().plannerPlans.items[0].input,
            goals: {
                ...h.getState().plannerPlans.items[0].input.goals,
                buildingCoverage: null,
            },
        }),
    );
    vi.spyOn(networkMesh, "run").mockImplementation(async (input) => {
        const result = {
            network: {
                input,
                selected_nodes: source.packet.candidates,
                selected_links: [],
            },
        } as unknown as NetworkResult;
        networkMesh.result = result;
        return result;
    });
    await h.dispatch(runLocalPlannerPlan(id));
    const first = h.getState().plannerPlans.items[0];
    expect(first).toMatchObject({ status: "ready", nodes: 1 });
    expect(
        plannerPlanResources.result(first)?.network.selected_nodes,
    ).toHaveLength(1);
    expect(JSON.stringify(h.getState().plannerPlans)).not.toContain("profiles");
    const other = h.dispatch(createLocalPlannerPlan(polygon, "Zweite", null));
    h.dispatch(activateLocalPlannerPlan(other));
    h.dispatch(activateLocalPlannerPlan(id));
    expect(plannerPlanResources.result(first)).toBeTruthy();
    h.dispatch(updateLocalPlannerPlan(id, { ...first.input, maxNodes: 12 }));
    expect(
        plannerPlanResources.result(
            h.getState().plannerPlans.items.find((p) => p.id === id)!,
        ),
    ).toBeUndefined();
});
it("cannot publish a late result to another planning item with the same geographic input", async () => {
    const h = harness(),
        file = preparedCaseFixture(),
        polygon = preparedCasePolygon(file) as PlanningPolygon,
        id = h.dispatch(createLocalPlannerPlan(polygon, "Gleich", null)),
        other = h.dispatch(createLocalPlannerPlan(polygon, "Gleich", null));
    h.dispatch(activateLocalPlannerPlan(id));
    const source = await parsePreparedMeshSource(
        JSON.stringify(file),
        new AbortController().signal,
    );
    h.dispatch(attachLocalPlannerSource(id, source));
    const original = h.getState().plannerPlans.items.find((p) => p.id === id)!;
    h.dispatch(
        updateLocalPlannerPlan(id, {
            ...original.input,
            goals: { ...original.input.goals, buildingCoverage: null },
        }),
    );
    let finish!: (result: NetworkResult) => void;
    vi.spyOn(networkMesh, "run").mockImplementation(
        () =>
            new Promise((resolve) => {
                finish = resolve;
            }),
    );
    const pending = h.dispatch(runLocalPlannerPlan(id));
    h.dispatch(activateLocalPlannerPlan(other));
    finish({
        network: {
            input: h.getState().plannerPlans.items.find((p) => p.id === id)!
                .input,
            selected_nodes: source.packet.candidates,
            selected_links: [],
        },
    } as unknown as NetworkResult);
    await pending;
    expect(
        h.getState().plannerPlans.items.find((p) => p.id === other)?.nodes,
    ).toBe(0);
    expect(
        h.getState().plannerPlans.items.find((p) => p.id === id)?.status,
    ).toBe("draft");
});
