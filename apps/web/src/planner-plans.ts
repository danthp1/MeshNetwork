import { createSlice } from "@reduxjs/toolkit";
import type {
    PayloadAction,
    ThunkAction,
    UnknownAction,
} from "@reduxjs/toolkit";
import {
    changeNetworkInput,
    cancelNetworkPlanner,
    networkMesh,
    networkMeshReducer,
    runNetworkPlanner,
} from "./network-mesh";
import type { NetworkResult } from "./network-mesh";
import type { NetworkInput } from "./lib/network-mesh-core";
import { validateNetworkInput } from "./lib/network-mesh-core";
import {
    preparedNetworkSource,
    preparedSourceReason,
    loadCompatibleBuiltInSource,
} from "./lib/prepared-mesh-source";
import type { PreparedMeshSource } from "./lib/prepared-mesh-source";
import { isDefaultRadio } from "./lib/radio-presets";
import {
    buildDynamicMeshSource,
    dynamicCandidateCount,
    dynamicSourceExtent,
} from "./lib/dynamic-mesh-source";
import type {
    DynamicBuildingInput,
    TerrainSampler,
} from "./lib/dynamic-mesh-source";
import {
    pointInPolygon,
    qualifyPlanningArea,
    validatePlanningPolygon,
} from "./lib/planning-area";
import type { PlanningPolygon } from "./lib/planning-area";
import { loadPolygonBuildings } from "./lib/mapbox-building-tiles";
import { publicMapboxToken } from "./lib/mapbox-config";
import type { RootState } from "./store";

