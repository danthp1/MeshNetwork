/** Project-private wire contract. Never place credentials, URLs or arrays in state. */
export const RADIO_SCHEMA = "meshnetwork_radio_cache_v1" as const;
export const CONTRACT_VERSION = "radio-cache-v1" as const;
export const LOCAL_IDENTITY_PROTOCOL = "canonical-f64-v1" as const;
export const DB_IDENTITY_PROTOCOL = "postgres-jsonb-v2" as const;
export const DEPLOYED_V_PARENT_KIND = "D" as const;
export const GRID_VERSION = "berlin-2km-50m-v1";
export const FEATURE_CONTRACT_VERSION = "neural-profile-v1";
export const RUNTIME_OUTPUT_VERSION = "coefficients-v1";
export const LEGEND_VERSION = "loss-65-160-5db-v1";
export const MASK_POLICY_VERSION = "strict-model-v1";
export const MODEL_GRAPH_SHA256 =
    "0358ecab9d37ab75fb66acec6efddcf016364950100971483c3a7f7923437189";
export const MODEL_METADATA_SHA256 =
    "c15a1b844ad33ef4fa72fe4a70f20a37e154469751e5be6dc6231fcf369e5b9b";
export const VIEW_KEY =
    "radio-cache-v1:neural-profile-v1:berlin-2km-50m-v1:rx1.5";
export const FREQUENCY_HZ = 869525000;
export const EVALUATION_BUDGET_DB = 130.52059991327963;
export const COVERAGE_THRESHOLD = 0.39;
export const MAX_METADATA_BYTES = 32768;
export const MAX_REQUEST_BYTES = 8192;
export const MAX_RUNTIME_INPUT_BYTES = 8192;
export const MAX_ASSET_BYTES = 20 * 1024 * 1024;
export const MAX_EXPANDED_BYTES = 32 * 1024 * 1024;
export const COEFFICIENT_BYTES = 19200;
export const MASK_BYTES = 4800;
export const COEFFICIENT_CHANNELS = [
    "estimated_path_loss_db",
    "path_found_score",
    "scale_db",
] as const;
export const MASK_CHANNELS = ["geometry", "domain", "reference"] as const;
export const DERIVED_CHANNELS = [
    "score",
    "margin_db",
    "model_criterion",
] as const;
export const OUTPUT_STATEMENT =
    "Experimental outdoor model estimate; not field validated; not packet probability; 50 m target-cell sampling.";
export const PROFILE_CHANNELS = [
    "terrain_clearance",
    "roof_clearance",
    "building_occupancy",
    "assumed_height",
    "fresnel_clearance",
    "relative_position",
] as const;
export const FEATURE_BOUNDS: Record<string, readonly [number, number]> = {
    log10_distance_m: [0.9684773683547974, 3.2521653175354004],
    frequency_ghz: [0.8695250153541565, 0.8695250153541565],
    tx_height_agl_m: [5, 150],
    rx_height_agl_m: [1.5, 8],
    building_count: [0, 51],
    diffraction_loss_db: [0, 57.610809326171875],
    minimum_clearance_m: [-210.2508544921875, 79.81999969482422],
    rooftop_edge_diffraction_db: [0, 50.51036071777344],
    free_space_path_loss_db: [50.59518814086914, 96.2689437866211],
    tx_roof_clearance_m: [0.15000152587890625, 150.0485382080078],
    roof_exit_fraction: [0, 1],
    building_fraction: [0, 0.9921875],
    blocked_fresnel_fraction: [0, 0.953125],
    max_roof_excess_m: [-11.348599433898926, 210.28529357910156],
    mean_roof_excess_m: [-87.96562957763672, 25.708703994750977],
    unknown_height_fraction: [0, 0.7734375],
};
export const FEATURE_NAMES = Object.keys(FEATURE_BOUNDS);

// Numeric constants rather than TS enums: independent mask channels, not flags.
export const GeometryMask = {
    VALID: 0,
    INDOOR: 1,
    NO_DATA: 2,
    OUTSIDE: 3,
    UNCERTAIN: 4,
    UNSUPPORTED: 5,
} as const;
export const DomainMask = { VALID: 0, OOD: 1 } as const;
export const ReferenceMask = {
    NOT_AVAILABLE: 0,
    STABLE: 1,
    UNRESOLVED: 2,
    REPEATED_NO_PATH: 3,
} as const;
export const ModelCriterion = {
    NOT_EVALUABLE: 0,
    NOT_MET: 1,
    MET: 2,
    UNVALIDATED_PREVIEW: 3,
} as const;
export type CacheKind = "G" | "P" | "L" | "D" | "V";
export type IdentityProtocol =
    typeof LOCAL_IDENTITY_PROTOCOL | typeof DB_IDENTITY_PROTOCOL;
