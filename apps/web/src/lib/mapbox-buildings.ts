import {
    pointInPolygon,
    pointInRing,
    validatePlanningPolygon,
} from "./planning-area";
import type { PlanningPolygon } from "./planning-area";
export type MapboxBuildingInfo = {
    polygonKey?: string;
    status:
        | "idle"
        | "loading"
        | "ready"
        | "partial"
        | "empty"
        | "zoom_needed"
        | "error";
    featureCount: number;
    renderedCount?: number;
    tilesLoaded?: number;
    tilesTotal?: number;
    complete?: boolean;
};
type Point = [number, number];
export type MapboxBuildingTile = {
    x: number;
    y: number;
    z: number;
    center: [number, number];
};
const tileLat = (y: number, n: number) =>
    (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
export function mapboxBuildingTileBatch(
    polygon: PlanningPolygon,
    page: number,
    batchSize = 64,
    zoom = 16,
): { tiles: MapboxBuildingTile[]; total: number; complete: boolean } {
    if (
        !Number.isInteger(page) ||
        page < 0 ||
        !Number.isInteger(batchSize) ||
        batchSize < 1 ||
        batchSize > 128 ||
        !Number.isInteger(zoom) ||
        zoom < 13 ||
        zoom > 16
    )
        throw new Error("mapbox_tile_budget_invalid");
    const ring = polygon.coordinates[0],
        lons = ring.map((p) => p[0]),
        lats = ring.map((p) => p[1]);
    if (Math.max(...lons) - Math.min(...lons) > 180)
        throw new Error("mapbox_dateline_unsupported");
    const n = 2 ** zoom,
        tx = (lon: number) =>
            Math.min(n - 1, Math.max(0, Math.floor(((lon + 180) / 360) * n))),
        ty = (lat: number) =>
            Math.min(
                n - 1,
                Math.max(
                    0,
                    Math.floor(
                        ((1 -
                            Math.asinh(Math.tan((lat * Math.PI) / 180)) /
                                Math.PI) /
                            2) *
                            n,
                    ),
                ),
            );
    const x0 = tx(Math.min(...lons)),
        x1 = tx(Math.max(...lons)),
        y0 = ty(Math.max(...lats)),
        y1 = ty(Math.min(...lats)),
        width = x1 - x0 + 1,
        height = y1 - y0 + 1,
        totalRect = width * height;
    const exact = totalRect <= 4096,
        indices: number[] = [];
    if (exact) {
        for (let i = 0; i < totalRect; i++) indices.push(i);
    } else {
        const sample = 4096;
        for (let i = 0; i < sample; i++)
            indices.push(Math.floor(((i + 0.5) * totalRect) / sample));
    }
    const candidates: MapboxBuildingTile[] = [];
    for (const index of indices) {
        const x = x0 + (index % width),
            y = y0 + Math.floor(index / width),
            west = (x / n) * 360 - 180,
            east = ((x + 1) / n) * 360 - 180,
            north = tileLat(y, n),
            south = tileLat(y + 1, n),
            tile: MapboxBuildingTile = {
                x,
                y,
                z: zoom,
                center: [(west + east) / 2, (north + south) / 2],
            },
            tileRing: Point[] = [
                [west, south],
                [east, south],
                [east, north],
                [west, north],
                [west, south],
            ];
        if (overlaps([tileRing], polygon)) candidates.push(tile);
    }
    const total = candidates.length,
        start = page * batchSize;
    return {
        tiles: candidates.slice(start, start + batchSize),
        total,
        complete: exact,
    };
}
export function radiusPolygon(
    center: Point,
    radiusKm: number,
): PlanningPolygon {
    if (
        !center.every(Number.isFinite) ||
        !Number.isFinite(radiusKm) ||
        radiusKm < 0.1 ||
        radiusKm > 10000
    )
        throw new Error("radius_invalid");
    const lat = (center[1] * Math.PI) / 180,
        lon = (center[0] * Math.PI) / 180,
        distance = radiusKm / 6371;
    const ring: Point[] = [];
    for (let i = 0; i < 64; i++) {
        const angle = (i * 2 * Math.PI) / 64;
        const y = Math.asin(
            Math.sin(lat) * Math.cos(distance) +
                Math.cos(lat) * Math.sin(distance) * Math.cos(angle),
        );
        const x =
            lon +
            Math.atan2(
                Math.sin(angle) * Math.sin(distance) * Math.cos(lat),
                Math.cos(distance) - Math.sin(lat) * Math.sin(y),
            );
        ring.push([(x * 180) / Math.PI, (y * 180) / Math.PI]);
    }
    const polygon: PlanningPolygon = {
        type: "Polygon",
        coordinates: [[...ring, ring[0]]],
    };
    validatePlanningPolygon(polygon);
    return polygon;
}
const side = (a: Point, b: Point, c: Point) =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
function meet(a: Point, b: Point, c: Point, d: Point) {
    return (
        Math.max(a[0], b[0]) >= Math.min(c[0], d[0]) &&
        Math.max(c[0], d[0]) >= Math.min(a[0], b[0]) &&
        Math.max(a[1], b[1]) >= Math.min(c[1], d[1]) &&
        Math.max(c[1], d[1]) >= Math.min(a[1], b[1]) &&
        side(a, b, c) * side(a, b, d) <= 0 &&
        side(c, d, a) * side(c, d, b) <= 0
    );
}
export function overlaps(rings: Point[][], polygon: PlanningPolygon) {
    const outer = rings[0],
        query = polygon.coordinates[0];
    if (!outer?.length) return false;
    if (outer.some((p) => pointInPolygon(p, polygon))) return true;
    if (
        query.some(
            (p) =>
                pointInRing(p, outer) &&
                !rings.slice(1).some((hole) => pointInRing(p, hole)),
        )
    )
        return true;
    for (let i = 1; i < outer.length; i++)
        for (let j = 1; j < query.length; j++)
            if (meet(outer[i - 1], outer[i], query[j - 1], query[j]))
                return true;
    return false;
}
/** Visible tile geometries, NOT an exhaustive OSM building count or qualified roof candidates. */
export function countMapboxBuildingFeatures(
    features: {
        id?: string | number;
        geometry: { type: string; coordinates: unknown };
    }[],
    polygon: PlanningPolygon,
) {
    const seen = new Set<string>();
    for (const feature of features.slice(0, 30000)) {
        const geometry = feature.geometry;
        const polygons =
            geometry.type === "Polygon"
                ? [geometry.coordinates as Point[][]]
                : geometry.type === "MultiPolygon"
                  ? (geometry.coordinates as Point[][][])
                  : [];
        if (!polygons.some((rings) => overlaps(rings, polygon))) continue;
        seen.add(
            feature.id !== undefined
                ? String(feature.id)
                : JSON.stringify(geometry),
        );
    }
    return seen.size;
}
export function mapboxBuildingsInPolygon(
    features: {
        id?: string | number;
        properties?: Record<string, unknown>;
        geometry: { type: string; coordinates: unknown };
    }[],
    polygon: PlanningPolygon,
) {
    const seen = new Set<string>(),
        result: {
            type: "Feature";
            id?: string | number;
            properties: Record<string, unknown>;
            geometry: {
                type: "Polygon" | "MultiPolygon";
                coordinates: unknown;
            };
        }[] = [];
    for (const feature of features.slice(0, 30000)) {
        const geometry = feature.geometry;
        if (geometry.type !== "Polygon" && geometry.type !== "MultiPolygon")
            continue;
        const polygons =
            geometry.type === "Polygon"
                ? [geometry.coordinates as Point[][]]
                : (geometry.coordinates as Point[][][]);
        if (!polygons.some((rings) => overlaps(rings, polygon))) continue;
        const key =
            feature.id !== undefined
                ? String(feature.id)
                : JSON.stringify(geometry);
        if (seen.has(key)) continue;
        seen.add(key);
        result.push({
            type: "Feature",
            ...(feature.id !== undefined ? { id: feature.id } : {}),
            properties: { source: "Mapbox Streets", ...feature.properties },
            geometry: {
                type: geometry.type,
                coordinates: geometry.coordinates,
            },
        });
    }
    return result;
}