export type LocalPlannerPlan = {
    id: string;
    owner: string | null;
    name: string;
    createdAt: string;
    updatedAt: string;
    input: NetworkInput;
    version: number;
    status: "draft" | "preparing" | "running" | "ready" | "error";
    nodes: number;
    links: number;
    message?: string;
    profileProgress?: { loaded: number; total: number };
    /** Simulated node outages for the current result; cleared on every new result. */
    failedIds?: string[];
    /** Sub-plan of a tiled plan. */
    parentId?: string;
    tileId?: string;
    /** WGS84 positions of the last result; survives eviction of the heavy result. */
    points?: [number, number][];
    /** Nodes the user inserted into the result by hand (no re-optimisation). */
    manualIds?: string[];
    tileBudget?: TileBudget;
    tileRun?: TileRun;
};
export type TileBudget = { totalNodes: number; maxTiles: number };
export const DEFAULT_TILE_BUDGET: TileBudget = { totalNodes: 256, maxTiles: 8 };
export type TileRun = {
    status: "running" | "done" | "cancelled" | "error";
    done: number;
    total: number;
    tileId?: string;
    message?: string;
};
const initial = {
    items: [] as LocalPlannerPlan[],
    activeId: null as string | null,
};
const slice = createSlice({
    name: "plannerPlans",
    initialState: initial,
    reducers: {
        added(state, action: PayloadAction<LocalPlannerPlan>) {
            if (!state.items.some((p) => p.id === action.payload.id))
                state.items.unshift(action.payload);
        },
        updated(
            state,
            action: PayloadAction<{
                id: string;
                input: NetworkInput;
                updatedAt: string;
            }>,
        ) {
            const plan = state.items.find((p) => p.id === action.payload.id);
            if (!plan) return;
            plan.input = action.payload.input;
            plan.name = action.payload.input.name ?? plan.name;
            plan.version++;
            plan.updatedAt = action.payload.updatedAt;
            plan.status = "draft";
            plan.message = undefined;
            plan.profileProgress = undefined;
            plan.nodes = 0;
            plan.links = 0;
            plan.failedIds = undefined;
            plan.points = undefined;
            plan.manualIds = undefined;
        },
        activated(state, action: PayloadAction<string>) {
            state.activeId = action.payload;
        },
        preparing(state, action: PayloadAction<string>) {
            const p = state.items.find((p) => p.id === action.payload);
            if (p) {
                p.status = "preparing";
                p.message = "Rechendaten werden geprüft …";
                p.profileProgress = undefined;
            }
        },
        profileProgress(
            state,
            action: PayloadAction<{
                id: string;
                loaded: number;
                total: number;
            }>,
        ) {
            const p = state.items.find((p) => p.id === action.payload.id);
            if (p?.status === "preparing") {
                p.message = `Profile ${action.payload.loaded}/${action.payload.total}`;
                p.profileProgress = {
                    loaded: action.payload.loaded,
                    total: action.payload.total,
                };
            }
        },
        started(state, action: PayloadAction<string>) {
            const p = state.items.find((p) => p.id === action.payload);
            if (p) {
                p.status = "running";
                p.message = "CNN/GNN berechnet …";
                p.profileProgress = undefined;
            }
        },
        finished(
            state,
            action: PayloadAction<{
                id: string;
                version: number;
                nodes: number;
                links: number;
                points?: [number, number][];
            }>,
        ) {
            const p = state.items.find((p) => p.id === action.payload.id);
            if (!p || p.version !== action.payload.version) return;
            p.status = "ready";
            p.message = undefined;
            p.nodes = action.payload.nodes;
            p.links = action.payload.links;
            p.points = action.payload.points;
            p.failedIds = undefined;
        },
        failed(
            state,
            action: PayloadAction<{
                id: string;
                version: number;
                message?: string;
            }>,
        ) {
            const p = state.items.find((p) => p.id === action.payload.id);
            if (p?.version === action.payload.version) {
                p.status = "error";
                p.message =
                    action.payload.message ?? "Berechnung fehlgeschlagen.";
                p.profileProgress = undefined;
            }
        },
        cancelled(state, action: PayloadAction<string>) {
            const p = state.items.find((p) => p.id === action.payload);
            if (p && (p.status === "running" || p.status === "preparing")) {
                p.status = "draft";
                p.message = undefined;
                p.profileProgress = undefined;
            }
        },
        resultEvicted(state, action: PayloadAction<string>) {
            const p = state.items.find((p) => p.id === action.payload);
            if (p) {
                p.status = "draft";
                p.nodes = 0;
                p.links = 0;
                p.message = undefined;
                p.failedIds = undefined;
                p.manualIds = undefined;
            }
        },
        manualChanged(
            state,
            action: PayloadAction<{
                id: string;
                manualIds: string[];
                nodes: number;
                links: number;
                points: [number, number][];
            }>,
        ) {
            const p = state.items.find((p) => p.id === action.payload.id);
            if (p?.status !== "ready") return;
            p.manualIds = action.payload.manualIds;
            p.nodes = action.payload.nodes;
            p.links = action.payload.links;
            p.points = action.payload.points;
        },
        failuresChanged(
            state,
            action: PayloadAction<{ id: string; failedIds: string[] }>,
        ) {
            const p = state.items.find((p) => p.id === action.payload.id);
            if (p?.status === "ready")
                p.failedIds = [...new Set(action.payload.failedIds)].sort();
        },
        tileBudgetChanged(
            state,
            action: PayloadAction<{ id: string; budget: TileBudget }>,
        ) {
            const p = state.items.find((p) => p.id === action.payload.id);
            if (p && p.tileRun?.status !== "running")
                p.tileBudget = action.payload.budget;
        },
        tileRunChanged(
            state,
            action: PayloadAction<{ id: string; run: TileRun | undefined }>,
        ) {
            const p = state.items.find((p) => p.id === action.payload.id);
            if (p) p.tileRun = action.payload.run;
        },
        resetPlannerPlans() {
            return initial;
        },
    },
});
export const plannerPlansReducer = slice.reducer;
export const {
    resetPlannerPlans,
    failuresChanged: setPlannerFailures,
    tileBudgetChanged,
    tileRunChanged,
} = slice.actions;

