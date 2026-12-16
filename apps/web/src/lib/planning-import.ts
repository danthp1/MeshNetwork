import type { MeshPacket } from "./client-mesh-core";
import {
    DEFAULT_NETWORK_GOALS,
    validateNetworkInput,
} from "./network-mesh-core";
import type { NetworkInput } from "./network-mesh-core";
import { validatePlanningPolygon } from "./planning-area";
export function parsePlanningImport(
    text: string,
    packet: MeshPacket,
    current: NetworkInput,
): NetworkInput {
    if (new TextEncoder().encode(text).length > 262144)
        throw new Error("planning_import_invalid");
    let value: any;
    try {
        value = JSON.parse(text);
    } catch {
        const rows = text
            .trim()
            .split(/\r?\n/)
            .map((s) => s.trim().replace(/^"|"$/g, ""));
        if (["id", "building_id"].includes(rows[0])) rows.shift();
        value = { existing_buildings: rows };
    }
    const geometry =
        value?.type === "Feature"
            ? value.geometry
            : value?.type === "FeatureCollection" &&
                value.features?.length === 1
              ? value.features[0].geometry
              : value;
    if (geometry?.type === "Polygon") {
        validatePlanningPolygon(geometry);
        return { ...current, polygon: geometry };
    }
    const imported = value?.network?.input ?? value?.input ?? value;
    const result: NetworkInput = { ...current };
    if (imported?.polygon !== undefined) {
        validatePlanningPolygon(imported.polygon);
        result.polygon = imported.polygon;
    }
    if (imported?.name !== undefined) result.name = imported.name;
    if (imported?.goals !== undefined) {
        const g = imported.goals;
        if (g.populationCoverage !== undefined && g.populationCoverage !== null)
            throw new Error("planning_import_invalid");
        result.goals = {
            areaCoverage: g.areaCoverage,
            buildingCoverage: g.buildingCoverage ?? null,
            buildingWeighting:
                g.buildingWeighting ?? DEFAULT_NETWORK_GOALS.buildingWeighting,
            nodeFailures: g.nodeFailures,
            maxHops: g.maxHops,
        };
    }
    if (imported?.maxNodes !== undefined) result.maxNodes = imported.maxNodes;
    const ids = imported?.existing_buildings ?? imported?.selectedIds;
    if (ids !== undefined) {
        if (!Array.isArray(ids) || ids.length > 32)
            throw new Error("planning_import_invalid");
        result.selectedIds = ids.map((id: unknown) => {
            const candidate = packet.candidates.find(
                (n) => n.id === id || n.building_id === id,
            );
            if (!candidate) throw new Error("planning_import_invalid");
            return candidate.id;
        });
    }
    if (
        !imported ||
        typeof imported !== "object" ||
        ![
            "polygon",
            "goals",
            "existing_buildings",
            "selectedIds",
            "name",
            "maxNodes",
        ].some((k) => k in imported)
    )
        throw new Error("planning_import_invalid");
    validateNetworkInput(result);
    return result;
}
