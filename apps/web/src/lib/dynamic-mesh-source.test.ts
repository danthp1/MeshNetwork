import { webcrypto } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import {
    buildDynamicMeshSource,
    dynamicCandidateCount,
    dynamicSourceExtent,
} from "./dynamic-mesh-source";
import { validateMeshPacket } from "./client-mesh-core";
import { validateInputs } from "./client-radio-core";
import type { PilotManifest } from "./client-radio-core";
import { validateBuildingProxy } from "./building-proxy";
import { qualifyPlanningArea } from "./planning-area";
import type { PlanningPolygon } from "./planning-area";

vi.mock("./mapbox-config", () => ({
    publicMapboxToken: () => null,
}));

afterEach(() => vi.unstubAllGlobals());

const munich: PlanningPolygon = {
    type: "Polygon",
    coordinates: [
        [
            [11.57, 48.13],
            [11.58, 48.13],
            [11.58, 48.14],
            [11.57, 48.14],
            [11.57, 48.13],
        ],
    ],
};

it("builds a contract-valid CNN/GNN profile source for any region from Mapbox buildings with height heuristics", async () => {
    vi.stubGlobal("crypto", webcrypto);
    const buildings = [
        {
            id: 101,
            properties: { height: 18 },
            geometry: {
                type: "Polygon" as const,
                coordinates: [
                    [
                        [11.572, 48.132],
                        [11.5725, 48.132],
                        [11.5725, 48.1325],
                        [11.572, 48.1325],
                        [11.572, 48.132],
                    ],
                ],
            },
        },
        {
            id: 102,
            properties: {},
            geometry: {
                type: "Polygon" as const,
                coordinates: [
                    [
                        [11.577, 48.136],
                        [11.5775, 48.136],
                        [11.5775, 48.1365],
                        [11.577, 48.1365],
                        [11.577, 48.136],
                    ],
                ],
            },
        },
    ];
    const source = await buildDynamicMeshSource(
        munich,
        buildings,
        8,
        new AbortController().signal,
    );
    expect(() => validateMeshPacket(source.packet)).not.toThrow();
    expect(() =>
        validateBuildingProxy(source.packet.building_proxy!, source.packet),
    ).not.toThrow();
    expect(qualifyPlanningArea(munich, source.vertices).supported).toBe(true);
    expect(source.packet.candidates.length).toBeGreaterThanOrEqual(2);
    expect(
        source.packet.candidates.find((c) => c.building_id === "geb-101")
            ?.building_height_m,
    ).toBe(18);
    const geb102Height = source.packet.candidates.find(
        (c) => c.building_id === "geb-102",
    )?.building_height_m;
    expect(geb102Height).toBeGreaterThanOrEqual(10);
    expect(geb102Height).toBeLessThanOrEqual(17);
    expect(source.packet.links.length).toBeGreaterThanOrEqual(2);
    expect(
        source.packet.links.some(
            (l) => l.feasibility === "provisional_feasible",
        ),
    ).toBe(true);
    for (const node of source.packet.candidates) {
        expect(node.profile_count).toBeGreaterThan(10);
        expect(() =>
            validateInputs(
                { profile_count: node.profile_count } as PilotManifest,
                source.inputs[node.id],
            ),
        ).not.toThrow();
    }
});

it("falls back to spatially distributed heuristic sites when no building footprints are loaded", async () => {
    vi.stubGlobal("crypto", webcrypto);
    const source = await buildDynamicMeshSource(
        munich,
        [],
        8,
        new AbortController().signal,
    );
    expect(() => validateMeshPacket(source.packet)).not.toThrow();
    expect(source.packet.candidates.length).toBeGreaterThan(1);
    expect(source.source.label).toContain("Heuristische Standorte");
});

it("incorporates real terrain relief from TerrainSampler into candidate elevations and CNN profiles", async () => {
    vi.stubGlobal("crypto", webcrypto);
    const hillySampler = (points: [number, number][]) =>
        Float32Array.from(
            points.map(([lng]) => 135 + Math.max(0, (lng - 11.57) * 12000)),
        );
    const source = await buildDynamicMeshSource(
        munich,
        [],
        8,
        new AbortController().signal,
        undefined,
        hillySampler,
    );
    expect(source.source.label).toContain("Mapbox-DEM");
    const elevations = source.packet.candidates.map(
        (c) => c.absolute_elevation_m,
    );
    expect(Math.min(...elevations)).toBeGreaterThan(135);
    expect(Math.max(...elevations) - Math.min(...elevations)).toBeGreaterThan(
        40,
    );
});

