import {
    EVALUATION_BUDGET_DB,
    FREQUENCY_HZ,
    MODEL_GRAPH_SHA256,
    MODEL_METADATA_SHA256,
} from "./radio-contract";
import type { Candidate, MeshLink, MeshPacket } from "./client-mesh-core";
import type { PilotInputs } from "./client-radio-core";
import { BUILDING_PROXY_ASSUMPTION } from "./building-proxy";
import type { BuildingProxyTarget } from "./building-proxy";
import {
    pointInPolygon,
    pointInRing,
    qualifyPlanningArea,
} from "./planning-area";
import type { PlanningPolygon } from "./planning-area";
import { publicMapboxToken } from "./mapbox-config";
import {
    FROZEN_GNN_SHA256,
    PREPARED_SOURCE_SCHEMA,
    sourceDigest,
} from "./prepared-mesh-source";
import type { PreparedMeshSource } from "./prepared-mesh-source";
import { DEFAULT_RADIO, sensitivityDbm } from "./radio-presets";
import type { RadioSettings } from "./radio-presets";

type Point = [number, number];
export type DynamicBuildingInput = {
    id?: string | number;
    properties?: Record<string, unknown>;
    geometry: {
        type: "Polygon" | "MultiPolygon";
        coordinates: unknown;
    };
};

const FROZEN_PROFILE_SHA256 =
    "fd67a415087d346b44c3385d04ee28edec93a38bc7fbd11192d53e05dc57b1ef";
const GNN_MODEL_BYTES = 100082;
const WAVELENGTH_M = 299_792_458 / FREQUENCY_HZ;
const ROOF_LINK_EXPONENT = 2.25;
const UNCERTAINTY_ALLOWANCE_DB = 10.0;
const DEFAULT_BUILDING_HEIGHT_M = 12.0;
const MAST_HEIGHT_M = 2.0;
const RX_HEIGHT_M = 1.5;
const RASTER_SIZE = 400;
const PROFILE_LENGTH = 128;

function knifeEdgeLossDb(v: number): number {
    if (v <= -0.78) return 0;
    const d = v - 0.1;
    return 6.9 + 20 * Math.log10(Math.sqrt(d * d + 1) + d);
}

function freeSpacePathLossDb(distanceM: number): number {
    return (
        20 * Math.log10((4 * Math.PI * Math.max(distanceM, 1)) / WAVELENGTH_M)
    );
}

function clamp(value: number, min: number, max: number): number {
    return value < min ? min : value > max ? max : value;
}

function polygonAreaM2(
    ring: Point[],
    cLng: number,
    cLat: number,
    mPerLng: number,
    mPerLat: number,
): number {
    let sum = 0;
    for (let i = 0; i < ring.length - 1; i++) {
        const x0 = (ring[i][0] - cLng) * mPerLng,
            y0 = (ring[i][1] - cLat) * mPerLat;
        const x1 = (ring[i + 1][0] - cLng) * mPerLng,
            y1 = (ring[i + 1][1] - cLat) * mPerLat;
        sum += x0 * y1 - x1 * y0;
    }
    return Math.abs(sum) * 0.5;
}

function interiorPoint(ring: Point[]): Point {
    const count = Math.max(1, ring.length - 1);
    let sx = 0,
        sy = 0;
    for (let i = 0; i < count; i++) {
        sx += ring[i][0];
        sy += ring[i][1];
    }
    const centroid: Point = [sx / count, sy / count];
    if (pointInRing(centroid, ring)) return centroid;
    // Fallback for concave footprints: test midpoints of chords between vertices.
    for (let i = 0; i < count; i++) {
        for (let j = i + 2; j < count; j++) {
            const mid: Point = [
                (ring[i][0] + ring[j][0]) * 0.5,
                (ring[i][1] + ring[j][1]) * 0.5,
            ];
            if (pointInRing(mid, ring)) return mid;
        }
    }
    return ring[0];
}

function closeRing(ring: Point[]): Point[] | null {
    if (!Array.isArray(ring) || ring.length < 3) return null;
    const clean: Point[] = [];
    for (const pt of ring) {
        if (
            !Array.isArray(pt) ||
            pt.length < 2 ||
            !Number.isFinite(pt[0]) ||
            !Number.isFinite(pt[1])
        )
            return null;
        const prev = clean[clean.length - 1];
        if (!prev || prev[0] !== pt[0] || prev[1] !== pt[1])
            clean.push([pt[0], pt[1]]);
    }
    if (clean.length < 3) return null;
    const first = clean[0],
        last = clean[clean.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) clean.push([...first]);
    return clean.length >= 4 ? clean : null;
}

function parseBuildingHeight(
    properties: Record<string, unknown> | undefined,
    areaM2 = 200,
): {
    heightM: number;
    assumed: boolean;
} {
    const rawHeight = properties?.height;
    const numHeight =
        typeof rawHeight === "number"
            ? rawHeight
            : typeof rawHeight === "string"
              ? Number.parseFloat(rawHeight)
              : NaN;
    if (Number.isFinite(numHeight) && numHeight >= 3 && numHeight <= 148)
        return { heightM: numHeight, assumed: false };
    const rawLevels =
        properties?.["building:levels"] ?? properties?.levels ?? undefined;
    const levels =
        typeof rawLevels === "number"
            ? rawLevels
            : typeof rawLevels === "string"
              ? Number.parseFloat(rawLevels)
              : NaN;
    if (Number.isFinite(levels) && levels >= 1 && levels <= 45)
        return { heightM: clamp(levels * 3, 3, 148), assumed: true };
    const estimated = clamp(9 + Math.sqrt(Math.max(areaM2, 25)) * 0.18, 10, 17);
    return { heightM: Math.round(estimated * 10) / 10, assumed: true };
}

function upsampleGrid(
    coarse: Float32Array,
    coarseN: number,
    targetN: number,
): Float32Array {
    const out = new Float32Array(targetN * targetN);
    for (let r = 0; r < targetN; r++) {
        const gy = (r / (targetN - 1)) * (coarseN - 1);
        const iy = Math.min(coarseN - 2, Math.floor(gy)),
            v = gy - iy;
        for (let c = 0; c < targetN; c++) {
            const gx = (c / (targetN - 1)) * (coarseN - 1);
            const ix = Math.min(coarseN - 2, Math.floor(gx)),
                u = gx - ix;
            const a = coarse[iy * coarseN + ix],
                b = coarse[iy * coarseN + ix + 1],
                d0 = coarse[(iy + 1) * coarseN + ix],
                d1 = coarse[(iy + 1) * coarseN + ix + 1];
            out[r * targetN + c] =
                a * (1 - u) * (1 - v) +
                b * u * (1 - v) +
                d0 * (1 - u) * v +
                d1 * u * v;
        }
    }
    return out;
}

