import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { parsePlanningImport } from "./planning-import";
import { DEFAULT_NETWORK_GOALS } from "./network-mesh-core";
import type { NetworkInput } from "./network-mesh-core";
import type { MeshPacket } from "./client-mesh-core";
const packet = JSON.parse(
    readFileSync("public/client-mesh/iterative-v1/manifest.json", "utf8"),
) as MeshPacket;
const input: NetworkInput = {
    area: { row0: 0, column0: 0, row1: 40, column1: 40 },
    maxNodes: 8,
    selectedIds: [],
    goals: DEFAULT_NETWORK_GOALS,
};
it("imports large GeoJSON polygons and known existing building IDs without trusting RF labels", () => {
    const polygon = {
        type: "Polygon",
        coordinates: [
            [
                [12, 51],
                [15, 51],
                [15, 54],
                [12, 54],
                [12, 51],
            ],
        ],
    };
    expect(
        parsePlanningImport(
            JSON.stringify({
                type: "Feature",
                properties: {},
                geometry: polygon,
            }),
            packet,
            input,
        ).polygon,
    ).toEqual(polygon);
    const imported = parsePlanningImport(
        `building_id\n${packet.candidates[0].building_id}`,
        packet,
        input,
    );
    expect(imported.selectedIds).toEqual([packet.candidates[0].id]);
    const clean = parsePlanningImport(
        JSON.stringify({
            name: "Import",
            model_weights: "untrusted",
            field_validated: true,
        }),
        packet,
        input,
    );
    expect(clean).not.toHaveProperty("field_validated");
    expect(clean).not.toHaveProperty("model_weights");
});
it("rejects unknown buildings, duplicate IDs, huge files and forged population goals", () => {
    expect(() =>
        parsePlanningImport("building_id\nforeign", packet, input),
    ).toThrow();
    expect(() =>
        parsePlanningImport(
            `building_id\n${packet.candidates[0].building_id}\n${packet.candidates[0].building_id}`,
            packet,
            input,
        ),
    ).toThrow();
    expect(() =>
        parsePlanningImport("x".repeat(262145), packet, input),
    ).toThrow();
    expect(() =>
        parsePlanningImport(
            JSON.stringify({
                goals: { ...input.goals, populationCoverage: 0.8 },
            }),
            packet,
            input,
        ),
    ).toThrow();
});