type ResourceEntry = {
    owner: string | null;
    polygonKey: string;
    buildings?: DynamicBuildingInput[];
    source?: PreparedMeshSource;
    /** Candidate pool size and building count a dynamic source was built from. */
    dynamicKey?: string;
    vertices?: Float64Array;
    result?: NetworkResult;
    fingerprint?: string;
};
/** Source tensors and numerical results never enter the store, actions, history, or localStorage. */
export class PlannerPlanResources {
    private entries = new Map<string, ResourceEntry>();
    private controllers = new Map<string, AbortController>();
    beginSourceLoad(id: string) {
        this.controllers.get(id)?.abort();
        const controller = new AbortController();
        this.controllers.set(id, controller);
        return controller;
    }
    cancelSourceLoad(id: string) {
        this.controllers.get(id)?.abort();
        this.controllers.delete(id);
    }
    get(
        id: string,
        owner: string | null,
        polygon: PlanningPolygon | undefined,
    ) {
        const e = this.entries.get(id);
        return e?.owner === owner && e.polygonKey === JSON.stringify(polygon)
            ? e
            : undefined;
    }
    setBuildings(
        id: string,
        owner: string | null,
        polygon: PlanningPolygon,
        buildings: DynamicBuildingInput[],
    ) {
        const polygonKey = JSON.stringify(polygon);
        const existing = this.get(id, owner, polygon);
        if (existing) {
            const changed =
                (existing.buildings?.length ?? 0) !== buildings.length;
            existing.buildings = buildings;
            if (changed && existing.dynamicKey) {
                existing.source = undefined;
                existing.dynamicKey = undefined;
            }
            return;
        }
        this.entries.set(id, { owner, polygonKey, buildings });
    }
    getBuildings(
        id: string,
        owner: string | null,
        polygon: PlanningPolygon | undefined,
    ): DynamicBuildingInput[] {
        return this.get(id, owner, polygon)?.buildings ?? [];
    }
    setSource(
        plan: LocalPlannerPlan,
        source: PreparedMeshSource,
        dynamicKey?: string,
    ) {
        const existing = this.get(plan.id, plan.owner, plan.input.polygon);
        this.entries.set(plan.id, {
            owner: plan.owner,
            polygonKey: JSON.stringify(plan.input.polygon),
            buildings: existing?.buildings,
            source,
            vertices: source.vertices,
            dynamicKey,
        });
        const sourced = [...this.entries].filter(([, e]) => e.source);
        let bytes = sourced.reduce(
            (n, [, e]) =>
                n +
                Object.values(e.source!.inputs).reduce(
                    (s, v) =>
                        s +
                        v.profiles.byteLength +
                        v.features.byteLength +
                        v.indices.byteLength +
                        v.masks.byteLength,
                    0,
                ),
            0,
        );
        while (sourced.length > 4 || bytes > 32 * 1024 * 1024) {
            const [id, e] = sourced.shift()!;
            if (id === plan.id) break;
            bytes -= Object.values(e.source!.inputs).reduce(
                (n, v) =>
                    n +
                    v.profiles.byteLength +
                    v.features.byteLength +
                    v.indices.byteLength +
                    v.masks.byteLength,
                0,
            );
            e.source = undefined;
        }
    }
    result(plan: LocalPlannerPlan) {
        const e = this.get(plan.id, plan.owner, plan.input.polygon);
        return e?.fingerprint === JSON.stringify(plan.input)
            ? e.result
            : undefined;
    }
    setResult(plan: LocalPlannerPlan, result: NetworkResult) {
        const e = this.get(plan.id, plan.owner, plan.input.polygon) ?? {
            owner: plan.owner,
            polygonKey: JSON.stringify(plan.input.polygon),
        };
        e.result = result;
        e.fingerprint = JSON.stringify(plan.input);
        this.entries.delete(plan.id);
        this.entries.set(plan.id, e);
        const evicted: string[] = [];
        const results = [...this.entries].filter(([, v]) => v.result);
        // Large plans keep one result per section; the merged area needs them all.
        while (results.length > 256) {
            const [id, value] = results.shift()!;
            value.result = undefined;
            value.fingerprint = undefined;
            evicted.push(id);
        }
        return evicted;
    }
    update(plan: LocalPlannerPlan, input: NetworkInput) {
        const old = this.get(plan.id, plan.owner, plan.input.polygon);
        if (!old) return;
        old.result = undefined;
        old.fingerprint = undefined;
        if (
            JSON.stringify(plan.input.polygon) !== JSON.stringify(input.polygon)
        ) {
            const source = old.source;
            old.source =
                input.polygon &&
                source &&
                qualifyPlanningArea(input.polygon, source.vertices).supported
                    ? source
                    : undefined;
            old.polygonKey = JSON.stringify(input.polygon);
        }
    }
    clear() {
        for (const controller of this.controllers.values()) controller.abort();
        this.controllers.clear();
        this.entries.clear();
    }
}
export const plannerPlanResources = new PlannerPlanResources();
type Command<T> = ThunkAction<T, RootState, undefined, UnknownAction>;
export const createLocalPlannerPlan =
    (
        polygon: PlanningPolygon,
        name: string,
        expectedOwner: string | null,
        options: {
            parentId?: string;
            tileId?: string;
            /** Parameters inherited by tile sub-plans (area, polygon, fixed nodes are not). */
            template?: NetworkInput;
        } = {},
    ): Command<string | undefined> =>
    (dispatch, getState) => {
        if (getState().workspace.auth.userId !== expectedOwner) return;
        validatePlanningPolygon(polygon);
        const id = crypto.randomUUID(),
            createdAt = new Date().toISOString();
        const defaults = structuredClone(
            networkMeshReducer(undefined, { type: "init" }).input,
        );
        const input = {
            ...defaults,
            name: name.trim().slice(0, 80) || "Neue Planung",
            polygon,
        };
        // A city-scale plan should aim for area coverage, not stop at two linked nodes.
        input.goals = { ...input.goals, areaCoverage: 0.8 };
        if (options.template) {
            const inherited = structuredClone(options.template);
            Object.assign(input, inherited, {
                name: input.name,
                polygon,
                area: defaults.area,
                selectedIds: defaults.selectedIds,
            });
        }
        validateNetworkInput(input);
        dispatch(
            slice.actions.added({
                id,
                owner: expectedOwner,
                name: input.name!,
                createdAt,
                updatedAt: createdAt,
                input,
                version: 0,
                status: "draft",
                nodes: 0,
                links: 0,
                ...(options.parentId
                    ? { parentId: options.parentId, tileId: options.tileId }
                    : {}),
            }),
        );
        return id;
    };
