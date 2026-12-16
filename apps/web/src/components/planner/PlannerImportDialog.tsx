import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogTitle,
} from "@/components/ui/dialog";
import type { MeshPacket } from "@/lib/client-mesh-core";
import type { NetworkInput } from "@/lib/network-mesh-core";
import { parsePlanningImport } from "@/lib/planning-import";
import { qualifyPlanningArea } from "@/lib/planning-area";
import { advancedSummary } from "@/lib/planner-view";

type Preview = {
    input: NetworkInput;
    version: number;
    owner: string | null;
    fingerprint: string;
    name: string;
    areaChanged: boolean;
    settingsChanged: boolean;
};
export function PlannerImportDialog({
    open,
    onOpenChange,
    input,
    owner,
    assets,
    getCurrent,
    onApply,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    input: NetworkInput;
    owner: string | null;
    assets?: { packet: MeshPacket; vertices: Float64Array };
    getCurrent: () => { owner: string | null; input: NetworkInput };
    onApply: (input: NetworkInput) => void;
}) {
    const [preview, setPreview] = useState<Preview>(),
        [parsing, setParsing] = useState(false),
        [error, setError] = useState(false);
    const version = useRef({ value: 0 }),
        fingerprint = JSON.stringify(input);
    useEffect(() => {
        const epoch = version.current;
        epoch.value++;
        setPreview(undefined);
        setParsing(false);
        setError(false);
        return () => {
            epoch.value++;
        };
    }, [open, owner, fingerprint]);
    const current = (p: Pick<Preview, "version" | "owner" | "fingerprint">) => {
        const now = getCurrent();
        return (
            p.version === version.current.value &&
            now.owner === p.owner &&
            JSON.stringify(now.input) === p.fingerprint
        );
    };
    async function parse(file?: File) {
        if (!file || !assets || parsing) return;
        const ticket = { version: ++version.current.value, owner, fingerprint };
        setParsing(true);
        setPreview(undefined);
        setError(false);
        try {
            if (file.size > 262144) throw new Error("large");
            const imported = parsePlanningImport(
                await file.text(),
                assets.packet,
                input,
            );
            if (imported.polygon)
                imported.area = qualifyPlanningArea(
                    imported.polygon,
                    assets.vertices,
                ).area;
            if (!current(ticket)) return;
            setPreview({
                ...ticket,
                input: imported,
                name: file.name,
                areaChanged:
                    JSON.stringify(imported.polygon) !==
                    JSON.stringify(input.polygon),
                settingsChanged:
                    JSON.stringify(imported.goals) !==
                        JSON.stringify(input.goals) ||
                    imported.maxNodes !== input.maxNodes ||
                    imported.name !== input.name,
            });
        } catch {
            if (current(ticket)) setError(true);
        } finally {
            if (current(ticket)) setParsing(false);
        }
    }
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="mesh-planner-dialog">
                <DialogTitle>Gebiet und Vorgaben importieren</DialogTitle>
                <DialogDescription>
                    Gebiet (GeoJSON), Einstellungen (JSON), Bestand (CSV). CSV
                    ersetzt die Bestandsliste. Max. 256 KiB und 32 bekannte
                    Gebäude. Keine Rohdaten, Messungen oder Modellgewichte.
                </DialogDescription>
                <Label htmlFor="planning-import">
                    Planungsdaten importieren
                </Label>
                <Input
                    id="planning-import"
                    type="file"
                    accept=".json,.geojson,.csv"
                    disabled={!assets || parsing}
                    onChange={(e) => {
                        void parse(e.target.files?.[0]);
                        e.target.value = "";
                    }}
                />
                {parsing && <p role="status">Import wird geprüft …</p>}
                {error && (
                    <p role="alert">
                        Import nicht übernommen. Gebiet, Ziele, Budget und
                        bekannte Gebäudekennungen prüfen.
                    </p>
                )}
                {preview && (
                    <section data-testid="planning-import-preview">
                        <h2>Vorschau</h2>
                        <p>{preview.name}</p>
                        <p>
                            {preview.input.selectedIds.length} Bestands-Nodes
                            nach Übernahme
                        </p>
                        <p>
                            Gebiet ersetzt:{" "}
                            {preview.areaChanged ? "ja" : "nein"} ·
                            Einstellungen geändert:{" "}
                            {preview.settingsChanged ? "ja" : "nein"}
                        </p>
                        <p>
                            Max. {preview.input.maxNodes} Nodes ·{" "}
                            {advancedSummary(preview.input.goals)}
                        </p>
                        <p>
                            Die Übernahme berechnet und speichert noch keinen
                            Vorschlag.
                        </p>
                    </section>
                )}
                <DialogFooter>
                    <Button
                        variant="outline"
                        onClick={() => onOpenChange(false)}
                    >
                        Abbrechen
                    </Button>
                    <Button
                        data-primary-action
                        disabled={!preview || parsing}
                        onClick={() => {
                            if (!preview || !current(preview)) {
                                setPreview(undefined);
                                return;
                            }
                            version.current.value++;
                            onApply(preview.input);
                            onOpenChange(false);
                        }}
                    >
                        Übernehmen
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