export type TerrainSampler = (
    points: [number, number][],
) => Float32Array | null;

async function fetchTerrainGrid(
    minLng: number,
    minLat: number,
    maxLng: number,
    maxLat: number,
    gridN: number,
    signal: AbortSignal,
    terrainSampler?: TerrainSampler,
): Promise<{
    grid: Float32Array;
    source: "mapbox_dem" | "copernicus_dem" | "heuristic_flat_0m";
}> {
    const flat = new Float32Array(gridN * gridN);
    // 1. Prefer live Mapbox GL DEM already loaded in the map (10-30 m, synchronous, 0 extra requests).
    if (terrainSampler) {
        const sampleN = 25;
        const coords: [number, number][] = [];
        for (let r = 0; r < sampleN; r++) {
            const lat = minLat + (r / (sampleN - 1)) * (maxLat - minLat);
            for (let c = 0; c < sampleN; c++) {
                coords.push([
                    minLng + (c / (sampleN - 1)) * (maxLng - minLng),
                    lat,
                ]);
            }
        }
        const sampled = terrainSampler(coords);
        if (sampled && sampled.length === sampleN * sampleN) {
            let valid = 0,
                nonZero = 0,
                sumValid = 0;
            for (let i = 0; i < sampled.length; i++) {
                if (
                    Number.isFinite(sampled[i]) &&
                    sampled[i] > -500 &&
                    sampled[i] < 9000
                ) {
                    valid++;
                    sumValid += sampled[i];
                    if (Math.abs(sampled[i]) > 0.01) nonZero++;
                }
            }
            if (valid >= sampled.length * 0.9 && nonZero > 0) {
                const meanValid = sumValid / valid;
                const clean = new Float32Array(sampled.length);
                for (let i = 0; i < sampled.length; i++) {
                    clean[i] =
                        Number.isFinite(sampled[i]) &&
                        sampled[i] > -500 &&
                        sampled[i] < 9000
                            ? sampled[i]
                            : meanValid;
                }
                return {
                    grid: upsampleGrid(clean, sampleN, gridN),
                    source: "mapbox_dem",
                };
            }
        }
    }
    // 2. Fallback to public Copernicus DEM via Open-Meteo (CORS *, worldwide, 3 compact batched requests).
    let token: string | null = null;
    try {
        token = publicMapboxToken(import.meta.env.VITE_MAPBOX_PUBLIC_TOKEN);
    } catch {
        token = null;
    }
    if (!token || typeof fetch !== "function")
        return { grid: flat, source: "heuristic_flat_0m" };
    const demN = 15;
    const lats: number[] = [],
        lngs: number[] = [];
    for (let r = 0; r < demN; r++) {
        const lat = minLat + (r / (demN - 1)) * (maxLat - minLat);
        for (let c = 0; c < demN; c++) {
            lats.push(Math.round(lat * 1e5) / 1e5);
            lngs.push(
                Math.round(
                    (minLng + (c / (demN - 1)) * (maxLng - minLng)) * 1e5,
                ) / 1e5,
            );
        }
    }
    const coarse = new Float32Array(demN * demN);
    const batchSize = 75;
    try {
        const batches: number[] = [];
        for (let offset = 0; offset < lats.length; offset += batchSize)
            batches.push(offset);
        await Promise.all(
            batches.map(async (offset) => {
                signal.throwIfAborted();
                const end = Math.min(offset + batchSize, lats.length);
                const params = new URLSearchParams({
                    latitude: lats.slice(offset, end).join(","),
                    longitude: lngs.slice(offset, end).join(","),
                });
                const response = await fetch(
                    `https://api.open-meteo.com/v1/elevation?${params}`,
                    {
                        signal,
                        credentials: "omit",
                        referrerPolicy: "no-referrer",
                    },
                );
                if (!response.ok) throw new Error("dem_unavailable");
                const payload = (await response.json()) as {
                    elevation?: number[];
                };
                if (
                    !Array.isArray(payload.elevation) ||
                    payload.elevation.length !== end - offset
                )
                    throw new Error("dem_invalid");
                for (let i = 0; i < payload.elevation.length; i++) {
                    const h = payload.elevation[i];
                    coarse[offset + i] =
                        Number.isFinite(h) && h > -500 && h < 9000 ? h : 0;
                }
            }),
        );
        return {
            grid: upsampleGrid(coarse, demN, gridN),
            source: "copernicus_dem",
        };
    } catch (error) {
        if (signal.aborted) throw error;
        return { grid: flat, source: "heuristic_flat_0m" };
    }
}

/** An existing node the planner must keep: its candidate id is the site id. */
export type FixedSite = {
    id: string;
    point: Point;
    /** Building height (without mast); unknown heights use the default. */
    heightM?: number;
    label?: string;
};
type NormalizedBuilding = {
    id: string;
    ringWgs84: Point[];
    ringMetric: Point[];
    wgs84: Point;
    mx: number;
    my: number;
    heightM: number;
    assumed: boolean;
    areaM2: number;
};

/**
 * Roof-to-roof link between nodes of separately calculated areas. Same link budget
 * and feasibility rule as inside a source; only terrain is known along the path (no
 * building raster across areas), so the margin is optimistic near dense blocks.
 */