export const activateLocalPlannerPlan =
    (id: string): Command<void> =>
    (dispatch, getState) => {
        const state = getState(),
            plan = state.plannerPlans.items.find(
                (p) => p.id === id && p.owner === state.workspace.auth.userId,
            );
        if (!plan || state.plannerPlans.activeId === id) return;
        if (state.plannerPlans.activeId) {
            plannerPlanResources.cancelSourceLoad(state.plannerPlans.activeId);
            if (state.networkMesh.status === "running") {
                dispatch(cancelNetworkPlanner());
                dispatch(slice.actions.cancelled(state.plannerPlans.activeId));
            }
        }
        networkMesh.cancel();
        preparedNetworkSource.clear();
        dispatch(changeNetworkInput(structuredClone(plan.input)));
        dispatch(slice.actions.activated(id));
    };
export const updateLocalPlannerPlan =
    (id: string, input: NetworkInput): Command<void> =>
    (dispatch, getState) => {
        const state = getState(),
            plan = state.plannerPlans.items.find(
                (p) => p.id === id && p.owner === state.workspace.auth.userId,
            );
        if (
            !plan ||
            state.networkMesh.status === "running" ||
            state.clientPersistence.saving
        )
            return;
        validateNetworkInput(input);
        if (JSON.stringify(plan.input) === JSON.stringify(input)) return;
        plannerPlanResources.cancelSourceLoad(id);
        plannerPlanResources.update(plan, input);
        dispatch(
            slice.actions.updated({
                id,
                input: structuredClone(input),
                updatedAt: new Date().toISOString(),
            }),
        );
        if (state.plannerPlans.activeId === id)
            dispatch(changeNetworkInput(structuredClone(input)));
    };
export const attachLocalPlannerSource =
    (id: string, source: PreparedMeshSource): Command<void> =>
    (dispatch, getState) => {
        const state = getState(),
            plan = state.plannerPlans.items.find(
                (p) => p.id === id && p.owner === state.workspace.auth.userId,
            );
        if (
            !plan?.input.polygon ||
            state.plannerPlans.activeId !== id ||
            state.networkMesh.status === "running" ||
            state.clientPersistence.saving
        )
            return;
        const q = qualifyPlanningArea(plan.input.polygon, source.vertices);
        if (!q.supported) return;
        networkMesh.cancel();
        plannerPlanResources.setSource(plan, source);
        preparedNetworkSource.set(source, plan.owner, plan.input.polygon);
        dispatch(updateLocalPlannerPlan(id, { ...plan.input, area: q.area }));
        dispatch(slice.actions.resultEvicted(id));
        dispatch(changeNetworkInput({ ...plan.input, area: q.area }));
    };
const formatKm = (m: number) =>
    `${(m / 1000).toLocaleString("de", { maximumFractionDigits: 1 })} km`;
