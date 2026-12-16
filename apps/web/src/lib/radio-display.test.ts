import { describe, expect, it } from "vitest";
import fixtureSource from "../../../../docs/contracts/radio-cache-v1.fixture.json?raw";
import {
    EVALUATION_BUDGET_DB,
    type RadioCacheManifest,
} from "./radio-contract";
import {
    LOSS_LEGEND,
    displayEligible,
    findRawCell,
    lossColor,
    lossLabel,
    maskLabel,
    northTopIndex,
    pilotEastingNorthing,
    rawCsv,
    rawMask,
    validateRawGrid,
    validateVectors,
    visibleRawGrid,
    type RawCell,
    type RawGrid,
} from "./radio-display";
import { decodeVector, RadioError } from "./radio-artifacts";

const manifest = JSON.parse(fixtureSource) as RadioCacheManifest;
manifest.derivation = {
    budget_db: EVALUATION_BUDGET_DB,
    threshold: 0.39,
    operating_point_budget_validated: true,
    mask_policy_version: "strict-model-v1",
    hardware_snapshot_sha256: "a".repeat(64),
    mask_sha256: "b".repeat(64),
};
const cell: RawCell = {
    cell_id: "a".repeat(64),
    row: 0,
    column: 0,
    estimated_path_loss_db: 90.123,
    path_found_score: 0.8,
    scale_db: 10,
    score: 0.7,
    margin_db: 40,
    model_criterion: 2,
    geometry: 0,
    domain: 0,
    reference: 0,
    sampling: "cell_center",
};
const grid = (p = cell): RawGrid => ({
    type: "FeatureCollection",
    features: [
        {
            type: "Feature",
            geometry: {
                type: "Polygon",
                coordinates: [
                    [
                        [13.1, 52.1],
                        [13.2, 52.1],
                        [13.2, 52.2],
                        [13.1, 52.2],
                        [13.1, 52.1],
                    ],
                ],
            },
            properties: p,
        },
    ],
});
describe("raw-authoritative radio display", () => {
    it("keeps fixed legends and raw values instead of viewport min/max", () => {
        expect(LOSS_LEGEND).toEqual({ min: 65, max: 160, interval: 5 });
        expect(lossColor(40)).toBe(lossColor(65));
        expect(lossColor(200)).toBe(lossColor(160));
        expect(lossLabel(60)).toContain("unter 65");
        expect(lossLabel(170)).toContain("über 160");
        expect(lossLabel(null)).toBe("Unbekannt");
        expect(
            validateRawGrid(grid(), manifest).features[0].properties
                .estimated_path_loss_db,
        ).toBe(90.123);
    });
    it.each([
        { geometry: 1 },
        { geometry: 2 },
        { geometry: 3 },
        { geometry: 4 },
        { geometry: 5 },
        { domain: 1 },
        { reference: 2 },
        { reference: 3 },
    ])("never adds positive display support through %j", (mask) => {
        const p = { ...cell, ...mask, model_criterion: 0 };
        expect(displayEligible(p)).toBe(false);
        expect(visibleRawGrid(grid(p)).features).toHaveLength(0);
        expect(rawMask(grid(p)).features).toHaveLength(1);
        expect(() =>
            validateRawGrid(grid({ ...p, model_criterion: 2 }), manifest),
        ).toThrow();
    });
    it("does not invent missing values; exports exact raw coefficients even for masked cells", () => {
        const unknown = {
            ...cell,
            geometry: 2,
            estimated_path_loss_db: null,
            path_found_score: null,
            scale_db: null,
            score: null,
            margin_db: null,
            model_criterion: 0,
        };
        expect(validateRawGrid(grid(unknown), manifest)).toEqual(grid(unknown));
        expect(rawCsv(grid(unknown)).split("\n")[1]).toContain(
            ",0,0,,,,,,0,2,0,0",
        );
        expect(
            rawCsv(grid({ ...cell, domain: 1, model_criterion: 0 })),
        ).toContain("90.123,0.8,10,0.7,40");
    });
    it("missing references allow model-only numeric estimates, never reference confirmation", () => {
        expect(displayEligible(cell)).toBe(true);
        expect(maskLabel(cell)).toContain("nur Modell");
        const preview = {
            ...manifest,
            derivation: {
                ...manifest.derivation!,
                budget_db: 120,
                operating_point_budget_validated: false,
            },
        };
        expect(() => validateRawGrid(grid(), preview)).toThrow();
    });
    it("flips only raw south-first drawing; cell IDs and positions stay unchanged", () => {
        expect(northTopIndex(0, 0)).toBe(1560);
        expect(northTopIndex(39, 39)).toBe(39);
        expect(findRawCell(grid(), 13.15, 52.15)?.properties.cell_id).toBe(
            cell.cell_id,
        );
        expect(findRawCell(grid(), 14, 53)).toBeUndefined();
    });
    it("checks actual Berlin source coordinates without snapping or using a building centroid", () => {
        const [x, y] = pilotEastingNorthing(13.4, 52.51);
        // Independent pyproj EPSG:4326→25833 constants; purely synthetic geometry, no model data.
        expect(Math.abs(x - 391415.3800346331)).toBeLessThan(0.02);
        expect(Math.abs(y - 5818967.452849002)).toBeLessThan(0.02);
        const changed = pilotEastingNorthing(13.400001, 52.51);
        expect(Math.abs(changed[0] - x)).toBeGreaterThan(0.05);
        expect(() => pilotEastingNorthing(8.6, 50.1)).toThrow();
    });
    it("rejects duplicate indices, unsupported masks, nonfinite coefficients and arbitrary geometry", () => {
        const duplicate = grid();
        duplicate.features.push(duplicate.features[0]);
        expect(() => validateRawGrid(duplicate, manifest)).toThrow();
        expect(() =>
            validateRawGrid(grid({ ...cell, score: NaN }), manifest),
        ).toThrow();
        expect(() =>
            validateRawGrid(grid({ ...cell, geometry: 9 }), manifest),
        ).toThrow();
        const wrong = grid();
        wrong.features[0].geometry = {
            type: "Polygon",
            coordinates: [
                [
                    [8, 50],
                    [9, 50],
                    [9, 51],
                    [8, 50],
                ],
            ],
        };
        expect(() => validateRawGrid(wrong, manifest)).toThrow();
        expect(() =>
            validateVectors(
                {
                    type: "FeatureCollection",
                    features: Array(1601).fill(grid().features[0]),
                },
                "raw_grid",
            ),
        ).toThrow();
    });
    it("requires 5-dB model-only contours and unconfirmed classes", () => {
        expect(
            validateVectors(
                { type: "FeatureCollection", features: [] },
                "contours",
            ).features,
        ).toEqual([]);
        expect(() =>
            validateVectors(
                {
                    type: "FeatureCollection",
                    features: [
                        {
                            ...grid().features[0],
                            properties: {
                                model_criterion: 2,
                                reference_confirmed: true,
                            },
                        },
                    ],
                },
                "classes",
            ),
        ).toThrow();
    });
});