function linkBudget(radio: RadioSettings) {
    return {
        txPowerDbm: radio.txPowerDbm,
        sensitivityDbm: sensitivityDbm(radio.preset),
        minMarginDb: radio.linkMarginDb,
        maxDistanceM: radio.maxLinkKm * 1000,
    };
}
/** Same rule inside and across sections: margin minus uncertainty must clear the reserve. */
function linkFeasibility(
    dist: number,
    margin: number,
    budget: ReturnType<typeof linkBudget>,
) {
    return dist > budget.maxDistanceM
        ? "unsupported"
        : margin - UNCERTAINTY_ALLOWANCE_DB >= budget.minMarginDb
          ? "provisional_feasible"
          : margin >= budget.minMarginDb
            ? "uncertain_margin"
            : "insufficient_link_margin";
}
export function estimateRoofLink(
    a: Pick<Candidate, "id" | "wgs84" | "absolute_elevation_m">,
    b: Pick<Candidate, "id" | "wgs84" | "absolute_elevation_m">,
    ground?: (points: Point[]) => ArrayLike<number> | null,
    radio: RadioSettings = DEFAULT_RADIO,
): MeshLink {
    const budget = linkBudget(radio);
    const [lon1, lat1] = a.wgs84 as Point,
        [lon2, lat2] = b.wgs84 as Point;
    const mPerLat = 111320,
        mPerLng = 111320 * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180);
    const dist = Math.max(
        1,
        Math.hypot((lon2 - lon1) * mPerLng, (lat2 - lat1) * mPerLat),
    );
    const steps = 32,
        path: Point[] = [];
    for (let k = 1; k < steps; k++)
        path.push([
            lon1 + ((lon2 - lon1) * k) / steps,
            lat1 + ((lat2 - lat1) * k) / steps,
        ]);
    const heights = dist <= budget.maxDistanceM ? ground?.(path) : null;
    let maxV = -Infinity;
    if (heights)
        for (let k = 1; k < steps; k++) {
            const h = Number(heights[k - 1]);
            if (!Number.isFinite(h)) continue;
            const s = k / steps,
                dAlong = clamp(dist * s, 0.01, dist - 0.01),
                z =
                    a.absolute_elevation_m +
                    (b.absolute_elevation_m - a.absolute_elevation_m) * s;
            const v =
                -(z - h) *
                Math.sqrt(
                    (2 * dist) / (WAVELENGTH_M * dAlong * (dist - dAlong)),
                );
            if (v > maxV) maxV = v;
        }
    const diffLoss = Math.min(knifeEdgeLossDb(maxV), 22);
    const loss =
        freeSpacePathLossDb(dist) +
        10 * (ROOF_LINK_EXPONENT - 2) * Math.log10(dist) +
        diffLoss;
    const margin = budget.txPowerDbm - loss - budget.sensitivityDbm;
    const feasibility = linkFeasibility(dist, margin, budget);
    return {
        source: a.id,
        target: b.id,
        distance_m: dist,
        path_loss_db: loss,
        margin_db: margin,
        feasibility,
        reasons: heights
            ? ["cross_area_terrain_only"]
            : ["cross_area_no_terrain"],
    };
}

/** The CNN was trained on 40×40 cells of 50 m; one dynamic source covers at most 2×2 km. */
export const DYNAMIC_SOURCE_SPAN_M = 2000;
/** Candidate pool for the GNN: scales with the node budget, bounded for browser memory/CNN time. */
export function dynamicCandidateCount(maxNodes: number) {
    return clamp(Math.max(24, maxNodes * 2), 1, 48);
}
/** Window the dynamic source would need; larger than 2 km means cells coarser than 50 m. */
export function dynamicSourceExtent(polygon: PlanningPolygon) {
    const outer = polygon.coordinates[0];
    const lngs = outer.map((p) => p[0]),
        lats = outer.map((p) => p[1]);
    const cLat = (Math.min(...lats) + Math.max(...lats)) * 0.5;
    const mPerLat = 111320,
        mPerLng = 111320 * Math.max(0.1, Math.cos((cLat * Math.PI) / 180));
    const rawW = (Math.max(...lngs) - Math.min(...lngs)) * mPerLng,
        rawH = (Math.max(...lats) - Math.min(...lats)) * mPerLat;
    const spanW = Math.max(
            DYNAMIC_SOURCE_SPAN_M,
            rawW + 2 * Math.max(60, rawW * 0.06),
        ),
        spanH = Math.max(
            DYNAMIC_SOURCE_SPAN_M,
            rawH + 2 * Math.max(60, rawH * 0.06),
        );
    return {
        widthM: rawW,
        heightM: rawH,
        cellM: Math.max(spanW, spanH) / 40,
        supported:
            spanW <= DYNAMIC_SOURCE_SPAN_M + 1e-6 &&
            spanH <= DYNAMIC_SOURCE_SPAN_M + 1e-6,
    };
}

/**
 * Builds a complete, contract-valid PreparedMeshSource on-the-fly for ANY polygon,
 * so the REAL unchanged ONNX CNN + REAL unchanged GNN can compute anywhere.
 * Missing building heights or terrain fall back to explicit heuristics (marked in labels/assumed channel).
 */
