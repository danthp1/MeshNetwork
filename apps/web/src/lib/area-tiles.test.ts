import { describe, expect, it } from "vitest";
import {
    BASE_TILE_KM,
    DIRECT_PLAN_MAX_KM,
    MAX_OVERVIEW_TILES,
    batchOrder,
    needsTiling,
    planningTiles,
    polygonExtentKm,
    tileAt,
    tilesAtSize,
} from "./area-tiles";
import { pointInPolygon } from "./planning-area";
import type { PlanningPolygon } from "./planning-area";

const box = (w: number, s: number, e: number, n: number): PlanningPolygon => ({
    type: "Polygon",
    coordinates: [
        [
            [w, s],
            [e, s],
            [e, n],
            [w, n],
            [w, s],
        ],
    ],
});
const germany = box(5.8, 47.2, 15.1, 55.1);
// ~6 × 6 km around Munich
const city = box(11.52, 48.11, 11.6, 48.164);
const lShape: PlanningPolygon = {
    type: "Polygon",
    coordinates: [
        [
            [11.5, 48.1],
            [11.6, 48.1],
            [11.6, 48.13],
            [11.54, 48.13],
            [11.54, 48.16],
            [11.5, 48.16],
            [11.5, 48.1],
        ],
    ],
};

describe("area tiles", () => {
    it("keeps plans within one CNN source direct and tiles larger areas", () => {
        expect(needsTiling(box(11.57, 48.13, 11.59, 48.145))).toBe(false);
        // ~2 km: too large for one browser-built source, unless a prepared case covers it.
        const twoKm = box(11.57, 48.13, 11.597, 48.148);
        expect(needsTiling(twoKm)).toBe(true);
        expect(needsTiling(twoKm, true)).toBe(false);
        expect(needsTiling(city)).toBe(true);
        const extent = polygonExtentKm(city);
        expect(extent.widthKm).toBeGreaterThan(5.5);
        expect(extent.heightKm).toBeGreaterThan(5.5);
    });

    it("chooses a coarse, bounded overview for a country-sized area", () => {
        const overview = planningTiles(germany);
        expect(overview.sizeKm).toBeGreaterThan(BASE_TILE_KM);
        expect(overview.computable).toBe(false);
        expect(overview.tiles.length).toBeGreaterThan(100);
        expect(overview.tiles.length).toBeLessThanOrEqual(MAX_OVERVIEW_TILES);
        expect(new Set(overview.tiles.map((t) => t.id)).size).toBe(
            overview.tiles.length,
        );
    });

    it("uses computable 1.5 km tiles for a city and covers the area once", () => {
        const overview = planningTiles(city);
        expect(overview).toMatchObject({ sizeKm: 1.5, computable: true });
        const area = overview.tiles.reduce(
            (n, t) => n + polygonExtentKm(t.polygon).areaKm2,
            0,
        );
        expect(area).toBeCloseTo(polygonExtentKm(city).areaKm2, 0);
        for (const tile of overview.tiles) {
            const e = polygonExtentKm(tile.polygon);
            expect(Math.max(e.widthKm, e.heightKm)).toBeLessThanOrEqual(
                DIRECT_PLAN_MAX_KM,
            );
        }
    });

    it("clips boundary tiles to a concave plan instead of extending it", () => {
        const tiles = tilesAtSize(lShape, 1.5);
        expect(tiles.some((t) => !t.full)).toBe(true);
        for (const tile of tiles.filter((t) => t.exact))
            for (const p of tile.polygon.coordinates[0])
                expect(pointInPolygon(p as [number, number], lShape)).toBe(
                    true,
                );
        const area = tiles.reduce(
            (n, t) => n + polygonExtentKm(t.polygon).areaKm2,
            0,
        );
        expect(area).toBeCloseTo(polygonExtentKm(lShape).areaKm2, 0);
    });

    it("finds tiles by point and orders prepared, full, central tiles first", () => {
        const { tiles } = planningTiles(city);
        const hit = tileAt(tiles, tiles[3].center);
        expect(hit?.id).toBe(tiles[3].id);
        const prepared = new Set([tiles.at(-1)!.id]);
        const order = batchOrder(tiles, prepared, city);
        expect(order[0].id).toBe(tiles.at(-1)!.id);
        expect(order.slice(1).findIndex((t) => !t.full)).toBeGreaterThan(-1);
        const firstPartial = order.slice(1).findIndex((t) => !t.full);
        expect(order.slice(1, firstPartial + 1).every((t) => t.full)).toBe(
            true,
        );
    });

    it("rejects invalid sizes", () => {
        expect(() => tilesAtSize(city, 1)).toThrow("tile_size_invalid");
    });
});