const box = (lng: number, lat: number, dLng: number, dLat: number) =>
    ({
        type: "Polygon",
        coordinates: [
            [
                [lng, lat],
                [lng + dLng, lat],
                [lng + dLng, lat + dLat],
                [lng, lat + dLat],
                [lng, lat],
            ],
        ],
    }) as PlanningPolygon;
it("keeps the CNN's 50 m cells: up to ~1.7 km fits one source, a city does not", () => {
    const small = dynamicSourceExtent(box(6.63, 49.75, 0.02, 0.012));
    expect(small.supported).toBe(true);
    expect(small.cellM).toBe(50);
    const trier = dynamicSourceExtent(box(6.56, 49.69, 0.22, 0.14));
    expect(trier.supported).toBe(false);
    expect(trier.cellM).toBeGreaterThan(300);
});
it("scales the candidate pool with the node budget within the browser limit", () => {
    expect(dynamicCandidateCount(8)).toBe(24);
    expect(dynamicCandidateCount(20)).toBe(40);
    expect(dynamicCandidateCount(128)).toBe(48);
});

it("keeps existing nodes as fixed candidates: snapped to their roof or as a site just outside", async () => {
    vi.stubGlobal("crypto", webcrypto);
    const roof = {
        id: 201,
        properties: { height: 15 },
        geometry: {
            type: "Polygon" as const,
            coordinates: [
                [
                    [11.574, 48.134],
                    [11.5745, 48.134],
                    [11.5745, 48.1345],
                    [11.574, 48.1345],
                    [11.574, 48.134],
                ],
            ],
        },
    };
    const onRoof = "11111111-1111-4111-8111-111111111111",
        outside = "22222222-2222-4222-8222-222222222222",
        tooFar = "33333333-3333-4333-8333-333333333333";
    const source = await buildDynamicMeshSource(
        munich,
        [roof],
        8,
        new AbortController().signal,
        undefined,
        undefined,
        [
            { id: onRoof, point: [11.5742, 48.1342], label: "Rathaus" },
            // ~70 m beyond the polygon edge: inside the 2 km profile window.
            { id: outside, point: [11.5809, 48.135], heightM: 20 },
            // Far outside the window: ignored.
            { id: tooFar, point: [11.7, 48.2] },
        ],
    );
    expect(() => validateMeshPacket(source.packet)).not.toThrow();
    const ids = source.packet.candidates.map((c) => c.id);
    expect(ids).toContain(onRoof);
    expect(ids).toContain(outside);
    expect(ids).not.toContain(tooFar);
    const snapped = source.packet.candidates.find((c) => c.id === onRoof)!;
    expect(snapped.building_id).toBe("geb-201");
    expect(snapped.building_height_m).toBe(15);
    expect(
        source.packet.candidates.find((c) => c.id === outside)!
            .building_height_m,
    ).toBe(20);
});

it("transmitter type changes node-to-node links: long range links further than short range", async () => {
    vi.stubGlobal("crypto", webcrypto);
    const box = (lng: number, lat: number, id: number) => ({
        id,
        properties: { height: 12 },
        geometry: {
            type: "Polygon" as const,
            coordinates: [
                [
                    [lng, lat],
                    [lng + 0.0003, lat],
                    [lng + 0.0003, lat + 0.0003],
                    [lng, lat + 0.0003],
                    [lng, lat],
                ],
            ],
        },
    });
    const buildings = [
        box(11.571, 48.131, 1),
        box(11.579, 48.139, 2),
        box(11.575, 48.135, 3),
    ];
    const feasible = async (preset: "long" | "short") =>
        (
            await buildDynamicMeshSource(
                munich,
                buildings,
                8,
                new AbortController().signal,
                undefined,
                undefined,
                [],
                {
                    preset,
                    txPowerDbm: 14,
                    // Strict reserve: short distances alone no longer pass for every type.
                    linkMarginDb: 28,
                    maxLinkKm: 2.5,
                },
            )
        ).packet.links.filter((l) => l.feasibility === "provisional_feasible")
            .length;
    expect(await feasible("long")).toBeGreaterThan(await feasible("short"));
});
