import {
    pointInPolygon,
    pointInRing,
    validatePlanningPolygon,
} from "./planning-area";
import type { PlanningPolygon } from "./planning-area";

export const OSM_ENDPOINT = "https://overpass.private.coffee/api/interpreter";
export const OSM_MAX_BBOX_KM2 = 100;
const MAX_BYTES = 12 * 1024 * 1024;
const MAX_ELEMENTS = 30000;
const MAX_BUILDINGS = 12000;
const MAX_POINTS = 200000;
type Point = [number, number];
type Rings = Point[][];
export type OsmBuilding = {
    type: "Feature";
    id: string;
    properties: {
        osm_id: string;
        source: "OpenStreetMap";
        radio_qualified: false;
        height_m: number | null;
        height_source: "osm_tag_unverified" | "unknown";
    };
    geometry: { type: "MultiPolygon"; coordinates: Rings[] };
};
export type OsmBuildings = {
    type: "FeatureCollection";
    features: OsmBuilding[];
    status: "ready" | "partial";
    skipped: number;
    timestamp: string | null;
    fetchedAt: number;
    bytes: number;
};
export class OsmError extends Error {
    code:
        | "area_too_large"
        | "dateline"
        | "response_limit"
        | "incomplete"
        | "invalid"
        | "unavailable"
        | "timeout";
    constructor(code: OsmError["code"]) {
        super(code);
        this.code = code;
    }
}
export function osmQuery(polygon: PlanningPolygon) {
    validatePlanningPolygon(polygon);
    const ring = polygon.coordinates[0];
    const lng = ring.map((p) => p[0]),
        lat = ring.map((p) => p[1]);
    const west = Math.min(...lng),
        east = Math.max(...lng),
        south = Math.min(...lat),
        north = Math.max(...lat);
    if (east - west > 180) throw new OsmError("dateline");
    // A bounding box is a query budget, NOT a clipped or substituted planning area.
    const km2 =
        6371 ** 2 *
        (((east - west) * Math.PI) / 180) *
        (Math.sin((north * Math.PI) / 180) - Math.sin((south * Math.PI) / 180));
    if (km2 > OSM_MAX_BBOX_KM2) throw new OsmError("area_too_large");
    const bbox = [south, west, north, east].join(",");
    return `[out:json][timeout:35][maxsize:33554432];(way["building"]["building"!="no"](${bbox});relation["building"]["building"!="no"](${bbox}););out body geom;`;
}
const same = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1];
function points(value: unknown): Point[] {
    if (!Array.isArray(value) || value.length < 2 || value.length > 20000)
        throw new OsmError("invalid");
    return value.map((p) => {
        if (
            !p ||
            !Number.isFinite(p.lon) ||
            !Number.isFinite(p.lat) ||
            Math.abs(p.lon) > 180 ||
            Math.abs(p.lat) > 90
        )
            throw new OsmError("invalid");
        return [p.lon, p.lat];
    });
}
function checkedRing(ring: Point[]): Point[] {
    // Never invent closure for a truncated way or relation.
    if (ring.length < 4 || ring.length > 2000 || !same(ring[0], ring.at(-1)!))
        throw new OsmError("invalid");
    const area = ring
        .slice(1)
        .reduce((s, b, i) => s + ring[i][0] * b[1] - b[0] * ring[i][1], 0);
    if (
        Math.abs(area) < 1e-14 ||
        ring.slice(1).some((b, i) => same(ring[i], b))
    )
        throw new OsmError("invalid");
    for (let i = 1; i < ring.length; i++)
        for (let j = i + 2; j < ring.length; j++) {
            if (i === 1 && j === ring.length - 1) continue;
            if (segmentsMeet(ring[i - 1], ring[i], ring[j - 1], ring[j]))
                throw new OsmError("invalid");
        }
    return ring;
}
function stitch(parts: Point[][]): Point[][] {
    const pending = parts.map((p) => [...p]),
        rings: Point[][] = [];
    while (pending.length) {
        const ring = pending.pop()!;
        while (!same(ring[0], ring.at(-1)!)) {
            const matches = pending
                .map((p, i) => ({ p, i }))
                .filter(
                    ({ p }) =>
                        same(p[0], ring.at(-1)!) ||
                        same(p.at(-1)!, ring.at(-1)!),
                );
            if (matches.length !== 1) throw new OsmError("invalid");
            const { p, i } = matches[0];
            pending.splice(i, 1);
            const oriented = same(p[0], ring.at(-1)!) ? p : [...p].reverse();
            ring.push(...oriented.slice(1));
            if (ring.length > 20000) throw new OsmError("response_limit");
        }
        rings.push(checkedRing(ring));
    }
    return rings;
}
const side = (a: Point, b: Point, c: Point) =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
function segmentsMeet(a: Point, b: Point, c: Point, d: Point) {
    return (
        Math.max(a[0], b[0]) >= Math.min(c[0], d[0]) &&
        Math.max(c[0], d[0]) >= Math.min(a[0], b[0]) &&
        Math.max(a[1], b[1]) >= Math.min(c[1], d[1]) &&
        Math.max(c[1], d[1]) >= Math.min(a[1], b[1]) &&
        side(a, b, c) * side(a, b, d) <= 0 &&
        side(c, d, a) * side(c, d, b) <= 0
    );
}
function ringsMeet(a: Point[], b: Point[]) {
    for (let i = 1; i < a.length; i++)
        for (let j = 1; j < b.length; j++)
            if (segmentsMeet(a[i - 1], a[i], b[j - 1], b[j])) return true;
    return false;
}
function overlaps(rings: Rings, polygon: PlanningPolygon) {
    const query = polygon.coordinates[0],
        outer = rings[0];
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
            if (segmentsMeet(outer[i - 1], outer[i], query[j - 1], query[j]))
                return true;
    return false;
}
type Element = {
    type: string;
    id: number;
    tags?: Record<string, string>;
    geometry?: unknown;
    members?: { type: string; ref: number; role: string; geometry?: unknown }[];
};
export function normalizeOsmBuildings(
    value: unknown,
    polygon: PlanningPolygon,
    bytes = 0,
): OsmBuildings {
    validatePlanningPolygon(polygon);
    const data = value as {
        elements?: Element[];
        remark?: unknown;
        osm3s?: { timestamp_osm_base?: unknown };
    };
    if (!data || data.remark) throw new OsmError("incomplete");
    if (!Array.isArray(data.elements)) throw new OsmError("invalid");
    if (data.elements.length > MAX_ELEMENTS)
        throw new OsmError("response_limit");
    const unique = new Map<string, Element>();
    let skipped = 0,
        pointCount = 0;
    for (const e of data.elements) {
        if (
            !e ||
            !["way", "relation"].includes(e.type) ||
            !Number.isSafeInteger(e.id) ||
            e.id <= 0
        ) {
            skipped++;
            continue;
        }
        const id = `${e.type}/${e.id}`;
        if (unique.has(id)) throw new OsmError("invalid");
        unique.set(id, e);
    }
    const includedWays = new Set<number>(),
        features: OsmBuilding[] = [];
    const add = (e: Element, polygons: Rings[]) => {
        pointCount += polygons.reduce(
            (s, p) => s + p.reduce((n, r) => n + r.length, 0),
            0,
        );
        if (pointCount > MAX_POINTS || features.length >= MAX_BUILDINGS)
            throw new OsmError("response_limit");
        if (!polygons.some((p) => overlaps(p, polygon))) return;
        const raw = e.tags?.height;
        const height =
            typeof raw === "string" && /^\d+(\.\d+)?\s*(m)?$/.test(raw.trim())
                ? Number.parseFloat(raw)
                : NaN;
        const height_m = height > 0 && height <= 1000 ? height : null;
        features.push({
            type: "Feature",
            id: `osm/${e.type}/${e.id}`,
            properties: {
                osm_id: `${e.type}/${e.id}`,
                source: "OpenStreetMap",
                radio_qualified: false,
                height_m,
                height_source:
                    height_m === null ? "unknown" : "osm_tag_unverified",
            },
            geometry: { type: "MultiPolygon", coordinates: polygons },
        });
    };
    // Relations first: count a successfully assembled main building once, not again for member ways.
    for (const e of unique.values()) {
        if (
            e.type !== "relation" ||
            !e.tags?.building ||
            e.tags.building === "no"
        )
            continue;
        try {
            if (
                e.tags.type !== "multipolygon" ||
                !Array.isArray(e.members) ||
                !e.members.length ||
                e.members.length > 2000
            )
                throw new OsmError("invalid");
            const outers: Point[][] = [],
                inners: Point[][] = [];
            for (const m of e.members) {
                if (m.type === "node" && m.role === "label") continue;
                if (
                    m.type !== "way" ||
                    !["outer", "inner", ""].includes(m.role)
                )
                    throw new OsmError("invalid");
                (m.role === "inner" ? inners : outers).push(points(m.geometry));
            }
            const polygons = stitch(outers).map((r) => [r]);
            if (!polygons.length) throw new OsmError("invalid");
            for (let i = 0; i < polygons.length; i++)
                for (let j = i + 1; j < polygons.length; j++) {
                    const a = polygons[i][0],
                        b = polygons[j][0];
                    if (
                        ringsMeet(a, b) ||
                        pointInRing(a[0], b) ||
                        pointInRing(b[0], a)
                    )
                        throw new OsmError("invalid");
                }
            for (const hole of stitch(inners)) {
                const parents = polygons.filter(([outer]) =>
                    hole.slice(0, -1).every((p) => pointInRing(p, outer)),
                );
                if (parents.length !== 1) throw new OsmError("invalid");
                if (
                    parents[0].some(
                        (r, index) =>
                            ringsMeet(r, hole) ||
                            (index > 0 &&
                                (pointInRing(r[0], hole) ||
                                    pointInRing(hole[0], r))),
                    )
                )
                    throw new OsmError("invalid");
                parents[0].push(hole);
            }
            add(e, polygons);
            for (const m of e.members)
                if (m.type === "way") includedWays.add(m.ref);
        } catch (error) {
            if (error instanceof OsmError && error.code === "response_limit")
                throw error;
            skipped++;
        }
    }
    for (const e of unique.values()) {
        if (
            e.type !== "way" ||
            includedWays.has(e.id) ||
            !e.tags?.building ||
            e.tags.building === "no"
        )
            continue;
        try {
            add(e, [[checkedRing(points(e.geometry))]]);
        } catch (error) {
            if (error instanceof OsmError && error.code === "response_limit")
                throw error;
            skipped++;
        }
    }
    const stamp = data.osm3s?.timestamp_osm_base;
    return {
        type: "FeatureCollection",
        features,
        status: skipped ? "partial" : "ready",
        skipped,
        timestamp:
            typeof stamp === "string" && Number.isFinite(Date.parse(stamp))
                ? stamp
                : null,
        fetchedAt: Date.now(),
        bytes,
    };
}

