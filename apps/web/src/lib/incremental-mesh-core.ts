import { eligible } from "./client-radio-core";
import {
    areaCandidates,
    linear,
    targets,
    topology,
    union,
    validateMeshInput,
    validateMeshPacket,
} from "./client-mesh-core";
import type {
    Candidate,
    CandidateOutputs,
    MeshInput,
    MeshLink,
    MeshPacket,
} from "./client-mesh-core";
import { MODEL_GRAPH_SHA256, MODEL_METADATA_SHA256 } from "./radio-contract";

export type IncrementalInput = MeshInput & { selectedIds: string[] };
export type IncrementalModel = {
    schema: string;
    architecture: string;
    feature_names: string[];
    normalization: { mean: number[]; scale: number[] };
    weights: Record<string, { shape: number[]; data: number[] }>;
    radio_signature: {
        model_sha256: string;
        metadata_sha256: string;
        profile_sha256: string;
        link_origin: string;
    };
    development_only: boolean;
    field_validated: boolean;
};
export const STEP_FEATURES = [
    "relative_x",
    "relative_y",
    "position_unknown",
    "roof_height",
    "roof_height_unknown",
    "footprint",
    "footprint_unknown",
    "reciprocal_degree",
    "coverable_area",
    "coverable_reported_population",
    "coverage_population_unknown",
    "eligible",
    "budget_fraction",
    "already_selected",
    "marginal_area_m2",
    "directly_connectable",
    "current_coverage_fraction",
    "remaining_budget_fraction",
];
const check = (value: unknown) => {
    if (!value) throw new Error("incremental_input_invalid");
};
export function validateIncrementalInput(input: IncrementalInput) {
    validateMeshInput(input);
    check(
        Array.isArray(input.selectedIds) &&
            input.selectedIds.length <= input.maxNodes &&
            new Set(input.selectedIds).size === input.selectedIds.length &&
            input.selectedIds.every(
                (id) => typeof id === "string" && /^[0-9a-f-]{36}$/.test(id),
            ),
    );
}
export function validateIncrementalModel(
    model: IncrementalModel,
    packet: MeshPacket,
) {
    check(
        model?.schema === "meshnetwork-incremental-gnn-v1" &&
            model.architecture === "selected_state_sage_mean_2x32" &&
            model.feature_names.join("/") === STEP_FEATURES.join("/") &&
            model.development_only === true &&
            model.field_validated === false,
    );
    const s = model.radio_signature;
    check(
        s.model_sha256 === MODEL_GRAPH_SHA256 &&
            s.metadata_sha256 === MODEL_METADATA_SHA256 &&
            s.profile_sha256 === packet.profile_sha256 &&
            s.link_origin === "analytical_provisional",
    );
    check(
        model.normalization.mean.length === 18 &&
            model.normalization.scale.length === 18 &&
            model.normalization.mean.every(Number.isFinite) &&
            model.normalization.scale.every(
                (x) => Number.isFinite(x) && x >= 1e-8,
            ),
    );
    for (const [name, shape] of Object.entries({
        "layer1.weight": [32, 36],
        "layer1.bias": [32],
        "layer2.weight": [32, 64],
        "layer2.bias": [32],
        "selection.weight": [1, 32],
        "selection.bias": [1],
    })) {
        const w = model.weights[name];
        check(
            w &&
                w.shape.join("/") === shape.join("/") &&
                w.data.length === shape.reduce((a, b) => a * b, 1) &&
                w.data.every(Number.isFinite),
        );
    }
}
export function stepFeatures(
    nodes: Candidate[],
    adjacency: Map<string, string[]>,
    coverage: Map<string, Set<number>>,
    input: IncrementalInput,
    targetCount: number,
) {
    const selected = new Set(input.selectedIds),
        covered = union(input.selectedIds.map((id) => coverage.get(id)!)),
        cx = nodes.reduce((n, c) => n + c.x, 0) / nodes.length,
        cy = nodes.reduce((n, c) => n + c.y, 0) / nodes.length;
    const budget = Math.min(input.maxNodes, nodes.length);
    return new Float32Array(
        nodes.flatMap((n) => {
            const cover = coverage.get(n.id)!;
            const marginal = [...cover].filter((i) => !covered.has(i)).length;
            const connect =
                selected.size === 0 ||
                adjacency.get(n.id)!.some((id) => selected.has(id));
            return [
                n.x - cx,
                n.y - cy,
                0,
                n.roof_height_m,
                0,
                n.footprint_m2,
                0,
                adjacency.get(n.id)!.length,
                cover.size * 2500,
                0,
                cover.size ? 1 : 0,
                1,
                budget / nodes.length,
                selected.has(n.id) ? 1 : 0,
                marginal * 2500,
                connect ? 1 : 0,
                covered.size / targetCount,
                (budget - selected.size) / nodes.length,
            ];
        }),
    );
}
export function stepLogits(
    nodes: Candidate[],
    adjacency: Map<string, string[]>,
    coverage: Map<string, Set<number>>,
    input: IncrementalInput,
    targetCount: number,
    model: IncrementalModel,
) {
    let x: Float32Array = stepFeatures(
        nodes,
        adjacency,
        coverage,
        input,
        targetCount,
    );
    const mean = new Float32Array(model.normalization.mean),
        scale = new Float32Array(model.normalization.scale);
    for (let i = 0; i < x.length; i++)
        x[i] = Math.fround(Math.fround(x[i] - mean[i % 18]) / scale[i % 18]);
    const mapping = new Map(nodes.map((n, i) => [n.id, i]));
    let width = 18;
    for (const prefix of ["layer1", "layer2"]) {
        const both = new Float32Array(nodes.length * width * 2);
        for (let n = 0; n < nodes.length; n++)
            for (let f = 0; f < width; f++) {
                let sum = 0;
                const neighbors = adjacency.get(nodes[n].id)!;
                for (const id of neighbors)
                    sum = Math.fround(sum + x[mapping.get(id)! * width + f]);
                both[n * width * 2 + f] = x[n * width + f];
                both[n * width * 2 + width + f] = Math.fround(
                    sum / Math.max(1, neighbors.length),
                );
            }
        x = linear(
            both,
            nodes.length,
            width * 2,
            model.weights[prefix + ".weight"].data,
            model.weights[prefix + ".bias"].data,
            32,
        );
        for (let i = 0; i < x.length; i++) x[i] = Math.max(0, x[i]);
        width = 32;
    }
    return linear(
        x,
        nodes.length,
        32,
        model.weights["selection.weight"].data,
        model.weights["selection.bias"].data,
        1,
    );
}
export type IncrementalStep = {
    input: IncrementalInput;
    selected_nodes: Candidate[];
    selected_links: MeshLink[];
    covered_cells: number[];
    known_cells: number[];
    target_count: number;
    area_coverage_ratio: number;
    proposal: Candidate | null;
    proposal_score: number | null;
    proposal_gain_cells: number;
    blocked_reason: string | null;
    candidate_logits: Record<string, number>;
    structurally_valid: boolean;
    deployment_ready: false;
    warnings: string[];
};
export function recommendNode(
    packet: MeshPacket,
    input: IncrementalInput,
    outputs: Map<string, CandidateOutputs>,
    model: IncrementalModel,
): IncrementalStep {
    validateMeshPacket(packet);
    validateIncrementalInput(input);
    validateIncrementalModel(model, packet);
    const nodes = areaCandidates(packet, input);
    if (!nodes.length) throw new Error("no_candidates_in_area");
    const ids = new Set(nodes.map((n) => n.id));
    check(input.selectedIds.every((id) => ids.has(id)));
    const target = targets(input.area),
        { adjacency, edges } = topology(nodes, packet.links),
        coverage = new Map<string, Set<number>>();
    for (const node of nodes) {
        const out = outputs.get(node.id);
        check(out && out.derived.length === 4800 && out.masks.length === 4800);
        coverage.set(
            node.id,
            new Set(
                target.filter(
                    (i) =>
                        out!.derived[i * 3 + 2] === 2 &&
                        eligible(out!.masks, i),
                ),
            ),
        );
    }
    const selected = new Set(input.selectedIds),
        covered = union(input.selectedIds.map((id) => coverage.get(id)!));
    if (selected.size > 1) {
        const reachable = new Set([input.selectedIds[0]]),
            queue = [input.selectedIds[0]];
        for (let i = 0; i < queue.length; i++)
            for (const n of adjacency.get(queue[i])!)
                if (selected.has(n) && !reachable.has(n)) {
                    reachable.add(n);
                    queue.push(n);
                }
        check(reachable.size === selected.size);
    }
    const logits = stepLogits(
        nodes,
        adjacency,
        coverage,
        input,
        target.length,
        model,
    );
    check(logits.every(Number.isFinite));
    const scores = Object.fromEntries(nodes.map((n, i) => [n.id, logits[i]]));
    const eligibleNodes = nodes.filter(
        (n) =>
            !selected.has(n.id) &&
            (selected.size === 0 ||
                adjacency.get(n.id)!.some((id) => selected.has(id))),
    );
    const useful = eligibleNodes.filter((n) => {
        if ([...coverage.get(n.id)!].some((i) => !covered.has(i))) return true;
        return adjacency
            .get(n.id)!
            .some(
                (id) =>
                    !selected.has(id) &&
                    [...coverage.get(id)!].some((i) => !covered.has(i)),
            );
    });
    // A first mesh node should have a possible reciprocal neighbor when such
    // candidates exist; a high outdoor score alone cannot build a mesh.
    const initialConnected =
        selected.size === 0
            ? useful.filter((n) => adjacency.get(n.id)!.length > 0)
            : [];
    const shortlist = initialConnected.length ? initialConnected : useful;
    shortlist.sort(
        (a, b) =>
            scores[b.id] - scores[a.id] ||
            (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
    let reason: string | null = null;
    if (selected.size >= input.maxNodes) reason = "node_budget_reached";
    else if (covered.size === target.length) reason = "model_target_covered";
    else if (!eligibleNodes.length) reason = "no_qualified_next_link";
    else if (!useful.length) reason = "no_known_additional_coverage";
    const proposal = reason ? null : (shortlist[0] ?? null);
    const parents = new Map(input.selectedIds.map((id) => [id, id]));
    const root = (id: string): string =>
        parents.get(id) === id ? id : root(parents.get(id)!);
    const links: MeshLink[] = [];
    for (const e of edges
        .filter((e) => selected.has(e.source) && selected.has(e.target))
        .sort(
            (a, b) =>
                a.distance_m - b.distance_m ||
                a.source.localeCompare(b.source) ||
                a.target.localeCompare(b.target),
        )) {
        const a = root(e.source),
            b = root(e.target);
        if (a !== b) {
            parents.set(a, b);
            links.push(e);
        }
    }
    const known = new Set<number>();
    for (const id of selected)
        for (const i of target)
            if (eligible(outputs.get(id)!.masks, i)) known.add(i);
    return {
        input,
        selected_nodes: input.selectedIds.map((id) =>
            nodes.find((n) => n.id === id)!,
        ),
        selected_links: links,
        covered_cells: [...covered].sort((a, b) => a - b),
        known_cells: [...known],
        target_count: target.length,
        area_coverage_ratio: covered.size / target.length,
        proposal,
        proposal_score: proposal ? scores[proposal.id] : null,
        proposal_gain_cells: proposal
            ? [...coverage.get(proposal.id)!].filter((i) => !covered.has(i))
                  .length
            : 0,
        blocked_reason: reason,
        candidate_logits: scores,
        structurally_valid:
            selected.size === 0 || links.length === selected.size - 1,
        deployment_ready: false,
        warnings: [
            "Zustandsabhängiges GNN: nur lokale fit-only Heuristik-Imitation, keine unabhängige Feld-/Geografiefreigabe.",
            "Mapbox ist die Karte; berechnet wird mit den separat geprüften OSM/DGM-Rohdaten, nicht Kamera-/Rendermerkmalen.",
            "Dachverbindungen analytisch-vorläufig; unbekannte Ziele, Dachzugang, Routing, Interferenz und Redundanz bleiben offen.",
        ],
    };
}
