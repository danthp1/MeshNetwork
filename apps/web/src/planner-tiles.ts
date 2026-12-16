import type { ThunkAction, UnknownAction } from "@reduxjs/toolkit";
import type { RootState } from "./store";
import { batchOrder, planningTiles } from "./lib/area-tiles";
import type { PlanningTile } from "./lib/area-tiles";
import { builtInCoverageVertices } from "./lib/prepared-mesh-source";
import { pointInPolygon, qualifyPlanningArea } from "./lib/planning-area";
import { MAX_EXISTING_SITES } from "./lib/network-mesh-core";
import type { ExistingSite } from "./lib/network-mesh-core";
import { distanceM } from "./lib/mesh-simulation";
import type { PlanningPolygon } from "./lib/planning-area";
import {
    DEFAULT_TILE_BUDGET,
    activateLocalPlannerPlan,
    cancelLocalPlannerPlan,
    createLocalPlannerPlan,
    plannerPlanResources,
    runLocalPlannerPlan,
    tileRunChanged,
    updateLocalPlannerPlan,
} from "./planner-plans";
import type { LocalPlannerPlan } from "./planner-plans";
import type { TerrainSampler } from "./lib/dynamic-mesh-source";

type Command<T> = ThunkAction<T, RootState, undefined, UnknownAction>;
export type TileState =
    "open" | "prepared" | "running" | "partial" | "computed" | "error";

const overviews = new Map<string, ReturnType<typeof planningTiles>>();
/** Deterministic tile overview of a plan; tiles live outside the store. */
export function planOverview(polygon: PlanningPolygon) {
    const key = JSON.stringify(polygon);
    let overview = overviews.get(key);
    if (!overview) {
        overview = planningTiles(polygon);
        overviews.set(key, overview);
        if (overviews.size > 8)
            overviews.delete(overviews.keys().next().value!);
    }
    return overview;
}

let coverage: Promise<Float64Array | null> | null = null;
/** Footprint of the bundled, verified profile case (one small request per session). */
export function preparedCoverage() {
    coverage ??= builtInCoverageVertices(new AbortController().signal)
        .then((r) => r.vertices)
        .catch((error) => {
            console.error("COVERAGE_DEBUG", String(error));
            coverage = null;
            return null;
        });
    return coverage;
}
export function preparedTileIds(
    tiles: PlanningTile[],
    vertices: Float64Array | null,
) {
    const ids = new Set<string>();
    if (!vertices) return ids;
    let w = Infinity,
        s = Infinity,
        e = -Infinity,
        n = -Infinity;
    for (let i = 0; i < vertices.length; i += 2) {
        w = Math.min(w, vertices[i]);
        e = Math.max(e, vertices[i]);
        s = Math.min(s, vertices[i + 1]);
        n = Math.max(n, vertices[i + 1]);
    }
    for (const tile of tiles) {
        const [tw, ts, te, tn] = tile.bounds;
        if (te < w || tw > e || tn < s || ts > n) continue;
        if (qualifyPlanningArea(tile.polygon, vertices).supported)
            ids.add(tile.id);
    }
    return ids;
}

export function childPlans(plans: LocalPlannerPlan[], parentId: string) {
    return plans.filter((p) => p.parentId === parentId);
}
/** All result points below a plan, including sub-plans of sub-plans. */
export function descendantPoints(
    plans: LocalPlannerPlan[],
    parentId: string,
): [number, number][] {
    return childPlans(plans, parentId).flatMap((child) => [
        ...(child.points ?? []),
        ...descendantPoints(plans, child.id),
    ]);
}
export function tileState(
    plans: LocalPlannerPlan[],
    child: LocalPlannerPlan | undefined,
    prepared: boolean,
): TileState {
    if (child) {
        if (child.status === "running" || child.status === "preparing")
            return "running";
        if (child.tileRun?.status === "running") return "running";
        if (child.points?.length || child.status === "ready") return "computed";
        if (child.status === "error") return "error";
        if (descendantPoints(plans, child.id).length) return "partial";
    }
    return prepared ? "prepared" : "open";
}
export const TILE_STATE_LABEL: Record<TileState, string> = {
    open: "Offen",
    prepared: "Profil vorhanden",
    running: "Läuft …",
    partial: "Teilweise",
    computed: "Berechnet",
    error: "Fehler",
};