export const runLocalPlannerPlan =
    (id: string, terrainSampler?: TerrainSampler): Command<Promise<void>> =>
    async (dispatch, getState) => {
        const state = getState(),
            plan = state.plannerPlans.items.find(
                (p) => p.id === id && p.owner === state.workspace.auth.userId,
            );
        if (
            !plan?.input.polygon ||
            state.plannerPlans.activeId !== id ||
            state.networkMesh.status === "running" ||
            state.clientPersistence.saving
        )
            return;
        const version = plan.version,
            fingerprint = JSON.stringify(plan.input);
        const current = () => {
            const s = getState(),
                p = s.plannerPlans.items.find((item) => item.id === id);
            return (
                s.workspace.auth.userId === plan.owner &&
                s.plannerPlans.activeId === id &&
                p?.version === version &&
                JSON.stringify(p.input) === fingerprint
            );
        };
        const entry = plannerPlanResources.get(
            id,
            plan.owner,
            plan.input.polygon,
        );
        const sites = plan.input.existingSites ?? [];
        const dynamicKey = `${dynamicCandidateCount(plan.input.maxNodes)}:${
            entry?.buildings?.length ?? 0
        }:${JSON.stringify(sites)}:${JSON.stringify(plan.input.radio ?? null)}`;
        let source =
            entry?.dynamicKey && entry.dynamicKey !== dynamicKey
                ? undefined
                : entry?.source;
        if (!source) {
            dispatch(slice.actions.preparing(id));
            const controller = plannerPlanResources.beginSourceLoad(id);
            try {
                const onProgress = (loaded: number, total: number) => {
                    if (current())
                        dispatch(
                            slice.actions.profileProgress({
                                id,
                                loaded,
                                total,
                            }),
                        );
                };
                let resolved: PreparedMeshSource | undefined;
                // The bundled package has fixed sites and links: extra (existing)
                // sites or other radio settings need a dynamically built source.
                if (!sites.length && isDefaultRadio(plan.input.radio))
                    try {
                        const builtIn = await loadCompatibleBuiltInSource(
                            plan.input.polygon!,
                            controller.signal,
                            onProgress,
                        );
                        if (builtIn.status === "ready" && builtIn.source)
                            resolved = builtIn.source;
                    } catch (error) {
                        if (controller.signal.aborted) throw error;
                    }
                if (!current() || controller.signal.aborted) return;
                let builtDynamic = false;
                if (!resolved) {
                    const extent = dynamicSourceExtent(plan.input.polygon!);
                    let buildings = plannerPlanResources.getBuildings(
                        id,
                        plan.owner,
                        plan.input.polygon,
                    );
                    let token: string | null = null;
                    try {
                        token = publicMapboxToken(
                            import.meta.env.VITE_MAPBOX_PUBLIC_TOKEN,
                        );
                    } catch {
                        token = null;
                    }
                    // Plans calculated without an open map (tile batches) load their area here.
                    if (extent.supported && token && !buildings.length)
                        try {
                            buildings = (
                                await loadPolygonBuildings(
                                    plan.input.polygon!,
                                    token,
                                    controller.signal,
                                )
                            ).buildings;
                            plannerPlanResources.setBuildings(
                                id,
                                plan.owner,
                                plan.input.polygon!,
                                buildings,
                            );
                        } catch (error) {
                            if (controller.signal.aborted) throw error;
                        }
                    if (!current() || controller.signal.aborted) return;
                    const blocked = !extent.supported
                        ? `Gebiet zu groß für eine Rechenkachel (${formatKm(
                              extent.widthM,
                          )} × ${formatKm(extent.heightM)}). Eine Kachel umfasst max. ca. 1,7 × 1,7 km; größere Gebiete werden automatisch in Teilen gerechnet.`
                        : // Without a Mapbox token (offline/tests) labelled substitute sites remain.
                          token && !buildings.length
                          ? "Für dieses Gebiet sind noch keine Gebäude geladen. Karte auf das Gebiet zoomen und erneut berechnen."
                          : null;
                    if (blocked) {
                        dispatch(
                            slice.actions.failed({
                                id,
                                version,
                                message: blocked,
                            }),
                        );
                        return;
                    }
                    builtDynamic = true;
                    resolved = await buildDynamicMeshSource(
                        plan.input.polygon!,
                        buildings,
                        plan.input.maxNodes,
                        controller.signal,
                        onProgress,
                        terrainSampler,
                        sites,
                        plan.input.radio,
                    );
                }
                if (!current() || controller.signal.aborted) return;
                source = resolved;
                plannerPlanResources.setSource(
                    plan,
                    source,
                    builtDynamic ? dynamicKey : undefined,
                );
                const covered = qualifyPlanningArea(
                    plan.input.polygon!,
                    source.vertices,
                );
                if (
                    covered.supported &&
                    JSON.stringify(covered.area) !==
                        JSON.stringify(plan.input.area)
                ) {
                    dispatch(
                        updateLocalPlannerPlan(id, {
                            ...plan.input,
                            area: covered.area,
                        }),
                    );
                    await dispatch(runLocalPlannerPlan(id, terrainSampler));
                    return;
                }
            } catch {
                if (current() && !controller.signal.aborted)
                    dispatch(
                        slice.actions.failed({
                            id,
                            version,
                            message:
                                "Profile konnten nicht erstellt werden. Erneut berechnen.",
                        }),
                    );
                return;
            } finally {
                plannerPlanResources.cancelSourceLoad(id);
            }
        }
        if (!current()) return;
        // Existing sites become fixed nodes; ids no longer in the source are dropped.
        {
            const inSource = new Set(
                    source!.packet.candidates.map((c) => c.id),
                ),
                siteIds = sites.map((s) => s.id).filter((s) => inSource.has(s));
            const wanted = [
                ...new Set([
                    ...plan.input.selectedIds.filter((s) => inSource.has(s)),
                    ...siteIds,
                ]),
            ];
            const contextIds = sites
                .filter((s) => s.context && inSource.has(s.id))
                .map((s) => s.id);
            if (
                JSON.stringify(wanted) !==
                    JSON.stringify(plan.input.selectedIds) ||
                JSON.stringify(contextIds) !==
                    JSON.stringify(plan.input.contextIds ?? [])
            ) {
                dispatch(
                    updateLocalPlannerPlan(id, {
                        ...plan.input,
                        selectedIds: wanted,
                        contextIds,
                    }),
                );
                await dispatch(runLocalPlannerPlan(id, terrainSampler));
                return;
            }
        }
        const sourceError = preparedSourceReason(
            source,
            plan.input.polygon,
            plan.input.goals.buildingCoverage,
            plan.input.selectedIds,
        );
        if (sourceError) {
            dispatch(
                slice.actions.failed({ id, version, message: sourceError }),
            );
            return;
        }
        preparedNetworkSource.set(source!, plan.owner, plan.input.polygon);
        dispatch(changeNetworkInput(structuredClone(plan.input)));
        dispatch(slice.actions.started(id));
        await dispatch(runNetworkPlanner({ requirePrepared: true }));
        const now = getState(),
            currentPlan = now.plannerPlans.items.find((p) => p.id === id);
        if (
            now.plannerPlans.activeId !== id ||
            now.workspace.auth.userId !== plan.owner ||
            currentPlan?.version !== version ||
            JSON.stringify(currentPlan.input) !== fingerprint
        )
            return;
        const result = networkMesh.result;
        if (
            now.networkMesh.status === "ready" &&
            result &&
            JSON.stringify(result.network.input) === fingerprint
        ) {
            for (const removed of plannerPlanResources.setResult(
                currentPlan,
                result,
            ))
                dispatch(slice.actions.resultEvicted(removed));
            dispatch(
                slice.actions.finished({
                    id,
                    version,
                    nodes: result.network.selected_nodes.length,
                    links: result.network.selected_links.length,
                    points: result.network.selected_nodes.map(
                        (n) => [n.wgs84[0], n.wgs84[1]] as [number, number],
                    ),
                }),
            );
        } else if (now.networkMesh.status === "error")
            dispatch(
                slice.actions.failed({
                    id,
                    version,
                    message:
                        "CNN/GNN-Berechnung fehlgeschlagen. Gebiet und Parameter bleiben erhalten.",
                }),
            );
        else dispatch(slice.actions.cancelled(id));
    };
