import { validateNetworkInput } from "./network-mesh-core";
import type {
    NetworkGoals,
    NetworkInput,
    NetworkPlan,
} from "./network-mesh-core";

export const missingPlanningData =
    "Für dieses Gebiet fehlen geprüfte Rechendaten. Es wird nicht auf den Pilot zugeschnitten.";
export type SavedPlannerResult = {
    resource: object;
    owner: string | null;
    fingerprint: string;
};
export function isCurrentSaved(
    saved: SavedPlannerResult | undefined,
    current: SavedPlannerResult,
) {
    return (
        !!saved &&
        saved.resource === current.resource &&
        saved.owner === current.owner &&
        saved.fingerprint === current.fingerprint
    );
}
export type PlannerSaveAttempt = SavedPlannerResult & {
    operation: string;
    error: string | null;
};
export function currentPlannerSaveError(
    attempt: PlannerSaveAttempt | undefined,
    current: SavedPlannerResult,
) {
    return attempt?.operation &&
        attempt.error &&
        isCurrentSaved(attempt, current)
        ? attempt.error
        : null;
}
export function networkConnectionLabel(
    plan: Pick<NetworkPlan, "selected_nodes" | "metrics" | "goals_met">,
) {
    if (!plan.selected_nodes.length)
        return "Noch keine Gebäude-Nodes · kein Mesh";
    if (plan.selected_nodes.length === 1)
        return "Einzelstandort · noch kein mehrknotiges Mesh";
    if (plan.goals_met.connectivity && plan.metrics.connected)
        return "Netz verbunden";
    return plan.metrics.components.length > 1
        ? `${plan.metrics.components.length} getrennte Netzteile · Verbindung offen`
        : "Mehrknotiges Netz · Verbindungsziel offen";
}
export function percentage(value: number | null | undefined, digits = 1) {
    return value == null
        ? "unbekannt"
        : `${(value * 100).toLocaleString("de", { minimumFractionDigits: digits, maximumFractionDigits: digits })} %`;
}
export function mainTarget(input: NetworkInput, plan: NetworkPlan) {
    const weighted = input.goals.buildingWeighting === "footprint_area";
    const requested = (input.goals.buildingCoverage ?? 0) > 0;
    return {
        label: weighted ? "Grundflächenziel" : "Gebäudenziel",
        achieved: percentage(
            weighted
                ? plan.built_area_proxy_coverage_ratio
                : plan.building_coverage_ratio,
        ),
        desired: requested
            ? percentage(input.goals.buildingCoverage, 0)
            : "nicht gefordert",
        status: !requested
            ? "nicht gefordert"
            : plan.goals_met.buildings
              ? "erreicht"
              : "offen",
    };
}
export function splitCounts(covered: number, known: number, total: number) {
    if (
        ![covered, known, total].every(Number.isInteger) ||
        covered < 0 ||
        covered > known ||
        known > total
    )
        throw new Error("planner_counts_invalid");
    return {
        covered,
        negative: known - covered,
        unknown: total - known,
        total,
    };
}
export function advancedSummary(goals: NetworkGoals) {
    return `${goals.areaCoverage > 0 ? `Flächenziel ${percentage(goals.areaCoverage, 0)}` : "Flächenziel aus"}${goals.buildingWeighting === "footprint_area" ? " · nach Grundfläche" : ""} · max. ${goals.maxHops} Schritte`;
}
export function fieldErrors(input: NetworkInput): Record<string, string> {
    const errors: Record<string, string> = {};
    if (!input.name?.trim() || input.name.trim().length > 80)
        errors.name = "Name eingeben (1–80 Zeichen).";
    if (
        !Number.isInteger(input.maxNodes) ||
        input.maxNodes < 1 ||
        input.maxNodes > 128
    )
        errors.maxNodes = "1–128 ganze Nodes eingeben.";
    else if (input.maxNodes < input.selectedIds.length)
        errors.maxNodes = `Budget liegt unter den ${input.selectedIds.length} Bestands-Nodes.`;
    const g = input.goals;
    if (
        g.buildingCoverage !== null &&
        (!Number.isFinite(g.buildingCoverage) ||
            g.buildingCoverage < 0 ||
            g.buildingCoverage > 1)
    )
        errors.buildingCoverage = "0–100 % eingeben oder das Ziel leer lassen.";
    if (
        !Number.isFinite(g.areaCoverage) ||
        g.areaCoverage < 0 ||
        g.areaCoverage > 1
    )
        errors.areaCoverage = "0–100 % eingeben.";
    if (!Number.isInteger(g.maxHops) || g.maxHops < 1 || g.maxHops > 7)
        errors.maxHops = "1–7 ganze Verbindungsschritte eingeben.";
    return errors;
}
export function startReason(options: {
    input: NetworkInput;
    assets: boolean;
    supported: boolean;
    candidateCount: number;
    outsideCount: number;
    drawing: boolean;
    busy: boolean;
    saving: boolean;
    importing: boolean;
}) {
    if (options.saving) return "Speicherung abwarten.";
    if (options.busy) return "Netzvorschlag wird berechnet …";
    if (options.importing) return "Import abschließen oder abbrechen.";
    if (options.drawing) return "Zeichnen abschließen oder abbrechen.";
    if (!options.input.polygon) return "Gebiet auf der Karte zeichnen.";
    if (!options.assets)
        return "Geprüfte Pilotdaten abwarten oder erneut laden.";
    if (!options.supported) return missingPlanningData;
    if (options.outsideCount)
        return "Bestands-Nodes liegen außerhalb des Polygons. Gebiet ändern oder ausdrücklich entfernen.";
    if (!options.candidateCount)
        return "Keine geeigneten Node-Gebäude in diesem Gebiet.";
    const errors = fieldErrors(options.input);
    if (Object.keys(errors).length) return Object.values(errors)[0];
    try {
        validateNetworkInput(options.input);
    } catch {
        return "Gebiet, Bestand und Vorgaben prüfen.";
    }
    return null;
}