export const openTilePlan =
    (parentId: string, tile: PlanningTile): Command<string | undefined> =>
    (dispatch, getState) => {
        const state = getState(),
            owner = state.workspace.auth.userId,
            parent = state.plannerPlans.items.find(
                (p) => p.id === parentId && p.owner === owner,
            );
        if (!parent) return;
        const existing = state.plannerPlans.items.find(
            (p) => p.parentId === parentId && p.tileId === tile.id,
        );
        if (existing) return existing.id;
        return dispatch(
            createLocalPlannerPlan(
                tile.polygon,
                `${parent.name} · ${tile.row + 1}/${tile.col + 1}`,
                owner,
                {
                    parentId,
                    tileId: tile.id,
                    template: parent.input,
                },
            ),
        );
    };

/** Window margin of a section's 2 km profile grid around a 1.5 km tile (~250 m). */
const CONTEXT_MARGIN_M = 200;
const MAX_CONTEXT_SITES = 16;
/** Nodes of already calculated neighbouring sections close to this tile's border. */
export function borderContext(
    tile: PlanningTile,
    plans: LocalPlannerPlan[],
    parentId: string,
): ExistingSite[] {
    const [w, s, e, n] = tile.bounds,
        lat = (s + n) / 2,
        dLat = CONTEXT_MARGIN_M / 111320,
        dLng = CONTEXT_MARGIN_M / (111320 * Math.cos((lat * Math.PI) / 180));
    const center: [number, number] = [(w + e) / 2, lat],
        sites: ExistingSite[] = [];
    for (const child of childPlans(plans, parentId)) {
        if (child.tileId === tile.id) continue;
        const result = plannerPlanResources.result(child);
        for (const node of result?.network.selected_nodes ?? []) {
            const [x, y] = node.wgs84 as [number, number];
            if (x < w - dLng || x > e + dLng || y < s - dLat || y > n + dLat)
                continue;
            if (pointInPolygon([x, y], tile.polygon)) continue;
            if (sites.some((site) => site.id === node.id)) continue;
            sites.push({
                id: node.id,
                point: [x, y],
                heightM: node.building_height_m,
                label: node.building_id,
                context: true,
            });
        }
    }
    return sites
        .sort((a, b) => distanceM(a.point, center) - distanceM(b.point, center))
        .slice(0, MAX_CONTEXT_SITES);
}

const runs = new Map<string, AbortController>();
export const cancelTiledPlan =
    (parentId: string): Command<void> =>
    (dispatch, getState) => {
        runs.get(parentId)?.abort();
        const active = getState().plannerPlans.items.find(
            (p) => p.id === getState().plannerPlans.activeId,
        );
        if (active?.parentId === parentId)
            dispatch(cancelLocalPlannerPlan(active.id));
    };

/**
 * Calculates 1.5 km tiles one after another with the original CNN/GNN per tile.
 * Stops at the tile or node budget; tiles without a run stay "open", never "empty".
 */
