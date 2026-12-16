import type { MeshArea, MeshPacket } from "./client-mesh-core";
import { pointInPolygon } from "./planning-area";
import type { PlanningPolygon } from "./planning-area";
export const BUILDING_PROXY_ASSUMPTION = "one_osm_main_building_one_proxy_unit";
export type BuildingProxyTarget = {
    id: string;
    x: number;
    y: number;
    cell: number | null;
    area_m2: number;
};
export type BuildingProxy = {
    schema: string;
    assumption: string;
    coverage_reference: string;
    source_sha256: string;
    grid_version: string;
    field_validated: false;
    targets: BuildingProxyTarget[];
    sha256?: string;
};
export function validateBuildingProxy(
    proxy: BuildingProxy,
    packet: MeshPacket,
) {
    if (
        proxy?.schema !== "meshnetwork_equal_building_proxy_v1" ||
        proxy.assumption !== BUILDING_PROXY_ASSUMPTION ||
        proxy.coverage_reference !==
            "nearest_outdoor_50m_cell_within_50m_of_footprint" ||
        proxy.source_sha256 !== packet.source_hashes.buildings ||
        proxy.grid_version !== "berlin-2km-50m-v1" ||
        proxy.field_validated !== false ||
        !Array.isArray(proxy.targets) ||
        !proxy.targets.length ||
        proxy.targets.length > 8192
    )
        throw new Error("building_proxy_invalid");
    const ids = new Set<string>();
    for (const t of proxy.targets) {
        if (
            typeof t.id !== "string" ||
            !t.id.length ||
            t.id.length > 100 ||
            ids.has(t.id) ||
            ![t.x, t.y, t.area_m2].every(Number.isFinite) ||
            t.x < 380000 ||
            t.x >= 382000 ||
            t.y < 5818000 ||
            t.y >= 5820000 ||
            t.area_m2 <= 0 ||
            t.area_m2 > 4e6 ||
            !(
                t.cell === null ||
                (Number.isInteger(t.cell) && t.cell >= 0 && t.cell < 1600)
            )
        )
            throw new Error("building_proxy_invalid");
        ids.add(t.id);
    }
}
export function proxyTargets(
    proxy: BuildingProxy,
    area: MeshArea,
    polygon?: PlanningPolygon,
    vertices?: Float64Array,
): BuildingProxyTarget[] {
    if (polygon && !vertices) throw new Error("building_proxy_invalid");
    return proxy.targets.filter((t) => {
        if (
            !polygon &&
            !(
                t.x >= 380000 + area.column0 * 50 &&
                t.x < 380000 + area.column1 * 50 &&
                t.y >= 5818000 + area.row0 * 50 &&
                t.y < 5818000 + area.row1 * 50
            )
        )
            return false;
        if (!polygon) return true;
        // Bilinear interpolation of the independently checked projected-grid vertices.
        const r = (t.y - 5818000) / 50,
            c = (t.x - 380000) / 50,
            r0 = Math.floor(r),
            c0 = Math.floor(c),
            fr = r - r0,
            fc = c - c0;
        const coordinate = (axis: number) =>
            [0, 1].reduce(
                (sum, dr) =>
                    sum +
                    [0, 1].reduce(
                        (s, dc) =>
                            s +
                            vertices![((r0 + dr) * 41 + c0 + dc) * 2 + axis] *
                                (dr ? fr : 1 - fr) *
                                (dc ? fc : 1 - fc),
                        0,
                    ),
                0,
            );
        return pointInPolygon([coordinate(0), coordinate(1)], polygon);
    });
}
