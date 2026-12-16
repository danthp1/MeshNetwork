import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";
import { missingPlanningData } from "@/lib/planner-view";

export function PlannerDataStatus({
    hasPolygon,
    ready,
    failed,
    supported,
    cells,
    candidates,
    reason,
    onRetry,
    onPilot,
}: {
    hasPolygon: boolean;
    ready: boolean;
    failed: boolean;
    supported: boolean;
    cells: number;
    candidates: number;
    reason?: string | null;
    onRetry: () => void;
    onPilot: () => void;
}) {
    const text = failed
        ? "Pilotdaten konnten nicht geprüft werden. Erneut versuchen."
        : !hasPolygon
          ? "Gebiet auf der Karte zeichnen."
          : !ready
            ? "Pilotdaten werden geprüft …"
            : !supported
              ? reason === "planning_polygon_too_small"
                  ? "Gebiet enthält keine 50-m-Zielzelle. Polygon vergrößern."
                  : missingPlanningData
              : !candidates
                ? "Keine geeigneten Node-Gebäude in diesem Gebiet."
                : `Geprüfte Pilotdaten vorhanden · ${cells} Zielzellen`;
    return (
        <>
            <p role="status" data-testid="planning-area-status">
                {text}
            </p>
            {failed && (
                <Button variant="outline" onClick={onRetry}>
                    Erneut versuchen
                </Button>
            )}
            {ready && hasPolygon && !supported && (
                <Button variant="ghost" onClick={onPilot}>
                    Berliner Pilot verwenden
                </Button>
            )}
            <Dialog>
                <DialogTrigger asChild>
                    <Button variant="ghost">Daten & Grenzen</Button>
                </DialogTrigger>
                <DialogContent className="mesh-planner-dialog">
                    <DialogTitle>Daten & Grenzen</DialogTitle>
                    <DialogDescription>
                        Berliner Pilot · geprüfte Rechenquellen, keine
                        Feldfreigabe.
                    </DialogDescription>
                    <p>
                        26 mögliche Node-Dächer, 1402 OSM-Hauptgebäude als
                        Proxyziele, 50-m-Outdoor-Zellen. Mapbox stellt die
                        Weltkarte dar. Dynamische OSM-Gebäude sind ungeprüfte
                        Geometrie und liefern keine qualifizierten weltweiten
                        Rechendaten.
                    </p>
                    <p>
                        Ein Gebäude ist eine gleich gewichtete Proxy-Einheit,
                        keine Einwohnerzahl. Grundflächengewichtung summiert die
                        Footprintflächen, keine exakte GIS-Flächenunion.
                    </p>
                    <p>
                        Unverändertes CNN: Outdoor-RX 1,5 m. Dachlinks
                        analytisch-vorläufig. Regeln und fit-only GNN-Ranking,
                        keine gelernte Aufgabenklassifikation oder optimale
                        Planung.
                    </p>
                    <p>
                        Kein Indoor-, Routing-, Airtime-, Strom-, Wetter- oder
                        Hardware-Nachweis. Ausfallschutz prüft nur strukturelle
                        Graphverbindung, nicht Empfang nach Ausfall.
                    </p>
                </DialogContent>
            </Dialog>
        </>
    );
}
