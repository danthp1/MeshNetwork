import type { Candidate, MeshArea, MeshPacket } from "./client-mesh-core";
import type { IncrementalStep } from "./incremental-mesh-core";
type Polygon = { type: "Polygon"; coordinates: number[][][] };
type Geometry =
    | Polygon
    | { type: "MultiPolygon"; coordinates: number[][][][] }
    | { type: "LineString"; coordinates: number[][] };
type FeatureCollection = {
    type: "FeatureCollection";
    features: {
        type: "Feature";
        properties: Record<string, unknown>;
        geometry: Geometry;
    }[];
};

export function vertex(
    vertices: Float64Array,
    row: number,
    column: number,
): [number, number] {
    const i = (row * 41 + column) * 2;
    return [vertices[i], vertices[i + 1]];
}
export function areaPolygon(vertices: Float64Array, a: MeshArea): Polygon {
    return {
        type: "Polygon",
        coordinates: [
            [
                vertex(vertices, a.row0, a.column0),
                vertex(vertices, a.row0, a.column1),
                vertex(vertices, a.row1, a.column1),
                vertex(vertices, a.row1, a.column0),
                vertex(vertices, a.row0, a.column0),
            ],
        ],
    };
}
export function nearestVertex(
    vertices: Float64Array,
    lng: number,
    lat: number,
): [number, number] | null {
    // Reject points outside the prepared quadrilateral, not merely its bounding box.
    const ring = areaPolygon(vertices, {
        row0: 0,
        column0: 0,
        row1: 40,
        column1: 40,
    }).coordinates[0];
    let inside = false;
    for (let i = 0, j = 3; i < 4; j = i++) {
        const a = ring[i],
            b = ring[j];
        if (
            a[1] > lat !== b[1] > lat &&
            lng < ((b[0] - a[0]) * (lat - a[1])) / (b[1] - a[1]) + a[0]
        )
            inside = !inside;
    }
    if (!inside) return null;
    let best = 0,
        distance = Infinity;
    for (let i = 0; i < vertices.length; i += 2) {
        const d =
            ((vertices[i] - lng) * Math.cos((lat * Math.PI) / 180)) ** 2 +
            (vertices[i + 1] - lat) ** 2;
        if (d < distance) {
            distance = d;
            best = i / 2;
        }
    }
    return [Math.floor(best / 41), best % 41];
}
export function meshMapData(
    packet: MeshPacket,
    vertices: Float64Array,
    area: MeshArea,
    step?: Pick<IncrementalStep, "covered_cells" | "selected_links">,
    existingIds: string[] = [],
    selectedIds: string[] = [],
    polygon?: { type: "Polygon"; coordinates: number[][][] },
    options?: {
        assessment?: { targetCells: number[]; knownCells: number[] };
        showArea?: boolean;
        failedIds?: string[];
        isolatedIds?: string[];
        outage?: Geometry;
        activeNodeId?: string;
        activeNodeCoveredCells?: number[];
        activeNodeCellLoss?: number[];
        cellLoss?: Record<number, number>;
        showNetworkCoverage?: boolean;
    },
) {
    const failed = new Set(options?.failedIds),
        isolated = new Set(options?.isolatedIds),
        activeId = options?.activeNodeId;
    const directNeighbors = new Set<string>();
    if (activeId && step) {
        for (const link of step.selected_links) {
            if (link.source === activeId) directNeighbors.add(link.target);
            else if (link.target === activeId) directNeighbors.add(link.source);
        }
    }
    const data: FeatureCollection = { type: "FeatureCollection", features: [] };
    const add = (kind: string, geometry: Geometry, extra = {}) =>
        data.features.push({
            type: "Feature",
            properties: { kind, ...extra },
            geometry,
        });
    add(
        "pilot",
        areaPolygon(vertices, { row0: 0, column0: 0, row1: 40, column1: 40 }),
    );
    if (options?.showArea !== false)
        add("area", polygon ?? areaPolygon(vertices, area));
    for (const n of packet.candidates)
        if (n.footprint_wgs84)
            add("building", n.footprint_wgs84 as Geometry, {
                id: n.id,
                building_id: n.building_id,
                role: failed.has(n.id)
                    ? "failed"
                    : isolated.has(n.id)
                      ? "isolated"
                      : existingIds.includes(n.id)
                        ? "existing"
                        : selectedIds.includes(n.id)
                          ? "planned"
                          : "available",
                highlight: !activeId
                    ? "normal"
                    : n.id === activeId
                      ? "selected"
                      : directNeighbors.has(n.id)
                        ? "neighbor"
                        : "dimmed",
                node_number: existingIds.includes(n.id)
                    ? "B"
                    : selectedIds.includes(n.id)
                      ? String(selectedIds.indexOf(n.id) + 1)
                      : "",
            });
    if (step) {
        const covered = new Set(step.covered_cells),
            known = new Set(options?.assessment?.knownCells),
            activeCovered = options?.activeNodeCoveredCells
                ? new Set(options.activeNodeCoveredCells)
                : undefined;
        const activeLoss = new Map<number, number>();
        if (
            options?.activeNodeCoveredCells &&
            options?.activeNodeCellLoss &&
            options.activeNodeCoveredCells.length ===
                options.activeNodeCellLoss.length
        ) {
            for (let k = 0; k < options.activeNodeCoveredCells.length; k++) {
                const loss = options.activeNodeCellLoss[k];
                if (Number.isFinite(loss))
                    activeLoss.set(options.activeNodeCoveredCells[k], loss);
            }
        }
        const cellsToRender = activeCovered
            ? options?.showNetworkCoverage
                ? Array.from(
                      new Set([
                          ...(options?.assessment?.targetCells ??
                              step.covered_cells),
                          ...activeCovered,
                      ]),
                  )
                : Array.from(activeCovered)
            : (options?.assessment?.targetCells ?? step.covered_cells);
        for (const i of cellsToRender) {
            const r = Math.floor(i / 40),
                c = i % 40;
            const role = activeCovered
                ? activeCovered.has(i)
                    ? "node_covered"
                    : covered.has(i)
                      ? "covered_dim"
                      : known.has(i)
                        ? "negative"
                        : "unknown"
                : options?.assessment
                  ? covered.has(i)
                      ? "covered"
                      : known.has(i)
                        ? "negative"
                        : "unknown"
                  : "covered";
            const rawLoss =
                role === "node_covered"
                    ? activeLoss.get(i)
                    : role === "covered" || role === "covered_dim"
                      ? options?.cellLoss?.[i]
                      : undefined;
            const lossProp =
                typeof rawLoss === "number" && Number.isFinite(rawLoss)
                    ? { loss_db: Math.round(rawLoss * 10) / 10 }
                    : {};
            add(
                "coverage",
                areaPolygon(vertices, {
                    row0: r,
                    column0: c,
                    row1: r + 1,
                    column1: c + 1,
                }),
                options?.assessment || activeCovered
                    ? { role, cell: i, ...lossProp }
                    : lossProp,
            );
        }
        for (const link of step.selected_links) {
            const a = packet.candidates.find((n) => n.id === link.source)!,
                b = packet.candidates.find((n) => n.id === link.target)!;
            add(
                "link",
                {
                    type: "LineString",
                    coordinates: [a.wgs84, b.wgs84],
                },
                {
                    source: link.source,
                    target: link.target,
                    direct: activeId
                        ? link.source === activeId || link.target === activeId
                        : true,
                },
            );
        }
    }
    if (options?.outage) add("outage", options.outage);
    return data;
}
export function buildingAt(
    nodes: Candidate[],
    lng: number,
    lat: number,
): string | null {
    const inRing = (ring: number[][]) => {
        let inside = false;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const a = ring[i],
                b = ring[j];
            if (
                a[1] > lat !== b[1] > lat &&
                lng < ((b[0] - a[0]) * (lat - a[1])) / (b[1] - a[1]) + a[0]
            )
                inside = !inside;
        }
        return inside;
    };
    for (const n of [...nodes].sort(
        (a, b) => a.footprint_m2 - b.footprint_m2 || a.id.localeCompare(b.id),
    )) {
        const geometry = n.footprint_wgs84 as
            | Polygon
            | { type: "MultiPolygon"; coordinates: number[][][][] }
            | undefined;
        if (!geometry) continue;
        const polygons =
            geometry.type === "Polygon"
                ? [geometry.coordinates]
                : geometry.coordinates;
        if (
            polygons.some(
                (rings) => inRing(rings[0]) && !rings.slice(1).some(inRing),
            )
        )
            return n.id;
    }
    return null;
}
