import { expect, it } from "vitest";
import { decodeMvtLayer, loadPolygonBuildings } from "./mapbox-building-tiles";
import type { PlanningPolygon } from "./planning-area";

// Minimal MVT encoder for tests (protobuf varints, length-delimited fields).
const varint = (n: number) => {
    const out: number[] = [];
    while (n > 127) {
        out.push((n & 0x7f) | 0x80);
        n = Math.floor(n / 128);
    }
    out.push(n);
    return out;
};
const field = (no: number, bytes: number[]) => [
    ...varint((no << 3) | 2),
    ...varint(bytes.length),
    ...bytes,
];
const vfield = (no: number, n: number) => [...varint(no << 3), ...varint(n)];
const str = (s: string) => [...new TextEncoder().encode(s)];
const zz = (n: number) => (n < 0 ? -2 * n - 1 : 2 * n);
const ringCmd = (pts: [number, number][], start: [number, number]) => {
    let [x, y] = start;
    const out = [(1 & 7) | (1 << 3), zz(pts[0][0] - x), zz(pts[0][1] - y)];
    [x, y] = pts[0];
    out.push((2 & 7) | ((pts.length - 1) << 3));
    for (const p of pts.slice(1)) {
        out.push(zz(p[0] - x), zz(p[1] - y));
        [x, y] = p;
    }
    out.push(7 | (1 << 3));
    return { cmds: out, end: [x, y] as [number, number] };
};
function tile(
    features: { id: number; rings: [number, number][][]; height: number }[],
) {
    const layer = [
        ...vfield(15, 2),
        ...field(1, str("building")),
        ...field(3, str("height")),
    ];
    const values: number[] = [];
    features.forEach((f) => values.push(...field(4, vfield(5, f.height))));
    const feats: number[] = [];
    features.forEach((f, i) => {
        let cursor: [number, number] = [0, 0];
        const geom: number[] = [];
        for (const r of f.rings) {
            const c = ringCmd(r, cursor);
            geom.push(...c.cmds);
            cursor = c.end;
        }
        feats.push(
            ...field(2, [
                ...vfield(1, f.id),
                ...field(2, [0, i]),
                ...vfield(3, 3),
                ...field(4, geom.flatMap(varint)),
            ]),
        );
    });
    return new Uint8Array(
        field(3, [...layer, ...values, ...feats, ...vfield(5, 4096)]),
    );
}
// Exterior ring clockwise in tile space (y down) = positive surveyor area.
const outer: [number, number][] = [
    [100, 100],
    [300, 100],
    [300, 300],
    [100, 300],
];
const hole: [number, number][] = [
    [150, 150],
    [150, 250],
    [250, 250],
    [250, 150],
];

it("decodes building polygons, holes, ids and properties from a z16 vector tile", () => {
    const decoded = decodeMvtLayer(
        tile([{ id: 7, rings: [outer, hole], height: 12 }]),
        "building",
        { x: 34000, y: 22400, z: 16 },
    );
    expect(decoded).toHaveLength(1);
    expect(decoded[0].id).toBe(7);
    expect(decoded[0].properties.height).toBe(12);
    expect(decoded[0].geometry.type).toBe("Polygon");
    const rings = decoded[0].geometry.coordinates as number[][][];
    expect(rings).toHaveLength(2);
    expect(rings[0]).toHaveLength(5);
    expect(rings[0][0]).toEqual(rings[0][4]);
    expect(rings[0][0][0]).toBeCloseTo(
        ((34000 + 100 / 4096) / 65536) * 360 - 180,
        9,
    );
    expect(decodeMvtLayer(tile([]), "road", { x: 0, y: 0, z: 16 })).toEqual([]);
});

it("loads all polygon tiles independent of map zoom and merges parts split at tile borders", async () => {
    const z = 16,
        n = 2 ** z,
        x = 34000,
        y = 22400;
    const lng = (px: number) => (px / n) * 360 - 180,
        lat = (py: number) =>
            (Math.atan(Math.sinh(Math.PI * (1 - (2 * py) / n))) * 180) /
            Math.PI;
    const polygon: PlanningPolygon = {
        type: "Polygon",
        coordinates: [
            [
                [lng(x + 0.01), lat(y + 0.01)],
                [lng(x + 1.99), lat(y + 0.01)],
                [lng(x + 1.99), lat(y + 0.99)],
                [lng(x + 0.01), lat(y + 0.99)],
                [lng(x + 0.01), lat(y + 0.01)],
            ],
        ],
    };
    const urls: string[] = [];
    const fetcher = (async (url: string) => {
        urls.push(url);
        // The same building id 9 appears in both tiles (clipped halves).
        return new Response(tile([{ id: 9, rings: [outer], height: 20 }]), {
            status: 200,
        });
    }) as unknown as typeof fetch;
    const result = await loadPolygonBuildings(
        polygon,
        "pk.test.token",
        new AbortController().signal,
        undefined,
        fetcher,
    );
    expect(urls.length).toBe(2);
    expect(urls.every((u) => u.includes("/16/"))).toBe(true);
    expect(result.complete).toBe(true);
    expect(result.buildings).toHaveLength(1);
    expect(result.buildings[0].geometry.type).toBe("MultiPolygon");
});
