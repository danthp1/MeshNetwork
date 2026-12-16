/**
 * Loads complete building footprints for a planning polygon straight from
 * Mapbox Streets v8 z16 vector tiles, independent of the visible map zoom.
 * Below z15 the style's tiles omit most small buildings, which starved the
 * dynamic CNN/GNN source. Minimal Mapbox Vector Tile (MVT) decoding: only the
 * `building` layer, polygons, id and scalar properties.
 */
import {
    mapboxBuildingTileBatch,
    mapboxBuildingsInPolygon,
} from "./mapbox-buildings";
import type { MapboxBuildingTile } from "./mapbox-buildings";
import type { PlanningPolygon } from "./planning-area";

type Point = [number, number];
export type TileBuilding = {
    id?: string | number;
    properties: Record<string, unknown>;
    geometry: { type: "Polygon" | "MultiPolygon"; coordinates: unknown };
};

class Reader {
    pos = 0;
    readonly buf: Uint8Array;
    readonly end: number;
    constructor(buf: Uint8Array, end = buf.length) {
        this.buf = buf;
        this.end = end;
    }
    varint(): number {
        let result = 0,
            shift = 0,
            byte: number;
        do {
            if (this.pos >= this.end) throw new Error("mvt_truncated");
            byte = this.buf[this.pos++];
            result += (byte & 0x7f) * 2 ** shift;
            shift += 7;
        } while (byte & 0x80 && shift < 64);
        return result;
    }
    bytes(): Uint8Array {
        const length = this.varint(),
            start = this.pos;
        this.pos += length;
        if (this.pos > this.end) throw new Error("mvt_truncated");
        return this.buf.subarray(start, this.pos);
    }
    skip(wire: number) {
        if (wire === 0) this.varint();
        else if (wire === 1) this.pos += 8;
        else if (wire === 2) this.pos += this.varint();
        else if (wire === 5) this.pos += 4;
        else throw new Error("mvt_wiretype");
    }
}
const text = new TextDecoder();
const zigzag = (n: number) => (n % 2 ? -(n + 1) / 2 : n / 2);
const packed = (bytes: Uint8Array) => {
    const r = new Reader(bytes),
        out: number[] = [];
    while (r.pos < r.end) out.push(r.varint());
    return out;
};
function value(bytes: Uint8Array): unknown {
    const r = new Reader(bytes);
    let v: unknown = null;
    while (r.pos < r.end) {
        const tag = r.varint(),
            field = tag >> 3,
            wire = tag & 7;
        const view = new DataView(bytes.buffer, bytes.byteOffset + r.pos);
        if (field === 1) v = text.decode(r.bytes());
        else if (field === 2) {
            v = view.getFloat32(0, true);
            r.pos += 4;
        } else if (field === 3) {
            v = view.getFloat64(0, true);
            r.pos += 8;
        } else if (field === 4 || field === 5) v = r.varint();
        else if (field === 6) v = zigzag(r.varint());
        else if (field === 7) v = r.varint() !== 0;
        else r.skip(wire);
    }
    return v;
}
const signedArea = (ring: Point[]) => {
    let sum = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
        sum += (ring[j][0] - ring[i][0]) * (ring[i][1] + ring[j][1]);
    return sum;
};
/** Decodes the polygons of one layer from a raw (already gunzipped) MVT buffer. */
export function decodeMvtLayer(
    buffer: ArrayBuffer | Uint8Array,
    layerName: string,
    tile: { x: number; y: number; z: number },
): TileBuilding[] {
    const bytes =
        buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const tileReader = new Reader(bytes),
        result: TileBuilding[] = [];
    while (tileReader.pos < tileReader.end) {
        const tag = tileReader.varint();
        if (tag >> 3 !== 3 || (tag & 7) !== 2) {
            tileReader.skip(tag & 7);
            continue;
        }
        const layer = new Reader(tileReader.bytes());
        let name = "",
            extent = 4096;
        const keys: string[] = [],
            values: unknown[] = [],
            features: Uint8Array[] = [];
        while (layer.pos < layer.end) {
            const t = layer.varint(),
                field = t >> 3;
            if (field === 1) name = text.decode(layer.bytes());
            else if (field === 2) features.push(layer.bytes());
            else if (field === 3) keys.push(text.decode(layer.bytes()));
            else if (field === 4) values.push(value(layer.bytes()));
            else if (field === 5) extent = layer.varint();
            else layer.skip(t & 7);
        }
        if (name !== layerName) continue;
        const n = 2 ** tile.z;
        const toLngLat = (px: number, py: number): Point => {
            const lng = ((tile.x + px / extent) / n) * 360 - 180,
                yy = Math.PI * (1 - (2 * (tile.y + py / extent)) / n);
            return [lng, (Math.atan(Math.sinh(yy)) * 180) / Math.PI];
        };
        for (const featureBytes of features) {
            const f = new Reader(featureBytes);
            let id: number | undefined,
                type = 0,
                tags: number[] = [],
                geometry: number[] = [];
            while (f.pos < f.end) {
                const t = f.varint(),
                    field = t >> 3;
                if (field === 1) id = f.varint();
                else if (field === 2) tags = packed(f.bytes());
                else if (field === 3) type = f.varint();
                else if (field === 4) geometry = packed(f.bytes());
                else f.skip(t & 7);
            }
            if (type !== 3) continue;
            const rings: Point[][] = [];
            let x = 0,
                y = 0,
                ring: Point[] = [];
            for (let i = 0; i < geometry.length;) {
                const command = geometry[i] & 7,
                    count = geometry[i++] >> 3;
                if (command === 7) {
                    if (ring.length >= 3) rings.push(ring);
                    ring = [];
                    continue;
                }
                for (let k = 0; k < count && i + 1 < geometry.length; k++) {
                    x += zigzag(geometry[i++]);
                    y += zigzag(geometry[i++]);
                    if (command === 1 && ring.length) {
                        if (ring.length >= 3) rings.push(ring);
                        ring = [];
                    }
                    ring.push([x, y]);
                }
            }
            // Exterior rings have positive area in tile space (y down); holes follow them.
            const polygons: Point[][][] = [];
            for (const r of rings) {
                const closed = [...r, r[0]].map(([px, py]) => toLngLat(px, py));
                if (signedArea(r) < 0 && polygons.length)
                    polygons.at(-1)!.push(closed);
                else polygons.push([closed]);
            }
            if (!polygons.length) continue;
            const properties: Record<string, unknown> = {};
            for (let i = 0; i + 1 < tags.length; i += 2)
                if (keys[tags[i]] !== undefined)
                    properties[keys[tags[i]]] = values[tags[i + 1]];
            result.push({
                ...(id !== undefined ? { id } : {}),
                properties,
                geometry:
                    polygons.length === 1
                        ? { type: "Polygon", coordinates: polygons[0] }
                        : { type: "MultiPolygon", coordinates: polygons },
            });
        }
    }
    return result;
}