export const runTiledPlan =
    (
        parentId: string,
        terrainSampler?: TerrainSampler,
    ): Command<Promise<void>> =>
    async (dispatch, getState) => {
        const owner = getState().workspace.auth.userId,
            find = (id: string) =>
                getState().plannerPlans.items.find(
                    (p) => p.id === id && p.owner === owner,
                ),
            parent = find(parentId);
        if (
            !parent?.input.polygon ||
            runs.has(parentId) ||
            getState().networkMesh.status === "running"
        )
            return;
        const overview = planOverview(parent.input.polygon);
        if (!overview.computable) return;
        const budget = parent.tileBudget ?? DEFAULT_TILE_BUDGET,
            controller = new AbortController();
        runs.set(parentId, controller);
        const report = (run: LocalPlannerPlan["tileRun"]) =>
            dispatch(tileRunChanged({ id: parentId, run }));
        report({ status: "running", done: 0, total: 0 });
        const prepared = preparedTileIds(
                overview.tiles,
                await preparedCoverage(),
            ),
            plans = () => getState().plannerPlans.items,
            childOf = (tile: PlanningTile) =>
                plans().find(
                    (p) => p.parentId === parentId && p.tileId === tile.id,
                ),
            used = () =>
                childPlans(plans(), parentId).reduce(
                    (n, p) => n + (p.points?.length ?? 0),
                    0,
                );
        const queue = batchOrder(overview.tiles, prepared, parent.input.polygon)
            .filter(
                (tile) =>
                    tileState(plans(), childOf(tile), false) !== "computed",
            )
            .slice(0, budget.maxTiles);
        let done = 0,
            flat = 0,
            heuristic = 0,
            message: string | undefined,
            lastChild: string | undefined;
        try {
            for (const tile of queue) {
                if (controller.signal.aborted) break;
                const remaining = budget.totalNodes - used();
                if (remaining <= 0) {
                    message = "Node-Budget erreicht.";
                    break;
                }
                report({
                    status: "running",
                    done,
                    total: queue.length,
                    tileId: tile.id,
                });
                const childId = dispatch(openTilePlan(parentId, tile));
                const child = childId ? find(childId) : undefined;
                if (!childId || !child?.input.polygon) break;
                lastChild = childId;
                const maxNodes = Math.max(
                    1,
                    Math.min(parent.input.maxNodes, remaining),
                );
                // Border awareness: the user's existing nodes in this section plus
                // nodes already placed just across its border stay fixed here.
                const existingSites = [
                    ...(parent.input.existingSites ?? []).filter((site) =>
                        pointInPolygon(site.point, tile.polygon),
                    ),
                    ...borderContext(tile, plans(), parentId),
                ].slice(0, MAX_EXISTING_SITES);
                const next = {
                    ...child.input,
                    maxNodes,
                    existingSites,
                    selectedIds: child.input.selectedIds.filter((id) =>
                        existingSites.some((site) => site.id === id),
                    ),
                    contextIds: (child.input.contextIds ?? []).filter((id) =>
                        existingSites.some(
                            (site) => site.id === id && site.context,
                        ),
                    ),
                };
                if (JSON.stringify(next) !== JSON.stringify(child.input))
                    dispatch(updateLocalPlannerPlan(childId, next));
                if (
                    controller.signal.aborted ||
                    getState().workspace.auth.userId !== owner
                )
                    break;
                dispatch(activateLocalPlannerPlan(childId));
                await dispatch(runLocalPlannerPlan(childId, terrainSampler));
                // Opening another plan meanwhile cancels the batch.
                if (getState().plannerPlans.activeId !== childId) {
                    controller.abort();
                    break;
                }
                const label =
                    plannerPlanResources.get(
                        childId,
                        owner,
                        find(childId)?.input.polygon,
                    )?.source?.source.label ?? "";
                if (label.includes("Flachgelände")) flat++;
                if (label.startsWith("Heuristische Standorte")) heuristic++;
                done++;
            }
            const caveats = [
                flat &&
                    `${flat} ${flat === 1 ? "Bereich" : "Bereiche"} mit Flachgelände-Annahme`,
                heuristic &&
                    `${heuristic} ${heuristic === 1 ? "Bereich" : "Bereiche"} ohne Gebäude`,
            ].filter(Boolean);
            if (caveats.length)
                message = [message, ...caveats].filter(Boolean).join(" · ");
            if (find(parentId))
                report({
                    status: controller.signal.aborted ? "cancelled" : "done",
                    done,
                    total: queue.length,
                    message:
                        message ??
                        (queue.length ? undefined : "Alle Kacheln berechnet."),
                });
        } catch {
            if (find(parentId))
                report({
                    status: "error",
                    done,
                    total: queue.length,
                    message: "Kachellauf abgebrochen.",
                });
        } finally {
            runs.delete(parentId);
            const activeId = getState().plannerPlans.activeId;
            if (
                find(parentId) &&
                activeId !== parentId &&
                activeId === lastChild
            )
                dispatch(activateLocalPlannerPlan(parentId));
        }
    };
