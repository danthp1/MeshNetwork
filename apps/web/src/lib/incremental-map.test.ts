import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
    meshMapData,
    nearestVertex,
    vertex,
    areaPolygon,
    buildingAt,
} from "./incremental-map";
import type { MeshPacket } from "./client-mesh-core";
const raw = readFileSync("public/client-mesh/iterative-v1/vertices.f64");
const vertices = new Float64Array(
    raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength),
);
const packet = JSON.parse(
    readFileSync("public/client-mesh/iterative-v1/manifest.json", "utf8"),
) as MeshPacket;
it("maps geographic selection to prepared grid vertices and rejects locations outside source bounds", () => {
    const [lng, lat] = vertex(vertices, 15, 20);
    expect(nearestVertex(vertices, lng, lat)).toEqual([15, 20]);
    expect(nearestVertex(vertices, 13.4, 52.6)).toBeNull();
    const polygon = areaPolygon(vertices, {
        row0: 10,
        column0: 5,
        row1: 20,
        column1: 30,
    });
    expect(polygon.coordinates[0][0]).toEqual(polygon.coordinates[0][4]);
});
it("highlights actual building geometries and picks existing nodes from source footprints", () => {
    const n = packet.candidates[0],
        next = packet.candidates[1];
    const data = meshMapData(
        packet,
        vertices,
        { row0: 0, column0: 0, row1: 40, column1: 40 },
        undefined,
        [n.id],
        [n.id, next.id],
    );
    const existing = data.features.find((f) => f.properties.id === n.id)!;
    expect(existing.geometry).toEqual(n.footprint_wgs84);
    expect(existing.properties.role).toBe("existing");
    expect(
        data.features.find((f) => f.properties.id === next.id)?.properties.role,
    ).toBe("planned");
    expect(buildingAt([n], n.wgs84[0], n.wgs84[1])).toBe(n.id);
    expect(buildingAt([n], 13.4, 52.6)).toBeNull();
});
it("displays source footprints and area without initial nodes, invented links or coverage", () => {
    const data = meshMapData(packet, vertices, {
        row0: 0,
        column0: 0,
        row1: 40,
        column1: 40,
    });
    expect(
        data.features.filter((f) => f.properties.kind === "building"),
    ).toHaveLength(26);
    expect(
        data.features.some((f) =>
            ["node", "coverage", "link"].includes(String(f.properties.kind)),
        ),
    ).toBe(false);
});
it("renders all qualified assessment cells in three disjoint states and can hide phantom area", () => {
    const data = meshMapData(
        packet,
        vertices,
        { row0: 0, column0: 0, row1: 40, column1: 40 },
        { covered_cells: [0, 1, 2, 3], selected_links: [] },
        [],
        [],
        undefined,
        {
            showArea: false,
            assessment: {
                targetCells: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
                knownCells: [0, 1, 2, 3, 4, 5, 6],
            },
        },
    );
    const cells = data.features.filter((f) => f.properties.kind === "coverage");
    expect(cells).toHaveLength(10);
    expect(new Set(cells.map((f) => f.properties.cell)).size).toBe(10);
    for (const [role, count] of [
        ["covered", 4],
        ["negative", 3],
        ["unknown", 3],
    ])
        expect(cells.filter((f) => f.properties.role === role)).toHaveLength(
            count as number,
        );
    expect(data.features.some((f) => f.properties.kind === "area")).toBe(false);
    expect(
        meshMapData(
            packet,
            vertices,
            { row0: 0, column0: 0, row1: 40, column1: 40 },
            undefined,
            [],
            [],
            undefined,
            { showArea: false },
        ).features.some((f) => f.properties.kind === "coverage"),
    ).toBe(false);
});
it("highlights an active node, its direct links and its own radio coverage cells", () => {
    const [a, b, c] = packet.candidates;
    const data = meshMapData(
        packet,
        vertices,
        { row0: 0, column0: 0, row1: 40, column1: 40 },
        {
            covered_cells: [0, 1, 2],
            selected_links: [
                {
                    source: a.id,
                    target: b.id,
                    distance_m: 100,
                    path_loss_db: 90,
                    margin_db: 20,
                    feasibility: "provisional_feasible",
                    reasons: [],
                },
                {
                    source: b.id,
                    target: c.id,
                    distance_m: 100,
                    path_loss_db: 90,
                    margin_db: 20,
                    feasibility: "provisional_feasible",
                    reasons: [],
                },
            ],
        },
        [],
        [a.id, b.id, c.id],
        undefined,
        {
            activeNodeId: a.id,
            activeNodeCoveredCells: [0, 1],
            activeNodeCellLoss: [78.44, 108.21],
            cellLoss: { 0: 78.44, 1: 108.21, 2: 121.66 },
            showNetworkCoverage: true,
        },
    );
    const buildings = data.features.filter(
        (f) => f.properties.kind === "building",
    );
    expect(
        buildings.find((f) => f.properties.id === a.id)?.properties.highlight,
    ).toBe("selected");
    expect(
        buildings.find((f) => f.properties.id === b.id)?.properties.highlight,
    ).toBe("neighbor");
    expect(
        buildings.find((f) => f.properties.id === c.id)?.properties.highlight,
    ).toBe("dimmed");
    const links = data.features.filter((f) => f.properties.kind === "link");
    expect(links.map((l) => l.properties.direct)).toEqual([true, false]);
    const roles = new Map(
        data.features
            .filter((f) => f.properties.kind === "coverage")
            .map((f) => [f.properties.cell, f.properties.role]),
    );
    expect(roles.get(0)).toBe("node_covered");
    expect(roles.get(1)).toBe("node_covered");
    expect(roles.get(2)).toBe("covered_dim");
    const losses = new Map(
        data.features
            .filter((f) => f.properties.kind === "coverage")
            .map((f) => [f.properties.cell, f.properties.loss_db]),
    );
    expect(losses.get(0)).toBe(78.4);
    expect(losses.get(1)).toBe(108.2);
    expect(losses.get(2)).toBe(121.7);
});
