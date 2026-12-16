/** Bounded automatic network decoder: explicit constraints + existing GNN ranking.
 * The frozen GNN does NOT classify objectives or predict node failure probabilities.
 */
import { eligible } from "./client-radio-core";
import {
    MAX_MESH_NODES,
    areaCandidates,
    targets,
    topology,
    union,
    validateMeshInput,
    validateMeshPacket,
} from "./client-mesh-core";
import type {
    Candidate,
    CandidateOutputs,
    MeshLink,
    MeshPacket,
} from "./client-mesh-core";
import {
    stepLogits,
    validateIncrementalInput,
    validateIncrementalModel,
} from "./incremental-mesh-core";
import {
    proxyTargets,
    validateBuildingProxy,
    BUILDING_PROXY_ASSUMPTION,
} from "./building-proxy";
import {
    pointInPolygon,
    qualifyPlanningArea,
    validatePlanningPolygon,
} from "./planning-area";
import type { PlanningPolygon } from "./planning-area";
import { validRadio } from "./radio-presets";
import type { RadioSettings } from "./radio-presets";
import type {
    IncrementalInput,
    IncrementalModel,
} from "./incremental-mesh-core";

export type NetworkGoals = {
    areaCoverage: number;
    buildingCoverage: number | null;
    buildingWeighting: "equal_buildings" | "footprint_area";
    nodeFailures: 0 | 1;
    maxHops: number;
};
/** An existing node placed by the user (address or map); kept fixed by the planner. */
export type ExistingSite = {
    id: string;
    point: [number, number];
    heightM?: number;
    label?: string;
    /** Node of a neighbouring section, kept only as border context. */
    context?: boolean;
};
export const MAX_EXISTING_SITES = 64;
export type NetworkInput = IncrementalInput & {
    goals: NetworkGoals;
    polygon?: PlanningPolygon;
    name?: string;
    existingSites?: ExistingSite[];
    /** Fixed nodes that belong to neighbouring sections (subset of selectedIds). */
    contextIds?: string[];
    /** Transmitter type and link budget for node-to-node links. */
    radio?: RadioSettings;
};
export const DEFAULT_NETWORK_GOALS: NetworkGoals = {
    areaCoverage: 0.8,
    buildingCoverage: 0.8,
    buildingWeighting: "equal_buildings",
    nodeFailures: 0,
    maxHops: 3,
};
export type NetworkMetrics = {
    connected: boolean;
    components: string[][];
    articulationIds: string[];
    diameter: number | null;
    survivesSingleNodeFailure: boolean;
    worstSurvivingAreaRatio: number | null;
};
export type NetworkPlan = {
    input: NetworkInput;
    selected_nodes: Candidate[];
    selected_links: MeshLink[];
    covered_cells: number[];
    known_cells: number[];
    target_count: number;
    area_coverage_ratio: number;
    population_coverage_ratio: null;
    building_target_count: number;
    covered_building_count: number;
    known_building_count: number;
    building_coverage_ratio: number | null;
    built_area_proxy_coverage_ratio: number | null;
    building_proxy: {
        assumption: string;
        weighting: string;
        reference: string;
        sha256: string | null;
    };
    existing_ids: string[];
    proposed_ids: string[];
    /** Covered target cells per selected node; optional for results created before simulation support. */
    node_coverage?: Record<string, number[]>;
    /** [cell, building count] for building-proxy targets inside the area. */
    building_cells?: [number, number][];
    metrics: NetworkMetrics;
    goals_met: {
        area: boolean;
        buildings: boolean;
        connectivity: boolean;
        resilience: boolean;
        hops: boolean;
    };
    all_goals_met: boolean;
    stop_reason: string;
    objectives: string[];
    strategy_trace: { objective: string; added_ids: string[] }[];
    candidate_logits: Record<string, number>;
    structurally_valid: boolean;
    deployment_ready: false;
    warnings: string[];
};
const check = (value: unknown) => {
    if (!value) throw new Error("network_input_invalid");
};
export function validateNetworkInput(input: NetworkInput) {
    // Existing nodes are fixed and do not consume Max. Nodes (= new nodes).
    validateIncrementalInput({ ...input, maxNodes: MAX_MESH_NODES });
    validateMeshInput(input);
    const g = input.goals;
    check(
        g &&
            Number.isFinite(g.areaCoverage) &&
            g.areaCoverage >= 0 &&
            g.areaCoverage <= 1 &&
            (g.buildingCoverage === null ||
                (Number.isFinite(g.buildingCoverage) &&
                    g.buildingCoverage >= 0 &&
                    g.buildingCoverage <= 1)) &&
            ["equal_buildings", "footprint_area"].includes(
                g.buildingWeighting,
            ) &&
            [0, 1].includes(g.nodeFailures) &&
            Number.isInteger(g.maxHops) &&
            g.maxHops >= 1 &&
            g.maxHops <= 7,
    );
    const old = g as NetworkGoals & { populationCoverage?: unknown };
    if (old.populationCoverage !== undefined && old.populationCoverage !== null)
        throw new Error("unsupported_population_goal");
    if (input.polygon) validatePlanningPolygon(input.polygon);
    if (input.existingSites !== undefined)
        check(
            Array.isArray(input.existingSites) &&
                input.existingSites.length <= MAX_EXISTING_SITES &&
                new Set(input.existingSites.map((s) => s.id)).size ===
                    input.existingSites.length &&
                input.existingSites.every(
                    (s) =>
                        /^[0-9a-f-]{36}$/.test(s.id) &&
                        Array.isArray(s.point) &&
                        s.point.length === 2 &&
                        Math.abs(s.point[0]) <= 180 &&
                        Math.abs(s.point[1]) <= 85.051129 &&
                        (s.heightM === undefined ||
                            (Number.isFinite(s.heightM) &&
                                s.heightM >= 0 &&
                                s.heightM <= 200)) &&
                        (s.label === undefined ||
                            (typeof s.label === "string" &&
                                s.label.length <= 120)) &&
                        (s.context === undefined ||
                            typeof s.context === "boolean"),
                ),
        );
    check(validRadio(input.radio));
    if (input.contextIds !== undefined)
        check(
            Array.isArray(input.contextIds) &&
                input.contextIds.every((id) => input.selectedIds.includes(id)),
        );
    if (input.name !== undefined)
        check(
            typeof input.name === "string" &&
                input.name.trim().length >= 1 &&
                input.name.trim().length <= 80,
        );
}
export function components(
    ids: string[],
    adjacency: Map<string, string[]>,
): string[][] {
    const allowed = new Set(ids),
        seen = new Set<string>(),
        result: string[][] = [];
    for (const id of ids) {
        if (seen.has(id)) continue;
        const queue = [id];
        seen.add(id);
        for (let i = 0; i < queue.length; i++)
            for (const n of adjacency.get(queue[i]) ?? [])
                if (allowed.has(n) && !seen.has(n)) {
                    seen.add(n);
                    queue.push(n);
                }
        result.push(queue.sort());
    }
    return result;
}
export function networkMetrics(
    ids: string[],
    adjacency: Map<string, string[]>,
    coverage: Map<string, Set<number>>,
    total: number,
): NetworkMetrics {
    const groups = components(ids, adjacency),
        connected = ids.length > 0 && groups.length === 1;
    const articulationIds = ids.filter(
        (id) =>
            ids.length > 2 &&
            components(
                ids.filter((n) => n !== id),
                adjacency,
            ).length > 1,
    );
    let diameter: number | null = connected ? 0 : null;
    if (connected)
        for (const source of ids) {
            const distance = new Map([[source, 0]]),
                queue = [source],
                selected = new Set(ids);
            for (let i = 0; i < queue.length; i++)
                for (const n of adjacency.get(queue[i]) ?? [])
                    if (selected.has(n) && !distance.has(n)) {
                        distance.set(n, distance.get(queue[i])! + 1);
                        queue.push(n);
                    }
            diameter = Math.max(diameter!, ...distance.values());
        }
    const worst = ids.length
        ? Math.min(
              ...ids.map(
                  (id) =>
                      union(
                          ids
                              .filter((n) => n !== id)
                              .map((n) => coverage.get(n)!),
                      ).size / total,
              ),
          )
        : null;
    return {
        connected,
        components: groups,
        articulationIds,
        diameter,
        survivesSingleNodeFailure:
            connected && ids.length >= 3 && articulationIds.length === 0,
        worstSurvivingAreaRatio: worst,
    };
}
/** Shortest known reciprocal paths; no distance-only or invented edges. */
function pathsFrom(
    seeds: string[],
    adjacency: Map<string, string[]>,
    allowed?: Set<string>,
) {
    const paths = new Map(seeds.map((id) => [id, [id]])),
        queue = [...seeds].sort();
    for (let i = 0; i < queue.length; i++)
        for (const n of adjacency.get(queue[i]) ?? []) {
            if ((allowed && !allowed.has(n)) || paths.has(n)) continue;
            paths.set(n, [...paths.get(queue[i])!, n]);
            queue.push(n);
        }
    return paths;
}
export function proposeNetwork(
    packet: MeshPacket,
    input: NetworkInput,
    outputs: Map<string, CandidateOutputs>,
    model: IncrementalModel,
    vertices?: Float64Array,
): NetworkPlan {
    validateNetworkInput(input);
    validateMeshPacket(packet);
    validateIncrementalModel(model, packet);
    let target = targets(input.area);
    if (input.polygon) {
        check(vertices);
        const qualified = qualifyPlanningArea(input.polygon, vertices!);
        if (!qualified.supported) throw new Error(qualified.reason!);
        check(
            Object.entries(qualified.area).every(
                ([k, v]) => input.area[k as keyof typeof input.area] === v,
            ),
        );
        target = qualified.cells;
    }
    const nodes = areaCandidates(
        packet,
        input.polygon
            ? { ...input, area: { row0: 0, column0: 0, row1: 40, column1: 40 } }
            : input,
    )
        .filter((n) => !!n.footprint_wgs84)
        .filter(
            (n) =>
                !input.polygon ||
                // Fixed nodes may sit just outside (neighbouring plan sections).
                input.selectedIds.includes(n.id) ||
                pointInPolygon(n.wgs84 as [number, number], input.polygon),
        );
    if (!nodes.length) throw new Error("no_candidates_in_area");
    const budget = Math.min(
        MAX_MESH_NODES,
        input.selectedIds.length + input.maxNodes,
    );
    const byId = new Map(nodes.map((n) => [n.id, n])),
        { adjacency, edges } = topology(nodes, packet.links);
    check(input.selectedIds.every((id) => byId.has(id)));
    const coverage = new Map<string, Set<number>>();
    for (const node of nodes) {
        const out = outputs.get(node.id);
        check(out && out.derived.length === 4800 && out.masks.length === 4800);
        coverage.set(
            node.id,
            new Set(
                target.filter(
                    (i) =>
                        eligible(out!.masks, i) &&
                        out!.derived[i * 3 + 2] === 2,
                ),
            ),
        );
    }
    if (packet.building_proxy)
        validateBuildingProxy(packet.building_proxy, packet);
    if (
        input.goals.buildingCoverage !== null &&
        input.goals.buildingCoverage > 0 &&
        !packet.building_proxy
    )
        throw new Error("building_proxy_missing");
    // Area goal over cells a node can reach at all: cells inside buildings count
    // for no candidate. The GNN keeps the original target size as its feature.
    const outdoor = target.filter((i) =>
            [...outputs.values()].some((o) => o.masks[i * 3] !== 1),
        ),
        areaTotal = Math.max(1, outdoor.length);
    const buildings = packet.building_proxy
        ? proxyTargets(
              packet.building_proxy,
              input.area,
              input.polygon,
              vertices,
          )
        : [];
    const cellUnits = new Map<number, { count: number; area: number }>();
    for (const b of buildings)
        if (b.cell !== null) {
            const w = cellUnits.get(b.cell) ?? { count: 0, area: 0 };
            w.count++;
            w.area += b.area_m2;
            cellUnits.set(b.cell, w);
        }
    const buildingArea = buildings.reduce((s, b) => s + b.area_m2, 0);
    const units = (cells: Set<number>) =>
        [...cells].reduce(
            (s, i) => ({
                count: s.count + (cellUnits.get(i)?.count ?? 0),
                area: s.area + (cellUnits.get(i)?.area ?? 0),
            }),
            { count: 0, area: 0 },
        );
    const buildingRatio = (cells: Set<number>) =>
        !buildings.length
            ? null
            : input.goals.buildingWeighting === "equal_buildings"
              ? units(cells).count / buildings.length
              : units(cells).area / buildingArea;
    const sequence = [...input.selectedIds],
        trace: NetworkPlan["strategy_trace"] = [];
    // Context nodes (fixed nodes of neighbouring plan sections) count for coverage
    // and may link to new nodes, but connectivity/hop/resilience goals and graph
    // growth refer only to this plan's own nodes.
    const context = new Set(input.contextIds ?? []),
        own = (ids: string[]) => ids.filter((id) => !context.has(id)),
        ownNodes = new Set(
            nodes.map((n) => n.id).filter((id) => !context.has(id)),
        );
    const initial = networkMetrics(
        own(sequence),
        adjacency,
        coverage,
        areaTotal,
    );
    const objectives = [
        ...(initial.components.length > 1 ? ["connect_existing"] : []),
        ...(input.goals.areaCoverage > 0 ? ["coverage"] : []),
        ...((input.goals.buildingCoverage ?? 0) > 0 ? ["building_proxy"] : []),
        ...(input.goals.nodeFailures === 1 ? ["resilience"] : []),
        "limit_graph_hops",
        "minimize_new_nodes",
    ];
    let stop = "no_improving_candidate",
        scores: Record<string, number> = {};
    for (let iteration = 0; iteration <= nodes.length; iteration++) {
        const selected = new Set(sequence),
            covered = union(sequence.map((id) => coverage.get(id)!));
        const mine = own(sequence);
        const metrics = networkMetrics(mine, adjacency, coverage, areaTotal);
        const logits = stepLogits(
            nodes,
            adjacency,
            coverage,
            { ...input, maxNodes: budget, selectedIds: sequence },
            target.length,
            model,
        );
        check(logits.every(Number.isFinite));
        scores = Object.fromEntries(nodes.map((n, i) => [n.id, logits[i]]));
        const areaMet = covered.size / areaTotal >= input.goals.areaCoverage;
        const buildingsMet =
            input.goals.buildingCoverage === null ||
            input.goals.buildingCoverage === 0 ||
            (buildingRatio(covered) !== null &&
                buildingRatio(covered)! >= input.goals.buildingCoverage);
        const resilienceMet =
            input.goals.nodeFailures === 0 || metrics.survivesSingleNodeFailure;
        const hopsMet =
            metrics.diameter !== null &&
            metrics.diameter <= input.goals.maxHops;
        if (
            mine.length >= 2 &&
            metrics.connected &&
            areaMet &&
            buildingsMet &&
            resilienceMet &&
            hopsMet
        ) {
            stop = "targets_met";
            break;
        }
        if (sequence.length >= budget) {
            stop = "budget_exhausted";
            break;
        }
        let objective = "coverage",
            options: string[][] = [];
        if (!mine.length) {
            const known = (
                input.goals.areaCoverage === 0 &&
                (input.goals.buildingCoverage ?? 0) === 0
                    ? nodes
                    : nodes.filter((n) => coverage.get(n.id)!.size > 0)
            ).filter((n) => !selected.has(n.id));
            const connected = known.filter(
                (n) => adjacency.get(n.id)!.length > 0,
            );
            options = (connected.length ? connected : known).map((n) => [n.id]);
        } else if (!metrics.connected) {
            objective = "connect_existing";
            for (const group of metrics.components)
                for (const path of pathsFrom(
                    group,
                    adjacency,
                    ownNodes,
                ).values())
                    if (
                        selected.has(path.at(-1)!) &&
                        !group.includes(path.at(-1)!)
                    )
                        options.push(path.filter((id) => !selected.has(id)));
            if (!options.length) {
                stop = "no_connecting_path";
                break;
            }
        } else {
            for (const path of pathsFrom(mine, adjacency, ownNodes).values()) {
                const add = path.filter((id) => !selected.has(id));
                if (add.length) options.push(add);
            }
            if (mine.length >= 2 && (!resilienceMet || !hopsMet)) {
                // Alternate routes with only new internal vertices. Removing the
                // existing direct edge exposes a possible redundancy path.
                for (let a = 0; a < mine.length; a++)
                    for (let b = a + 1; b < mine.length; b++) {
                        const from = mine[a],
                            to = mine[b],
                            allowed = new Set(
                                nodes
                                    .filter(
                                        (n) =>
                                            (!selected.has(n.id) &&
                                                !context.has(n.id)) ||
                                            [from, to].includes(n.id),
                                    )
                                    .map((n) => n.id),
                            );
                        const alternate = new Map(
                            [...adjacency].map(([id, neighbors]) => [
                                id,
                                neighbors.filter(
                                    (n) =>
                                        !(
                                            (id === from && n === to) ||
                                            (id === to && n === from)
                                        ),
                                ),
                            ]),
                        );
                        const path = pathsFrom([from], alternate, allowed).get(
                            to,
                        );
                        if (path)
                            options.push(
                                path.filter((id) => !selected.has(id)),
                            );
                    }
            }
        }
        const unique = new Map(
            options
                .filter(
                    (add) =>
                        add.length && sequence.length + add.length <= budget,
                )
                .map((add) => [add.join("/"), add]),
        );
        const evaluated = [...unique.values()].map((add) => {
            const next = [...sequence, ...add],
                nextCoverage = union(next.map((id) => coverage.get(id)!));
            const nextMetrics = networkMetrics(
                own(next),
                adjacency,
                coverage,
                areaTotal,
            );
            return {
                add,
                gain: nextCoverage.size - covered.size,
                buildingGain:
                    (buildingRatio(nextCoverage) ?? 0) -
                    (buildingRatio(covered) ?? 0),
                metrics: nextMetrics,
                score: add.reduce((s, id) => s + scores[id], 0) / add.length,
            };
        });
        const phases =
            objective === "connect_existing"
                ? [objective]
                : mine.length < 2
                  ? ["coverage"]
                  : [
                        !areaMet ? "coverage" : null,
                        !buildingsMet ? "building_proxy" : null,
                        !resilienceMet ? "resilience" : null,
                        !hopsMet ? "limit_graph_hops" : null,
                    ].filter((o): o is string => o !== null);
        let chosen: (typeof evaluated)[number] | undefined;
        for (const phase of phases) {
            const ranked = evaluated.filter(
                (option) =>
                    (phase === "connect_existing" ||
                        !hopsMet ||
                        (option.metrics.diameter !== null &&
                            option.metrics.diameter <= input.goals.maxHops)) &&
                    (phase === "connect_existing" ||
                        mine.length < 2 ||
                        (phase === "building_proxy"
                            ? option.buildingGain > 0
                            : phase === "coverage"
                              ? option.gain > 0
                              : phase === "resilience"
                                ? option.metrics.survivesSingleNodeFailure ||
                                  option.metrics.articulationIds.length <
                                      metrics.articulationIds.length
                                : option.metrics.diameter !== null &&
                                  option.metrics.diameter < metrics.diameter!)),
            );
            ranked.sort((a, b) =>
                phase === "connect_existing"
                    ? a.add.length - b.add.length ||
                      b.score - a.score ||
                      a.add.join("/").localeCompare(b.add.join("/"))
                    : (phase === "building_proxy"
                          ? b.buildingGain / b.add.length -
                            a.buildingGain / a.add.length
                          : 0) ||
                      b.score - a.score ||
                      b.gain / b.add.length - a.gain / a.add.length ||
                      a.add.join("/").localeCompare(b.add.join("/")),
            );
            if (ranked.length) {
                chosen = ranked[0];
                objective = phase;
                break;
            }
        }
        if (!chosen) {
            // Label only: separates "nothing reachable via links" and "budget too
            // small for any path" from "reachable but no gain". Selection is unchanged.
            stop =
                !options.length && sequence.length
                    ? "no_reachable_candidate"
                    : !unique.size
                      ? "budget_exhausted"
                      : "no_improving_candidate";
            break;
        }
        const add = chosen.add;
        sequence.push(...add);
        trace.push({ objective, added_ids: add });
    }
    const selected = new Set(sequence),
        covered = union(sequence.map((id) => coverage.get(id)!)),
        known = new Set<number>();
    for (const id of sequence)
        for (const i of target)
            if (eligible(outputs.get(id)!.masks, i)) known.add(i);
    const metrics = networkMetrics(
        own(sequence),
        adjacency,
        coverage,
        areaTotal,
    );
    const goalsMet = {
        area: covered.size / areaTotal >= input.goals.areaCoverage,
        buildings:
            input.goals.buildingCoverage === null ||
            input.goals.buildingCoverage === 0 ||
            (buildingRatio(covered) !== null &&
                buildingRatio(covered)! >= input.goals.buildingCoverage),
        connectivity: metrics.connected && own(sequence).length >= 2,
        resilience:
            input.goals.nodeFailures === 0 || metrics.survivesSingleNodeFailure,
        hops:
            metrics.diameter !== null &&
            metrics.diameter <= input.goals.maxHops,
    };
    return {
        input,
        selected_nodes: sequence.map((id) => byId.get(id)!),
        selected_links: edges.filter(
            (e) => selected.has(e.source) && selected.has(e.target),
        ),
        covered_cells: [...covered].sort((a, b) => a - b),
        known_cells: [...known].sort((a, b) => a - b),
        target_count: areaTotal,
        area_coverage_ratio: covered.size / areaTotal,
        population_coverage_ratio: null,
        building_target_count: buildings.length,
        covered_building_count: units(covered).count,
        known_building_count: units(known).count,
        building_coverage_ratio: buildings.length
            ? units(covered).count / buildings.length
            : null,
        built_area_proxy_coverage_ratio: buildingArea
            ? units(covered).area / buildingArea
            : null,
        building_proxy: {
            assumption: BUILDING_PROXY_ASSUMPTION,
            weighting: input.goals.buildingWeighting,
            reference:
                packet.building_proxy?.coverage_reference ?? "unavailable",
            sha256: packet.building_proxy?.sha256 ?? null,
        },
        existing_ids: [...input.selectedIds],
        proposed_ids: sequence.filter((id) => !input.selectedIds.includes(id)),
        node_coverage: Object.fromEntries(
            sequence.map((id) => [
                id,
                [...coverage.get(id)!].sort((a, b) => a - b),
            ]),
        ),
        building_cells: [...cellUnits]
            .map(([cell, w]) => [cell, w.count] as [number, number])
            .sort((a, b) => a[0] - b[0]),
        metrics,
        goals_met: goalsMet,
        all_goals_met: Object.values(goalsMet).every(Boolean),
        stop_reason: stop,
        objectives,
        strategy_trace: trace,
        candidate_logits: scores,
        structurally_valid: metrics.connected,
        deployment_ready: false,
        warnings: [
            "Automatische Strategie = transparente Regeln und zustandsabhängiges GNN-Ranking; kein gelerntes Objective-/Resilienz-Modell.",
            "Alle Links analytisch-vorläufig. Ein-Knoten-Ausfallprüfung betrifft nur Graph-Konnektivität, nicht Hardware, Strom, Wetter oder echte Funkverfügbarkeit.",
            "Gebäude sind ein Personen-Proxy (ein OSM-Hauptgebäude = eine Einheit), keine echten Einwohnerzahlen. Abdeckung nur an zugeordneter Outdoor-Referenz, kein Innenraumempfang.",
            "Fit-only Pilot-GNN, keine unabhängige Qualifikation, optimale Planung oder garantierte Routing-/Airtime-Eignung.",
        ],
    };
}
