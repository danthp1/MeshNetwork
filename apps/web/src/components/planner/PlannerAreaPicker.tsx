import { useRef, useState } from "react";
import { Circle, FileUp, PenLine, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { CardDescription } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { IncrementalMeshMap } from "@/components/IncrementalMeshMap";
import type { MeshDrawingControls } from "@/components/IncrementalMeshMap";
import { validatePlanningPolygon } from "@/lib/planning-area";
import type { PlanningPolygon } from "@/lib/planning-area";
import { radiusPolygon } from "@/lib/mapbox-buildings";
import { formatPolygonArea } from "./planner-status";

export function PlannerAreaPicker({
    center,
    name,
    initialPolygon,
    onConfirm,
    onCancel,
}: {
    center: [number, number];
    name: string;
    initialPolygon?: PlanningPolygon;
    onConfirm: (polygon: PlanningPolygon, name: string) => void;
    onCancel: () => void;
}) {
    const [polygon, setPolygon] = useState(
            () => initialPolygon ?? radiusPolygon(center, 1),
        ),
        [planName, setPlanName] = useState(name),
        [radius, setRadius] = useState("1"),
        [drawing, setDrawing] = useState(false),
        [session, setSession] = useState(0),
        [count, setCount] = useState(0),
        [error, setError] = useState("");
    const controls = useRef<MeshDrawingControls | null>(null),
        fileVersion = useRef(0);
    const confirm = (value: PlanningPolygon) => {
        try {
            validatePlanningPolygon(value);
            if (!planName.trim()) throw new Error("name");
            onConfirm(value, planName.trim().slice(0, 80));
        } catch {
            setError("Gebiet und Planungsname prüfen.");
        }
    };
    const applyRadius = () => {
        if (drawing) return;
        try {
            setPolygon(radiusPolygon(center, Number(radius)));
            setSession((n) => n + 1);
            setError("");
        } catch {
            setError("Radius prüfen.");
        }
    };
    const cancel = () => {
        fileVersion.current++;
        onCancel();
    };
    return (
        <Dialog
            open
            onOpenChange={(value) => {
                if (!value) cancel();
            }}
        >
            <DialogContent
                className="planner-area-picker"
                showCloseButton={false}
                onPointerDownOutside={(event) => event.preventDefault()}
            >
                <DialogHeader>
                    <DialogTitle>Gebiet bestätigen</DialogTitle>
                    <DialogDescription>
                        Umkreis anpassen oder eigene Grenze zeichnen.
                    </DialogDescription>
                </DialogHeader>
                <div className="planner-area-fields">
                    <div className="planner-field planner-field-grow">
                        <Label htmlFor="area-name">Planungsname</Label>
                        <Input
                            id="area-name"
                            maxLength={80}
                            value={planName}
                            onChange={(event) => {
                                setPlanName(event.target.value);
                                setError("");
                            }}
                        />
                    </div>
                    <div className="planner-field">
                        <Label>Gebiet</Label>
                        <Tabs
                            value={drawing ? "draw" : "radius"}
                            onValueChange={(value) => {
                                if ((value === "draw") === drawing) return;
                                setSession((n) => n + 1);
                                setCount(0);
                                setDrawing(value === "draw");
                            }}
                        >
                            <TabsList className="planner-area-mode">
                                <TabsTrigger value="radius">
                                    <Circle />
                                    Umkreis
                                </TabsTrigger>
                                <TabsTrigger value="draw">
                                    <PenLine />
                                    Zeichnen
                                </TabsTrigger>
                            </TabsList>
                        </Tabs>
                    </div>
                    {!drawing ? (
                        <div className="planner-field planner-field-radius">
                            <Label htmlFor="area-radius">Umkreis (km)</Label>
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
                                onBlur={applyRadius}
                                onKeyDown={(event) => {
                                    if (event.key === "Enter") applyRadius();
                                }}
                            />
                        </div>
                    ) : (
                        <div className="planner-field planner-draw-tools">
                            <Label>Punkte</Label>
                            <div className="planner-draw-row">
                                <Badge variant="secondary">{count}</Badge>
                                <Button
                                    variant="outline"
                                    size="icon"
                                    aria-label="Punkt zurück"
                                    disabled={!count}
                                    onClick={() => controls.current?.undo()}
                                >
                                    <Undo2 />
                                </Button>
                            </div>
                        </div>
                    )}
                </div>
                <div className="planner-area-preview">
                    <IncrementalMeshMap
                        initialCamera={{ center, zoom: 13 }}
                        area={{ row0: 0, column0: 0, row1: 40, column1: 40 }}
                        polygon={drawing ? undefined : polygon}
                        selectedIds={[]}
                        drawing={drawing}
                        disabled={false}
                        drawSession={session}
                        onDraftChange={setCount}
                        drawingControls={controls}
                        showDrawingControls={false}
                        onPolygon={confirm}
                        onArea={() => {}}
                        fitRequest={drawing ? 0 : session + 1}
                    />
                    {!drawing && (
                        <Badge variant="outline" className="planner-area-size">
                            {formatPolygonArea(polygon)}
                        </Badge>
                    )}
                </div>
                {error && (
                    <CardDescription role="alert" className="text-destructive">
                        {error}
                    </CardDescription>
                )}
                <DialogFooter className="planner-area-footer">
                    <Button variant="ghost" asChild>
                        <label htmlFor="area-geojson">
                            <FileUp />
                            GeoJSON
                        </label>
                    </Button>
                    <input
                        id="area-geojson"
                        className="sr-only"
                        type="file"
                        accept=".json,.geojson"
                        aria-label="GeoJSON verwenden"
                        onChange={(event) => {
                            const file = event.target.files?.[0],
                                element = event.currentTarget,
                                version = ++fileVersion.current;
                            event.target.value = "";
                            if (!file) return;
                            if (file.size > 256 * 1024) {
                                setError("GeoJSON maximal 256 KiB.");
                                return;
                            }
                            void file
                                .text()
                                .then((text) => {
                                    if (
                                        !element.isConnected ||
                                        fileVersion.current !== version
                                    )
                                        return;
                                    const value = JSON.parse(text),
                                        geometry =
                                            value.type === "Feature"
                                                ? value.geometry
                                                : value;
                                    validatePlanningPolygon(geometry);
                                    setPolygon(geometry);
                                    setDrawing(false);
                                    setSession((n) => n + 1);
                                    setError("");
                                })
                                .catch(() => {
                                    if (
                                        element.isConnected &&
                                        fileVersion.current === version
                                    )
                                        setError("GeoJSON-Polygon prüfen.");
                                });
                        }}
                    />
                    <div className="planner-area-footer-end">
                        <Button variant="ghost" onClick={cancel}>
                            Abbrechen
                        </Button>
                        <Button
                            disabled={!!error || (drawing && count < 3)}
                            onClick={() =>
                                drawing
                                    ? controls.current?.finish()
                                    : confirm(polygon)
                            }
                        >
                            Planung anlegen
                        </Button>
                    </div>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