export type AssetRole =
    | "manifest"
    | "geometry"
    | "profiles"
    | "features"
    | "base_outputs"
    | "derived"
    | "raw_grid"
    | "classes"
    | "contours"
    | "mask"
    | "smooth_raster"
    | "tile";
export type RadioGrid = {
    grid_version: string;
    epsg: 25833;
    origin_easting_m: number;
    origin_northing_m: number;
    rows: 40;
    columns: 40;
    cell_size_m: 50;
    row_order: "south_to_north";
    sampling: "cell_center";
    corner_order: "nw_ne_se_sw";
    corners_wgs84: [number, number][];
};
export type RadioTransmitter = {
    source_site_id: string;
    source_building_id: string | null;
    source_building_sha256: string | null;
    easting_m: number;
    northing_m: number;
    ground_elevation_m: number;
    height_agl_m: number;
    absolute_elevation_m: number;
    ground_source: string;
    height_source: string;
    vertical_datum: string;
    geometry_rule_version: string;
};
export type RadioReceiver = {
    height_agl_m: 1.5 | 4 | 8;
    ground_source: string;
    height_source: string;
    vertical_datum: string;
};
export type RadioAssetDescriptor = {
    role: AssetRole;
    bucket_id: "radio-artifacts";
    object_path: string;
    sha256: string;
    encoded_bytes: number;
    expanded_bytes: number;
    mime_type: string;
    dtype?: "float32-le" | "uint8";
    shape?: number[];
    order?: "C";
    encoding?: "binary" | "npy" | "npz" | "json" | "png" | "mvt";
    lod?: number;
    chunk_id?: string;
    id?: string;
};
export type RadioParentAsset = {
    kind: CacheKind;
    entry_id: string;
    cache_key: string;
    manifest_sha256: string;
};
export type RadioDerivation = {
    budget_db: number;
    threshold: 0.39;
    operating_point_budget_validated: boolean;
    mask_policy_version: string;
    hardware_snapshot_sha256: string;
    mask_sha256: string;
};
export type RadioDisplay = {
    legend_version: string;
    renderer_version: string;
    lod: number;
    loss_min_db: 65;
    loss_max_db: 160;
    contour_interval_db: 5;
    vector_crs: "EPSG:4326";
};
export type RadioCacheManifest = {
    schema: typeof RADIO_SCHEMA;
    contract_version: typeof CONTRACT_VERSION;
    kind: CacheKind;
    project_id: string;
    entry_id: string;
    cache_key: string;
    input_sha256: string;
    identity_protocol?: IdentityProtocol;
    runtime_inputs?: Record<string, unknown>;
    source_hashes: { buildings: string; terrain: string; dataset: string };
    model_graph_sha256: string | null;
    model_metadata_sha256: string | null;
    parents: RadioParentAsset[];
    grid: RadioGrid;
    transmitter: RadioTransmitter | null;
    receiver: RadioReceiver | null;
    frequency_hz: number;
    antenna_pattern: "isotropic";
    assets: RadioAssetDescriptor[];
    warnings: string[];
    release_status: "experimental";
    field_validated: false;
    output_statement: string;
    derivation?: RadioDerivation;
    display?: RadioDisplay;
};
export type RadioView = {
    status: "missing" | "building" | "ready" | "stale" | "failed";
    entry_id?: string;
    input_sha256?: string;
    manifest_asset?: RadioAssetDescriptor;
    warnings: string[];
};
export type CoverageRequest = {
    scenario_id: string;
    source_site_id: string;
    region_id: string;
    rx_height_agl_m: 1.5;
    grid_version: string;
    budget_preview_db?: number;
};
export type CoverageResponse = {
    request_id: string;
    job_id: string;
    status: "queued" | "running" | "complete" | "failed" | "cancelled";
    cache_hit: boolean;
    view_key: string;
    result_entry_id?: string;
    progress?: number;
    error_code?: string;
};