export async function buildDynamicMeshSource(
    polygon: PlanningPolygon,
    buildings: DynamicBuildingInput[],
    maxNodes: number,
    signal: AbortSignal,
    onProgress?: (loaded: number, total: number) => void,
    terrainSampler?: TerrainSampler,
    fixedSites: FixedSite[] = [],
    radio: RadioSettings = DEFAULT_RADIO,
    /** Only the fixed sites (e.g. one manually inserted node and its neighbours). */
    options: { onlyFixed?: boolean } = {},
): Promise<PreparedMeshSource> {
    const budget = linkBudget(radio);
    signal.throwIfAborted();
    const outer = polygon.coordinates[0];
    const lngs = outer.map((p) => p[0]),
        lats = outer.map((p) => p[1]);
    const rawMinLng = Math.min(...lngs),
        rawMaxLng = Math.max(...lngs),
        rawMinLat = Math.min(...lats),
        rawMaxLat = Math.max(...lats);
    const cLng = (rawMinLng + rawMaxLng) * 0.5,
        cLat = (rawMinLat + rawMaxLat) * 0.5;
    const mPerLat = 111320,
        mPerLng = 111320 * Math.max(0.1, Math.cos((cLat * Math.PI) / 180));
    const rawW = (rawMaxLng - rawMinLng) * mPerLng,
        rawH = (rawMaxLat - rawMinLat) * mPerLat;
    const padX = Math.max(60, rawW * 0.06),
        padY = Math.max(60, rawH * 0.06);
    const spanW = Math.max(2000, rawW + padX * 2),
        spanH = Math.max(2000, rawH + padY * 2);
    const originX = -spanW * 0.5,
        originY = -spanH * 0.5;
    const cellW = spanW / 40,
        cellH = spanH / 40;
    const minLng = cLng + originX / mPerLng,
        maxLng = cLng + (originX + spanW) / mPerLng,
        minLat = cLat + originY / mPerLat,
        maxLat = cLat + (originY + spanH) / mPerLat;

    const vertices = new Float64Array(41 * 41 * 2);
    for (let r = 0; r <= 40; r++) {
        const lat = minLat + (r / 40) * (maxLat - minLat);
        for (let c = 0; c <= 40; c++) {
            const idx = (r * 41 + c) * 2;
            vertices[idx] = minLng + (c / 40) * (maxLng - minLng);
            vertices[idx + 1] = lat;
        }
    }

    onProgress?.(0, 1);
    const terrainN = 81;
    const terrain = await fetchTerrainGrid(
        minLng,
        minLat,
        maxLng,
        maxLat,
        terrainN,
        signal,
        terrainSampler,
    );
    signal.throwIfAborted();

    const sampleGround = (mx: number, my: number): number => {
        const gx = clamp(
            ((mx - originX) / spanW) * (terrainN - 1),
            0,
            terrainN - 1.0001,
        );
        const gy = clamp(
            ((my - originY) / spanH) * (terrainN - 1),
            0,
            terrainN - 1.0001,
        );
        const ix = Math.floor(gx),
            iy = Math.floor(gy),
            u = gx - ix,
            v = gy - iy;
        const g = terrain.grid;
        const a = g[iy * terrainN + ix],
            b = g[iy * terrainN + ix + 1],
            c0 = g[(iy + 1) * terrainN + ix],
            d = g[(iy + 1) * terrainN + ix + 1];
        return u >= v
            ? a + (b - a) * u + (d - b) * v
            : a + (d - c0) * u + (c0 - a) * v;
    };

    const toLegacyX = (mx: number) =>
        clamp(380000 + ((mx - originX) / spanW) * 2000, 380000.01, 381999.99);
    const toLegacyY = (my: number) =>
        clamp(
            5818000 + ((my - originY) / spanH) * 2000,
            5818000.01,
            5819999.99,
        );

    // Normalize real Mapbox buildings intersecting the user polygon.
    const normalized: NormalizedBuilding[] = [];
    const seenIds = new Set<string>();
    for (let i = 0; i < buildings.length && normalized.length < 4096; i++) {
        const feature = buildings[i];
        const rawPolygons =
            feature.geometry.type === "Polygon"
                ? [feature.geometry.coordinates as Point[][]]
                : (feature.geometry.coordinates as Point[][][]);
        let bestRing: Point[] | null = null,
            bestArea = 0;
        for (const poly of rawPolygons) {
            if (!Array.isArray(poly) || !poly[0]) continue;
            const ring = closeRing(poly[0]);
            if (!ring) continue;
            const area = polygonAreaM2(ring, cLng, cLat, mPerLng, mPerLat);
            if (area > bestArea) {
                bestArea = area;
                bestRing = ring;
            }
        }
        if (!bestRing || bestArea < 12) continue;
        const wgs84 = interiorPoint(bestRing);
        if (!pointInPolygon(wgs84, polygon)) continue;
        const baseId =
            feature.id !== undefined ? `geb-${feature.id}` : `geb-${i + 1}`;
        const id = seenIds.has(baseId) ? `${baseId}-${i}` : baseId;
        seenIds.add(id);
        const { heightM, assumed } = parseBuildingHeight(
            feature.properties,
            bestArea,
        );
        normalized.push({
            id,
            ringWgs84: bestRing,
            ringMetric: bestRing.map((p) => [
                (p[0] - cLng) * mPerLng,
                (p[1] - cLat) * mPerLat,
            ]),
            wgs84,
            mx: (wgs84[0] - cLng) * mPerLng,
            my: (wgs84[1] - cLat) * mPerLat,
            heightM,
            assumed,
            areaM2: bestArea,
        });
    }

    // Fallback: if no building footprints are loaded (e.g. zoomed out or offline), place heuristic sites inside polygon.
    let usedSyntheticSites = false;
    if (!normalized.length) {
        usedSyntheticSites = true;
        const halfLng = 10 / mPerLng,
            halfLat = 10 / mPerLat;
        const samples = 6;
        let idx = 0;
        for (let r = 0; r < samples; r++) {
            for (let c = 0; c < samples; c++) {
                const mx = originX + ((c + 0.5) / samples) * spanW,
                    my = originY + ((r + 0.5) / samples) * spanH;
                const lng = cLng + mx / mPerLng,
                    lat = cLat + my / mPerLat;
                if (!pointInPolygon([lng, lat], polygon)) continue;
                idx++;
                const ring: Point[] = [
                    [lng - halfLng, lat - halfLat],
                    [lng + halfLng, lat - halfLat],
                    [lng + halfLng, lat + halfLat],
                    [lng - halfLng, lat + halfLat],
                    [lng - halfLng, lat - halfLat],
                ];
                normalized.push({
                    id: `standort-${idx}`,
                    ringWgs84: ring,
                    ringMetric: ring.map((p) => [
                        (p[0] - cLng) * mPerLng,
                        (p[1] - cLat) * mPerLat,
                    ]),
                    wgs84: [lng, lat],
                    mx,
                    my,
                    heightM: DEFAULT_BUILDING_HEIGHT_M,
                    assumed: true,
                    areaM2: 400,
                });
            }
        }
        if (!normalized.length) {
            const center = interiorPoint(outer);
            const ring: Point[] = [
                [center[0] - halfLng, center[1] - halfLat],
                [center[0] + halfLng, center[1] - halfLat],
                [center[0] + halfLng, center[1] + halfLat],
                [center[0] - halfLng, center[1] + halfLat],
                [center[0] - halfLng, center[1] - halfLat],
            ];
            normalized.push({
                id: "standort-1",
                ringWgs84: ring,
                ringMetric: ring.map((p) => [
                    (p[0] - cLng) * mPerLng,
                    (p[1] - cLat) * mPerLat,
                ]),
                wgs84: center,
                mx: (center[0] - cLng) * mPerLng,
                my: (center[1] - cLat) * mPerLat,
                heightM: DEFAULT_BUILDING_HEIGHT_M,
                assumed: true,
                areaM2: 400,
            });
        }
    }

    // Rasterize 2.5D building roofs onto RASTER_SIZE × RASTER_SIZE for fast CNN profile sampling.
    const roofZ = new Float32Array(RASTER_SIZE * RASTER_SIZE);
    const occupancy = new Uint8Array(RASTER_SIZE * RASTER_SIZE);
    const unknownHeight = new Uint8Array(RASTER_SIZE * RASTER_SIZE);
    const bldgIdx = new Int32Array(RASTER_SIZE * RASTER_SIZE).fill(-1);
    for (let iy = 0; iy < RASTER_SIZE; iy++) {
        const my = originY + ((iy + 0.5) / RASTER_SIZE) * spanH;
        for (let ix = 0; ix < RASTER_SIZE; ix++) {
            const mx = originX + ((ix + 0.5) / RASTER_SIZE) * spanW;
            roofZ[iy * RASTER_SIZE + ix] = sampleGround(mx, my);
        }
    }
    for (let bi = 0; bi < normalized.length; bi++) {
        const b = normalized[bi];
        const base = sampleGround(b.mx, b.my);
        const topZ = base + b.heightM;
        let bx0 = Infinity,
            by0 = Infinity,
            bx1 = -Infinity,
            by1 = -Infinity;
        for (const p of b.ringMetric) {
            if (p[0] < bx0) bx0 = p[0];
            if (p[0] > bx1) bx1 = p[0];
            if (p[1] < by0) by0 = p[1];
            if (p[1] > by1) by1 = p[1];
        }
        const ix0 = clamp(
                Math.floor(((bx0 - originX) / spanW) * RASTER_SIZE),
                0,
                RASTER_SIZE - 1,
            ),
            ix1 = clamp(
                Math.ceil(((bx1 - originX) / spanW) * RASTER_SIZE),
                0,
                RASTER_SIZE - 1,
            ),
            iy0 = clamp(
                Math.floor(((by0 - originY) / spanH) * RASTER_SIZE),
                0,
                RASTER_SIZE - 1,
            ),
            iy1 = clamp(
                Math.ceil(((by1 - originY) / spanH) * RASTER_SIZE),
                0,
                RASTER_SIZE - 1,
            );
        for (let iy = iy0; iy <= iy1; iy++) {
            const my = originY + ((iy + 0.5) / RASTER_SIZE) * spanH;
            for (let ix = ix0; ix <= ix1; ix++) {
                const mx = originX + ((ix + 0.5) / RASTER_SIZE) * spanW;
                if (
                    (ix === ix0 && ix === ix1 && iy === iy0 && iy === iy1) ||
                    pointInRing([mx, my], b.ringMetric)
                ) {
                    const cell = iy * RASTER_SIZE + ix;
                    if (topZ >= roofZ[cell]) {
                        roofZ[cell] = topZ;
                        unknownHeight[cell] = b.assumed ? 1 : 0;
                        bldgIdx[cell] = bi;
                    }
                    occupancy[cell] = 1;
                }
            }
        }
    }

    // Determine which of the 40×40 target cells lie inside the polygon and outdoors.
    const qualified = qualifyPlanningArea(polygon, vertices);
    const inPolygon = new Uint8Array(1600);
    for (const cell of qualified.cells) inPolygon[cell] = 1;
    const cellOutdoor = new Uint8Array(1600);
    const cellMx = new Float32Array(1600),
        cellMy = new Float32Array(1600),
        cellGround = new Float32Array(1600);
    for (let i = 0; i < 1600; i++) {
        const r = Math.floor(i / 40),
            c = i % 40;
        const mx = originX + (c + 0.5) * cellW,
            my = originY + (r + 0.5) * cellH;
        cellMx[i] = mx;
        cellMy[i] = my;
        cellGround[i] = sampleGround(mx, my);
        const rx = clamp(
                Math.floor(((mx - originX) / spanW) * RASTER_SIZE),
                0,
                RASTER_SIZE - 1,
            ),
            ry = clamp(
                Math.floor(((my - originY) / spanH) * RASTER_SIZE),
                0,
                RASTER_SIZE - 1,
            );
        cellOutdoor[i] =
            inPolygon[i] && occupancy[ry * RASTER_SIZE + rx] === 0 ? 1 : 0;
    }

    // Select spatially distributed realistic rooftop candidates across the ENTIRE polygon.
    // Very tall spires (> 45 m, e.g. cathedrals) are deprioritized when normal rooftops exist in the sector.
    const maxCandidates = options.onlyFixed
        ? 0
        : dynamicCandidateCount(maxNodes);
    const sectors = 6;
    const perSector = Math.max(
        1,
        Math.ceil(maxCandidates / (sectors * sectors)),
    );
    const ranked = normalized
        .map((b, index) => {
            const realisticRoof =
                b.heightM <= 26 ? 150 : b.heightM <= 40 ? 70 : 0;
            const effectiveHeight = Math.min(b.heightM, 24);
            return {
                b,
                index,
                score:
                    realisticRoof +
                    effectiveHeight * 3 +
                    Math.sqrt(Math.min(b.areaM2, 2500)),
            };
        })
        .sort((a, b) => b.score - a.score || a.b.id.localeCompare(b.b.id));
    const sectorCounts = new Map<string, number>();
    const chosen: { b: NormalizedBuilding; index: number }[] = [];
    const chosenSet = new Set<number>();
    for (const item of ranked) {
        if (chosen.length >= maxCandidates) break;
        const sx = clamp(
                Math.floor(((item.b.mx - originX) / spanW) * sectors),
                0,
                sectors - 1,
            ),
            sy = clamp(
                Math.floor(((item.b.my - originY) / spanH) * sectors),
                0,
                sectors - 1,
            );
        const key = `${sx}/${sy}`;
        const count = sectorCounts.get(key) ?? 0;
        if (count >= perSector) continue;
        sectorCounts.set(key, count + 1);
        chosen.push({ b: item.b, index: item.index });
        chosenSet.add(item.index);
    }
    // Fill polygon sectors that had no loaded Mapbox buildings (e.g. outer ring when zoomed in) with heuristic sites.
    if (chosen.length < maxCandidates) {
        const halfLng = 10 / mPerLng,
            halfLat = 10 / mPerLat;
        for (let sy = 0; sy < sectors && chosen.length < maxCandidates; sy++) {
            for (
                let sx = 0;
                sx < sectors && chosen.length < maxCandidates;
                sx++
            ) {
                const key = `${sx}/${sy}`;
                if (sectorCounts.has(key)) continue;
                const mx = originX + ((sx + 0.5) / sectors) * spanW,
                    my = originY + ((sy + 0.5) / sectors) * spanH;
                const lng = cLng + mx / mPerLng,
                    lat = cLat + my / mPerLat;
                if (!pointInPolygon([lng, lat], polygon)) continue;
                const ring: Point[] = [
                    [lng - halfLng, lat - halfLat],
                    [lng + halfLng, lat - halfLat],
                    [lng + halfLng, lat + halfLat],
                    [lng - halfLng, lat + halfLat],
                    [lng - halfLng, lat - halfLat],
                ];
                const site: NormalizedBuilding = {
                    id: `standort-${sx + 1}-${sy + 1}`,
                    ringWgs84: ring,
                    ringMetric: ring.map((p) => [
                        (p[0] - cLng) * mPerLng,
                        (p[1] - cLat) * mPerLat,
                    ]),
                    wgs84: [lng, lat],
                    mx,
                    my,
                    heightM: DEFAULT_BUILDING_HEIGHT_M,
                    assumed: true,
                    areaM2: 400,
                };
                const newIndex = normalized.length;
                normalized.push(site);
                sectorCounts.set(key, 1);
                chosen.push({ b: site, index: newIndex });
                chosenSet.add(newIndex);
            }
        }
    }
    if (chosen.length < Math.min(maxCandidates, ranked.length)) {
        const minSpacingM = 100;
        for (const item of ranked) {
            if (chosen.length >= maxCandidates) break;
            if (chosenSet.has(item.index)) continue;
            if (
                chosen.some(
                    (c) =>
                        Math.hypot(c.b.mx - item.b.mx, c.b.my - item.b.my) <
                        minSpacingM,
                )
            )
                continue;
            chosen.push({ b: item.b, index: item.index });
            chosenSet.add(item.index);
        }
        for (const item of ranked) {
            if (chosen.length >= maxCandidates) break;
            if (!chosenSet.has(item.index)) {
                chosen.push({ b: item.b, index: item.index });
                chosenSet.add(item.index);
            }
        }
    }

    // Existing nodes: snap to the roof they stand on, otherwise a small site at the
    // given point (e.g. a node of a neighbouring section just outside this polygon).
    const fixedIds = new Map<number, string>();
    fixedSites.forEach((site, k) => {
        const [lng, lat] = site.point,
            mx = (lng - cLng) * mPerLng,
            my = (lat - cLat) * mPerLat;
        if (
            mx < originX ||
            mx > originX + spanW ||
            my < originY ||
            my > originY + spanH
        )
            return;
        const index = normalized.findIndex((b) =>
            pointInRing(site.point, b.ringWgs84),
        );
        let slot = index >= 0 ? chosen.findIndex((c) => c.index === index) : -1;
        if (slot < 0) {
            const half = [6 / mPerLng, 6 / mPerLat],
                ring: Point[] = [
                    [lng - half[0], lat - half[1]],
                    [lng + half[0], lat - half[1]],
                    [lng + half[0], lat + half[1]],
                    [lng - half[0], lat + half[1]],
                    [lng - half[0], lat - half[1]],
                ];
            const b: NormalizedBuilding =
                index >= 0
                    ? normalized[index]
                    : {
                          id: site.label?.slice(0, 60) || `bestand-${k + 1}`,
                          ringWgs84: ring,
                          ringMetric: ring.map((p) => [
                              (p[0] - cLng) * mPerLng,
                              (p[1] - cLat) * mPerLat,
                          ]),
                          wgs84: site.point,
                          mx,
                          my,
                          heightM: clamp(
                              site.heightM ?? DEFAULT_BUILDING_HEIGHT_M,
                              2,
                              150,
                          ),
                          assumed: site.heightM === undefined,
                          areaM2: 144,
                      };
            // Negative index: a site without footprint in this raster.
            chosen.push({ b, index: index >= 0 ? index : -1 - k });
            slot = chosen.length - 1;
        }
        if (!fixedIds.has(slot)) fixedIds.set(slot, site.id);
    });

    // Build CNN 6×128 profiles + 16 scalar features for each candidate.
    const candidates: Candidate[] = [];
    const inputs: Record<string, PilotInputs> = {};
    const candidateMeta: {
        id: string;
        mx: number;
        my: number;
        absZ: number;
        bldgIndex: number;
    }[] = [];

    for (let ci = 0; ci < chosen.length; ci++) {
        signal.throwIfAborted();
        const { b, index: ownIndex } = chosen[ci];
        const id = fixedIds.get(ci) ?? crypto.randomUUID();
        const txGround = sampleGround(b.mx, b.my);
        const roofHeight = clamp(b.heightM + MAST_HEIGHT_M, 5, 150);
        const txZ = txGround + roofHeight;
        const masks = new Uint8Array(4800);
        const validCells: { cell: number; distance: number }[] = [];

        for (let cell = 0; cell < 1600; cell++) {
            if (!inPolygon[cell]) {
                masks[cell * 3] = 3; // OUTSIDE
                continue;
            }
            const rxX = cellMx[cell],
                rxY = cellMy[cell];
            const rxIx = clamp(
                    Math.floor(((rxX - originX) / spanW) * RASTER_SIZE),
                    0,
                    RASTER_SIZE - 1,
                ),
                rxIy = clamp(
                    Math.floor(((rxY - originY) / spanH) * RASTER_SIZE),
                    0,
                    RASTER_SIZE - 1,
                );
            if (
                occupancy[rxIy * RASTER_SIZE + rxIx] === 1 &&
                bldgIdx[rxIy * RASTER_SIZE + rxIx] !== ownIndex
            ) {
                masks[cell * 3] = 1; // INDOOR
                continue;
            }
            const dist = Math.hypot(rxX - b.mx, rxY - b.my);
            if (dist < 10 || dist > 1780) {
                masks[cell * 3] = 5; // UNSUPPORTED (outside CNN training distance range)
                continue;
            }
            masks[cell * 3] = 0; // VALID
            validCells.push({ cell, distance: dist });
        }

        // Safety fallback for very large regions (> 3.5 km cell spacing): evaluate nearest cell in-domain.
        if (!validCells.length && qualified.cells.length) {
            let bestCell = qualified.cells[0],
                bestDist = Infinity;
            for (const cell of qualified.cells) {
                const dist = Math.hypot(
                    cellMx[cell] - b.mx,
                    cellMy[cell] - b.my,
                );
                if (dist < bestDist) {
                    bestDist = dist;
                    bestCell = cell;
                }
            }
            masks[bestCell * 3] = 0;
            validCells.push({
                cell: bestCell,
                distance: clamp(bestDist, 50, 1700),
            });
        }

        const count = validCells.length;
        const profiles = new Float32Array(count * 768);
        const features = new Float32Array(count * 16);
        const indices = new Int32Array(count);

        for (let row = 0; row < count; row++) {
            const { cell, distance } = validCells[row];
            indices[row] = cell;
            const rxX = cellMx[cell],
                rxY = cellMy[cell],
                rxZ = cellGround[cell] + RX_HEIGHT_M;
            const pBase = row * 768;

            let maxV = -Infinity,
                roofEdgeV = -Infinity,
                minClearance = Infinity;
            let bldgTransitions = 0,
                prevNonOwnBldg = -2;
            let exitIndex = PROFILE_LENGTH - 1,
                foundExit = false;
            let sumBuilt = 0,
                sumBlockedFresnel = 0,
                sumUnknown = 0,
                sumExcess = 0,
                maxExcess = -Infinity;
            let firstClearance = 2.0;

            for (let k = 0; k < PROFILE_LENGTH; k++) {
                const s = k / (PROFILE_LENGTH - 1);
                const x = b.mx + (rxX - b.mx) * s,
                    y = b.my + (rxY - b.my) * s,
                    z = txZ + (rxZ - txZ) * s;
                const g = sampleGround(x, y);
                const ix = clamp(
                        Math.floor(((x - originX) / spanW) * RASTER_SIZE),
                        0,
                        RASTER_SIZE - 1,
                    ),
                    iy = clamp(
                        Math.floor(((y - originY) / spanH) * RASTER_SIZE),
                        0,
                        RASTER_SIZE - 1,
                    );
                const rCell = iy * RASTER_SIZE + ix;
                const built = occupancy[rCell],
                    assumed = unknownHeight[rCell];
                const roof = built ? roofZ[rCell] : g;
                const clearance = z - roof;
                const fresnel = Math.sqrt(
                    WAVELENGTH_M * distance * s * (1 - s),
                );
                if (k === 0) firstClearance = clearance;
                if (!foundExit && built === 0) {
                    exitIndex = k;
                    foundExit = true;
                }
                sumBuilt += built;
                sumUnknown += assumed;
                if (clearance < 0.6 * fresnel) sumBlockedFresnel++;
                const excess = -clearance;
                sumExcess += excess;
                if (excess > maxExcess) maxExcess = excess;

                profiles[pBase + k] = clamp((z - g) / 50, -4, 4);
                profiles[pBase + 128 + k] = clamp(clearance / 50, -4, 4);
                profiles[pBase + 256 + k] = built;
                profiles[pBase + 384 + k] = assumed;
                profiles[pBase + 512 + k] =
                    clamp(clearance / Math.max(fresnel, 0.5), -5, 5) / 5;
                profiles[pBase + 640 + k] = s;
            }

            // Fine 5 m ray march matching environment.py (catches narrow buildings & roof-edge diffraction).
            const fineSteps = clamp(Math.ceil(distance / 5), 128, 360);
            for (let k = 1; k < fineSteps; k++) {
                const s = k / fineSteps;
                const dAlong = clamp(distance * s, 0.01, distance - 0.01);
                const x = b.mx + (rxX - b.mx) * s,
                    y = b.my + (rxY - b.my) * s,
                    z = txZ + (rxZ - txZ) * s;
                const g = sampleGround(x, y);
                const ix = clamp(
                        Math.floor(((x - originX) / spanW) * RASTER_SIZE),
                        0,
                        RASTER_SIZE - 1,
                    ),
                    iy = clamp(
                        Math.floor(((y - originY) / spanH) * RASTER_SIZE),
                        0,
                        RASTER_SIZE - 1,
                    );
                const rCell = iy * RASTER_SIZE + ix;
                const built = occupancy[rCell],
                    obstacleId = bldgIdx[rCell];
                const factor = Math.sqrt(
                    (2 * distance) /
                        (WAVELENGTH_M * dAlong * (distance - dAlong)),
                );
                const gClear = z - g;
                const gV = -gClear * factor;
                if (gV > maxV) maxV = gV;
                if (gClear < minClearance) minClearance = gClear;
                if (built) {
                    const clearance = z - roofZ[rCell];
                    const rV = -clearance * factor;
                    if (rV > maxV) maxV = rV;
                    if (clearance < minClearance) minClearance = clearance;
                    if (obstacleId === ownIndex) {
                        if (rV > roofEdgeV) roofEdgeV = rV;
                    } else if (obstacleId !== prevNonOwnBldg) {
                        bldgTransitions++;
                        prevNonOwnBldg = obstacleId;
                    }
                } else {
                    prevNonOwnBldg = -2;
                }
            }

            const fBase = row * 16;
            features[fBase + 0] = Math.log10(distance);
            features[fBase + 1] = FREQUENCY_HZ / 1e9;
            features[fBase + 2] = roofHeight;
            features[fBase + 3] = RX_HEIGHT_M;
            features[fBase + 4] = Math.min(51, bldgTransitions);
            features[fBase + 5] = knifeEdgeLossDb(maxV);
            features[fBase + 6] = Number.isFinite(minClearance)
                ? minClearance
                : 0;
            features[fBase + 7] = knifeEdgeLossDb(roofEdgeV);
            features[fBase + 8] = freeSpacePathLossDb(distance);
            features[fBase + 9] = Math.max(0.2, firstClearance);
            features[fBase + 10] = exitIndex / (PROFILE_LENGTH - 1);
            features[fBase + 11] = sumBuilt / PROFILE_LENGTH;
            features[fBase + 12] = sumBlockedFresnel / PROFILE_LENGTH;
            features[fBase + 13] = maxExcess;
            features[fBase + 14] = sumExcess / PROFILE_LENGTH;
            features[fBase + 15] = sumUnknown / PROFILE_LENGTH;
        }

        const files = {
            "profiles.f32": {
                bytes: profiles.byteLength,
                sha256: await sourceDigest(profiles.buffer as ArrayBuffer),
            },
            "features.f32": {
                bytes: features.byteLength,
                sha256: await sourceDigest(features.buffer as ArrayBuffer),
            },
            "indices.i32": {
                bytes: indices.byteLength,
                sha256: await sourceDigest(indices.buffer as ArrayBuffer),
            },
            "masks.u8": {
                bytes: masks.byteLength,
                sha256: await sourceDigest(masks.buffer as ArrayBuffer),
            },
        };

        candidates.push({
            id,
            building_id: b.id,
            x: toLegacyX(b.mx),
            y: toLegacyY(b.my),
            wgs84: b.wgs84,
            absolute_elevation_m: txZ,
            roof_height_m: roofHeight,
            building_height_m: b.heightM,
            footprint_m2: b.areaM2,
            eligible: true,
            profile_count: count,
            files,
            footprint_wgs84: {
                type: "Polygon",
                coordinates: [b.ringWgs84],
            },
        });
        inputs[id] = { profiles, features, indices, masks };
        candidateMeta.push({
            id,
            mx: b.mx,
            my: b.my,
            absZ: txZ,
            bldgIndex: ownIndex,
        });
        onProgress?.(ci + 1, chosen.length);
    }

    // Build analytical provisional roof-to-roof links (rooftop mast clearance, coarse-raster aliasing guarded).
    const endpointClearM = Math.max(
        20,
        (Math.max(spanW, spanH) / RASTER_SIZE) * 1.6,
    );
    const links: MeshLink[] = [];
    for (let i = 0; i < candidateMeta.length; i++) {
        for (let j = 0; j < candidateMeta.length; j++) {
            if (i === j) continue;
            const a = candidateMeta[i],
                b = candidateMeta[j];
            const dist = Math.max(1, Math.hypot(b.mx - a.mx, b.my - a.my));
            let maxV = -Infinity;
            const steps = 64;
            for (let k = 1; k < steps; k++) {
                const s = k / steps;
                const dAlong = clamp(dist * s, 0.01, dist - 0.01);
                const x = a.mx + (b.mx - a.mx) * s,
                    y = a.my + (b.my - a.my) * s,
                    z = a.absZ + (b.absZ - a.absZ) * s;
                const ix = clamp(
                        Math.floor(((x - originX) / spanW) * RASTER_SIZE),
                        0,
                        RASTER_SIZE - 1,
                    ),
                    iy = clamp(
                        Math.floor(((y - originY) / spanH) * RASTER_SIZE),
                        0,
                        RASTER_SIZE - 1,
                    );
                const rCell = iy * RASTER_SIZE + ix;
                const obstacle = bldgIdx[rCell];
                const nearEndpoint =
                    dAlong < endpointClearM || dist - dAlong < endpointClearM;
                const h =
                    !nearEndpoint &&
                    occupancy[rCell] &&
                    obstacle !== a.bldgIndex &&
                    obstacle !== b.bldgIndex
                        ? roofZ[rCell]
                        : sampleGround(x, y);
                const v =
                    -(z - h) *
                    Math.sqrt(
                        (2 * dist) / (WAVELENGTH_M * dAlong * (dist - dAlong)),
                    );
                if (v > maxV) maxV = v;
            }
            const diffLoss = Math.min(knifeEdgeLossDb(maxV), 22);
            const fspl = freeSpacePathLossDb(dist);
            const excess =
                10 * (ROOF_LINK_EXPONENT - 2) * Math.log10(Math.max(dist, 1));
            const loss = fspl + excess + diffLoss;
            const margin = budget.txPowerDbm - loss - budget.sensitivityDbm;
            const feasibility = linkFeasibility(dist, margin, budget);
            links.push({
                source: a.id,
                target: b.id,
                distance_m: dist,
                path_loss_db: loss,
                margin_db: margin,
                feasibility,
                reasons: [],
            });
        }
    }

    // Build building-proxy targets so buildingCoverage / footprint_area goals work natively.
    const proxyTargetsList: BuildingProxyTarget[] = [];
    for (const b of normalized) {
        const col = clamp(Math.floor(((b.mx - originX) / spanW) * 40), 0, 39),
            row = clamp(Math.floor(((b.my - originY) / spanH) * 40), 0, 39);
        let nearest: number | null = null,
            bestDist = Infinity;
        for (let dr = -2; dr <= 2; dr++) {
            for (let dc = -2; dc <= 2; dc++) {
                const rr = row + dr,
                    cc = col + dc;
                if (rr < 0 || rr >= 40 || cc < 0 || cc >= 40) continue;
                const idx = rr * 40 + cc;
                if (!cellOutdoor[idx]) continue;
                const d = Math.hypot(cellMx[idx] - b.mx, cellMy[idx] - b.my);
                if (d < bestDist) {
                    bestDist = d;
                    nearest = idx;
                }
            }
        }
        if (nearest === null && inPolygon[row * 40 + col])
            nearest = row * 40 + col;
        proxyTargetsList.push({
            id: b.id,
            x: toLegacyX(b.mx),
            y: toLegacyY(b.my),
            cell: nearest,
            area_m2: Math.min(b.areaM2, 1e6),
        });
    }

    const verticesSha = await sourceDigest(vertices.buffer as ArrayBuffer);
    const buildingsSha = await sourceDigest(
        new TextEncoder().encode(
            JSON.stringify(
                normalized.map((b) => [b.id, b.mx, b.my, b.heightM]),
            ),
        ).buffer as ArrayBuffer,
    );
    const terrainSha = await sourceDigest(terrain.grid.buffer as ArrayBuffer);
    const datasetSha = await sourceDigest(
        new TextEncoder().encode(
            `${buildingsSha}:${terrainSha}:${terrain.source}:${usedSyntheticSites}`,
        ).buffer as ArrayBuffer,
    );

    const packet: MeshPacket = {
        schema: "meshnetwork-browser-mesh-v1",
        grid: { rows: 40, columns: 40, cell_size_m: 50 },
        model_sha256: MODEL_GRAPH_SHA256,
        metadata_sha256: MODEL_METADATA_SHA256,
        geometry_sha256: datasetSha,
        source_hashes: {
            buildings: buildingsSha,
            terrain: terrainSha,
            dataset: datasetSha,
        },
        profile: "berlin-medium-fast-prior-v2",
        profile_sha256: FROZEN_PROFILE_SHA256,
        budget_db: EVALUATION_BUDGET_DB,
        link_origin: "analytical_provisional",
        coverage_origin: "frozen_cnn_outdoor_rx1.5",
        candidates,
        links,
        gnn_model: { bytes: GNN_MODEL_BYTES, sha256: FROZEN_GNN_SHA256 },
        vertices: { bytes: vertices.byteLength, sha256: verticesSha },
        field_validated: false,
        development_only: true,
        building_proxy: {
            schema: "meshnetwork_equal_building_proxy_v1",
            assumption: BUILDING_PROXY_ASSUMPTION,
            coverage_reference:
                "nearest_outdoor_50m_cell_within_50m_of_footprint",
            source_sha256: buildingsSha,
            grid_version: "berlin-2km-50m-v1",
            field_validated: false,
            targets: proxyTargetsList,
            sha256: buildingsSha,
        },
    };

    const terrainLabel =
        terrain.source === "mapbox_dem"
            ? "Mapbox-DEM"
            : terrain.source === "copernicus_dem"
              ? "Copernicus-DEM"
              : "Flachgelände-Heuristik";
    const label = usedSyntheticSites
        ? `Heuristische Standorte + ${terrainLabel} · dynamische CNN-Profile`
        : `Mapbox-Gebäude + ${terrainLabel} · dynamische CNN-Profile`;

    const caseSha = await sourceDigest(
        new TextEncoder().encode(
            `${verticesSha}:${datasetSha}:${candidates.map((c) => c.id).join(",")}`,
        ).buffer as ArrayBuffer,
    );

    return {
        schema: PREPARED_SOURCE_SCHEMA,
        packet,
        vertices,
        inputs,
        source: {
            label,
            crs: "local-metric-v1",
            origin_m: [originX, originY],
        },
        sha256: caseSha,
    };
}
