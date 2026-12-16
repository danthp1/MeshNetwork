import { expect, it } from "vitest";
import {
    countMapboxBuildingFeatures,
    mapboxBuildingsInPolygon,
    radiusPolygon,
} from "./mapbox-buildings";
import type { PlanningPolygon } from "./planning-area";
const area: PlanningPolygon = {
    type: "Polygon",
    coordinates: [
        [
            [11, 48],
            [12, 48],
            [12, 49],
            [11, 49],
            [11, 48],
        ],
    ],
};
it("deduplicates tile IDs and tests actual area intersections, without interpreting IDs as OSM", () => {
    const feature = {
        id: 42,
        geometry: {
            type: "Polygon",
            coordinates: [
                [
                    [11.5, 48.5],
                    [11.6, 48.5],
                    [11.6, 48.6],
                    [11.5, 48.5],
                ],
            ],
        },
    };
    expect(
        countMapboxBuildingFeatures(
            [
                feature,
                feature,
                {
                    id: 43,
                    geometry: {
                        type: "Polygon",
                        coordinates: [
                            [
                                [15, 48],
                                [16, 48],
                                [16, 49],
                                [15, 48],
                            ],
                        ],
                    },
                },
            ],
            area,
        ),
    ).toBe(1);
});
it("returns the matching Mapbox building geometry for the visible overlay", () => {
    const feature = {
        id: 42,
        properties: { height: "12" },
        geometry: {
            type: "Polygon",
            coordinates: [
                [
                    [11.5, 48.5],
                    [11.6, 48.5],
                    [11.6, 48.6],
                    [11.5, 48.5],
                ],
            ],
        },
    };
    const result = mapboxBuildingsInPolygon([feature, feature], area);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(42);
    expect(result[0].properties.source).toBe("Mapbox Streets");
    expect(result[0].geometry).toEqual(feature.geometry);
});
it("accepts a large geodesic radius independently of the old Overpass area budget", () => {
    const polygon = radiusPolygon([11.576, 48.137], 1000),
        ring = polygon.coordinates[0];
    expect(ring).toHaveLength(65);
    expect(ring[0]).toEqual(ring.at(-1));
    expect(
        Math.max(...ring.map((p) => p[0])) - Math.min(...ring.map((p) => p[0])),
    ).toBeGreaterThan(20);
    expect(() => radiusPolygon([11, 48], NaN)).toThrow();
});