export const cancelLocalPlannerPlan =
    (id: string): Command<void> =>
    (dispatch, getState) => {
        if (getState().plannerPlans.activeId !== id) return;
        plannerPlanResources.cancelSourceLoad(id);
        dispatch(cancelNetworkPlanner());
        dispatch(slice.actions.cancelled(id));
    };

/** Cell centres of a 40×40 grid given by its 41×41 WGS84 vertices. */
function cellCenters(v: Float64Array) {
    const centers: [number, number][] = [];
    for (let r = 0; r < 40; r++)
        for (let c = 0; c < 40; c++) {
            const at = (rr: number, cc: number) => (rr * 41 + cc) * 2;
            const k = [at(r, c), at(r, c + 1), at(r + 1, c), at(r + 1, c + 1)];
            centers.push([
                k.reduce((n, i) => n + v[i], 0) / 4,
                k.reduce((n, i) => n + v[i + 1], 0) / 4,
            ]);
        }
    return centers;
}
/** Maps cells of one grid onto the nearest cell of another (same area, maybe other grid). */
function remapCells(from: Float64Array, to: Float64Array) {
    if (from.every((x, i) => x === to[i])) return (cell: number) => cell;
    const a = cellCenters(from),
        b = cellCenters(to);
    const lat = a[0][1],
        kx = Math.cos((lat * Math.PI) / 180);
    const cellSize = Math.hypot((b[1][0] - b[0][0]) * kx, b[1][1] - b[0][1]);
    return (cell: number) => {
        let best = -1,
            bestD = Infinity;
        for (let i = 0; i < b.length; i++) {
            const d = Math.hypot(
                (b[i][0] - a[cell][0]) * kx,
                b[i][1] - a[cell][1],
            );
            if (d < bestD) {
                bestD = d;
                best = i;
            }
        }
        return bestD <= cellSize * 0.75 ? best : -1;
    };
}
function withPlanTotals(result: NetworkResult): NetworkResult {
    const net = result.network,
        covered = new Set(Object.values(net.node_coverage ?? {}).flat());
    const buildingCovered = (net.building_cells ?? []).reduce(
        (n, [cell, count]) => n + (covered.has(cell) ? count : 0),
        0,
    );
    return {
        ...result,
        network: {
            ...net,
            covered_cells: [...covered].sort((a, b) => a - b),
            area_coverage_ratio: net.target_count
                ? covered.size / net.target_count
                : net.area_coverage_ratio,
            covered_building_count: buildingCovered,
            building_coverage_ratio: net.building_target_count
                ? buildingCovered / net.building_target_count
                : net.building_coverage_ratio,
        },
        cellLoss: (() => {
            const best: Record<number, number> = {};
            for (const [id, cells] of Object.entries(result.nodeCoverage ?? {}))
                cells.forEach((cell, i) => {
                    const loss = result.nodeCellLoss?.[id]?.[i];
                    if (
                        loss !== undefined &&
                        (best[cell] === undefined || loss < best[cell])
                    )
                        best[cell] = loss;
                });
            return best;
        })(),
    };
}
const manualSummary = (result: NetworkResult) => ({
    nodes: result.network.selected_nodes.length,
    links: result.network.selected_links.length,
    points: result.network.selected_nodes.map(
        (n) => [n.wgs84[0], n.wgs84[1]] as [number, number],
    ),
});