describe("role-specific GeoJSON geometry validation", () => {
    const ring = [
        [13.4, 52.5],
        [13.401, 52.5],
        [13.401, 52.501],
        [13.4, 52.5],
    ];
    const collection = (
        type: string,
        coordinates: unknown,
        role: "raw_grid" | "classes" | "contours" | "mask",
    ) => ({
        type: "FeatureCollection",
        features: [
            {
                type: "Feature",
                geometry: { type, coordinates },
                properties:
                    role === "classes"
                        ? { model_criterion: 2, reference_confirmed: false }
                        : role === "contours"
                          ? {
                                loss_db: 100,
                                model_only: true,
                                visual_only: true,
                            }
                          : cell,
            },
        ],
    });
    it.each([
        ["flat Polygon", "Polygon", [13.4, 52.5], "raw_grid"],
        [
            "unclosed ring",
            "Polygon",
            [[...ring.slice(0, -1), [13.4, 52.501]]],
            "raw_grid",
        ],
        [
            "too short closed ring",
            "Polygon",
            [
                [
                    [13.4, 52.5],
                    [13.401, 52.5],
                    [13.4, 52.5],
                ],
            ],
            "raw_grid",
        ],
        ["wrong LineString nesting", "LineString", [[ring]], "contours"],
        ["flat LineString", "LineString", [13.4, 52.5], "contours"],
        ["one point LineString", "LineString", [[13.4, 52.5]], "contours"],
        ["unsupported Point", "Point", [13.4, 52.5], "mask"],
        ["wrong Point nesting", "Point", [[[13.4, 52.5]]], "raw_grid"],
        ["missing MultiPolygon level", "MultiPolygon", [ring], "classes"],
        ["empty MultiPolygon member", "MultiPolygon", [[]], "classes"],
        ["empty MultiLineString member", "MultiLineString", [[]], "contours"],
        ["line in polygon mask", "LineString", ring, "mask"],
        [
            "nonfinite coordinate",
            "Polygon",
            [
                [
                    [13.4, 52.5],
                    [NaN, 52.5],
                    [13.401, 52.501],
                    [13.4, 52.5],
                ],
            ],
            "raw_grid",
        ],
        [
            "outside WGS84 pilot bounds",
            "Polygon",
            [
                [
                    [8, 50],
                    [8.1, 50],
                    [8.1, 50.1],
                    [8, 50],
                ],
            ],
            "raw_grid",
        ],
    ] as const)(
        "rejects %s without repairing geometry",
        (_label, type, coordinates, role) => {
            const value = collection(type, coordinates, role);
            expect(() => validateVectors(value, role)).toThrow(
                "artifact_invalid",
            );
        },
    );
    it("rejects the flat-Polygon decoder repro as a safe RadioError before fallback rendering", () => {
        const bytes = new TextEncoder().encode(
            JSON.stringify(collection("Polygon", [13.4, 52.5], "raw_grid")),
        ).buffer;
        try {
            decodeVector(bytes, "raw_grid", manifest);
            expect.fail("Invalid geometry was accepted");
        } catch (error) {
            expect(error).toBeInstanceOf(RadioError);
            expect((error as RadioError).code).toBe("artifact_invalid");
        }
    });
    it.each(["raw_grid", "classes", "contours", "mask"] as const)(
        "accepts an empty %s FeatureCollection",
        (role) => {
            const value = { type: "FeatureCollection", features: [] };
            expect(validateVectors(value, role)).toBe(value);
        },
    );
    it.each([
        ["Polygon", [ring], "raw_grid"],
        ["MultiPolygon", [[ring]], "classes"],
        ["LineString", ring.slice(0, 2), "contours"],
        ["MultiLineString", [ring.slice(0, 2), ring.slice(1, 3)], "contours"],
        ["Polygon", [ring], "mask"],
    ] as const)(
        "accepts correctly nested %s for %s",
        (type, coordinates, role) => {
            const value = collection(type, coordinates, role);
            expect(validateVectors(value, role)).toBe(value);
        },
    );
});
