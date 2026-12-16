import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Cpu, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAppDispatch, useAppSelector } from "@/store";
import {
    cancelClientRadio,
    resetClientRadio,
    runClientRadio,
} from "@/client-radio";
import { clientRadio } from "@/lib/client-radio-client";
import { eligible } from "@/lib/client-radio-core";
import type { ClientResult } from "@/lib/client-radio-core";
import { EVALUATION_BUDGET_DB, MODEL_GRAPH_SHA256 } from "@/lib/radio-contract";
import { lossColor, maskLabel } from "@/lib/radio-display";
import type { RawCell } from "@/lib/radio-display";
import "./client-radio.css";
import { ClientRunStorage } from "@/components/ClientRunStorage";
import { radioSnapshot } from "@/client-persistence";

const errors: Record<string, string> = {
    asset_invalid: "Eingaben oder Prüfsumme ungültig. Keine Fläche übernommen.",
    asset_missing:
        "Pilotdaten fehlen oder Download unterbrochen. Bitte erneut starten.",
    runtime_unavailable:
        "ONNX/WASM konnte nicht gestartet werden. Browser aktualisieren oder erneut versuchen.",
    timeout:
        "Zeitlimit erreicht. Berechnung gestoppt; kein Ergebnis behauptet.",
    unsupported_budget: "Signalbudget muss zwischen 100 und 145 dB liegen.",
};
function rawCell(result: ClientResult, index: number): RawCell {
    const c = result.coefficients,
        d = result.derived,
        m = result.masks;
    const number = (value: number) => (Number.isFinite(value) ? value : null);
    return {
        cell_id: `pilot-${index}`,
        row: Math.floor(index / 40),
        column: index % 40,
        estimated_path_loss_db: number(c[index * 3]),
        path_found_score: number(c[index * 3 + 1]),
        scale_db: number(c[index * 3 + 2]),
        score: number(d[index * 3]),
        margin_db: number(d[index * 3 + 1]),
        model_criterion: d[index * 3 + 2],
        geometry: m[index * 3],
        domain: m[index * 3 + 1],
        reference: m[index * 3 + 2],
        sampling: "cell_center",
    };
}
function PilotGrid({
    result,
    select,
}: {
    result: ClientResult;
    select: (index: number) => void;
}) {
    const canvas = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const context = canvas.current?.getContext("2d");
        if (!context) return;
        context.clearRect(0, 0, 400, 400);
        for (let i = 0; i < 1600; i++) {
            const x = (i % 40) * 10,
                y = (39 - Math.floor(i / 40)) * 10;
            context.fillStyle = eligible(result.masks, i)
                ? lossColor(result.coefficients[i * 3])
                : "#777777";
            context.fillRect(x, y, 10, 10);
            if (!eligible(result.masks, i)) {
                context.strokeStyle = "#bbbbbb";
                context.beginPath();
                context.moveTo(x, y + 10);
                context.lineTo(x + 10, y);
                context.stroke();
            }
        }
        context.fillStyle = "#5e6ad2";
        context.fillRect(197, 197, 6, 6);
        context.strokeStyle = "white";
        context.strokeRect(197, 197, 6, 6);
    }, [result]);
    return (
        <canvas
            ref={canvas}
            width={400}
            height={400}
            aria-label="Pilotgebiet 2 × 2 km, Nord oben, 50-m-Modellraster"
            onClick={(event) => {
                const bounds = event.currentTarget.getBoundingClientRect();
                const column = Math.min(
                    39,
                    Math.max(
                        0,
                        Math.floor(
                            ((event.clientX - bounds.left) / bounds.width) * 40,
                        ),
                    ),
                );
                const row =
                    39 -
                    Math.min(
                        39,
                        Math.max(
                            0,
                            Math.floor(
                                ((event.clientY - bounds.top) / bounds.height) *
                                    40,
                            ),
                        ),
                    );
                select(row * 40 + column);
            }}
        />
    );
}
export function ClientRadioPage() {
    const dispatch = useAppDispatch(),
        state = useAppSelector((s) => s.clientRadio);
    const [budget, setBudget] = useState(String(EVALUATION_BUDGET_DB));
    const [index, setIndex] = useState(820);
    const busy = state.status === "loading" || state.status === "running";
    const validBudget =
        Number.isFinite(Number(budget)) &&
        Number(budget) >= 100 &&
        Number(budget) <= 145;
    const result = state.status === "ready" ? clientRadio.result : undefined;
    const cell = result ? rawCell(result, index) : null;
    useEffect(
        () => () => {
            clientRadio.cancel();
            dispatch(resetClientRadio());
        },
        [dispatch],
    );
    function download() {
        if (!result) return;
        const rows = [
            "source,row,column,path_loss_db,path_score,scale_db,model_score,margin_db,geometry_mask,domain_mask,reference_mask,criterion,model_sha256,profiles_sha256,budget_db",
        ];
        for (let i = 0; i < 1600; i++) {
            const c = rawCell(result, i);
            rows.push(
                [
                    "client_prediction",
                    c.row,
                    c.column,
                    c.estimated_path_loss_db,
                    c.path_found_score,
                    c.scale_db,
                    c.score,
                    c.margin_db,
                    c.geometry,
                    c.domain,
                    c.reference,
                    c.model_criterion,
                    MODEL_GRAPH_SHA256,
                    result.manifest.files["profiles.f32"].sha256,
                    result.summary.budget,
                ].join(","),
            );
        }
        const url = URL.createObjectURL(
            new Blob([rows.join("\n")], { type: "text/csv" }),
        );
        const a = document.createElement("a");
        a.href = url;
        a.download = "meshnetwork-client-model.csv";
        a.click();
        URL.revokeObjectURL(url);
    }
    return (
        <main className="client-radio-page">
            <Link to="/client-mesh" className="back-link">
                Gebiet eingrenzen und Mesh planen
            </Link>
            <Link to="/demo" className="back-link">
                <ArrowLeft size={14} /> Zurück zu MeshNetwork
            </Link>
            <header>
                <span className="eyebrow">
                    <Cpu size={16} /> CLIENTSIDE COMPUTING
                </span>
                <h1>Funkmodell im Browser</h1>
                <p>
                    Das unveränderte CNN läuft auf deinem Gerät – ohne
                    Berechnungsserver.
                </p>
            </header>
            <Card className="client-radio-controls">
                <h2>Fester Pilotstandort</h2>
                <p>
                    2 × 2 km · 50-m-Modellraster · 869,525 MHz · isotrope
                    Antennen · Sender 50 m über Gelände, Empfänger 1,5 m.
                </p>
                <p>
                    Vorbereitete OSM-/Geländeprofile für einen festen virtuellen
                    Sender. Nicht dein ausgewähltes Szenario und keine echte
                    Funkmessung. Andere Positionen oder Höhen benötigen neue
                    Profile.
                </p>
                <div className="client-radio-actions">
                    <div>
                        <Label htmlFor="client-budget">Signalbudget (dB)</Label>
                        <Input
                            id="client-budget"
                            type="number"
                            min="100"
                            max="145"
                            step="any"
                            value={budget}
                            onChange={(e) => setBudget(e.target.value)}
                            disabled={busy}
                        />
                    </div>
                    <Button
                        onClick={() =>
                            void dispatch(runClientRadio(Number(budget)))
                        }
                        disabled={busy || !validBudget}
                    >
                        {result
                            ? "Budget im Browser übernehmen"
                            : "Im Browser berechnen"}
                    </Button>
                    {busy && (
                        <Button
                            variant="outline"
                            onClick={() => dispatch(cancelClientRadio())}
                        >
                            Abbrechen
                        </Button>
                    )}
                    <Button
                        variant="outline"
                        onClick={() => setBudget(String(EVALUATION_BUDGET_DB))}
                        disabled={busy}
                    >
                        Modellbetriebspunkt
                    </Button>
                </div>
                <p data-testid="client-phase" role="status">
                    {
                        {
                            idle: "Bereit · Berechnung startet nur auf Knopfdruck",
                            loading: "Modelldaten laden und prüfen …",
                            running: "CNN läuft im Web Worker …",
                            ready: "Im Browser berechnet · keine Feldzusage",
                            error: "Kein gültiges Ergebnis",
                            cancelled: "Abgebrochen · keine aktive Berechnung",
                        }[state.status]
                    }
                </p>
                {busy && (
                    <progress
                        value={state.progress}
                        max="1"
                        aria-label="Berechnungsfortschritt"
                    />
                )}
                {state.error && (
                    <p role="alert">
                        {errors[state.error] ?? errors.runtime_unavailable}
                    </p>
                )}
                <p className="client-radio-note">
                    Erster Start lädt Runtime und Profile (mehrere MB).
                    Budgetänderungen verwenden anschließend dieselben
                    CNN-Ausgaben – ohne erneute Inferenz. Ergebnisse bleiben
                    lokal; sie sind nicht automatisch in Supabase gespeichert.
                </p>
            </Card>
            {result && (
                <section
                    data-testid="client-result"
                    className="client-radio-result"
                >
                    <Card>
                        <h2>Modellraster · Nord oben</h2>
                        <PilotGrid result={result} select={setIndex} />
                        <p>
                            Graue Schraffur: nicht darstellbare/ungeklärte
                            Zellen. Keine Interpolation über Lücken. Quadrat:
                            virtueller Sender.
                        </p>
                        <p>
                            Feste Pfadverlustskala: 65–160 dB. Modellscore ist
                            keine Paketempfangswahrscheinlichkeit.
                        </p>
                    </Card>
                    <Card className="client-radio-inspector">
                        <h2>Browser-Ergebnis</h2>
                        <div
                            data-testid="client-summary"
                            data-cache-hit={String(result.summary.cacheHit)}
                            data-inference-ms={result.summary.inferenceMs}
                            data-total-ms={result.summary.totalMs}
                        >
                            <p>
                                {result.summary.profiles} geometrierelevante
                                Zellen · {result.summary.masked} maskiert ·{" "}
                                {result.summary.outOfDomain} außerhalb des
                                Modellbereichs.
                            </p>
                            <p>
                                {result.summary.criterionMet} Zellen erfüllen
                                das konservative Modellkriterium – keine
                                Referenzbestätigung.
                            </p>
                            <p>
                                Inferenz {result.summary.inferenceMs.toFixed(1)}{" "}
                                ms · Gesamtlauf{" "}
                                {result.summary.totalMs.toFixed(1)} ms ·{" "}
                                {result.summary.cacheHit
                                    ? "CNN-Ausgaben wiederverwendet"
                                    : "Neue Browser-Inferenz"}
                            </p>
                        </div>
                        <p>
                            Angezeigtes Budget: {result.summary.budget} dB ·{" "}
                            {Math.abs(
                                result.summary.budget - EVALUATION_BUDGET_DB,
                            ) <= 1e-6
                                ? "Qualifizierter Modellbetriebspunkt"
                                : "Unvalidierte Budgetvorschau"}
                        </p>
                        <div className="client-radio-actions">
                            <div>
                                <Label htmlFor="client-row">
                                    Zeile (Süd → Nord)
                                </Label>
                                <Input
                                    id="client-row"
                                    type="number"
                                    min="1"
                                    max="40"
                                    value={Math.floor(index / 40) + 1}
                                    onChange={(e) => {
                                        const n = Number(e.target.value);
                                        if (
                                            Number.isInteger(n) &&
                                            n >= 1 &&
                                            n <= 40
                                        )
                                            setIndex(
                                                (n - 1) * 40 + (index % 40),
                                            );
                                    }}
                                />
                            </div>
                            <div>
                                <Label htmlFor="client-column">Spalte</Label>
                                <Input
                                    id="client-column"
                                    type="number"
                                    min="1"
                                    max="40"
                                    value={(index % 40) + 1}
                                    onChange={(e) => {
                                        const n = Number(e.target.value);
                                        if (
                                            Number.isInteger(n) &&
                                            n >= 1 &&
                                            n <= 40
                                        )
                                            setIndex(
                                                Math.floor(index / 40) * 40 +
                                                    n -
                                                    1,
                                            );
                                    }}
                                />
                            </div>
                        </div>
                        {cell && (
                            <div>
                                <p>
                                    Rohverlust:{" "}
                                    {cell.estimated_path_loss_db?.toFixed(3) ??
                                        "unbekannt"}{" "}
                                    dB
                                </p>
                                <p>{maskLabel(cell)}</p>
                                <p>
                                    Modellscore: {cell.score?.toFixed(5) ?? "—"}{" "}
                                    · Marge: {cell.margin_db?.toFixed(3) ?? "—"}{" "}
                                    dB
                                </p>
                            </div>
                        )}
                        <Button variant="outline" onClick={download}>
                            <Download size={14} /> Modell-CSV exportieren
                        </Button>
                        <details>
                            <summary>Modell und Herkunft</summary>
                            <p>Modell-SHA256</p>
                            <code>{MODEL_GRAPH_SHA256}</code>
                            <p>
                                Sender{" "}
                                {result.manifest.transmitter_wgs84
                                    .map((n) => n.toFixed(6))
                                    .join(", ")}{" "}
                                · EPSG:25833 / DHHN2016
                            </p>
                            <p>{result.manifest.attribution}</p>
                            <p>
                                Ungeprüfte Client-Modellvorhersage. Weder
                                Training noch echte Messung oder serverseitig
                                bestätigter Cache.
                            </p>
                        </details>
                    </Card>
                </section>
            )}
            <Card className="client-radio-controls">
                <ClientRunStorage
                    snapshot={result ? radioSnapshot(result) : undefined}
                />
            </Card>
        </main>
    );
}
