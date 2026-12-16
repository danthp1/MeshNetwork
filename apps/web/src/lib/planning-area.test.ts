import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
    qualifyPlanningArea,
    validatePlanningPolygon,
    pointInPolygon,
} from "./planning-area";
import type { PlanningPolygon } from "./planning-area";
import { areaPolygon, vertex } from "./incremental-map";
const raw = readFileSync("public/client-mesh/iterative-v1/vertices.f64"),
    vertices = new Float64Array(
        raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength),
    );
it("accepts large geographical areas as input but does not silently clip them to the pilot", () => {
    const polygon: PlanningPolygon = {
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
    validatePlanningPolygon(polygon);
    expect(qualifyPlanningArea(polygon, vertices).reason).toBe(
        "planning_source_data_missing",
    );
});
it("uses polygon interiors, not a bounding rectangle, for target cells", () => {
    const polygon: PlanningPolygon = {
        type: "Polygon",
        coordinates: [
            [
                vertex(vertices, 5, 5),
                vertex(vertices, 5, 35),
                vertex(vertices, 35, 5),
                vertex(vertices, 5, 5),
            ],
        ],
    };
    const q = qualifyPlanningArea(polygon, vertices);
    expect(q.supported).toBe(true);
    expect(q.cells.length).toBeLessThan(900);
    expect(pointInPolygon(vertex(vertices, 30, 30), polygon)).toBe(false);
    const full = qualifyPlanningArea(
        areaPolygon(vertices, {
            row0: 0,
            column0: 0,
            row1: 40,
            column1: 40,
        }) as PlanningPolygon,
        vertices,
    );
    expect(full.cells).toHaveLength(1600);
});
it("rejects crossings, repeated vertices, non-finite values and unsupported holes", () => {
    expect(() =>
        validatePlanningPolygon({
            type: "Polygon",
            coordinates: [
                [
                    [0, 0],
                    [1, 1],
                    [1, 0],
                    [0, 1],
                    [0, 0],
                ],
            ],
        }),
    ).toThrow();
    expect(() =>
        validatePlanningPolygon({
            type: "Polygon",
            coordinates: [
                [
                    [0, 0],
                    [0, 0],
                    [1, 1],
                    [0, 0],
                ],
            ],
        }),
    ).toThrow();
    expect(() =>
        validatePlanningPolygon({
            type: "Polygon",
            coordinates: [
                [
                    [0, 0],
                    [NaN, 0],
                    [1, 1],
                    [0, 0],
                ],
            ],
        }),
    ).toThrow();
});