const HASH = /^[0-9a-f]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SAFE = /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/;
const MIMES = [
    "application/json",
    "application/geo+json",
    "application/octet-stream",
    "application/x-npy",
    "application/x-npz",
    "image/png",
    "application/vnd.mapbox-vector-tile",
];
const ROLES = [
    "manifest",
    "geometry",
    "profiles",
    "features",
    "base_outputs",
    "derived",
    "raw_grid",
    "classes",
    "contours",
    "mask",
    "smooth_raster",
    "tile",
];
type ObjectValue = Record<string, unknown>;
function requireValue(condition: unknown, message: string): asserts condition {
    if (!condition) throw new Error(message);
}
function object(value: unknown, required: string, optional = ""): ObjectValue {
    requireValue(
        value !== null && typeof value === "object" && !Array.isArray(value),
        "Expected JSON object",
    );
    requireValue(
        Object.getPrototypeOf(value) === Object.prototype ||
            Object.getPrototypeOf(value) === null,
        "Expected plain JSON object",
    );
    const result = value as ObjectValue;
    const keys = Object.keys(result);
    requireValue(
        required
            .split(" ")
            .filter(Boolean)
            .every((key) => Object.hasOwn(result, key)),
        "Missing contract fields",
    );
    const allowed = new Set((required + " " + optional).split(" "));
    requireValue(
        keys.every((key) => allowed.has(key)),
        "Unknown contract fields",
    );
    return result;
}
function number(
    value: unknown,
    low: number,
    high: number,
    integer = false,
): number {
    requireValue(
        typeof value === "number" &&
            Number.isFinite(value) &&
            value >= low &&
            value <= high,
        "Number outside finite limits",
    );
    requireValue(!integer || Number.isInteger(value), "Expected integer");
    return value;
}
function text(value: unknown, pattern = SAFE): string {
    requireValue(
        typeof value === "string" &&
            pattern.test(value) &&
            !value.endsWith("\n"),
        "Invalid text",
    );
    return value;
}
function list(value: unknown, min: number, max: number): unknown[] {
    requireValue(
        Array.isArray(value) && value.length >= min && value.length <= max,
        "JSON list limit",
    );
    return value;
}
function finiteJson(value: unknown, depth = 0): void {
    requireValue(depth <= 12, "JSON nesting limit");
    if (value === null || typeof value === "boolean") return;
    if (typeof value === "number")
        number(value, -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
    else if (typeof value === "string")
        requireValue(
            value.length <= 1024 && /^[\x20-\x7e]*$/.test(value),
            "JSON string limit/printable ASCII",
        );
    else if (Array.isArray(value)) {
        list(value, 0, 256);
        value.forEach((child) => finiteJson(child, depth + 1));
    } else {
        requireValue(
            value !== null && typeof value === "object",
            "Not bounded JSON",
        );
        requireValue(
            Object.getPrototypeOf(value) === Object.prototype ||
                Object.getPrototypeOf(value) === null,
            "Expected plain JSON object",
        );
        const entries = Object.entries(value);
        requireValue(entries.length <= 64, "JSON object limit");
        entries.forEach(([key, child]) => {
            text(key);
            finiteJson(child, depth + 1);
        });
    }
}
function boundedJson(value: unknown, limit = MAX_METADATA_BYTES): void {
    finiteJson(value);
    requireValue(
        new TextEncoder().encode(JSON.stringify(value)).byteLength <= limit,
        "JSON byte limit",
    );
}

/** Sorted ASCII key preimage with tagged exact IEEE754 binary64 numbers (not wire JSON). */
export function canonicalJson(value: unknown): string {
    boundedJson(value);
    function encode(item: unknown): string {
        if (typeof item === "number") {
            const buffer = new ArrayBuffer(8);
            new DataView(buffer).setFloat64(0, item === 0 ? 0 : item, false);
            return JSON.stringify({
                $f64: Array.from(new Uint8Array(buffer), (byte) =>
                    byte.toString(16).padStart(2, "0"),
                ).join(""),
            });
        }
        if (Array.isArray(item)) return "[" + item.map(encode).join(",") + "]";
        if (item !== null && typeof item === "object")
            return (
                "{" +
                Object.entries(item)
                    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
                    .map(
                        ([key, child]) =>
                            JSON.stringify(key) + ":" + encode(child),
                    )
                    .join(",") +
                "}"
            );
        return JSON.stringify(item);
    }
    return encode(value);
}
export async function canonicalHash(value: unknown): Promise<string> {
    const digest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(canonicalJson(value)),
    );
    return Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, "0"),
    ).join("");
}

