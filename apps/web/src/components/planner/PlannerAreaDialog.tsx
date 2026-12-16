import { useRef, useState } from "react";
import type { RefCallback } from "react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { validatePlanningPolygon } from "@/lib/planning-area";
import type { PlanningPolygon } from "@/lib/planning-area";
import { PlannerPlaceSearch } from "./PlannerPlaceSearch";

export function PlannerAreaDialog({
    open,
    onCancel,
    onPolygon,
    onCamera,
    mapRef,
    draftCount = 0,
    onUndo,
    onFinish,
    onRadius,
}: {
    open: boolean;
    onCancel: () => void;
    onPolygon: (polygon: PlanningPolygon) => void;
    onCamera: (center: [number, number], zoom: number) => void;
    mapRef: RefCallback<HTMLDivElement>;
    draftCount?: number;
    onUndo?: () => void;
    onFinish?: () => void;
    onRadius?: (radiusKm: number) => void;
}) {
    const [error, setError] = useState("");
    const [radius, setRadius] = useState("10");
    const fileVersion = useRef(0);
    const cancel = () => {
        fileVersion.current++;
        onCancel();
    };
    return (
        <Dialog
            open={open}
            onOpenChange={(value) => {
                if (!value) cancel();
            }}
        >
            <DialogContent
                className="mesh-planner-dialog mesh-planner-area-dialog"
                showCloseButton={false}
                onPointerDownOutside={(event) => event.preventDefault()}
                onFocusOutside={(event) => {
                    if (
                        event.target instanceof Element &&
                        event.target.closest(".mesh-planner-map-host")
                    )
                        event.preventDefault();
                }}
            >
                <div>
                    <DialogTitle>Planungsgebiet wählen</DialogTitle>
                    <DialogDescription>
                        Ort finden, dann Eckpunkte auf der Karte setzen. Ab drei
                        Punkten kannst du den Umriss bestätigen oder auf den
                        ersten Punkt klicken. Es ist kein Gebiet vorausgewählt.
                    </DialogDescription>
                </div>
                <div className="mesh-planner-area-location">
                    {open && <PlannerPlaceSearch onLocate={onCamera} />}
                </div>
                <div ref={mapRef} className="mesh-planner-area-map" />
                {error && <p role="alert">{error}</p>}
                <DialogFooter className="mesh-planner-area-footer">
                    <Button variant="outline" onClick={cancel}>
                        Abbrechen
                    </Button>
                    <Button
                        variant="outline"
                        disabled={!draftCount}
                        onClick={onUndo}
                    >
                        Punkt zurück
                    </Button>
                    <Button
                        data-primary-action
                        disabled={draftCount < 3}
                        onClick={onFinish}
                    >
                        Gebiet übernehmen
                    </Button>
                    <details className="mesh-planner-area-alternatives">
                        <summary>Radius oder GeoJSON</summary>
                        <p>
                            Gebäude werden direkt aus Mapbox-Kacheln geladen,
                            nicht über Overpass. Keine 100-km²-Grenze.
                            Ortswechsel startet eine neue Zeichnung. Suchtext,
                            Kartenausschnitt und IP gehen an Mapbox.
                        </p>
                        {onRadius && (
                            <div className="mesh-planner-radius">
                                <Label htmlFor="area-radius">
                                    Radius um Kartenmitte (km)
                                </Label>
                                <Input
                                    id="area-radius"
                                    type="number"
                                    min={0.1}
                                    max={10000}
                                    step="any"
                                    value={radius}
                                    onChange={(event) =>
                                        setRadius(event.target.value)
                                    }
                                />
                                <Button
                                    variant="outline"
                                    onClick={() => {
                                        try {
                                            if (!radius.trim())
                                                throw new Error("radius");
                                            onRadius(Number(radius));
                                        } catch {
                                            setError(
                                                "Gültigen Radius wählen. Kreise über Pole oder den Kartenrand werden noch nicht unterstützt.",
                                            );
                                        }
                                    }}
                                >
                                    Kreis übernehmen
                                </Button>
                            </div>
                        )}
                        <div className="mesh-planner-area-file">
                            <Label htmlFor="area-file">
                                Alternativ GeoJSON-Gebiet laden
                            </Label>
                            <Input
                                id="area-file"
                                type="file"
                                accept=".json,.geojson"
                                onChange={(event) => {
                                    const file = event.target.files?.[0];
                                    event.target.value = "";
                                    if (!file) return;
                                    if (file.size > 256 * 1024) {
                                        setError(
                                            "GeoJSON darf höchstens 256 KiB groß sein.",
                                        );
                                        return;
                                    }
                                    const content = event.currentTarget,
                                        version = ++fileVersion.current;
                                    void file
                                        .text()
                                        .then((text) => {
                                            if (
                                                !content.isConnected ||
                                                version !== fileVersion.current
                                            )
                                                return;
                                            const value = JSON.parse(text);
                                            const polygon =
                                                value.type === "Feature"
                                                    ? value.geometry
                                                    : value;
                                            validatePlanningPolygon(polygon);
                                            onPolygon(polygon);
                                        })
                                        .catch(() => {
                                            if (
                                                content.isConnected &&
                                                version === fileVersion.current
                                            )
                                                setError(
                                                    "Kein gültiges GeoJSON-Polygon. Punkte und Kreuzungen prüfen.",
                                                );
                                        });
                                }}
                            />
                        </div>
                    </details>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
