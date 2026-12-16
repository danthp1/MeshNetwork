import { overlaps } from "./mapbox-buildings";
import { pointInRing, validatePlanningPolygon } from "./planning-area";
import type { PlanningPolygon } from "./planning-area";

type Point = [number, number];
type Bounds = [west: number, south: number, east: number, north: number];

/**
 * Base unit for one CNN run: the 40 × 50 m raster spans 2 km including a 6 % margin
 * on each side, so a tile may cover at most ~1.78 km; 1.5 km leaves room for latitude.
 */
export const BASE_TILE_KM = 1.5;
export const TILE_SIZES_KM = [1.5, 3, 6, 12, 24, 48, 96, 192] as const;
export const MAX_OVERVIEW_TILES = 1500;
/** Largest raw extent one browser-built CNN source accepts (2 km span minus margins). */
export const DIRECT_PLAN_MAX_KM = 1.78;
const KM_PER_DEG_LAT = 111.32;
const MAX_LAT = 85.051129;

export type PlanningTile = {
    id: string;
    row: number;
    col: number;
    sizeKm: number;
    bounds: Bounds;
    ring: Point[];
    center: Point;
    /** The tile lies completely inside the plan. */
    full: boolean;
    /** Tile ∩ plan, or the tile square when clipping cannot produce a valid ring. */
    polygon: PlanningPolygon;
    /** False if `polygon` had to fall back to the tile square at a complex boundary. */
    exact: boolean;
};

function bbox(polygon: PlanningPolygon): Bounds {
    const ring = polygon.coordinates[0],
        lons = ring.map((p) => p[0]),
        lats = ring.map((p) => p[1]);
    return [
        Math.min(...lons),
        Math.min(...lats),
        Math.max(...lons),
        Math.max(...lats),
    ];
}
const kmPerDegLon = (lat: number) =>
    KM_PER_DEG_LAT * Math.max(0.01, Math.cos((lat * Math.PI) / 180));

export function polygonExtentKm(polygon: PlanningPolygon) {
    const [w, s, e, n] = bbox(polygon),
        mid = (s + n) / 2,
        ring = polygon.coordinates[0];
    let twice = 0;
    for (let i = 0; i < ring.length - 1; i++) {
        const [x0, y0] = ring[i],
            [x1, y1] = ring[i + 1];
        twice +=
            x0 * kmPerDegLon(y0) * y1 * KM_PER_DEG_LAT -
            x1 * kmPerDegLon(y1) * y0 * KM_PER_DEG_LAT;
    }
    return {
        widthKm: (e - w) * kmPerDegLon(mid),
        heightKm: (n - s) * KM_PER_DEG_LAT,
        areaKm2: Math.abs(twice) / 2,
    };
}

/** `coveredByPrepared`: the plan fits a verified prepared case, which handles up to 2 km itself. */
export function needsTiling(
    polygon: PlanningPolygon,
    coveredByPrepared = false,
) {
    if (coveredByPrepared) return false;
    const e = polygonExtentKm(polygon);
    return Math.max(e.widthKm, e.heightKm) > DIRECT_PLAN_MAX_KM;
}

function rows(polygon: PlanningPolygon, sizeKm: number) {
    const [w, s, e, n] = bbox(polygon),
        dLat = sizeKm / KM_PER_DEG_LAT,
        count = Math.max(1, Math.ceil((n - s) / dLat));
    return Array.from({ length: count }, (_, row) => {
        const south = s + row * dLat,
            north = Math.min(MAX_LAT, south + dLat),
            dLon = sizeKm / kmPerDegLon((south + north) / 2);
        return {
            row,
            south,
            north,
            west: w,
            dLon,
            cols: Math.max(1, Math.ceil((e - w) / dLon)),
        };
    });
}

function clipToBounds(ring: Point[], [w, s, e, n]: Bounds): Point[] {
    const lerpX = (a: Point, b: Point, x: number): Point => [
            x,
            a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]),
        ],
        lerpY = (a: Point, b: Point, y: number): Point => [
            a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]),
            y,
        ];
    const planes: [(p: Point) => boolean, (a: Point, b: Point) => Point][] = [
        [(p) => p[0] >= w, (a, b) => lerpX(a, b, w)],
        [(p) => p[0] <= e, (a, b) => lerpX(a, b, e)],
        [(p) => p[1] >= s, (a, b) => lerpY(a, b, s)],
        [(p) => p[1] <= n, (a, b) => lerpY(a, b, n)],
    ];
    let out = ring.slice(0, -1);
    for (const [inside, cut] of planes) {
        const input = out;
        out = [];
        for (let i = 0; i < input.length; i++) {
            const current = input[i],
                previous = input[(i + input.length - 1) % input.length];
            if (inside(current)) {
                if (!inside(previous)) out.push(cut(previous, current));
                out.push(current);
            } else if (inside(previous)) out.push(cut(previous, current));
        }
        if (!out.length) return [];
    }
    const unique = out.filter(
        (p, i) =>
            Math.abs(p[0] - out[(i + out.length - 1) % out.length][0]) >
                1e-12 ||
            Math.abs(p[1] - out[(i + out.length - 1) % out.length][1]) > 1e-12,
    );
    return unique.length >= 3 ? [...unique, unique[0]] : [];
}