export function validateGrid(value: unknown): RadioGrid {
    const grid = object(
        value,
        "grid_version epsg origin_easting_m origin_northing_m rows columns cell_size_m row_order sampling corner_order corners_wgs84",
    );
    requireValue(
        grid.grid_version === GRID_VERSION && grid.epsg === 25833,
        "Unsupported grid/CRS",
    );
    number(grid.origin_easting_m, 300000, 450000);
    number(grid.origin_northing_m, 5750000, 5900000);
    requireValue(
        grid.rows === 40 && grid.columns === 40 && grid.cell_size_m === 50,
        "Pilot must be 40x40 at 50 m",
    );
    requireValue(
        grid.row_order === "south_to_north" &&
            grid.sampling === "cell_center" &&
            grid.corner_order === "nw_ne_se_sw",
        "Invalid grid order/sampling",
    );
    const corners = list(grid.corners_wgs84, 4, 4).map((corner) => {
        const pair = list(corner, 2, 2);
        return [number(pair[0], 12, 15), number(pair[1], 51, 54)];
    });
    const [nw, ne, se, sw] = corners;
    requireValue(
        nw[0] < ne[0] && sw[0] < se[0] && nw[1] > sw[1] && ne[1] > se[1],
        "Invalid WGS84 corner order",
    );
    return grid as RadioGrid;
}
export function validateTransmitter(
    value: unknown,
    grid?: RadioGrid,
): RadioTransmitter {
    const tx = object(
        value,
        "source_site_id source_building_id source_building_sha256 easting_m northing_m ground_elevation_m height_agl_m absolute_elevation_m ground_source height_source vertical_datum geometry_rule_version",
    );
    text(tx.source_site_id, UUID);
    if (tx.source_building_id !== null) {
        text(tx.source_building_id);
        text(tx.source_building_sha256, HASH);
    } else
        requireValue(
            tx.source_building_sha256 === null,
            "Building ID/hash mismatch",
        );
    const x = number(tx.easting_m, 300000, 450000),
        y = number(tx.northing_m, 5750000, 5900000);
    const ground = number(tx.ground_elevation_m, -100, 1000),
        agl = number(tx.height_agl_m, 5, 150);
    const absolute = number(tx.absolute_elevation_m, -95, 1150);
    requireValue(
        Math.abs(ground + agl - absolute) <= 1e-6,
        "Absolute TX elevation must equal ground + AGL",
    );
    for (const key of [
        "ground_source",
        "height_source",
        "vertical_datum",
        "geometry_rule_version",
    ]) {
        text(tx[key]);
        requireValue(
            tx[key] !== "unknown" && tx[key] !== "assumed_zero",
            "Unknown height source",
        );
    }
    if (grid)
        requireValue(
            x >= grid.origin_easting_m &&
                x <= grid.origin_easting_m + 2000 &&
                y >= grid.origin_northing_m &&
                y <= grid.origin_northing_m + 2000,
            "TX outside pilot bounds",
        );
    return tx as RadioTransmitter;
}
export function validateReceiver(
    value: unknown,
    initialUi = false,
): RadioReceiver {
    const rx = object(
        value,
        "height_agl_m ground_source height_source vertical_datum",
    );
    requireValue(
        [1.5, 4, 8].includes(number(rx.height_agl_m, 1.5, 8)),
        "Unsupported RX height",
    );
    requireValue(
        !initialUi || rx.height_agl_m === 1.5,
        "Initial UI supports RX 1.5 m only",
    );
    for (const key of ["ground_source", "height_source", "vertical_datum"]) {
        text(rx[key]);
        requireValue(
            rx[key] !== "unknown" && rx[key] !== "assumed_zero",
            "Unknown height source",
        );
    }
    return rx as RadioReceiver;
}
function sourceHashes(value: unknown): void {
    Object.values(object(value, "buildings terrain dataset")).forEach(
        (digest) => text(digest, HASH),
    );
}
export function validateAssetDescriptor(
    value: unknown,
    scope: { project_id?: string; entry_id?: string } = {},
): RadioAssetDescriptor {
    const asset = object(
        value,
        "role bucket_id object_path sha256 encoded_bytes expanded_bytes mime_type",
        "dtype shape order encoding lod chunk_id id",
    );
    requireValue(
        ROLES.includes(text(asset.role)) &&
            asset.bucket_id === "radio-artifacts",
        "Unknown role/private bucket required",
    );
    text(asset.sha256, HASH);
    number(asset.encoded_bytes, 1, MAX_ASSET_BYTES, true);
    number(asset.expanded_bytes, 1, MAX_EXPANDED_BYTES, true);
    requireValue(
        MIMES.includes(text(asset.mime_type, /^[a-zA-Z0-9/+.-]{1,128}$/)),
        "Unsupported MIME",
    );
    requireValue(
        typeof asset.object_path === "string" &&
            asset.object_path.length <= 512,
        "Invalid asset path",
    );
    const parts = asset.object_path.split("/");
    requireValue(
        parts.length >= 3 && parts.length <= 8,
        "Invalid private path",
    );
    text(parts[0], UUID);
    text(parts[1], UUID);
    parts.slice(2).forEach((part) => {
        text(part, /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/);
        requireValue(!part.includes(".."), "Unsafe asset path");
    });
    if (scope.project_id)
        requireValue(parts[0] === scope.project_id, "Cross-project asset");
    if (scope.entry_id)
        requireValue(parts[1] === scope.entry_id, "Cross-entry asset");
    if ("dtype" in asset)
        requireValue(
            ["float32-le", "uint8"].includes(text(asset.dtype)) &&
                "shape" in asset &&
                asset.order === "C",
            "Invalid dtype/layout",
        );
    if ("shape" in asset) {
        const dimensions = list(asset.shape, 1, 4).map((dimension) =>
            number(dimension, 1, 1600, true),
        );
        requireValue(
            "dtype" in asset && asset.order === "C",
            "Array dtype required",
        );
        requireValue(
            dimensions.reduce((a, b) => a * b, 1) *
                (asset.dtype === "float32-le" ? 4 : 1) <=
                number(asset.expanded_bytes, 1, MAX_EXPANDED_BYTES),
            "Expanded array size mismatch",
        );
    }
    if ("order" in asset)
        requireValue(asset.order === "C", "Invalid array order");
    if ("encoding" in asset)
        requireValue(
            ["binary", "npy", "npz", "json", "png", "mvt"].includes(
                text(asset.encoding),
            ),
            "Invalid encoding",
        );
    if ("lod" in asset) number(asset.lod, 0, 4, true);
    if ("chunk_id" in asset) text(asset.chunk_id);
    if ("id" in asset) text(asset.id, UUID);
    if (["base_outputs", "derived", "mask"].includes(asset.role as string)) {
        const dtype = asset.role === "mask" ? "uint8" : "float32-le",
            size = asset.role === "mask" ? MASK_BYTES : COEFFICIENT_BYTES;
        requireValue(
            asset.dtype === dtype &&
                JSON.stringify(asset.shape) === "[40,40,3]" &&
                asset.encoding === "binary" &&
                asset.order === "C" &&
                asset.encoded_bytes === size &&
                asset.expanded_bytes === size &&
                asset.mime_type === "application/octet-stream",
            "Incorrect coefficient/mask binary layout",
        );
    }
    if (asset.role === "manifest")
        requireValue(
            asset.mime_type === "application/json" &&
                number(asset.encoded_bytes, 1, MAX_METADATA_BYTES) &&
                number(asset.expanded_bytes, 1, MAX_METADATA_BYTES),
            "Invalid manifest asset",
        );
    boundedJson(asset);
    return asset as RadioAssetDescriptor;
}
function warnings(value: unknown): void {
    list(value, 0, 16).forEach((warning) => text(warning));
}
export function isValidatedBudget(value: number): boolean {
    return Math.abs(number(value, 100, 145) - EVALUATION_BUDGET_DB) <= 1e-6;
}
export function validateDerivation(value: unknown): RadioDerivation {
    const d = object(
        value,
        "budget_db threshold operating_point_budget_validated mask_policy_version hardware_snapshot_sha256 mask_sha256",
    );
    requireValue(
        d.threshold === COVERAGE_THRESHOLD &&
            typeof d.operating_point_budget_validated === "boolean" &&
            d.operating_point_budget_validated ===
                isValidatedBudget(number(d.budget_db, 100, 145)),
        "Invalid threshold/budget validation",
    );
    requireValue(
        d.mask_policy_version === MASK_POLICY_VERSION,
        "Unsupported mask policy",
    );
    text(d.hardware_snapshot_sha256, HASH);
    text(d.mask_sha256, HASH);
    return d as RadioDerivation;
}
export function validateManifest(value: unknown): RadioCacheManifest {
    boundedJson(value);
    const m = object(
        value,
        "schema contract_version kind project_id entry_id cache_key input_sha256 source_hashes model_graph_sha256 model_metadata_sha256 parents grid transmitter receiver frequency_hz antenna_pattern assets warnings release_status field_validated output_statement",
        "derivation display identity_protocol runtime_inputs",
    );
    requireValue(
        m.schema === RADIO_SCHEMA && m.contract_version === CONTRACT_VERSION,
        "Unsupported schema",
    );
    requireValue(
        ["G", "P", "L", "D", "V"].includes(text(m.kind)),
        "Unknown cache kind",
    );
    const kind = m.kind as CacheKind;
    const protocol = Object.hasOwn(m, "identity_protocol")
        ? m.identity_protocol
        : LOCAL_IDENTITY_PROTOCOL;
    requireValue(
        protocol === LOCAL_IDENTITY_PROTOCOL ||
            protocol === DB_IDENTITY_PROTOCOL,
        "Unsupported identity protocol",
    );
    text(m.project_id, UUID);
    text(m.entry_id, UUID);
    text(m.cache_key, HASH);
    text(m.input_sha256, HASH);
    if ("runtime_inputs" in m)
        validateRuntimeInputs(kind, m.runtime_inputs, m.project_id as string);
    sourceHashes(m.source_hashes);
    requireValue(
        m.model_graph_sha256 ===
            (["L", "D", "V"].includes(kind) ? MODEL_GRAPH_SHA256 : null),
        "Model graph mismatch",
    );
    requireValue(
        m.model_metadata_sha256 ===
            (["D", "V"].includes(kind) ? MODEL_METADATA_SHA256 : null),
        "Model metadata mismatch",
    );
    const grid = validateGrid(m.grid);
    if (kind === "G")
        requireValue(
            m.transmitter === null && m.receiver === null,
            "G must be independent of TX/RX",
        );
    else {
        validateTransmitter(m.transmitter, grid);
        validateReceiver(m.receiver);
    }
    requireValue(
        m.frequency_hz === FREQUENCY_HZ && m.antenna_pattern === "isotropic",
        "Unsupported radio input",
    );
    const parents = list(m.parents, kind === "G" ? 0 : 1, kind === "G" ? 0 : 1);
    const allowed: Partial<Record<CacheKind, string[]>> = {
        P: ["G"],
        L: ["P"],
        D: ["L"],
        V: ["L", "D"],
    };
    parents.forEach((value) => {
        const p = object(value, "kind entry_id cache_key manifest_sha256");
        requireValue(
            allowed[kind]?.includes(text(p.kind)),
            "Wrong parent stage",
        );
        text(p.entry_id, UUID);
        requireValue(p.entry_id !== m.entry_id, "Self parent");
        text(p.cache_key, HASH);
        text(p.manifest_sha256, HASH);
    });
    if (kind === "V" && protocol === DB_IDENTITY_PROTOCOL)
        requireValue(
            (parents[0] as RadioParentAsset).kind === DEPLOYED_V_PARENT_KIND,
            "Deployed DB V requires D parent",
        );
    if (kind === "V" && "runtime_inputs" in m)
        requireValue(
            (m.runtime_inputs as ObjectValue).numeric_kind ===
                (parents[0] as RadioParentAsset).kind,
            "Runtime V parent kind mismatch",
        );
    const paths = new Set<string>(),
        identities = new Set<string>(),
        roles = new Set<string>();
    list(m.assets, 1, 32).forEach((value) => {
        const a = validateAssetDescriptor(value, {
            project_id: m.project_id as string,
            entry_id: m.entry_id as string,
        });
        requireValue(a.role !== "manifest", "No circular manifest self-asset");
        const identity = JSON.stringify([a.role, a.chunk_id ?? "", a.lod ?? 0]);
        requireValue(
            !paths.has(a.object_path) && !identities.has(identity),
            "Duplicate asset",
        );
        paths.add(a.object_path);
        identities.add(identity);
        roles.add(a.role);
    });
    const required: Record<CacheKind, string[]> = {
        G: ["geometry"],
        P: ["profiles", "features", "mask"],
        L: ["base_outputs", "mask"],
        D: ["derived", "mask"],
        V: ["raw_grid", "classes", "contours", "mask"],
    };
    requireValue(
        required[kind].every((role) => roles.has(role)),
        "Missing stage assets",
    );
    requireValue(
        [...roles].every(
            (role) =>
                required[kind].includes(role) ||
                (kind === "V" && ["smooth_raster", "tile"].includes(role)),
        ),
        "Unexpected stage asset role",
    );
    if (
        kind === "D" ||
        (kind === "V" && (parents[0] as RadioParentAsset).kind === "D")
    )
        validateDerivation(m.derivation);
    else requireValue(!("derivation" in m), "Unexpected derivation");
    if (kind === "V") {
        const d = object(
            m.display,
            "legend_version renderer_version lod loss_min_db loss_max_db contour_interval_db vector_crs",
        );
        requireValue(
            d.legend_version === LEGEND_VERSION &&
                d.loss_min_db === 65 &&
                d.loss_max_db === 160 &&
                d.contour_interval_db === 5 &&
                d.vector_crs === "EPSG:4326",
            "Invalid display legend/CRS",
        );
        text(d.renderer_version);
        number(d.lod, 0, 4, true);
    } else requireValue(!("display" in m), "Unexpected display");
    warnings(m.warnings);
    requireValue(
        m.release_status === "experimental" &&
            m.field_validated === false &&
            m.output_statement === OUTPUT_STATEMENT,
        "Experimental output statement required",
    );
    return m as RadioCacheManifest;
}
export function validateRadioView(value: unknown): RadioView {
    boundedJson(value);
    const v = object(
        value,
        "status warnings",
        "entry_id manifest_asset input_sha256",
    );
    requireValue(
        ["missing", "building", "ready", "stale", "failed"].includes(
            text(v.status),
        ),
        "Invalid view status",
    );
    warnings(v.warnings);
    if ("entry_id" in v) text(v.entry_id, UUID);
    if ("input_sha256" in v) text(v.input_sha256, HASH);
    if ("manifest_asset" in v) {
        requireValue("entry_id" in v, "Manifest needs entry ID");
        requireValue(
            validateAssetDescriptor(v.manifest_asset, {
                entry_id: v.entry_id as string,
            }).role === "manifest",
            "View must reference manifest",
        );
    }
    if (v.status === "ready")
        requireValue("manifest_asset" in v, "Ready view requires manifest");
    if (["missing", "building", "failed"].includes(v.status as string))
        requireValue(
            !("manifest_asset" in v),
            "Unpublished manifest must not be visible",
        );
    return v as RadioView;
}
export function validateCoverageRequest(value: unknown): CoverageRequest {
    boundedJson(value, MAX_REQUEST_BYTES);
    const r = object(
        value,
        "scenario_id source_site_id region_id rx_height_agl_m grid_version",
        "budget_preview_db",
    );
    [r.scenario_id, r.source_site_id, r.region_id].forEach((id) =>
        text(id, UUID),
    );
    requireValue(
        r.rx_height_agl_m === 1.5 && r.grid_version === GRID_VERSION,
        "Unsupported pilot request",
    );
    if ("budget_preview_db" in r) number(r.budget_preview_db, 100, 145);
    return r as CoverageRequest;
}
export function validateCoverageResponse(value: unknown): CoverageResponse {
    boundedJson(value);
    const r = object(
        value,
        "request_id job_id status cache_hit view_key",
        "result_entry_id progress error_code",
    );
    text(r.request_id, UUID);
    text(r.job_id, UUID);
    requireValue(
        ["queued", "running", "complete", "failed", "cancelled"].includes(
            text(r.status),
        ) &&
            typeof r.cache_hit === "boolean" &&
            r.view_key === VIEW_KEY,
        "Invalid API response",
    );
    if ("result_entry_id" in r) text(r.result_entry_id, UUID);
    if (r.status === "complete")
        requireValue("result_entry_id" in r, "Complete requires result");
    if (r.cache_hit)
        requireValue(r.status === "complete", "Cache hit must be complete");
    if ("progress" in r) number(r.progress, 0, 1);
    if ("error_code" in r) text(r.error_code);
    return r as CoverageResponse;
}

