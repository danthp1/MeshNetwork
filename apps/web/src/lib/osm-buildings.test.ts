import { afterEach, expect, it, vi } from "vitest";
import {
    normalizeOsmBuildings,
    osmQuery,
    OsmBuildingResource,
    OSM_ENDPOINT,
} from "./osm-buildings";
import type { PlanningPolygon } from "./planning-area";

const square = (x: number, y: number, size = 0.001): [number, number][] => [
    [x, y],
    [x + size, y],
    [x + size, y + size],
    [x, y + size],
    [x, y],
];
const area: PlanningPolygon = {
    type: "Polygon",
    coordinates: [square(11.57, 48.13, 0.01)],
};
const geometry = (ring: number[][]) => ring.map(([lon, lat]) => ({ lon, lat }));
const way = (id = 1, ring = square(11.574, 48.134)) => ({
    type: "way",
    id,
    tags: { building: "yes", height: "12.5 m" },
    geometry: geometry(ring),
});
const response = (elements: unknown[], extra = {}) => ({
    elements,
    osm3s: { timestamp_osm_base: "2026-12-15T09:00:00Z" },
    ...extra,
});
afterEach(() => vi.unstubAllGlobals());

it("queries any region by POST-compatible bounds, without substituting the Berlin pilot", () => {
    const query = osmQuery(area);
    expect(query).toContain("48.13,11.57,48.14,11.58");
    expect(query).toContain('relation["building"]');
    expect(query).not.toContain("13.24");
    expect(area.coordinates[0]).toEqual(square(11.57, 48.13, 0.01));
});
it("rejects excessive query budgets and dateline queries, not the user's polygon", () => {
    const big: PlanningPolygon = {
        type: "Polygon",
        coordinates: [square(11, 48, 1)],
    };
    const original = JSON.stringify(big);
    expect(() => osmQuery(big)).toThrow("area_too_large");
    expect(JSON.stringify(big)).toBe(original);
    expect(() =>
        osmQuery({
            type: "Polygon",
            coordinates: [
                [
                    [179, 48],
                    [-179, 48],
                    [-179, 49],
                    [179, 49],
                    [179, 48],
                ],
            ],
        }),
    ).toThrow("dateline");
});
it("preserves full main building footprints, filters by actual polygon, and keeps heights unqualified", () => {
    const boundary = square(11.5695, 48.134);
    const result = normalizeOsmBuildings(
        response([way(), way(2, square(11.6, 48.15)), way(3, boundary)]),
        area,
    );
    expect(result.features).toHaveLength(2);
    expect(result.features[1].geometry.coordinates[0][0]).toEqual(boundary);
    expect(result.features[0].properties).toMatchObject({
        height_m: 12.5,
        height_source: "osm_tag_unverified",
        radio_qualified: false,
    });
    expect(result.timestamp).toBe("2026-12-15T09:00:00Z");
});
it("does not misrepresent missing/estimated/feet heights or levels as verified metres", () => {
    const result = normalizeOsmBuildings(
        response([
            {
                ...way(),
                tags: {
                    building: "yes",
                    height: "40 ft",
                    "building:levels": "4",
                },
            },
        ]),
        area,
    );
    expect(result.features[0].properties.height_m).toBeNull();
    expect(result.features[0].properties.height_source).toBe("unknown");
});
it("reconstructs split reversed relation members and holes, counting successful main buildings only once", () => {
    const outer = square(11.574, 48.134, 0.004),
        inner = square(11.575, 48.135);
    const result = normalizeOsmBuildings(
        response([
            way(10, outer),
            {
                type: "relation",
                id: 20,
                tags: { type: "multipolygon", building: "yes" },
                members: [
                    {
                        type: "way",
                        ref: 10,
                        role: "outer",
                        geometry: geometry(outer.slice(0, 3)),
                    },
                    {
                        type: "way",
                        ref: 11,
                        role: "outer",
                        geometry: geometry([outer[0], outer[3], outer[2]]),
                    },
                    {
                        type: "way",
                        ref: 12,
                        role: "inner",
                        geometry: geometry(inner),
                    },
                ],
            },
        ]),
        area,
    );
    expect(result.status).toBe("ready");
    expect(result.features).toHaveLength(1);
    expect(result.features[0].id).toBe("osm/relation/20");
    expect(result.features[0].geometry.coordinates[0]).toHaveLength(2);
    expect(result.features[0].geometry.coordinates[0][1]).toEqual(inner);
});
it("does not include a building when the whole planning polygon lies in its courtyard", () => {
    const result = normalizeOsmBuildings(
        response([
            {
                type: "relation",
                id: 20,
                tags: { type: "multipolygon", building: "yes" },
                members: [
                    {
                        type: "way",
                        ref: 1,
                        role: "outer",
                        geometry: geometry(square(11.55, 48.11, 0.06)),
                    },
                    {
                        type: "way",
                        ref: 2,
                        role: "inner",
                        geometry: geometry(square(11.56, 48.12, 0.04)),
                    },
                ],
            },
        ]),
        area,
    );
    expect(result.features).toHaveLength(0);
});
it("marks open, missing, zero-area and unfinished relation geometry partial without inventing closure", () => {
    const result = normalizeOsmBuildings(
        response([
            way(),
            way(2, square(11.574, 48.134).slice(0, -1)),
            { ...way(3), geometry: undefined },
            {
                ...way(4),
                geometry: geometry([
                    [11.575, 48.135],
                    [11.576, 48.135],
                    [11.577, 48.135],
                    [11.575, 48.135],
                ]),
            },
            {
                type: "relation",
                id: 20,
                tags: { building: "yes", type: "multipolygon" },
                members: [
                    {
                        type: "way",
                        ref: 9,
                        role: "outer",
                        geometry: geometry(square(11.574, 48.134).slice(0, 3)),
                    },
                ],
            },
        ]),
        area,
    );
    expect(result.status).toBe("partial");
    expect(result.skipped).toBe(4);
    expect(result.features).toHaveLength(1);
});
it("retains disjoint multipolygon outers and excludes building=no or building parts without main-building tags", () => {
    const result = normalizeOsmBuildings(
        response([
            { ...way(), tags: { building: "no" } },
            { ...way(2), tags: { "building:part": "yes" } },
            {
                type: "relation",
                id: 20,
                tags: { building: "yes", type: "multipolygon" },
                members: [
                    {
                        type: "way",
                        ref: 3,
                        role: "outer",
                        geometry: geometry(square(11.573, 48.133)),
                    },
                    {
                        type: "way",
                        ref: 4,
                        role: "outer",
                        geometry: geometry(square(11.576, 48.136)),
                    },
                ],
            },
        ]),
        area,
    );
    expect(result.features).toHaveLength(1);
    expect(result.features[0].geometry.coordinates).toHaveLength(2);
});
it("distinguishes an empty success from server remarks, malformed data and duplicate conflicting identifiers", () => {
    expect(normalizeOsmBuildings(response([]), area)).toMatchObject({
        status: "ready",
        features: [],
    });
    expect(() =>
        normalizeOsmBuildings(
            response([way()], { remark: "runtime timeout" }),
            area,
        ),
    ).toThrow("incomplete");
    expect(() => normalizeOsmBuildings({}, area)).toThrow("invalid");
    expect(() => normalizeOsmBuildings(response([way(), way()]), area)).toThrow(
        "invalid",
    );
});
it("bounds element counts and rejects oversize payloads instead of silently taking a prefix", async () => {
    expect(() =>
        normalizeOsmBuildings({ elements: new Array(30001).fill(way()) }, area),
    ).toThrow("response_limit");
    const request = vi.fn(
        async () =>
            new Response("{}", {
                headers: { "content-length": String(13 * 1024 * 1024) },
            }),
    );
    await expect(
        new OsmBuildingResource(request, 0).load(
            area,
            new AbortController().signal,
        ),
    ).rejects.toThrow("response_limit");
});
it("omits credentials/referrer, caches only complete responses for the exact polygon and clears explicitly", async () => {
    const request = vi.fn(
        async () => new Response(JSON.stringify(response([way()]))),
    );
    const resource = new OsmBuildingResource(request, 0),
        signal = new AbortController().signal;
    const first = await resource.load(area, signal);
    expect(await resource.load(area, signal)).toBe(first);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]).toMatchObject([
        OSM_ENDPOINT,
        { method: "POST", credentials: "omit", referrerPolicy: "no-referrer" },
    ]);
    resource.clear();
    await resource.load(area, signal);
    expect(request).toHaveBeenCalledTimes(2);
});
it("never caches partial data or HTTP failures, leaving a manual retry possible", async () => {
    const request = vi.fn(
        async () =>
            new Response(
                JSON.stringify(
                    response([way(1, square(11.574, 48.134).slice(0, -1))]),
                ),
            ),
    );
    const resource = new OsmBuildingResource(request, 0),
        signal = new AbortController().signal;
    await resource.load(area, signal);
    await resource.load(area, signal);
    expect(request).toHaveBeenCalledTimes(2);
    request.mockImplementationOnce(
        async () => new Response("busy", { status: 429 }),
    );
    await expect(resource.load(area, signal)).rejects.toThrow("unavailable");
});
it("discards late responses when the caller aborts even if a fetch implementation ignores the signal", async () => {
    let resolve!: (response: Response) => void;
    const request = vi.fn(
        () =>
            new Promise<Response>((done) => {
                resolve = done;
            }),
    );
    const resource = new OsmBuildingResource(request, 0),
        controller = new AbortController();
    const pending = resource.load(area, controller.signal);
    controller.abort();
    resolve(new Response(JSON.stringify(response([way()]))));
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    request.mockImplementation(
        async () => new Response(JSON.stringify(response([]))),
    );
    await resource.load(area, new AbortController().signal);
    expect(request).toHaveBeenCalledTimes(2);
});