export type PolygonBuildingLoad = {
    buildings: ReturnType<typeof mapboxBuildingsInPolygon>;
    tilesLoaded: number;
    tilesTotal: number;
    complete: boolean;
};
/** Fetches every z16 building tile overlapping the polygon (bounded) and merges footprints. */
export async function loadPolygonBuildings(
    polygon: PlanningPolygon,
    token: string,
    signal: AbortSignal,
    onProgress?: (loaded: number, total: number) => void,
    fetcher: typeof fetch = fetch,
): Promise<PolygonBuildingLoad> {
    const tiles: MapboxBuildingTile[] = [];
    let total = 0,
        exact = true;
    for (let page = 0; ; page++) {
        const batch = mapboxBuildingTileBatch(polygon, page, 128, 16);
        total = batch.total;
        exact = batch.complete;
        tiles.push(...batch.tiles);
        if (tiles.length >= total || !batch.tiles.length || tiles.length >= 512)
            break;
    }
    const parts = new Map<string, TileBuilding[]>();
    let loaded = 0,
        next = 0;
    const worker = async () => {
        while (next < tiles.length) {
            const tile = tiles[next++];
            signal.throwIfAborted();
            const response = await fetcher(
                `https://api.mapbox.com/v4/mapbox.mapbox-streets-v8/${tile.z}/${tile.x}/${tile.y}.vector.pbf?access_token=${encodeURIComponent(token)}`,
                {
                    signal,
                    credentials: "omit",
                    referrerPolicy: "no-referrer",
                },
            );
            if (response.status !== 404) {
                if (!response.ok) throw new Error("mapbox_tile_failed");
                const buffer = await response.arrayBuffer();
                if (buffer.byteLength > 4 * 1024 * 1024)
                    throw new Error("mapbox_tile_too_large");
                for (const b of decodeMvtLayer(buffer, "building", tile)) {
                    const key =
                        b.id !== undefined
                            ? String(b.id)
                            : JSON.stringify(b.geometry);
                    parts.set(key, [...(parts.get(key) ?? []), b]);
                }
            }
            onProgress?.(++loaded, tiles.length);
        }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    // Buildings crossing tile borders arrive clipped per tile: merge their parts.
    const merged = [...parts.values()].map((list) => {
        const polygons = list.flatMap((b) =>
            b.geometry.type === "Polygon"
                ? [b.geometry.coordinates as Point[][]]
                : (b.geometry.coordinates as Point[][][]),
        );
        return {
            ...(list[0].id !== undefined ? { id: list[0].id } : {}),
            properties: list[0].properties,
            geometry:
                polygons.length === 1
                    ? { type: "Polygon", coordinates: polygons[0] }
                    : { type: "MultiPolygon", coordinates: polygons },
        };
    });
    return {
        buildings: mapboxBuildingsInPolygon(merged, polygon),
        tilesLoaded: loaded,
        tilesTotal: total,
        complete: exact && tiles.length >= total,
    };
}