/**
 * Inserts one node by hand into a calculated proposal. Only this node is
 * evaluated (original CNN for its coverage, link model to the existing nodes);
 * all other nodes and their coverage stay exactly as calculated.
 */
export const addManualPlannerNode =
    (
        id: string,
        point: [number, number],
        terrainSampler?: TerrainSampler,
    ): Command<Promise<string | null>> =>
    async (dispatch, getState) => {
        const state = getState(),
            plan = state.plannerPlans.items.find(
                (p) => p.id === id && p.owner === state.workspace.auth.userId,
            );
        const result = plan && plannerPlanResources.result(plan),
            entry =
                plan &&
                plannerPlanResources.get(id, plan.owner, plan.input.polygon);
        if (
            !plan?.input.polygon ||
            !result ||
            !entry?.vertices ||
            plan.status !== "ready" ||
            state.networkMesh.status === "running"
        )
            return "Erst berechnen, dann Nodes einfügen.";
        if (result.network.selected_nodes.length >= 128)
            return "Maximal 128 Nodes pro Planung.";
        if (!pointInPolygon(point, plan.input.polygon))
            return "Der Punkt liegt außerhalb des Planungsgebiets.";
        const version = plan.version,
            fingerprint = JSON.stringify(plan.input),
            nodeId = crypto.randomUUID();
        const controller = plannerPlanResources.beginSourceLoad(`${id}:manual`);
        try {
            const mini = await buildDynamicMeshSource(
                plan.input.polygon,
                plannerPlanResources.getBuildings(
                    id,
                    plan.owner,
                    plan.input.polygon,
                ),
                1,
                controller.signal,
                undefined,
                terrainSampler,
                [
                    { id: nodeId, point, label: "Manuell" },
                    ...result.network.selected_nodes.map((n) => ({
                        id: n.id,
                        point: [n.wgs84[0], n.wgs84[1]] as [number, number],
                        heightM: n.building_height_m,
                        label: n.building_id,
                    })),
                ],
                plan.input.radio,
                { onlyFixed: true },
            );
            const inSource = new Set(mini.packet.candidates.map((c) => c.id));
            if (!inSource.has(nodeId))
                return "Der Punkt liegt außerhalb des Planungsgebiets.";
            const others = result.network.selected_nodes
                .map((n) => n.id)
                .filter((n) => inSource.has(n));
            const area = qualifyPlanningArea(plan.input.polygon, mini.vertices);
            if (!area.supported)
                return "Gebiet für diesen Punkt nicht berechenbar.";
            const miniInput: NetworkInput = {
                ...plan.input,
                area: area.area,
                maxNodes: 1,
                selectedIds: [nodeId, ...others],
                contextIds: others,
                existingSites: undefined,
            };
            preparedNetworkSource.set(mini, plan.owner, plan.input.polygon);
            dispatch(changeNetworkInput(structuredClone(miniInput)));
            await dispatch(runNetworkPlanner({ requirePrepared: true }));
            const now = getState(),
                current = now.plannerPlans.items.find((p) => p.id === id),
                single = networkMesh.result;
            if (
                !current ||
                current.version !== version ||
                JSON.stringify(current.input) !== fingerprint ||
                now.networkMesh.status !== "ready" ||
                !single ||
                JSON.stringify(single.network.input) !==
                    JSON.stringify(miniInput)
            )
                return "Einfügen abgebrochen.";
            const base = plannerPlanResources.result(current);
            if (!base) return "Ergebnis nicht mehr verfügbar.";
            const node = single.network.selected_nodes.find(
                (n) => n.id === nodeId,
            )!;
            const toPlan = remapCells(mini.vertices, entry.vertices);
            const cells: number[] = [],
                losses: number[] = [];
            (single.nodeCoverage?.[nodeId] ?? []).forEach((cell, i) => {
                const mapped = toPlan(cell);
                if (mapped < 0) return;
                cells.push(mapped);
                losses.push(single.nodeCellLoss?.[nodeId]?.[i] ?? NaN);
            });
            const touches = (l: { source: string; target: string }) =>
                l.source === nodeId || l.target === nodeId;
            const newLinks = single.network.selected_links.filter(touches);
            const next = withPlanTotals({
                ...base,
                packet: {
                    ...base.packet,
                    candidates: [...base.packet.candidates, node],
                    links: [
                        ...base.packet.links,
                        ...single.packet.links.filter(touches),
                    ],
                },
                network: {
                    ...base.network,
                    selected_nodes: [...base.network.selected_nodes, node],
                    selected_links: [
                        ...base.network.selected_links,
                        ...newLinks,
                    ],
                    proposed_ids: [...base.network.proposed_ids, nodeId],
                    node_coverage: {
                        ...base.network.node_coverage,
                        [nodeId]: [...new Set(cells)].sort((a, b) => a - b),
                    },
                },
                nodeCoverage: { ...base.nodeCoverage, [nodeId]: cells },
                nodeCellLoss: { ...base.nodeCellLoss, [nodeId]: losses },
            });
            plannerPlanResources.setResult(current, next);
            dispatch(
                slice.actions.manualChanged({
                    id,
                    manualIds: [...(current.manualIds ?? []), nodeId],
                    ...manualSummary(next),
                }),
            );
            return null;
        } catch {
            return controller.signal.aborted
                ? "Einfügen abgebrochen."
                : "Node konnte nicht berechnet werden.";
        } finally {
            plannerPlanResources.cancelSourceLoad(`${id}:manual`);
        }
    };