function buildTile(
    polygon: PlanningPolygon,
    sizeKm: number,
    row: number,
    col: number,
    bounds: Bounds,
): PlanningTile | null {
    const [w, s, e, n] = bounds,
        ring: Point[] = [
            [w, s],
            [e, s],
            [e, n],
            [w, n],
            [w, s],
        ];
    if (!overlaps([ring], polygon)) return null;
    const ringArea = (r: Point[]) => {
        let twice = 0;
        for (let i = 0; i < r.length - 1; i++)
            twice += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
        return Math.abs(twice) / 2;
    };
    const clipped = clipToBounds(polygon.coordinates[0], bounds),
        tileArea = ringArea(ring),
        coveredArea = clipped.length ? ringArea(clipped) : 0;
    if (coveredArea <= tileArea * 1e-9) return null;
    const full = Math.abs(coveredArea - tileArea) <= tileArea * 1e-9;
    const square: PlanningPolygon = { type: "Polygon", coordinates: [ring] };
    let tilePolygon = square,
        exact = true;
    if (!full) {
        try {
            const candidate: PlanningPolygon = {
                type: "Polygon",
                coordinates: [clipped],
            };
            validatePlanningPolygon(candidate);
            tilePolygon = candidate;
        } catch {
            exact = false;
        }
    }
    return {
        id: `${sizeKm}:${row}:${col}`,
        row,
        col,
        sizeKm,
        bounds,
        ring,
        center: [(w + e) / 2, (s + n) / 2],
        full,
        polygon: tilePolygon,
        exact,
    };
}

/** Square-ish tiles in WGS84 (constant latitude rows, longitude step per row). */
export function tilesAtSize(polygon: PlanningPolygon, sizeKm: number) {
    validatePlanningPolygon(polygon);
    if (!Number.isFinite(sizeKm) || sizeKm < BASE_TILE_KM)
        throw new Error("tile_size_invalid");
    const tiles: PlanningTile[] = [];
    for (const r of rows(polygon, sizeKm))
        for (let col = 0; col < r.cols; col++) {
            const west = r.west + col * r.dLon,
                tile = buildTile(polygon, sizeKm, r.row, col, [
                    west,
                    r.south,
                    Math.min(180, west + r.dLon),
                    r.north,
                ]);
            if (tile) tiles.push(tile);
        }
    return tiles;
}

/** Smallest ladder size whose overview stays within MAX_OVERVIEW_TILES. */
export function planningTiles(polygon: PlanningPolygon) {
    validatePlanningPolygon(polygon);
    for (const sizeKm of TILE_SIZES_KM) {
        const cells = rows(polygon, sizeKm).reduce((n, r) => n + r.cols, 0);
        if (cells > MAX_OVERVIEW_TILES * 4) continue;
        const tiles = tilesAtSize(polygon, sizeKm);
        if (tiles.length <= MAX_OVERVIEW_TILES)
            return { sizeKm, tiles, computable: sizeKm === BASE_TILE_KM };
    }
    throw new Error("planning_area_too_large");
}

export function tileAt(tiles: PlanningTile[], point: Point) {
    return tiles.find((tile) => pointInRing(point, tile.ring));
}

/** Prepared profiles first, complete tiles before boundary tiles, then from the centre outwards. */
export function batchOrder(
    tiles: PlanningTile[],
    prepared: ReadonlySet<string>,
    polygon: PlanningPolygon,
) {
    const [w, s, e, n] = bbox(polygon),
        cx = (w + e) / 2,
        cy = (s + n) / 2,
        distance = (t: PlanningTile) =>
            Math.hypot(
                (t.center[0] - cx) * kmPerDegLon(cy),
                (t.center[1] - cy) * KM_PER_DEG_LAT,
            );
    return [...tiles].sort(
        (a, b) =>
            Number(prepared.has(b.id)) - Number(prepared.has(a.id)) ||
            Number(b.full) - Number(a.full) ||
            distance(a) - distance(b),
    );
}
