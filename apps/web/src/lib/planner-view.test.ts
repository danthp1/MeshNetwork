import { expect, it, vi } from "vitest";
import { createElement, useEffect, useState } from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { usePlannerNavigationGuard } from "./usePlannerNavigationGuard";
import { networkMeshReducer } from "../network-mesh";
import { DEFAULT_NETWORK_GOALS } from "./network-mesh-core";
import type { NetworkPlan } from "./network-mesh-core";
import type { PlanningPolygon } from "./planning-area";
import {
    advancedSummary,
    fieldErrors,
    mainTarget,
    isCurrentSaved,
    percentage,
    splitCounts,
    startReason,
    networkConnectionLabel,
    currentPlannerSaveError,
} from "./planner-view";

const input = networkMeshReducer(undefined, { type: "init" }).input;
it("distinguishes an empty proposal, a singleton and meaningful multi-node connectivity", () => {
    const base = {
        selected_nodes: [],
        metrics: { connected: true, components: [["a"]] },
        goals_met: { connectivity: false },
    } as unknown as Pick<
        NetworkPlan,
        "selected_nodes" | "metrics" | "goals_met"
    >;
    expect(networkConnectionLabel(base)).toBe(
        "Noch keine Gebäude-Nodes · kein Mesh",
    );
    const singleton = {
        ...base,
        selected_nodes: [{} as NetworkPlan["selected_nodes"][number]],
    };
    expect(networkConnectionLabel(singleton)).toBe(
        "Einzelstandort · noch kein mehrknotiges Mesh",
    );
    expect(singleton.metrics.connected).toBe(true);
    expect(singleton.goals_met.connectivity).toBe(false);
    const multiple = {
        ...singleton,
        selected_nodes: [
            ...singleton.selected_nodes,
            ...singleton.selected_nodes,
        ],
    };
    expect(networkConnectionLabel(multiple)).toBe(
        "Mehrknotiges Netz · Verbindungsziel offen",
    );
    expect(
        networkConnectionLabel({
            ...multiple,
            goals_met: { ...multiple.goals_met, connectivity: true },
        }),
    ).toBe("Netz verbunden");
    expect(
        networkConnectionLabel({
            ...multiple,
            metrics: {
                ...multiple.metrics,
                connected: false,
                components: [["a"], ["b"]],
            },
        }),
    ).toBe("2 getrennte Netzteile · Verbindung offen");
});
it("shows only failed attempts belonging to the current resource, input and owner", () => {
    const current = {
        resource: {},
        owner: "fixture-owner",
        fingerprint: JSON.stringify(input),
    };
    const failure = {
        ...current,
        operation: "attempt-1",
        error: "Nicht gespeichert. Ergebnis bleibt lokal.",
    };
    expect(currentPlannerSaveError(undefined, current)).toBeNull();
    expect(currentPlannerSaveError(failure, current)).toBe(failure.error);
    expect(
        currentPlannerSaveError({ ...failure, error: null }, current),
    ).toBeNull();
    expect(
        currentPlannerSaveError({ ...failure, operation: "" }, current),
    ).toBeNull();
    expect(
        currentPlannerSaveError(failure, { ...current, resource: {} }),
    ).toBeNull();
    expect(
        currentPlannerSaveError(failure, {
            ...current,
            fingerprint: JSON.stringify({ ...input, maxNodes: 10 }),
        }),
    ).toBeNull();
    expect(
        currentPlannerSaveError(failure, { ...current, owner: "other-owner" }),
    ).toBeNull();
});
it("one-shot discard cannot authorize later navigation when the same planner stays mounted", async () => {
    const discarded = vi.fn(),
        mounted = vi.fn();
    let guard!: ReturnType<typeof usePlannerNavigationGuard>;
    function Harness() {
        const [name, setName] = useState("Lokaler Entwurf");
        useEffect(() => {
            mounted();
        }, []);
        guard = usePlannerNavigationGuard({
            dirty: true,
            saving: false,
            owner: null,
            onDiscard: discarded,
        });
        return createElement("input", {
            "aria-label": "Name",
            value: name,
            onChange: (e: { target: { value: string } }) =>
                setName(e.target.value),
        });
    }
    const router = createMemoryRouter(
        [
            { path: "/planner", element: createElement(Harness) },
            { path: "/else", element: createElement("div", null, "Else") },
        ],
        { initialEntries: ["/planner"] },
    );
    const view = render(createElement(RouterProvider, { router }));
    const element = view.getByRole("textbox");
    fireEvent.change(element, { target: { value: "Hier behalten" } });
    await act(async () => {
        await router.navigate("/planner?x=1");
    });
    expect(guard.blocked).toBe(true);
    expect(router.state.location.search).toBe("");
    await act(async () => {
        guard.discard();
    });
    await waitFor(() => expect(router.state.location.search).toBe("?x=1"));
    expect(mounted).toHaveBeenCalledTimes(1);
    expect(view.getByRole("textbox")).toBe(element);
    await act(async () => {
        await router.navigate("/else");
    });
    expect(guard.blocked).toBe(true);
    act(() => guard.stay());
    expect(router.state.location.pathname).toBe("/planner");
    expect(router.state.location.search).toBe("?x=1");
    expect(view.getByRole("textbox")).toHaveValue("Hier behalten");
    // Explicitly authorized login-style navigation also consumes only one permission.
    await act(async () => {
        guard.navigateDiscarded("/planner?x=2");
    });
    await waitFor(() => expect(router.state.location.search).toBe("?x=2"));
    expect(guard.blocked).toBe(false);
    await act(async () => {
        await router.navigate("/else");
    });
    expect(guard.blocked).toBe(true);
    act(() => guard.stay());
    expect(view.getByRole("textbox")).toBe(element);
    expect(view.getByRole("textbox")).toHaveValue("Hier behalten");
    expect(discarded).toHaveBeenCalledTimes(2);
    view.unmount();
    router.dispose();
});
it("acknowledges only the exact current saved resource, owner and input", () => {
    const current = {
        resource: {},
        owner: "fixture-owner",
        fingerprint: JSON.stringify(input),
    };
    expect(isCurrentSaved(undefined, current)).toBe(false);
    expect(isCurrentSaved(current, current)).toBe(true);
    expect(isCurrentSaved(current, { ...current, resource: {} })).toBe(false);
    expect(isCurrentSaved(current, { ...current, owner: "other-owner" })).toBe(
        false,
    );
    expect(
        isCurrentSaved(current, { ...current, fingerprint: "changed" }),
    ).toBe(false);
});
it("guards saving/dirty navigation, stays without discard, and installs beforeunload only for dirty", async () => {
    const add = vi.spyOn(window, "addEventListener"),
        remove = vi.spyOn(window, "removeEventListener"),
        discarded = vi.fn();
    let setOptions!: (options: {
        dirty: boolean;
        saving: boolean;
        owner: string | null;
    }) => void;
    let guard: ReturnType<typeof usePlannerNavigationGuard>;
    function Harness() {
        const [options, set] = useState({
            dirty: false,
            saving: false,
            owner: null as string | null,
        });
        setOptions = set;
        guard = usePlannerNavigationGuard({ ...options, onDiscard: discarded });
        return createElement("div", null, "Planner");
    }
    const router = createMemoryRouter(
        [
            { path: "/planner", element: createElement(Harness) },
            { path: "/else", element: createElement("div", null, "Else") },
        ],
        { initialEntries: ["/planner"] },
    );
    const view = render(createElement(RouterProvider, { router }));
    expect(
        add.mock.calls.filter(([name]) => String(name) === "beforeunload"),
    ).toHaveLength(0);
    await act(async () => {
        setOptions({ dirty: true, saving: false, owner: null });
    });
    const listener = add.mock.calls.find(
        ([name]) => String(name) === "beforeunload",
    )![1] as (event: BeforeUnloadEvent) => void;
    const unload = new Event("beforeunload", {
        cancelable: true,
    }) as BeforeUnloadEvent;
    listener(unload);
    expect(unload.defaultPrevented).toBe(true);
    await act(async () => {
        await router.navigate("/else");
    });
    expect(guard!.blocked).toBe(true);
    act(() => guard!.stay());
    expect(router.state.location.pathname).toBe("/planner");
    expect(discarded).not.toHaveBeenCalled();
    act(() => setOptions({ dirty: false, saving: true, owner: null }));
    expect(
        remove.mock.calls.some(
            ([name, fn]) => String(name) === "beforeunload" && fn === listener,
        ),
    ).toBe(true);
    await act(async () => {
        await router.navigate("/else");
    });
    act(() => guard!.discard());
    expect(router.state.location.pathname).toBe("/planner");
    expect(discarded).not.toHaveBeenCalled();
    // Owner change is not a user-cancellable retention path.
    act(() =>
        setOptions({ dirty: false, saving: false, owner: "fixture-owner" }),
    );
    await waitFor(() => expect(guard!.blocked).toBe(false));
    act(() =>
        setOptions({ dirty: true, saving: false, owner: "fixture-owner" }),
    );
    await act(async () => {
        await router.navigate("/else");
    });
    act(() => guard!.discard());
    await waitFor(() => expect(router.state.location.pathname).toBe("/else"));
    expect(discarded).toHaveBeenCalledTimes(1);
    await act(async () => {
        await router.navigate("/planner");
    });
    await act(async () => {
        await router.navigate("/else");
    });
    expect(router.state.location.pathname).toBe("/else");
    expect(discarded).toHaveBeenCalledTimes(1);
    view.unmount();
    router.dispose();
    add.mockRestore();
    remove.mockRestore();
});
it("initializes only new UI plans with no additional area target", () => {
    expect(input).toMatchObject({
        maxNodes: 8,
        selectedIds: [],
        goals: { ...DEFAULT_NETWORK_GOALS, areaCoverage: 0 },
    });
    expect(input.polygon).toBeUndefined();
    expect(DEFAULT_NETWORK_GOALS.areaCoverage).toBe(0.8);
});
it("uses only the chosen quota and honestly formats null and unrequested goals", () => {
    const plan = {
        building_coverage_ratio: 0.4,
        built_area_proxy_coverage_ratio: 0.25,
        goals_met: { buildings: false },
    } as NetworkPlan;
    expect(mainTarget(input, plan)).toMatchObject({
        label: "Gebäudenziel",
        achieved: "40,0 %",
        desired: "80 %",
        status: "offen",
    });
    expect(
        mainTarget(
            {
                ...input,
                goals: { ...input.goals, buildingWeighting: "footprint_area" },
            },
            plan,
        ),
    ).toMatchObject({ label: "Grundflächenziel", achieved: "25,0 %" });
    for (const goal of [null, 0])
        expect(
            mainTarget(
                { ...input, goals: { ...input.goals, buildingCoverage: goal } },
                plan,
            ).status,
        ).toBe("nicht gefordert");
    expect(percentage(null)).toBe("unbekannt");
    expect(percentage(0)).toBe("0,0 %");
});
it("partitions counts into covered, known negative and unknown without estimating area", () => {
    expect(splitCounts(4, 7, 10)).toEqual({
        covered: 4,
        negative: 3,
        unknown: 3,
        total: 10,
    });
    expect(() => splitCounts(8, 7, 10)).toThrow("planner_counts_invalid");
    expect(() => splitCounts(4, 11, 10)).toThrow("planner_counts_invalid");
});
it("keeps positive imported advanced goals visible even while collapsed", () => {
    expect(advancedSummary(input.goals)).toBe(
        "Flächenziel aus · max. 3 Schritte",
    );
    expect(
        advancedSummary({
            ...input.goals,
            areaCoverage: 0.8,
            buildingWeighting: "footprint_area",
        }),
    ).toBe("Flächenziel 80 % · nach Grundfläche · max. 3 Schritte");
});
it("reports field-local errors and distinct start blockers", () => {
    expect(
        fieldErrors({
            ...input,
            name: "",
            maxNodes: 1,
            selectedIds: ["a", "b"],
        }),
    ).toMatchObject({
        name: "Name eingeben (1–80 Zeichen).",
        maxNodes: "Budget liegt unter den 2 Bestands-Nodes.",
    });
    const ready = {
        input,
        assets: true,
        supported: true,
        candidateCount: 26,
        outsideCount: 0,
        drawing: false,
        busy: false,
        saving: false,
        importing: false,
    };
    expect(startReason(ready)).toBe("Gebiet auf der Karte zeichnen.");
    const polygon: PlanningPolygon = {
        type: "Polygon",
        coordinates: [
            [
                [12, 51],
                [15, 51],
                [15, 54],
                [12, 51],
            ],
        ],
    };
    const selected = { ...ready, input: { ...input, polygon } };
    expect(startReason({ ...selected, supported: false })).toContain(
        "nicht auf den Pilot zugeschnitten",
    );
    expect(startReason({ ...selected, outsideCount: 1 })).toContain(
        "außerhalb",
    );
    expect(startReason({ ...selected, assets: false })).toContain("Pilotdaten");
    expect(startReason({ ...selected, drawing: true })).toContain("Zeichnen");
    expect(startReason({ ...selected, saving: true })).toContain("Speicherung");
    expect(startReason({ ...selected, candidateCount: 0 })).toContain(
        "Keine geeigneten",
    );
    expect(startReason(selected)).toBeNull();
});
