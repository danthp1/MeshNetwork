import type { NetworkResult } from "@/network-mesh";
import { useEffect, useRef } from "react";
import {
    mainTarget,
    networkConnectionLabel,
    percentage,
    splitCounts,
} from "@/lib/planner-view";

const reasons: Record<string, string> = {
    targets_met:
        "Alle unterstützten Modell-/Graphziele erreicht – keine Feldfreigabe.",
    budget_exhausted:
        "Node-Budget ausgeschöpft; offene Ziele bleiben sichtbar.",
    no_connecting_path:
        "Bestehende Netzteile lassen sich mit den bekannten gegenseitigen Links nicht verbinden.",
    no_improving_candidate:
        "Kein weiterer geeigneter Schritt innerhalb des Budgets verbessert die Ziele.",
    no_reachable_candidate:
        "Kein weiterer Standort hat eine Funkverbindung zum bestehenden Netz.",
};
const objectiveNames: Record<string, string> = {
    connect_existing: "Bestehende Netzteile verbinden",
    coverage: "Outdoor-Flächenziel erweitern",
    building_proxy: "Gebäude-Proxy versorgen",
    resilience: "Alternative Verbindungen ergänzen",
    limit_graph_hops: "Verbindungswege verkürzen",
    minimize_new_nodes: "Nach Zielerreichung stoppen",
};
export function PlannerResult({
    result,
    onFocus,
}: {
    result: NetworkResult;
    onFocus: (id: string) => void;
}) {
    const heading = useRef<HTMLHeadingElement>(null);
    useEffect(() => {
        heading.current?.focus({ preventScroll: true });
    }, []);
    const plan = result.network,
        input = plan.input,
        target = mainTarget(input, plan);
    const buildings = splitCounts(
            plan.covered_building_count,
            plan.known_building_count,
            plan.building_target_count,
        ),
        cells = splitCounts(
            plan.covered_cells.length,
            plan.known_cells.length,
            plan.target_count,
        );
    return (
        <section data-testid="mesh-result" className="mesh-planner-result">
            <h2 ref={heading} tabIndex={-1}>
                {plan.all_goals_met
                    ? "Modell-/Graphziele erreicht"
                    : "Teilvorschlag · Ziele offen"}
            </h2>
            <span className="mesh-planner-muted">Unverifiziert</span>
            <p className="mesh-planner-quota">
                {target.label}: <strong>{target.achieved}</strong> /{" "}
                {target.desired}
                <span>{target.status}</span>
            </p>
            {input.goals.areaCoverage > 0 && (
                <p>
                    Outdoor-Flächenziel: {percentage(plan.area_coverage_ratio)}{" "}
                    / {percentage(input.goals.areaCoverage, 0)} ·{" "}
                    {plan.goals_met.area ? "erreicht" : "offen"}
                </p>
            )}
            <p>
                {plan.selected_nodes.length} Nodes von max. {input.maxNodes} ·{" "}
                {plan.existing_ids.length} Bestand + {plan.proposed_ids.length}{" "}
                neu
            </p>
            <p>
                {networkConnectionLabel(plan)} ·{" "}
                {plan.metrics.articulationIds.length} Trennknoten
            </p>
            <p>
                Ausfallschutz:{" "}
                {input.goals.nodeFailures === 0
                    ? "nicht gefordert"
                    : plan.goals_met.resilience
                      ? "strukturell erreicht"
                      : "offen"}
            </p>
            <p data-testid="building-proxy-result">
                Gebäude (Anzahlen): {buildings.covered} modellversorgt ·{" "}
                {buildings.negative} bekannt nicht modellversorgt ·{" "}
                {buildings.unknown} unbekannt
            </p>
            <p>{cells.unknown} Outdoor-Zellen unbekannt.</p>
            <p>{reasons[plan.stop_reason] ?? "Ziele und Vorgaben prüfen."}</p>
            <details className="mesh-planner-details">
                <summary>Bewertungsdetails</summary>
                <p>
                    Outdoor-Zellen: {cells.covered} modellversorgt ·{" "}
                    {cells.negative} bekannt nicht modellversorgt ·{" "}
                    {cells.unknown} unbekannt / {cells.total}
                </p>
                <p>
                    Outdoor-Flächenquote: {percentage(plan.area_coverage_ratio)}{" "}
                    · Ziel{" "}
                    {input.goals.areaCoverage > 0
                        ? plan.goals_met.area
                            ? "erreicht"
                            : "offen"
                        : "nicht gefordert"}
                </p>
                <p>
                    Gebäudeanzahlquote:{" "}
                    {percentage(plan.building_coverage_ratio)} ·
                    Grundflächenquote:{" "}
                    {percentage(plan.built_area_proxy_coverage_ratio)}
                </p>
                <p>
                    Verbindung:{" "}
                    {plan.goals_met.connectivity ? "erreicht" : "offen"} ·
                    Graph-Wege: {plan.metrics.diameter ?? "unbekannt"} /{" "}
                    {input.goals.maxHops} Schritte ·{" "}
                    {plan.goals_met.hops ? "erreicht" : "offen"}
                </p>
                <p>
                    Trennknoten:{" "}
                    {plan.metrics.articulationIds.join(", ") || "keine"}
                </p>
                <p>
                    Netzteile:{" "}
                    {plan.metrics.components
                        .map((c) => c.join(", "))
                        .join(" / ")}
                </p>
                <p>Echte Bevölkerungs- und Innenraumabdeckung: unbekannt.</p>
            </details>
            <details className="mesh-planner-details">
                <summary>Gebäude-Nodes ({plan.selected_nodes.length})</summary>
                <ol>
                    {plan.selected_nodes.map((n) => (
                        <li key={n.id}>
                            <button type="button" onClick={() => onFocus(n.id)}>
                                {n.building_id} ·{" "}
                                {plan.existing_ids.includes(n.id)
                                    ? "Bestand"
                                    : "Vorschlag"}
                            </button>
                        </li>
                    ))}
                </ol>
            </details>
            <details className="mesh-planner-details">
                <summary>Diagnose</summary>
                <p
                    data-testid="mesh-timings"
                    data-new-inference={result.timings.newInference}
                >
                    Neue CNN-Kandidaten: {result.timings.newInference} · Cache:{" "}
                    {result.timings.cached} · CNN{" "}
                    {result.timings.inferenceMs.toFixed(1)} ms · Decoder/GNN{" "}
                    {result.timings.planningMs.toFixed(1)} ms
                </p>
                <ul>
                    {plan.objectives.map((o) => (
                        <li key={o}>{objectiveNames[o] ?? o}</li>
                    ))}
                </ul>
                <ol>
                    {plan.strategy_trace.map((s, i) => (
                        <li key={i}>
                            {objectiveNames[s.objective] ?? s.objective} ·{" "}
                            {s.added_ids.length} neue Gebäude
                        </li>
                    ))}
                </ol>
                <p>
                    CNN: {result.packet.model_sha256} · GNN:{" "}
                    {result.packet.gnn_model.sha256}
                </p>
                <p>Quellen: {JSON.stringify(result.packet.source_hashes)}</p>
                <ul>
                    {plan.warnings.map((w) => (
                        <li key={w}>{w}</li>
                    ))}
                </ul>
            </details>
        </section>
    );
}
