import type { LocalPlannerPlan } from "@/planner-plans";
import type { PlanningPolygon } from "@/lib/planning-area";

/** Approximate geodesic area of the outer ring, formatted for display only. */
export function formatPolygonArea(polygon: PlanningPolygon | undefined) {
    const ring = polygon?.coordinates[0];
    if (!ring || ring.length < 4) return "—";
    const rad = Math.PI / 180,
        r = 6371.0088;
    let sum = 0;
    for (let i = 0; i < ring.length - 1; i++) {
        const [x1, y1] = ring[i],
            [x2, y2] = ring[i + 1];
        sum += (x2 - x1) * rad * (2 + Math.sin(y1 * rad) + Math.sin(y2 * rad));
    }
    const km2 = Math.abs((sum * r * r) / 2);
    return `${km2.toLocaleString("de", {
        maximumFractionDigits: km2 < 10 ? 1 : 0,
    })} km²`;
}

export function planStatus(status: LocalPlannerPlan["status"]): {
    label: string;
    variant: "default" | "secondary" | "destructive" | "outline";
} {
    switch (status) {
        case "preparing":
            return { label: "Profile laden …", variant: "secondary" };
        case "running":
            return { label: "Berechnet …", variant: "secondary" };
        case "ready":
            return { label: "Modellvorschlag", variant: "secondary" };
        case "error":
            return { label: "Daten prüfen", variant: "destructive" };
        default:
            return { label: "Entwurf", variant: "outline" };
    }
}

const STOP_REASONS: Record<string, string> = {
    targets_met: "Ziele erreicht",
    budget_exhausted: "Node-Budget ausgeschöpft",
    no_reachable_candidate: "Kein weiterer Standort per Funk erreichbar",
    no_improving_candidate: "Kein Standort verbessert die Ziele weiter",
    no_connecting_path: "Netzteile lassen sich nicht verbinden",
};
export const stopReasonText = (reason: string | undefined) =>
    (reason && STOP_REASONS[reason]) ?? "Berechnung beendet";
