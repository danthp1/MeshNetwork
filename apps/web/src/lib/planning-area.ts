import type { MeshArea } from "./client-mesh-core";
import { areaPolygon, vertex } from "./incremental-map";
export type PlanningPolygon = {
    type: "Polygon";
    coordinates: [number, number][][];
};
type Point = [number, number];
const cross = (a: Point, b: Point, c: Point) =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
function onEdge(p: Point, a: Point, b: Point) {
    return (
        Math.abs(cross(a, b, p)) <= 1e-12 &&
        p[0] >= Math.min(a[0], b[0]) - 1e-12 &&
        p[0] <= Math.max(a[0], b[0]) + 1e-12 &&
        p[1] >= Math.min(a[1], b[1]) - 1e-12 &&
        p[1] <= Math.max(a[1], b[1]) + 1e-12
    );
}
function intersects(a: Point, b: Point, c: Point, d: Point) {
    return (
        (cross(a, b, c) * cross(a, b, d) < 0 &&
            cross(c, d, a) * cross(c, d, b) < 0) ||
        onEdge(a, c, d) ||
        onEdge(b, c, d) ||
        onEdge(c, a, b) ||
        onEdge(d, a, b)
    );
}
export function pointInRing(point: Point, ring: Point[]) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i],
            b = ring[j];
        if (onEdge(point, a, b)) return true;
        if (
            a[1] > point[1] !== b[1] > point[1] &&
            point[0] <
                ((b[0] - a[0]) * (point[1] - a[1])) / (b[1] - a[1]) + a[0]
        )
            inside = !inside;
    }
    return inside;
}
export function pointInPolygon(point: Point, polygon: PlanningPolygon) {
    return (
        pointInRing(point, polygon.coordinates[0]) &&
        !polygon.coordinates.slice(1).some((r) => pointInRing(point, r))
    );
}
export function validatePlanningPolygon(
    value: unknown,
): asserts value is PlanningPolygon {
    const p = value as PlanningPolygon;
    if (
        p?.type !== "Polygon" ||
        !Array.isArray(p.coordinates) ||
        p.coordinates.length !== 1
    )
        throw new Error("planning_polygon_invalid");
    const ring = p.coordinates[0];
    if (
        !Array.isArray(ring) ||
        ring.length < 4 ||
        ring.length > 501 ||
        ring.some(
            (n) =>
                !Array.isArray(n) ||
                n.length !== 2 ||
                !n.every(Number.isFinite) ||
                Math.abs(n[0]) > 180 ||
                Math.abs(n[1]) > 85.051129,
        ) ||
        ring[0][0] !== ring.at(-1)![0] ||
        ring[0][1] !== ring.at(-1)![1]
    )
        throw new Error("planning_polygon_invalid");
    for (let i = 0; i < ring.length - 1; i++) {
        if (ring[i][0] === ring[i + 1][0] && ring[i][1] === ring[i + 1][1])
            throw new Error("planning_polygon_invalid");
        for (let j = i + 2; j < ring.length - 1; j++)
            if (
                !(i === 0 && j === ring.length - 2) &&
                intersects(ring[i], ring[i + 1], ring[j], ring[j + 1])
            )
                throw new Error("planning_polygon_invalid");
    }
    if (
        Math.abs(
            ring
                .slice(0, -1)
                .reduce(
                    (s, a, i) =>
                        s + a[0] * ring[i + 1][1] - ring[i + 1][0] * a[1],
                    0,
                ),
        ) < 1e-12
    )
        throw new Error("planning_polygon_invalid");
}
export function qualifyPlanningArea(
    polygon: PlanningPolygon,
    vertices: Float64Array,
): {
    supported: boolean;
    reason: string | null;
    area: MeshArea;
    cells: number[];
} {
    validatePlanningPolygon(polygon);
    const full = { row0: 0, column0: 0, row1: 40, column1: 40 },
        pilot = areaPolygon(vertices, full) as PlanningPolygon;
    if (
        !polygon.coordinates[0].every((p) =>
            pointInRing(p, pilot.coordinates[0]),
        )
    )
        return {
            supported: false,
            reason: "planning_source_data_missing",
            area: full,
            cells: [],
        };
    const cells: number[] = [];
    for (let r = 0; r < 40; r++)
        for (let c = 0; c < 40; c++) {
            const corners = [
                vertex(vertices, r, c),
                vertex(vertices, r, c + 1),
                vertex(vertices, r + 1, c),
                vertex(vertices, r + 1, c + 1),
            ];
            const center: Point = [
                corners.reduce((s, p) => s + p[0], 0) / 4,
                corners.reduce((s, p) => s + p[1], 0) / 4,
            ];
            if (pointInPolygon(center, polygon)) cells.push(r * 40 + c);
        }
    if (!cells.length)
        return {
            supported: false,
            reason: "planning_polygon_too_small",
            area: full,
            cells,
        };
    return {
        supported: true,
        reason: null,
        cells,
        area: {
            row0: Math.min(...cells.map((i) => Math.floor(i / 40))),
            column0: Math.min(...cells.map((i) => i % 40)),
            row1: Math.max(...cells.map((i) => Math.floor(i / 40))) + 1,
            column1: Math.max(...cells.map((i) => i % 40)) + 1,
        },
    };
}