/** Removes a manually inserted node again; the calculated nodes stay untouched. */
export const removeManualPlannerNode =
    (id: string, nodeId: string): Command<void> =>
    (dispatch, getState) => {
        const plan = getState().plannerPlans.items.find((p) => p.id === id),
            base = plan && plannerPlanResources.result(plan);
        if (!plan || !base || !plan.manualIds?.includes(nodeId)) return;
        const keep = (l: { source: string; target: string }) =>
            l.source !== nodeId && l.target !== nodeId;
        const drop = <T>(record: Record<string, T> | undefined) =>
            record &&
            Object.fromEntries(
                Object.entries(record).filter(([k]) => k !== nodeId),
            );
        const next = withPlanTotals({
            ...base,
            network: {
                ...base.network,
                selected_nodes: base.network.selected_nodes.filter(
                    (n) => n.id !== nodeId,
                ),
                selected_links: base.network.selected_links.filter(keep),
                proposed_ids: base.network.proposed_ids.filter(
                    (n) => n !== nodeId,
                ),
                node_coverage: drop(base.network.node_coverage),
            },
            nodeCoverage: drop(base.nodeCoverage),
            nodeCellLoss: drop(base.nodeCellLoss),
        });
        plannerPlanResources.setResult(plan, next);
        dispatch(
            slice.actions.manualChanged({
                id,
                manualIds: plan.manualIds.filter((n) => n !== nodeId),
                ...manualSummary(next),
            }),
        );
    };
