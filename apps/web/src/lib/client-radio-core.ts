/** Public fixed-pilot data only. Never a trusted database-ready or field result. */
import {
    COVERAGE_THRESHOLD,
    EVALUATION_BUDGET_DB,
    FEATURE_BOUNDS,
    FEATURE_NAMES,
    FREQUENCY_HZ,
    GRID_VERSION,
    MODEL_GRAPH_SHA256,
    MODEL_METADATA_SHA256,
} from "./radio-contract";

export const CLIENT_SCHEMA = "meshnetwork-browser-pilot-v1";
export const RUNTIME_VERSION = "1.31.1";
export const CELLS = 1600;
export const ASSET_NAMES = [
    "profiles.f32",
    "features.f32",
    "indices.i32",
    "masks.u8",
    "model.onnx",
    "model.json",
] as const;
export type AssetName = (typeof ASSET_NAMES)[number];
export type PilotManifest = {
    schema: string;
    profile_count: number;
    grid: {
        grid_version: string;
        rows: number;
        columns: number;
        cell_size_m: number;
        row_order: string;
        corners_wgs84: number[][];
    };
    transmitter: {
        easting_m: number;
        northing_m: number;
        height_agl_m: number;
        ground_elevation_m: number;
    };
    transmitter_wgs84: number[];
    files: Record<AssetName, { bytes: number; sha256: string }>;
    model_sha256: string;
    metadata_sha256: string;
    feature_names: string[];
    frequency_hz: number;
    receiver_height_agl_m: number;
    antenna_pattern: string;
    source_hashes: Record<string, string>;
    attribution: string;
    release_status: string;
    field_validated: boolean;
};
export class ClientRadioError extends Error {
    readonly code:
        | "asset_invalid"
        | "asset_missing"
        | "runtime_unavailable"
        | "timeout"
        | "unsupported_budget";
    constructor(code: ClientRadioError["code"]) {
        super(code);
        this.code = code;
    }
}
function check(value: unknown): asserts value {
    if (!value) throw new ClientRadioError("asset_invalid");
}
export function validatePilot(value: unknown): PilotManifest {
    const m = value as PilotManifest;
    check(
        m &&
            typeof m === "object" &&
            m.schema === CLIENT_SCHEMA &&
            m.release_status === "experimental" &&
            m.field_validated === false,
    );
    check(
        Number.isInteger(m.profile_count) &&
            m.profile_count >= 0 &&
            m.profile_count <= CELLS,
    );
    check(
        m.model_sha256 === MODEL_GRAPH_SHA256 &&
            m.metadata_sha256 === MODEL_METADATA_SHA256,
    );
    check(
        m.frequency_hz === FREQUENCY_HZ &&
            m.receiver_height_agl_m === 1.5 &&
            m.antenna_pattern === "isotropic",
    );
    check(
        Array.isArray(m.feature_names) &&
            m.feature_names.join("/") === FEATURE_NAMES.join("/"),
    );
    check(
        m.grid?.grid_version === GRID_VERSION &&
            m.grid.rows === 40 &&
            m.grid.columns === 40 &&
            m.grid.cell_size_m === 50 &&
            m.grid.row_order === "south_to_north",
    );
    check(
        Array.isArray(m.grid.corners_wgs84) &&
            m.grid.corners_wgs84.length === 4 &&
            m.grid.corners_wgs84.every(
                (p) =>
                    Array.isArray(p) &&
                    p.length === 2 &&
                    p.every(Number.isFinite),
            ),
    );
    check(
        m.transmitter?.easting_m === 381000 &&
            m.transmitter.northing_m === 5819000 &&
            m.transmitter.height_agl_m === 50 &&
            Number.isFinite(m.transmitter.ground_elevation_m),
    );
    check(
        Array.isArray(m.transmitter_wgs84) &&
            m.transmitter_wgs84.length === 2 &&
            m.transmitter_wgs84.every(Number.isFinite),
    );
    check(typeof m.attribution === "string" && m.attribution.length <= 1000);
    const sizes = [
        m.profile_count * 6 * 128 * 4,
        m.profile_count * 16 * 4,
        m.profile_count * 4,
        4800,
        57070,
        3143,
    ];
    for (let i = 0; i < ASSET_NAMES.length; i++) {
        const descriptor = m.files?.[ASSET_NAMES[i]];
        check(
            descriptor?.bytes === sizes[i] &&
                /^[0-9a-f]{64}$/.test(descriptor.sha256),
        );
    }
    check(
        m.files["model.onnx"].sha256 === MODEL_GRAPH_SHA256 &&
            m.files["model.json"].sha256 === MODEL_METADATA_SHA256,
    );
    return m;
}
export type PilotInputs = {
    profiles: Float32Array;
    features: Float32Array;
    indices: Int32Array;
    masks: Uint8Array;
};
export function validateInputs(m: PilotManifest, inputs: PilotInputs): void {
    const { profiles, features, indices, masks } = inputs;
    check(
        profiles.length === m.profile_count * 768 &&
            features.length === m.profile_count * 16 &&
            indices.length === m.profile_count &&
            masks.length === 4800,
    );
    check(profiles.every(Number.isFinite) && features.every(Number.isFinite));
    let position = 0;
    for (let i = 0; i < CELLS; i++) {
        check(
            masks[i * 3] <= 5 && masks[i * 3 + 1] <= 1 && masks[i * 3 + 2] <= 3,
        );
        if (masks[i * 3] === 0) check(indices[position++] === i);
    }
    check(position === indices.length);
}
export function setBaseBatch(
    coefficients: Float32Array,
    inputs: PilotInputs,
    offset: number,
    losses: Float32Array,
    logits: Float32Array,
    scales: Float32Array,
): void {
    check(
        losses.length === logits.length &&
            losses.length === scales.length &&
            offset + losses.length <= inputs.indices.length,
    );
    for (let i = 0; i < losses.length; i++) {
        check(
            Number.isFinite(losses[i]) &&
                Number.isFinite(logits[i]) &&
                Number.isFinite(scales[i]) &&
                scales[i] > 0,
        );
        const index = inputs.indices[offset + i];
        let outside = false;
        for (let j = 0; j < FEATURE_NAMES.length; j++) {
            const [low, high] = FEATURE_BOUNDS[FEATURE_NAMES[j]];
            const feature = inputs.features[(offset + i) * 16 + j];
            if (feature < low || feature > high) outside = true;
        }
        inputs.masks[index * 3 + 1] = outside ? 1 : 0;
        coefficients[index * 3] = losses[i];
        coefficients[index * 3 + 1] =
            1 / (1 + Math.exp(-Math.max(-50, Math.min(50, logits[i]))));
        coefficients[index * 3 + 2] = scales[i];
    }
}
export function eligible(masks: Uint8Array, i: number): boolean {
    return (
        masks[i * 3] === 0 &&
        masks[i * 3 + 1] === 0 &&
        masks[i * 3 + 2] !== 2 &&
        masks[i * 3 + 2] !== 3
    );
}
export function deriveClient(
    coefficients: Float32Array,
    masks: Uint8Array,
    budget: number,
): Float32Array {
    if (!Number.isFinite(budget) || budget < 100 || budget > 145)
        throw new ClientRadioError("unsupported_budget");
    check(coefficients.length === 4800 && masks.length === 4800);
    const derived = new Float32Array(4800).fill(NaN);
    const validated = Math.abs(budget - EVALUATION_BUDGET_DB) <= 1e-6;
    for (let i = 0; i < CELLS; i++) {
        derived[i * 3 + 2] = 0;
        if (masks[i * 3] !== 0) continue;
        const [loss, path, scale] = coefficients.subarray(i * 3, i * 3 + 3);
        check(
            Number.isFinite(loss) &&
                Number.isFinite(path) &&
                path >= 0 &&
                path <= 1 &&
                Number.isFinite(scale) &&
                scale > 0,
        );
        const margin = budget - loss,
            ratio = margin / scale;
        const sigmoid =
            ratio >= 0
                ? 1 / (1 + Math.exp(-ratio))
                : Math.exp(ratio) / (1 + Math.exp(ratio));
        const score = path * sigmoid;
        derived[i * 3] = score;
        derived[i * 3 + 1] = margin;
        derived[i * 3 + 2] = !validated
            ? 3
            : eligible(masks, i) &&
                loss <= budget &&
                score >= COVERAGE_THRESHOLD
              ? 2
              : 1;
    }
    return derived;
}
export type ClientSummary = {
    profiles: number;
    masked: number;
    outOfDomain: number;
    criterionMet: number;
    inferenceMs: number;
    totalMs: number;
    cacheHit: boolean;
    budget: number;
    inputBytes: number;
};
export function summarizeClient(
    coefficients: Float32Array,
    masks: Uint8Array,
    derived: Float32Array,
    stats: Omit<
        ClientSummary,
        "profiles" | "masked" | "outOfDomain" | "criterionMet"
    >,
): ClientSummary {
    let profiles = 0,
        outOfDomain = 0,
        criterionMet = 0;
    for (let i = 0; i < CELLS; i++) {
        if (masks[i * 3] === 0 && Number.isFinite(coefficients[i * 3]))
            profiles++;
        if (masks[i * 3] === 0 && masks[i * 3 + 1] === 1) outOfDomain++;
        if (derived[i * 3 + 2] === 2) criterionMet++;
    }
    return {
        ...stats,
        profiles,
        masked: CELLS - profiles,
        outOfDomain,
        criterionMet,
    };
}
export type ClientResult = {
    manifest: PilotManifest;
    coefficients: Float32Array;
    masks: Uint8Array;
    derived: Float32Array;
    summary: ClientSummary;
};