/** Synchronous exact input validation shared by local hashing and manifest hydration. */
function validateCacheKeyInputs(kind: CacheKind, inputs: unknown): ObjectValue {
    const fields = {
        G: "project_id grid source_hashes geometry_version halo_m vertical_datum height_assumption_m material_version terrain_sampling_version roof_raster_size",
        P: "project_id g_key transmitter receiver grid frequency_hz antenna_pattern feature_contract_version mask_sha256",
        L: "project_id p_key profiles_sha256 features_sha256 model_graph_sha256 feature_contract_version runtime_output_version",
        D: "project_id l_key model_metadata_sha256 hardware_snapshot budget_db threshold mask_policy_version mask_sha256",
        V: "project_id numeric_key numeric_kind legend_version renderer_version lod mask_sha256",
    };
    requireValue(Object.hasOwn(fields, kind), "Invalid cache stage");
    const d = object(inputs, fields[kind]);
    text(d.project_id, UUID);
    Object.entries(d).forEach(([key, value]) => {
        if (
            key.endsWith("_sha256") ||
            ["g_key", "p_key", "l_key", "numeric_key"].includes(key)
        )
            text(value, HASH);
    });
    if (kind === "G") {
        validateGrid(d.grid);
        sourceHashes(d.source_hashes);
        number(d.halo_m, 0, 1000);
        number(d.height_assumption_m, 1, 100);
        requireValue(
            d.roof_raster_size === 400,
            "Frozen roof raster is 400x400",
        );
        [
            "geometry_version",
            "vertical_datum",
            "material_version",
            "terrain_sampling_version",
        ].forEach((key) => text(d[key]));
    }
    if (kind === "P") {
        validateTransmitter(d.transmitter, validateGrid(d.grid));
        validateReceiver(d.receiver);
        requireValue(
            d.frequency_hz === FREQUENCY_HZ &&
                d.antenna_pattern === "isotropic",
            "Unsupported radio input",
        );
    }
    if (kind === "P" || kind === "L")
        requireValue(
            d.feature_contract_version === FEATURE_CONTRACT_VERSION,
            "Unsupported feature contract",
        );
    if (kind === "L")
        requireValue(
            d.model_graph_sha256 === MODEL_GRAPH_SHA256 &&
                d.runtime_output_version === RUNTIME_OUTPUT_VERSION,
            "Unsupported model/output",
        );
    if (kind === "D") {
        requireValue(
            d.model_metadata_sha256 === MODEL_METADATA_SHA256,
            "Unsupported model metadata",
        );
        number(d.budget_db, 100, 145);
        requireValue(
            d.threshold === COVERAGE_THRESHOLD &&
                d.mask_policy_version === MASK_POLICY_VERSION,
            "Unsupported threshold/mask policy",
        );
        const h = object(
            d.hardware_snapshot,
            "profile_id tx_power_dbm tx_gain_dbi rx_gain_dbi tx_cable_loss_db rx_cable_loss_db receiver_sensitivity_dbm minimum_margin_db",
        );
        text(h.profile_id, UUID);
        ["tx_power_dbm", "tx_gain_dbi", "rx_gain_dbi"].forEach((key) =>
            number(h[key], -100, 100),
        );
        ["tx_cable_loss_db", "rx_cable_loss_db", "minimum_margin_db"].forEach(
            (key) => number(h[key], 0, 100),
        );
        number(h.receiver_sensitivity_dbm, -200, 0);
    }
    if (kind === "V") {
        requireValue(
            ["L", "D"].includes(text(d.numeric_kind)) &&
                d.legend_version === LEGEND_VERSION,
            "Invalid display input",
        );
        text(d.renderer_version);
        number(d.lod, 0, 4, true);
    }
    return d;
}

