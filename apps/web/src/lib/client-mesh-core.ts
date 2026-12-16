import {
    EVALUATION_BUDGET_DB,
    MODEL_GRAPH_SHA256,
    MODEL_METADATA_SHA256,
} from "./radio-contract";
import { eligible } from "./client-radio-core";
export const MAX_MESH_NODES = 128;
export type MeshArea = {
    row0: number;
    column0: number;
    row1: number;
    column1: number;
};
export type MeshInput = { area: MeshArea; maxNodes: number };
export type Candidate = {
    id: string;
    building_id: string;
    x: number;
    y: number;
    wgs84: number[];
    absolute_elevation_m: number;
    roof_height_m: number;
    building_height_m: number;
    footprint_m2: number;
    eligible: boolean;
    profile_count: number;
    files: Record<string, { bytes: number; sha256: string }>;
    footprint_wgs84?: {
        type: "Polygon" | "MultiPolygon";
        coordinates: unknown;
    };
};
export type MeshLink = {
    source: string;
    target: string;
    distance_m: number;
    path_loss_db: number;
    margin_db: number;
    feasibility: string;
    reasons: string[];
};
export type MeshPacket = {
    building_proxy?: import("./building-proxy").BuildingProxy;
    schema: string;
    grid: { rows: number; columns: number; cell_size_m: number };
    model_sha256: string;
    metadata_sha256: string;
    geometry_sha256: string;
    source_hashes: Record<string, string>;
    profile: string;
    profile_sha256: string;
    budget_db: number;
    link_origin: string;
    coverage_origin: string;
    candidates: Candidate[];
    links: MeshLink[];
    gnn_model: { bytes: number; sha256: string };
    vertices: { bytes: number; sha256: string };
    field_validated: boolean;
    development_only: boolean;
};
export type GnnModel = {
    schema: string;
    architecture: string;
    feature_names: string[];
    normalization: { mean: number[]; scale: number[] };
    weights: Record<string, { shape: number[]; data: number[] }>;
    radio_signatures: unknown[][];
    development_only: boolean;
    field_validated: boolean;
};
export type CandidateOutputs = {
    coefficients: Float32Array;
    masks: Uint8Array;
    derived: Float32Array;
};
export const GNN_FEATURES = [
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
];
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const requireValue = (value: unknown) => {
    if (!value) throw new Error("mesh_input_invalid");
};
export function validateMeshInput(input: MeshInput): void {
    const a = input.area;
    requireValue(
        a &&
            [a.row0, a.column0, a.row1, a.column1, input.maxNodes].every(
                Number.isInteger,
            ),
    );
    requireValue(
        a.row0 >= 0 &&
            a.column0 >= 0 &&
            a.row1 <= 40 &&
            a.column1 <= 40 &&
            a.row0 < a.row1 &&
            a.column0 < a.column1 &&
            input.maxNodes >= 1 &&
            input.maxNodes <= MAX_MESH_NODES,
    );
}
export function validateMeshPacket(packet: MeshPacket): void {
    requireValue(
        packet?.schema === "meshnetwork-browser-mesh-v1" &&
            packet.model_sha256 === MODEL_GRAPH_SHA256 &&
            packet.metadata_sha256 === MODEL_METADATA_SHA256 &&
            packet.field_validated === false &&
            packet.development_only === true,
    );
    requireValue(
        packet.grid.rows === 40 &&
            packet.grid.columns === 40 &&
            packet.grid.cell_size_m === 50 &&
            packet.budget_db === EVALUATION_BUDGET_DB &&
            packet.link_origin === "analytical_provisional" &&
            packet.coverage_origin === "frozen_cnn_outdoor_rx1.5",
    );
    requireValue(
        Array.isArray(packet.candidates) &&
            packet.candidates.length >= 1 &&
            packet.candidates.length <= MAX_MESH_NODES &&
            Array.isArray(packet.links) &&
            packet.links.length <= MAX_MESH_NODES * (MAX_MESH_NODES - 1),
    );
    const ids = new Set<string>();
    for (const n of packet.candidates) {
        requireValue(/^[0-9a-f-]{36}$/.test(n.id) && !ids.has(n.id));
        ids.add(n.id);
        requireValue(
            [
                n.x,
                n.y,
                n.roof_height_m,
                n.absolute_elevation_m,
                n.footprint_m2,
            ].every(Number.isFinite) &&
                n.x >= 380000 &&
                n.x <= 382000 &&
                n.y >= 5818000 &&
                n.y <= 5820000 &&
                n.roof_height_m >= 5 &&
                n.roof_height_m <= 150 &&
                n.eligible === true &&
                Number.isInteger(n.profile_count) &&
                n.profile_count >= 0 &&
                n.profile_count <= 1600,
        );
    }
    const pairs = new Set<string>();
    for (const e of packet.links) {
        const pair = e.source + "/" + e.target;
        requireValue(
            ids.has(e.source) &&
                ids.has(e.target) &&
                e.source !== e.target &&
                !pairs.has(pair) &&
                e.distance_m > 0 &&
                [e.distance_m, e.path_loss_db, e.margin_db].every(
                    Number.isFinite,
                ) &&
                Array.isArray(e.reasons),
        );
        pairs.add(pair);
    }
    requireValue(
        /^[a-f0-9]{64}$/.test(packet.gnn_model.sha256) &&
            packet.gnn_model.bytes > 0 &&
            packet.gnn_model.bytes <= 131072 &&
            packet.vertices.bytes === 26896,
    );
}
export function validateGnn(model: GnnModel, packet: MeshPacket): void {
    requireValue(
        model?.schema === "meshnetwork-browser-gnn-v1" &&
            model.architecture === "sage_mean_2x32" &&
            model.feature_names.join("/") === GNN_FEATURES.join("/") &&
            model.development_only === true &&
            model.field_validated === false,
    );
    requireValue(
        model.normalization.mean.length === 13 &&
            model.normalization.scale.length === 13 &&
            model.normalization.mean.every(Number.isFinite) &&
            model.normalization.scale.every(
                (n) => Number.isFinite(n) && n >= 1e-8,
            ),
    );
    const shapes: Record<string, number[]> = {
        "layer1.weight": [32, 26],
        "layer1.bias": [32],
        "layer2.weight": [32, 64],
        "layer2.bias": [32],
        "selection.weight": [1, 32],
        "selection.bias": [1],
    };
    for (const [name, shape] of Object.entries(shapes)) {
        const w = model.weights[name];
        requireValue(
            w &&
                w.shape.join("/") === shape.join("/") &&
                w.data.length === shape.reduce((a, b) => a * b, 1) &&
                w.data.every(Number.isFinite),
        );
    }
    const signature = [
        "meshnetwork_prepared_placement_v2",
        "link",
        "analytical_provisional",
        "log_distance+dominant_knife_edge_v2",
        packet.profile,
        packet.profile_sha256,
        869525000,
        null,
        null,
        null,
        null,
        null,
        "coverage",
        "neural_prepared",
        "frozen-cnn-outdoor",
        packet.profile,
        packet.profile_sha256,
        869525000,
        "neural-profile-v1",
        "radio-cache-v1",
        1.5,
        MODEL_GRAPH_SHA256,
        MODEL_METADATA_SHA256,
    ];
    requireValue(
        model.radio_signatures.some(
            (s) => JSON.stringify(s) === JSON.stringify(signature),
        ),
    );
}
export function areaCandidates(
    packet: MeshPacket,
    input: MeshInput,
): Candidate[] {
    validateMeshInput(input);
    const a = input.area;
    return packet.candidates.filter(
        (c) =>
            c.x >= 380000 + a.column0 * 50 &&
            c.x <= 380000 + a.column1 * 50 &&
            c.y >= 5818000 + a.row0 * 50 &&
            c.y <= 5818000 + a.row1 * 50,
    );
}
export function targets(area: MeshArea) {
    const result: number[] = [];
    for (let r = area.row0; r < area.row1; r++)
        for (let c = area.column0; c < area.column1; c++)
            result.push(r * 40 + c);
    return result;
}
export function topology(nodes: Candidate[], links: MeshLink[]) {
    const ids = new Set(nodes.map((n) => n.id)),
        accepted = new Map(
            links
                .filter(
                    (e) =>
                        ids.has(e.source) &&
                        ids.has(e.target) &&
                        e.feasibility === "provisional_feasible" &&
                        e.reasons.length === 0,
                )
                .map((e) => [e.source + "/" + e.target, e]),
        );
    const adjacency = new Map(nodes.map((n) => [n.id, [] as string[]])),
        edges: MeshLink[] = [];
    for (const e of [...accepted.values()].sort(
        (a, b) => compare(a.source, b.source) || compare(a.target, b.target),
    )) {
        if (e.source < e.target && accepted.has(e.target + "/" + e.source)) {
            adjacency.get(e.source)!.push(e.target);
            adjacency.get(e.target)!.push(e.source);
            edges.push(e);
        }
    }
    adjacency.forEach((a) => a.sort(compare));
    return { adjacency, edges };
}
export function union(sets: Set<number>[]) {
    const out = new Set<number>();
    for (const s of sets) for (const i of s) out.add(i);
    return out;
}
export function linear(
    x: Float32Array,
    rows: number,
    width: number,
    weight: number[],
    bias: number[],
    outputs: number,
) {
    const result = new Float32Array(rows * outputs);
    for (let n = 0; n < rows; n++)
        for (let o = 0; o < outputs; o++) {
            let sum = 0;
            for (let i = 0; i < width; i++)
                sum = Math.fround(
                    sum + Math.fround(x[n * width + i] * weight[o * width + i]),
                );
            result[n * outputs + o] = Math.fround(sum + bias[o]);
        }
    return result;
}
export function gnnLogits(
    nodes: Candidate[],
    adjacency: Map<string, string[]>,
    coverage: Map<string, Set<number>>,
    budget: number,
    model: GnnModel,
): Float32Array {
    const count = nodes.length,
        cx = nodes.reduce((s, n) => s + n.x, 0) / count,
        cy = nodes.reduce((s, n) => s + n.y, 0) / count;
    let x = new Float32Array(
        nodes.flatMap((n) => {
            const size = coverage.get(n.id)!.size;
            return [
                n.x - cx,
                n.y - cy,
                0,
                n.roof_height_m,
                0,
                n.footprint_m2,
                0,
                adjacency.get(n.id)!.length,
                size * 2500,
                0,
                size ? 1 : 0,
                1,
                budget / count,
            ];
        }),
    );
    const mean = new Float32Array(model.normalization.mean),
        scale = new Float32Array(model.normalization.scale);
    for (let i = 0; i < x.length; i++)
        x[i] = Math.fround(Math.fround(x[i] - mean[i % 13]) / scale[i % 13]);
    const mapping = new Map(nodes.map((n, i) => [n.id, i]));
    let width = 13;
    for (const prefix of ["layer1", "layer2"]) {
        const both = new Float32Array(count * width * 2);
        for (let n = 0; n < count; n++) {
            const neighbors = adjacency.get(nodes[n].id)!;
            for (let f = 0; f < width; f++) {
                let sum = 0;
                for (const id of neighbors)
                    sum = Math.fround(sum + x[mapping.get(id)! * width + f]);
                both[n * width * 2 + f] = x[n * width + f];
                both[n * width * 2 + width + f] = Math.fround(
                    sum / Math.max(1, neighbors.length),
                );
            }
        }
        x = linear(
            both,
            count,
            width * 2,
            model.weights[prefix + ".weight"].data,
            model.weights[prefix + ".bias"].data,
            32,
        );
        for (let i = 0; i < x.length; i++) x[i] = Math.max(0, x[i]);
        width = 32;
    }
    const logits = linear(
        x,
        count,
        32,
        model.weights["selection.weight"].data,
        model.weights["selection.bias"].data,
        1,
    );
    requireValue(logits.every(Number.isFinite));
    return logits;
}
function lex(a: string[], b: string[]) {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
        const d = compare(a[i], b[i]);
        if (d) return d;
    }
    return a.length - b.length;
}
function decode(
    seed: string,
    adjacency: Map<string, string[]>,
    coverage: Map<string, Set<number>>,
    budget: number,
    total: number,
) {
    const selected = new Set([seed]);
    let covered = new Set(coverage.get(seed));
    while (selected.size < budget) {
        const paths = new Map<string, string[]>(),
            queue = [...selected].sort(compare);
        for (const id of queue) paths.set(id, [id]);
        for (let cursor = 0; cursor < queue.length; cursor++) {
            const id = queue[cursor];
            for (const next of adjacency.get(id)!) {
                if (paths.has(next)) continue;
                paths.set(next, [...paths.get(id)!, next]);
                queue.push(next);
            }
        }
        let best:
            { gain: number; add: string[]; covered: Set<number> } | undefined;
        for (const path of paths.values()) {
            const add = path.filter((n) => !selected.has(n));
            if (!add.length || selected.size + add.length > budget) continue;
            const newCovered = union([
                    covered,
                    ...add.map((n) => coverage.get(n)!),
                ]),
                gain = newCovered.size / total - covered.size / total;
            if (gain <= 0) continue;
            if (
                !best ||
                gain / add.length > best.gain / best.add.length ||
                (gain / add.length === best.gain / best.add.length &&
                    (gain > best.gain ||
                        (gain === best.gain && lex(add, best.add) < 0)))
            )
                best = { gain, add, covered: newCovered };
        }
        if (!best) break;
        for (const n of best.add) selected.add(n);
        covered = best.covered;
    }
    return {
        selected: [...selected].sort(compare),
        covered: [...covered].sort((a, b) => a - b),
        objective: covered.size / total,
    };
}
export type MeshPlan = {
    input: MeshInput;
    selected_nodes: Candidate[];
    selected_links: MeshLink[];
    covered_cells: number[];
    known_cells: number[];
    target_count: number;
    covered_area_m2: number;
    area_coverage_ratio: number;
    reported_population_coverage_ratio: null;
    structurally_valid: boolean;
    deployment_ready: false;
    candidate_logits: Record<string, number>;
    warnings: string[];
};
export function planMesh(
    packet: MeshPacket,
    input: MeshInput,
    outputs: Map<string, CandidateOutputs>,
    model: GnnModel,
): MeshPlan {
    validateMeshPacket(packet);
    validateGnn(model, packet);
    const nodes = areaCandidates(packet, input);
    if (!nodes.length) throw new Error("no_candidates_in_area");
    const target = targets(input.area),
        budget = Math.min(input.maxNodes, nodes.length),
        { adjacency, edges } = topology(nodes, packet.links),
        coverage = new Map<string, Set<number>>();
    for (const n of nodes) {
        const out = outputs.get(n.id);
        requireValue(
            out && out.derived.length === 4800 && out.masks.length === 4800,
        );
        coverage.set(
            n.id,
            new Set(
                target.filter(
                    (i) =>
                        out!.derived[i * 3 + 2] === 2 &&
                        eligible(out!.masks, i),
                ),
            ),
        );
    }
    const logits = gnnLogits(nodes, adjacency, coverage, budget, model),
        scores = Object.fromEntries(nodes.map((n, i) => [n.id, logits[i]]));
    const seeds = nodes
        .map((n) => n.id)
        .sort((a, b) => scores[b] - scores[a] || compare(a, b))
        .slice(0, 4);
    const solutions = seeds
        .map((s) => decode(s, adjacency, coverage, budget, target.length))
        .sort(
            (a, b) =>
                b.objective - a.objective ||
                a.selected.length - b.selected.length ||
                lex(a.selected, b.selected),
        );
    const solution = solutions[0],
        selected = new Set(solution.selected),
        parents = new Map(solution.selected.map((n) => [n, n]));
    const root = (n: string): string => {
        const p = parents.get(n)!;
        return p === n ? n : root(p);
    };
    const selectedLinks: MeshLink[] = [];
    for (const e of edges
        .filter((e) => selected.has(e.source) && selected.has(e.target))
        .sort(
            (a, b) =>
                a.distance_m - b.distance_m ||
                compare(a.source, b.source) ||
                compare(a.target, b.target),
        )) {
        const a = root(e.source),
            b = root(e.target);
        if (a !== b) {
            parents.set(a, b);
            selectedLinks.push(e);
        }
    }
    const connected = selectedLinks.length === solution.selected.length - 1;
    requireValue(connected && solution.selected.length <= input.maxNodes);
    const known = new Set<number>();
    for (const id of selected)
        for (const i of target)
            if (eligible(outputs.get(id)!.masks, i)) known.add(i);
    return {
        input,
        selected_nodes: nodes
            .filter((n) => selected.has(n.id))
            .sort((a, b) => compare(a.id, b.id)),
        selected_links: selectedLinks,
        covered_cells: solution.covered,
        known_cells: [...known].sort((a, b) => a - b),
        target_count: target.length,
        covered_area_m2: solution.covered.length * 2500,
        area_coverage_ratio: solution.objective,
        reported_population_coverage_ratio: null,
        structurally_valid: connected,
        deployment_ready: false,
        candidate_logits: scores,
        warnings: [
            "GNN fit-only; keine unabhängige Geografie-/Feldqualifikation.",
            "Outdoor-Abdeckung CNN; Dachverbindungen analytisch-vorläufig, keine Interferenz-/Routing-/Redundanzzusage.",
            "Unbekannte Ziele bleiben unbekannt; keine Gebäudeeignungs- oder Dachzugangszusage.",
            ...(selected.size === 1
                ? [
                      "Nur ein Knoten; keine mehrknotige Mesh-Verbindung ausgewählt.",
                  ]
                : []),
        ],
    };
}
