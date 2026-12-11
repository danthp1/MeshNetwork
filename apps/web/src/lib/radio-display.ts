export type Geometry =
    | { type: "Polygon"; coordinates: number[][][] }
    | { type: "MultiPolygon"; coordinates: number[][][][] }
    | { type: "LineString"; coordinates: number[][] }
    | { type: "MultiLineString"; coordinates: number[][][] };
export type Feature<G, P> = { type: "Feature"; geometry: G; properties: P };
export type FeatureCollection<G, P> = {
    type: "FeatureCollection";
    features: Feature<G, P>[];
};
import {
    COVERAGE_THRESHOLD,
    GeometryMask,
    ModelCriterion,
    ReferenceMask,
    isValidatedBudget,
    type RadioCacheManifest,
} from "./radio-contract";

export const LOSS_LEGEND = { min: 65, max: 160, interval: 5 } as const;
/** Shared by display validation and artifact/client consumers; no dependency cycle. */
export class RadioError extends Error {
    readonly code:
        | "auth_required"
        | "artifact_invalid"
        | "network_unavailable"
        | "unsupported_input"
        | "quota_exceeded"
        | "request_failed"
        | "timeout"
        | "compute_unavailable";
    constructor(code: RadioError["code"]) {
        super(code);
        this.code = code;
    }
}
export type RadioMode = "raw" | "smooth" | "criterion" | "contours";
export type RawCell = {
    cell_id: string;
    row: number;
    column: number;
    estimated_path_loss_db: number | null;
    path_found_score: number | null;
    scale_db: number | null;
    score: number | null;
    margin_db: number | null;
    model_criterion: number;
    geometry: number;
    domain: number;
    reference: number;
    sampling: "cell_center";
    loss_below_legend?: boolean;
    loss_above_legend?: boolean;
    grid_crs?: "EPSG:25833";
    grid_bounds_m?: number[];
};
export type RawGrid = FeatureCollection<Geometry, RawCell>;
export type RadioVectors = FeatureCollection<Geometry, Record<string, unknown>>;
function assert(value: unknown): asserts value {
    if (!value) throw new RadioError("artifact_invalid");
}
function record(value: unknown): Record<string, unknown> {
    assert(value && typeof value === "object" && !Array.isArray(value));
    return value as Record<string, unknown>;
}
function integer(value: unknown, max: number): asserts value is number {
    assert(
        typeof value === "number" &&
            Number.isInteger(value) &&
            value >= 0 &&
            value <= max,
    );
}
function nullable(
    value: unknown,
    min = -10000,
    max = 10000,
): asserts value is number | null {
    assert(
        value === null ||
            (typeof value === "number" &&
                Number.isFinite(value) &&
                value >= min &&
                value <= max),
    );
}
/** Byte-capped JSON only. Coordinates are WGS84, not sketch anchors. */
export function validateVectors(
    value: unknown,
    role: "raw_grid" | "classes" | "contours" | "mask",
): RadioVectors {
    const collection = record(value);
    assert(
        collection.type === "FeatureCollection" &&
            Array.isArray(collection.features),
    );
    assert(collection.features.length <= (role === "contours" ? 12000 : 1600));
    let vertices = 0;
    function position(value: unknown): asserts value is [number, number] {
        assert(
            Array.isArray(value) &&
                value.length === 2 &&
                typeof value[0] === "number" &&
                typeof value[1] === "number" &&
                Number.isFinite(value[0]) &&
                Number.isFinite(value[1]),
        );
        assert(
            value[0] >= 12 &&
                value[0] <= 15 &&
                value[1] >= 51 &&
                value[1] <= 54,
        );
        assert(++vertices <= 100000);
    }
    function line(value: unknown, ring = false): void {
        assert(
            Array.isArray(value) &&
                value.length >= (ring ? 4 : 2) &&
                value.length <= 100000,
        );
        value.forEach(position);
        if (ring) {
            const first = value[0],
                last = value[value.length - 1];
            assert(first[0] === last[0] && first[1] === last[1]);
            assert(
                new Set(value.slice(0, -1).map((p) => `${p[0]},${p[1]}`))
                    .size >= 3,
            );
        }
    }
    function polygon(value: unknown): void {
        assert(
            Array.isArray(value) && value.length >= 1 && value.length <= 100000,
        );
        value.forEach((ring) => line(ring, true));
    }
    function multi(value: unknown, validate: (member: unknown) => void): void {
        assert(
            Array.isArray(value) && value.length >= 1 && value.length <= 100000,
        );
        value.forEach((member) => validate(member));
    }
    for (const item of collection.features) {
        const feature = record(item),
            geometry = record(feature.geometry),
            props = record(feature.properties);
        const allowedTypes =
            role === "raw_grid"
                ? ["Polygon"]
                : role === "contours"
                  ? ["LineString", "MultiLineString"]
                  : ["Polygon", "MultiPolygon"];
        assert(
            feature.type === "Feature" &&
                typeof geometry.type === "string" &&
                allowedTypes.includes(geometry.type),
        );
        assert(Object.keys(props).length <= 24);
        if (geometry.type === "Polygon") polygon(geometry.coordinates);
        else if (geometry.type === "MultiPolygon")
            multi(geometry.coordinates, polygon);
        else if (geometry.type === "LineString") line(geometry.coordinates);
        else multi(geometry.coordinates, line);
        if (role === "raw_grid") assert(geometry.type === "Polygon");
        if (role === "classes") {
            assert(
                [1, 2, 3].includes(props.model_criterion as number) &&
                    props.reference_confirmed === false,
            );
            assert(["Polygon", "MultiPolygon"].includes(String(geometry.type)));
        }
        if (role === "contours") {
            assert(
                typeof props.loss_db === "number" &&
                    props.loss_db >= 65 &&
                    props.loss_db <= 160 &&
                    props.loss_db % 5 === 0,
            );
            assert(props.model_only === true && props.visual_only === true);
            assert(
                ["LineString", "MultiLineString"].includes(
                    String(geometry.type),
                ),
            );
        }
    }
    return value as RadioVectors;
}
export function validateRawGrid(
    value: unknown,
    manifest: RadioCacheManifest,
): RawGrid {
    const grid = validateVectors(value, "raw_grid") as unknown as RawGrid;
    const ids = new Set<string>(),
        indices = new Set<number>();
    const allowed = new Set([
        "cell_id",
        "row",
        "column",
        "estimated_path_loss_db",
        "path_found_score",
        "scale_db",
        "score",
        "margin_db",
        "model_criterion",
        "geometry",
        "domain",
        "reference",
        "sampling",
        "loss_below_legend",
        "loss_above_legend",
        "grid_crs",
        "grid_bounds_m",
    ]);
    for (const { properties: p } of grid.features) {
        assert(Object.keys(p).every((key) => allowed.has(key)));
        assert(
            typeof p.cell_id === "string" &&
                /^[0-9a-f]{64}$/.test(p.cell_id) &&
                !ids.has(p.cell_id),
        );
        integer(p.row, 39);
        integer(p.column, 39);
        const index = p.row * 40 + p.column;
        assert(!indices.has(index));
        ids.add(p.cell_id);
        indices.add(index);
        integer(p.geometry, 5);
        integer(p.domain, 1);
        integer(p.reference, 3);
        integer(p.model_criterion, 3);
        nullable(p.estimated_path_loss_db);
        nullable(p.path_found_score, 0, 1);
        nullable(p.scale_db, Number.MIN_VALUE);
        nullable(p.score, 0, 1);
        nullable(p.margin_db);
        assert(p.sampling === "cell_center");
        if (p.geometry === GeometryMask.VALID)
            assert(
                p.estimated_path_loss_db !== null &&
                    p.path_found_score !== null &&
                    p.scale_db !== null,
            );
        if (p.model_criterion === ModelCriterion.MET) {
            const d = manifest.derivation;
            assert(
                d &&
                    isValidatedBudget(d.budget_db) &&
                    d.operating_point_budget_validated &&
                    displayEligible(p),
            );
            assert(
                p.estimated_path_loss_db !== null &&
                    p.estimated_path_loss_db <= d.budget_db &&
                    p.score !== null &&
                    p.score >= COVERAGE_THRESHOLD,
            );
        }
        if (p.grid_bounds_m !== undefined) {
            const { origin_easting_m: x, origin_northing_m: y } = manifest.grid;
            const expected = [
                x + p.column * 50,
                y + p.row * 50,
                x + (p.column + 1) * 50,
                y + (p.row + 1) * 50,
            ];
            assert(
                p.grid_crs === "EPSG:25833" &&
                    Array.isArray(p.grid_bounds_m) &&
                    p.grid_bounds_m.length === 4 &&
                    p.grid_bounds_m.every((n, i) => n === expected[i]),
            );
        }
    }
    return grid;
}
export function displayEligible(p: RawCell): boolean {
    return (
        p.geometry === 0 &&
        p.domain === 0 &&
        p.reference !== ReferenceMask.UNRESOLVED &&
        p.reference !== ReferenceMask.REPEATED_NO_PATH &&
        p.estimated_path_loss_db !== null
    );
}
export function visibleRawGrid(grid: RawGrid): RawGrid {
    return {
        type: "FeatureCollection",
        features: grid.features.filter((f) => displayEligible(f.properties)),
    };
}
export function rawMask(grid: RawGrid): RawGrid {
    return {
        type: "FeatureCollection",
        features: grid.features.filter((f) => !displayEligible(f.properties)),
    };
}
export function lossColor(loss: number): string {
    const t = Math.max(0, Math.min(1, (loss - 65) / 95));
    return `rgb(${Math.round(255 * t)}, ${Math.round(190 * (1 - t))}, ${Math.round(220 * (1 - t))})`;
}
export function lossLabel(loss: number | null): string {
    if (loss === null) return "Unbekannt";
    return `${loss.toLocaleString("de", { maximumFractionDigits: 2 })} dB${loss < 65 ? " · unter 65 dB" : loss > 160 ? " · über 160 dB" : ""}`;
}
export function maskLabel(p: RawCell): string {
    const geometry = [
        "Outdoor",
        "Innenraum",
        "Keine Daten",
        "Außerhalb",
        "Geometrie ungeklärt",
        "Nicht unterstützt",
    ][p.geometry];
    const reference = [
        "Keine Referenz · nur Modell",
        "Stabile Simulationsreferenz · keine Feldbestätigung",
        "Referenz ungeklärt",
        "Wiederholt kein Simulationspfad",
    ][p.reference];
    return `${geometry} · ${p.domain === 1 ? "Außerhalb des Modellbereichs" : "Im Modellbereich · kein Feldnachweis"} · ${reference}`;
}
export function rawCsv(grid: RawGrid): string {
    const columns = [
        "cell_id",
        "row",
        "column",
        "estimated_path_loss_db",
        "path_found_score",
        "scale_db",
        "score",
        "margin_db",
        "model_criterion",
        "geometry",
        "domain",
        "reference",
    ] as const;
    return [
        columns.join(","),
        ...grid.features.map(({ properties }) =>
            columns.map((key) => properties[key] ?? "").join(","),
        ),
    ].join("\n");
}
/** For raw numeric raster drawing only. Server PNGs already have north at top. */
export function northTopIndex(row: number, column: number): number {
    return (39 - row) * 40 + column;
}
/** ETRS89 / UTM33 forward series, qualified only for the Berlin pilot (not a global CRS adapter). */
export function pilotEastingNorthing(
    longitude: number,
    latitude: number,
): [number, number] {
    assert(
        Number.isFinite(longitude) &&
            Number.isFinite(latitude) &&
            longitude >= 13 &&
            longitude <= 14 &&
            latitude >= 52 &&
            latitude <= 53,
    );
    const a = 6378137,
        e2 = 0.0066943800229,
        ep2 = e2 / (1 - e2),
        k = 0.9996;
    const phi = (latitude * Math.PI) / 180,
        lambda = ((longitude - 15) * Math.PI) / 180;
    const n = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2),
        t = Math.tan(phi) ** 2,
        c = ep2 * Math.cos(phi) ** 2,
        A = Math.cos(phi) * lambda;
    const m =
        a *
        ((1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256) * phi -
            ((3 * e2) / 8 + (3 * e2 ** 2) / 32 + (45 * e2 ** 3) / 1024) *
                Math.sin(2 * phi) +
            ((15 * e2 ** 2) / 256 + (45 * e2 ** 3) / 1024) * Math.sin(4 * phi) -
            ((35 * e2 ** 3) / 3072) * Math.sin(6 * phi));
    return [
        500000 +
            k *
                n *
                (A +
                    ((1 - t + c) * A ** 3) / 6 +
                    ((5 - 18 * t + t ** 2 + 72 * c - 58 * ep2) * A ** 5) / 120),
        k *
            (m +
                n *
                    Math.tan(phi) *
                    (A ** 2 / 2 +
                        ((5 - t + 9 * c + 4 * c ** 2) * A ** 4) / 24 +
                        ((61 - 58 * t + t ** 2 + 600 * c - 330 * ep2) *
                            A ** 6) /
                            720)),
    ];
}
export function findRawCell(
    grid: RawGrid,
    longitude: number,
    latitude: number,
): Feature<Geometry, RawCell> | undefined {
    function inside(ring: number[][]): boolean {
        let hit = false;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const a = ring[i],
                b = ring[j];
            if (
                a[1] > latitude !== b[1] > latitude &&
                longitude <
                    ((b[0] - a[0]) * (latitude - a[1])) / (b[1] - a[1]) + a[0]
            )
                hit = !hit;
        }
        return hit;
    }
    return grid.features.find(
        (f) =>
            f.geometry.type === "Polygon" &&
            inside(f.geometry.coordinates[0]) &&
            !f.geometry.coordinates.slice(1).some(inside),
    );
}