async function limitedJson(response: Response, signal: AbortSignal) {
    if (Number(response.headers.get("content-length")) > MAX_BYTES)
        throw new OsmError("response_limit");
    const reader = response.body?.getReader();
    if (!reader) throw new OsmError("invalid");
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    try {
        while (true) {
            signal.throwIfAborted();
            const next = await reader.read();
            if (next.done) break;
            bytes += next.value.byteLength;
            if (bytes > MAX_BYTES) throw new OsmError("response_limit");
            chunks.push(next.value);
        }
    } catch (error) {
        await reader.cancel().catch(() => {});
        throw error;
    } finally {
        reader.releaseLock();
    }
    const buffer = new Uint8Array(bytes);
    let offset = 0;
    for (const chunk of chunks) {
        buffer.set(chunk, offset);
        offset += chunk.byteLength;
    }
    try {
        return {
            value: JSON.parse(new TextDecoder().decode(buffer)) as unknown,
            bytes,
        };
    } catch {
        throw new OsmError("invalid");
    }
}
/** Per-planner memory cache. No IndexedDB, credentials, global store, or RF/model inputs. */
export class OsmBuildingResource {
    private cache = new Map<string, OsmBuildings>();
    private active?: AbortController;
    private nextRequestAt = 0;
    private request: typeof fetch;
    private cooldownMs: number;
    constructor(
        request: typeof fetch = (input, init) => fetch(input, init),
        cooldownMs = 2000,
    ) {
        this.request = request;
        this.cooldownMs = cooldownMs;
    }
    cancel() {
        this.active?.abort();
        this.active = undefined;
    }
    clear() {
        this.cancel();
        this.cache.clear();
    }
    async load(
        polygon: PlanningPolygon,
        signal: AbortSignal,
    ): Promise<OsmBuildings> {
        const query = osmQuery(polygon),
            key = JSON.stringify(polygon);
        signal.throwIfAborted();
        const cached = this.cache.get(key);
        if (cached && Date.now() - cached.fetchedAt < 10 * 60 * 1000)
            return cached;
        this.cancel();
        const controller = new AbortController();
        this.active = controller;
        const abort = () => controller.abort();
        signal.addEventListener("abort", abort, { once: true });
        let timedOut = false;
        const timer = setTimeout(() => {
            timedOut = true;
            controller.abort();
        }, 45000);
        try {
            const wait = Math.max(0, this.nextRequestAt - Date.now());
            if (wait)
                await new Promise<void>((resolve, reject) => {
                    const stop = () => {
                        clearTimeout(delay);
                        reject(new DOMException("Aborted", "AbortError"));
                    };
                    const delay = setTimeout(() => {
                        controller.signal.removeEventListener("abort", stop);
                        resolve();
                    }, wait);
                    controller.signal.addEventListener("abort", stop, {
                        once: true,
                    });
                });
            controller.signal.throwIfAborted();
            this.nextRequestAt = Date.now() + this.cooldownMs;
            const response = await this.request(OSM_ENDPOINT, {
                method: "POST",
                body: new URLSearchParams({ data: query }),
                credentials: "omit",
                referrerPolicy: "no-referrer",
                signal: controller.signal,
            });
            controller.signal.throwIfAborted();
            if (!response.ok) throw new OsmError("unavailable");
            const { value, bytes } = await limitedJson(
                response,
                controller.signal,
            );
            controller.signal.throwIfAborted();
            const result = normalizeOsmBuildings(value, polygon, bytes);
            // Partial responses remain visible but are never treated as cached complete source data.
            if (result.status === "ready") {
                this.cache.delete(key);
                this.cache.set(key, result);
                while (
                    this.cache.size > 4 ||
                    [...this.cache.values()].reduce((s, r) => s + r.bytes, 0) >
                        24 * 1024 * 1024
                )
                    this.cache.delete(this.cache.keys().next().value!);
            }
            return result;
        } catch (error) {
            if (timedOut) throw new OsmError("timeout");
            if (controller.signal.aborted)
                throw new DOMException("Aborted", "AbortError");
            if (error instanceof OsmError) throw error;
            throw new OsmError("unavailable");
        } finally {
            clearTimeout(timer);
            signal.removeEventListener("abort", abort);
            if (this.active === controller) this.active = undefined;
        }
    }
}