/** Bounded completed producer inputs; never used for browser auth, status or normalization. */
export function validateRuntimeInputs(
    kind: CacheKind,
    inputs: unknown,
    projectId: string,
): Record<string, unknown> {
    boundedJson(inputs, MAX_RUNTIME_INPUT_BYTES);
    const data = validateCacheKeyInputs(kind, inputs);
    text(projectId, UUID);
    requireValue(data.project_id === projectId, "Cross-project runtime inputs");
    return data;
}

/** Local physical-content/dedup key, NOT PostgreSQL DB identity. DB keys are opaque returned values. */
export async function cacheKey(
    kind: CacheKind,
    inputs: unknown,
): Promise<string> {
    const d = validateCacheKeyInputs(kind, inputs);
    const hashInputs =
        kind === "P"
            ? {
                  ...d,
                  transmitter: Object.fromEntries(
                      Object.entries(d.transmitter as ObjectValue).filter(
                          ([key]) => key !== "source_site_id",
                      ),
                  ),
              }
            : d;
    return canonicalHash({
        schema: RADIO_SCHEMA,
        contract_version: CONTRACT_VERSION,
        kind,
        inputs: hashInputs,
    });
}
export async function cellId(
    grid: RadioGrid,
    row: number,
    column: number,
    rxHeightAglM = 1.5,
): Promise<string> {
    validateGrid(grid);
    number(row, 0, 39, true);
    number(column, 0, 39, true);
    requireValue([1.5, 4, 8].includes(rxHeightAglM), "Unsupported RX height");
    return canonicalHash({ grid, row, column, rx_height_agl_m: rxHeightAglM });
}
/** Buffers remain outside Zustand. Decode little-endian explicitly on every host. */
export function validateCoefficientBuffers(
    coefficients: ArrayBuffer,
    masks: ArrayBuffer,
): void {
    requireValue(
        coefficients.byteLength === COEFFICIENT_BYTES &&
            masks.byteLength === MASK_BYTES,
        "Invalid coefficient/mask byte size",
    );
    const data = new DataView(coefficients),
        states = new Uint8Array(masks);
    for (let cell = 0; cell < 1600; cell++) {
        const offset = cell * 3;
        requireValue(
            states[offset] <= 5 &&
                states[offset + 1] <= 1 &&
                states[offset + 2] <= 3,
            "Invalid mask code",
        );
        const values = [0, 1, 2].map((channel) =>
            data.getFloat32((offset + channel) * 4, true),
        );
        requireValue(
            values.every((value) =>
                !Number.isFinite(value) ? Number.isNaN(value) : true,
            ),
            "Infinite coefficient",
        );
        if (states[offset] === GeometryMask.VALID)
            requireValue(
                values.every(Number.isFinite),
                "NaN on valid geometry",
            );
        if (values.every(Number.isFinite))
            requireValue(
                values[1] >= 0 && values[1] <= 1 && values[2] > 0,
                "Invalid score/scale",
            );
    }
}
export function featureDomainReasons(features: number[]): string[] {
    requireValue(
        features.length === FEATURE_NAMES.length,
        "Expected 16 features",
    );
    return FEATURE_NAMES.filter((name, index) => {
        const value = number(features[index], -1e9, 1e9),
            [low, high] = FEATURE_BOUNDS[name];
        return value < low || value > high;
    });
}
