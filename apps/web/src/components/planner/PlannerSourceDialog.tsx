import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from "@/components/ui/card";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogTitle,
} from "@/components/ui/dialog";
import {
    parsePreparedMeshSource,
    PREPARED_SOURCE_LIMIT,
    loadCompatibleBuiltInSource,
} from "@/lib/prepared-mesh-source";
import type { PreparedMeshSource } from "@/lib/prepared-mesh-source";
import { qualifyPlanningArea } from "@/lib/planning-area";
import type { NetworkInput } from "@/lib/network-mesh-core";

export function PlannerSourceDialog({
    open,
    onOpenChange,
    input,
    owner,
    getCurrent,
    onApply,
    onBuiltIn,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    input: NetworkInput;
    owner: string | null;
    getCurrent: () => { owner: string | null; input: NetworkInput };
    onApply: (source: PreparedMeshSource) => void;
    onBuiltIn?: (source: PreparedMeshSource) => void;
}) {
    const [preview, setPreview] = useState<{
            value: PreparedMeshSource;
            fingerprint: string;
            owner: string | null;
            epoch: number;
        }>(),
        [error, setError] = useState(""),
        [parsing, setParsing] = useState(false),
        [progress, setProgress] = useState("");
    const lifecycle = useRef<{
            value: number;
            controller: AbortController | null;
        }>({ value: 0, controller: null }),
        fingerprint = JSON.stringify(input);
    useEffect(() => {
        const current = lifecycle.current;
        current.value++;
        current.controller?.abort();
        setPreview(undefined);
        setParsing(false);
        setError("");
        setProgress("");
        return () => {
            current.value++;
            current.controller?.abort();
        };
    }, [open, owner, fingerprint]);
    async function loadBuiltIn() {
        if (!input.polygon || !onBuiltIn || parsing) return;
        const current = lifecycle.current;
        current.controller?.abort();
        const controller = new AbortController();
        current.controller = controller;
        const version = ++current.value;
        setError("");
        setPreview(undefined);
        setParsing(true);
        setProgress("Prüfe Profilabdeckung …");
        try {
            const outcome = await loadCompatibleBuiltInSource(
                input.polygon,
                controller.signal,
                (loaded, total) => {
                    if (current.value === version)
                        setProgress(`${loaded} / ${total} Standorte geladen`);
                },
            );
            const state = getCurrent();
            if (
                controller.signal.aborted ||
                current.value !== version ||
                state.owner !== owner ||
                JSON.stringify(state.input) !== fingerprint
            )
                return;
            if (outcome.status !== "ready" || !outcome.source) {
                setError(
                    "Für dieses Gebiet liegen keine passenden vorbereiteten CNN-/GNN-Profile vor.",
                );
                return;
            }
            setPreview({
                value: outcome.source,
                fingerprint,
                owner,
                epoch: version,
            });
            setProgress("");
        } catch {
            if (!controller.signal.aborted && current.value === version)
                setError(
                    "Vorbereitete Modellprofile konnten nicht geladen werden.",
                );
        } finally {
            if (!controller.signal.aborted && current.value === version)
                setParsing(false);
        }
    }
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="mesh-planner-dialog">
                <DialogTitle>Rechendaten laden</DialogTitle>
                <DialogDescription>
                    CNN-/GNN-Profile müssen zum gewählten Gebiet passen.
                </DialogDescription>
                {input.polygon && onBuiltIn && (
                    <Card className="planner-source-option">
                        <CardHeader>
                            <CardTitle>Vorbereitete Modellprofile</CardTitle>
                            <CardDescription>
                                Verfügbar nur im geprüften Profilgebiet
                            </CardDescription>
                        </CardHeader>
                        <CardContent>
                            <Button
                                variant="outline"
                                disabled={parsing}
                                onClick={() => void loadBuiltIn()}
                            >
                                {parsing
                                    ? "Profile werden geladen …"
                                    : "Passende Profile laden"}
                            </Button>
                        </CardContent>
                    </Card>
                )}
                <Label htmlFor="mesh-source">
                    Modell-Rechendaten (.json, max. 32 MiB)
                </Label>
                <Input
                    id="mesh-source"
                    type="file"
                    accept=".json"
                    disabled={parsing}
                    onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = "";
                        if (!file) return;
                        const currentLifecycle = lifecycle.current;
                        currentLifecycle.controller?.abort();
                        const controller = new AbortController();
                        currentLifecycle.controller = controller;
                        const version = ++currentLifecycle.value;
                        setPreview(undefined);
                        setError("");
                        if (file.size > PREPARED_SOURCE_LIMIT) {
                            setError("Rechendatenpaket überschreitet 32 MiB.");
                            return;
                        }
                        setParsing(true);
                        void file
                            .text()
                            .then((text) =>
                                parsePreparedMeshSource(
                                    text,
                                    controller.signal,
                                ),
                            )
                            .then((value) => {
                                const current = getCurrent();
                                if (
                                    controller.signal.aborted ||
                                    currentLifecycle.value !== version ||
                                    current.owner !== owner ||
                                    JSON.stringify(current.input) !==
                                        fingerprint
                                )
                                    return;
                                if (
                                    !input.polygon ||
                                    !qualifyPlanningArea(
                                        input.polygon,
                                        value.vertices,
                                    ).supported
                                )
                                    throw new Error("area");
                                setPreview({
                                    value,
                                    fingerprint,
                                    owner,
                                    epoch: version,
                                });
                            })
                            .catch(() => {
                                if (
                                    !controller.signal.aborted &&
                                    currentLifecycle.value === version
                                )
                                    setError(
                                        "Paket passt nicht zu Gebiet oder Modell.",
                                    );
                            })
                            .finally(() => {
                                if (
                                    !controller.signal.aborted &&
                                    currentLifecycle.value === version
                                )
                                    setParsing(false);
                            });
                    }}
                />
                {parsing && (
                    <CardDescription role="status">
                        {progress || "Rechendaten werden geprüft …"}
                    </CardDescription>
                )}
                {error && (
                    <CardDescription role="alert">{error}</CardDescription>
                )}
                {preview && (
                    <Card data-testid="model-source-preview">
                        <CardHeader>
                            <CardTitle>{preview.value.source.label}</CardTitle>
                        </CardHeader>
                        <CardContent>
                            <Badge variant="secondary">
                                {preview.value.packet.candidates.length}{" "}
                                Standorte ·{" "}
                                {preview.value.packet.candidates.reduce(
                                    (n, c) => n + c.profile_count,
                                    0,
                                )}{" "}
                                Profile
                            </Badge>
                            <CardDescription>
                                Unveränderte Modelle · experimenteller Vorschlag
                            </CardDescription>
                        </CardContent>
                    </Card>
                )}
                <DialogFooter>
                    <Button
                        variant="outline"
                        onClick={() => onOpenChange(false)}
                    >
                        Abbrechen
                    </Button>
                    <Button
                        disabled={!preview || parsing}
                        onClick={() => {
                            if (!preview) return;
                            const current = getCurrent();
                            if (
                                preview.epoch !== lifecycle.current.value ||
                                preview.owner !== current.owner ||
                                preview.fingerprint !==
                                    JSON.stringify(current.input)
                            ) {
                                setPreview(undefined);
                                setError(
                                    "Gebiet oder Konto geändert. Paket erneut prüfen.",
                                );
                                return;
                            }
                            onApply(preview.value);
                            onOpenChange(false);
                        }}
                    >
                        Rechendaten übernehmen
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
