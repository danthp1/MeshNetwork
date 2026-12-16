import { useEffect, useState } from "react";
import { Download, RadioTower } from "lucide-react";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { useAppDispatch, useAppSelector } from "@/store";
import {
    cancelRadio,
    computeRadio,
    loadRadio,
    resetRadio,
    refreshRadioRequest,
    setRadioMode,
    setRadioRawGrid,
} from "@/radio";
import { GRID_VERSION } from "@/lib/radio-contract";
import { pilotUnsupported, radioClient } from "@/lib/radio-client";
import type { RadioResource } from "@/lib/radio-artifacts";
import {
    displayEligible,
    lossColor,
    lossLabel,
    maskLabel,
    rawCsv,
    type RawCell,
    type RadioMode,
} from "@/lib/radio-display";
import type { ScenarioDetail, Site } from "@/lib/types";

const statusText = {
    idle: "Standort auswählen",
    loading: "Privaten Cache lesen …",
    missing: "Kein gespeichertes CNN-Ergebnis",
    building: "Ergebnis wird vorbereitet",
    ready: "Gespeicherte CNN-Modellschätzung",
    stale: "Alter Eingabestand · kein aktuelles Overlay",
    failed: "Berechnung fehlgeschlagen",
    error: "CNN-Ergebnis nicht verfügbar",
};
const errors = {
    auth_required: "Bitte erneut anmelden.",
    artifact_invalid:
        "Artefakt nicht sicher lesbar. Es wird keine Fläche angezeigt.",
    network_unavailable: "Private Verbindung nicht verfügbar.",
    unsupported_input:
        "Eingabe nicht unterstützt. Höhen und Frequenz werden nicht angepasst.",
    quota_exceeded:
        "Berechnungslimit erreicht (429). Bitte später ausdrücklich erneut versuchen.",
    request_failed: "Berechnung fehlgeschlagen. Kein Ergebnis behauptet.",
    timeout:
        "Zeitlimit erreicht. Status nur auf ausdrückliche Anfrage erneut laden.",
    compute_unavailable:
        "Rechendienst nicht konfiguriert. Gespeicherte Ergebnisse bleiben lesbar.",
};
export function RadioLegend() {
    return (
        <div
            className="radio-loss-legend"
            aria-label="Feste Pfadverlustlegende"
        >
            <div />
            <span>≤ 65 dB</span>
            <span>160 dB ≥</span>
            <p>
                Feste Skala · Konturen 5 dB · unter/über der Skala separat
                markiert
            </p>
            <p>
                Schraffiert/transparent: Innenraum, fehlende Daten, OOD oder
                ungeklärte Referenz
            </p>
        </div>
    );
}
export function RadioCellInfo({ cell }: { cell: RawCell | null }) {
    return (
        <div className="radio-cell-info" aria-live="polite">
            {cell ? (
                <>
                    <strong>
                        Rohzelle {cell.row + 1}/{cell.column + 1} ·{" "}
                        {lossLabel(cell.estimated_path_loss_db)}
                    </strong>
                    <p>{maskLabel(cell)}</p>
                    <p>
                        Rohverlust aus dem Artefakt:{" "}
                        {cell.estimated_path_loss_db ?? "Unbekannt"} dB
                    </p>
                    <p>
                        Pfadscore {cell.path_found_score ?? "—"} · Modellscore{" "}
                        {cell.score ?? "—"} · Skala {cell.scale_db ?? "—"} dB ·
                        Marge {cell.margin_db ?? "—"} dB
                    </p>
                    <p>
                        {cell.model_criterion === 2
                            ? "Modellkriterium erfüllt · nur Modell, keine Referenzbestätigung"
                            : cell.model_criterion === 3
                              ? "Unvalidierte Budgetvorschau"
                              : "Modellkriterium nicht erfüllt oder nicht auswertbar"}{" "}
                        · keine Paketwahrscheinlichkeit
                    </p>
                    <code>{cell.cell_id}</code>
                </>
            ) : (
                <p>
                    Rohwerte: Zelle berühren/anklicken oder Zeile und Spalte
                    auswählen.
                </p>
            )}
        </div>
    );
}
/** Separate geographic preview. Never uses NetworkSketch's fictional screen anchors. */
export function RadioGeoreferencedPreview({
    resource,
}: {
    resource: RadioResource;
}) {
    const [cell, setCell] = useState<RawCell | null>(null);
    const corners = resource.manifest.grid.corners_wgs84;
    const west = Math.min(...corners.map((c) => c[0])),
        east = Math.max(...corners.map((c) => c[0]));
    const south = Math.min(...corners.map((c) => c[1])),
        north = Math.max(...corners.map((c) => c[1]));
    const height =
        (400 * (north - south)) /
        ((east - west) * Math.cos((((north + south) / 2) * Math.PI) / 180));
    const project = (p: number[]) =>
        `${((p[0] - west) / (east - west)) * 400},${((north - p[1]) / (north - south)) * height}`;
    return (
        <figure className="radio-geo-preview">
            <figcaption>
                Georeferenzierte Rohdatenvorschau · WGS84 · Nord oben · keine
                Basiskarte
            </figcaption>
            <svg
                viewBox={`0 0 400 ${height}`}
                role="img"
                aria-label="CNN-Rohzellen in geografischen Koordinaten"
            >
                <defs>
                    <pattern
                        id="radio-masked"
                        width="6"
                        height="6"
                        patternUnits="userSpaceOnUse"
                    >
                        <path
                            d="M0 6L6 0"
                            stroke="currentColor"
                            strokeWidth="1"
                        />
                    </pattern>
                </defs>
                {resource.raw.features.map(
                    (f) =>
                        f.geometry.type === "Polygon" && (
                            <path
                                key={f.properties.cell_id}
                                d={f.geometry.coordinates
                                    .map(
                                        (ring) =>
                                            `M${ring.map(project).join("L")}Z`,
                                    )
                                    .join("")}
                                fillRule="evenodd"
                                fill={
                                    displayEligible(f.properties)
                                        ? lossColor(
                                              f.properties
                                                  .estimated_path_loss_db!,
                                          )
                                        : "url(#radio-masked)"
                                }
                                onMouseEnter={() => setCell(f.properties)}
                                onClick={() => setCell(f.properties)}
                            >
                                <title>{`Rohzelle ${f.properties.row + 1}/${f.properties.column + 1} · ${lossLabel(f.properties.estimated_path_loss_db)} · ${maskLabel(f.properties)}`}</title>
                            </path>
                        ),
                )}
            </svg>
            <p>
                Lokale WGS84-Projektion der Rohpolygone. Ohne 3D-Karte bleibt
                diese Vorschau roh; die Glättung wird hier nicht vorgetäuscht.
            </p>
            <p className="mono">
                {west.toFixed(6)}…{east.toFixed(6)}° E · {south.toFixed(6)}…
                {north.toFixed(6)}° N
            </p>
            <RadioCellInfo cell={cell} />
        </figure>
    );
}
export function RadioCoverageControls({
    detail,
    site,
    resource,
    fallback,
}: {
    detail: ScenarioDetail;
    site: Site | undefined;
    resource: RadioResource | undefined;
    fallback: boolean;
}) {
    const dispatch = useAppDispatch(),
        state = useAppSelector((s) => s.radio),
        mode = useAppSelector((s) => s.workspace.mode),
        selectedSite = useAppSelector((s) => s.workspace.selectedSite);
    const [row, setRow] = useState(1),
        [column, setColumn] = useState(1);
    const unsupported = pilotUnsupported(
        site,
        detail.radio_profile.frequency_hz,
        mode,
    );
    const regionId = import.meta.env.VITE_RADIO_REGION_ID;
    const regionValid =
        typeof regionId === "string" &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
            regionId,
        );
    useEffect(() => {
        if (!site || mode !== "live" || !radioClient.cacheAvailable) return;
        dispatch(resetRadio());
        // Let synchronous workspace subscribers finish invalidating the old
        // binding, without the previous 300-ms timer. Reads never compute.
        let cancelled = false;
        let request: ReturnType<ReturnType<typeof loadRadio>> | undefined;
        queueMicrotask(() => {
            if (cancelled) return;
            request = dispatch(
                loadRadio({
                    scenarioId: detail.scenario.id,
                    sourceSiteId: site.id,
                    projectId: detail.scenario.project_id,
                }),
            );
        });
        return () => {
            cancelled = true;
            request?.abort();
        };
    }, [
        dispatch,
        detail.scenario.id,
        detail.scenario.project_id,
        site,
        selectedSite,
        detail.radio_profile.frequency_hz,
        mode,
    ]);
    function exportRaw(format: "csv" | "geojson") {
        if (!resource) return;
        const url = URL.createObjectURL(
            new Blob(
                [
                    format === "csv"
                        ? rawCsv(resource.raw)
                        : JSON.stringify(resource.raw),
                ],
                {
                    type:
                        format === "csv" ? "text/csv" : "application/geo+json",
                },
            ),
        );
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `radio-rohzellen-${resource.manifest.entry_id}.${format}`;
        anchor.click();
        URL.revokeObjectURL(url);
    }
    const rawCell =
        resource?.raw.features.find(
            (f) =>
                f.properties.row === row - 1 &&
                f.properties.column === column - 1,
        )?.properties ?? null;
    const canCompute =
        !unsupported &&
        radioClient.cacheAvailable &&
        radioClient.computeAvailable &&
        regionValid &&
        !state.computePending &&
        !(state.job && ["queued", "running"].includes(state.job.status)) &&
        ["missing", "stale", "failed", "error"].includes(state.status);
    return (
        <Card className="radio-coverage-controls">
            <div className="panel-header">
                <div>
                    <h2>
                        <RadioTower size={15} /> Experimentelle CNN-Funkfläche
                    </h2>
                    <p>
                        Outdoor · RX 1,5 m · 50-m-Zielraster · nicht
                        feldvalidiert
                    </p>
                </div>
            </div>
            <div className="radio-controls-body">
                <p>
                    <a href={`${import.meta.env.BASE_URL}#/client-radio`}>
                        Ohne Rechenserver: Browser-Pilot öffnen
                    </a>{" "}
                    · eigener fixer Standort, nicht dieses Szenario.
                </p>
                <p role="status">
                    {mode === "demo"
                        ? "Demodaten · kein berechnetes CNN-Ergebnis"
                        : !radioClient.cacheAvailable
                          ? "CNN-Dienst noch nicht veröffentlicht"
                          : statusText[state.status]}
                </p>
                {unsupported && <p>{unsupported}</p>}
                {state.error && <p role="alert">{errors[state.error]}</p>}
                {!radioClient.cacheAvailable ? (
                    <p>
                        Frontend-only-Release: Radio-Cache und Rechendienst sind
                        deaktiviert. Es wird keine CNN-Funkfläche behauptet.
                    </p>
                ) : (
                    !radioClient.computeAvailable && (
                        <p>
                            Rechendienst nicht konfiguriert. Private Cache-Reads
                            bleiben verfügbar.
                        </p>
                    )
                )}
                {!regionValid && (
                    <p>
                        Keine qualifizierte Pilotregion für Berechnungsaufträge
                        konfiguriert.
                    </p>
                )}
                <div className="radio-control-row">
                    <Button
                        variant="outline"
                        disabled={!canCompute}
                        onClick={() =>
                            site &&
                            dispatch(
                                computeRadio({
                                    scenario_id: detail.scenario.id,
                                    source_site_id: site.id,
                                    region_id: regionId!,
                                    rx_height_agl_m: 1.5,
                                    grid_version: GRID_VERSION,
                                }),
                            )
                        }
                    >
                        CNN berechnen
                    </Button>
                    <Button
                        variant="outline"
                        disabled={
                            !site ||
                            mode !== "live" ||
                            !radioClient.cacheAvailable ||
                            state.computePending
                        }
                        onClick={() =>
                            site &&
                            dispatch(
                                loadRadio({
                                    scenarioId: detail.scenario.id,
                                    sourceSiteId: site.id,
                                    projectId: detail.scenario.project_id,
                                }),
                            )
                        }
                    >
                        Cache erneut lesen
                    </Button>
                    {(state.computePending ||
                        (state.job &&
                            ["queued", "running"].includes(
                                state.job.status,
                            ))) && (
                        <Button
                            variant="outline"
                            onClick={() => dispatch(cancelRadio())}
                            disabled={!state.job}
                        >
                            Anfrage abbrechen
                        </Button>
                    )}
                </div>
                {state.job && (
                    <p>
                        {
                            {
                                queued: "Warteschlange",
                                running: "Berechnung läuft",
                                complete: "Abgeschlossen",
                                failed: "Fehlgeschlagen",
                                cancelled: "Anfrage abgebrochen",
                            }[state.job.status]
                        }{" "}
                        · {Math.round(state.job.progress * 100)} %
                    </p>
                )}
                {state.job && !state.computePending && (
                    <Button
                        variant="outline"
                        onClick={() => dispatch(refreshRadioRequest())}
                    >
                        Anfragestatus lesen
                    </Button>
                )}
                {resource && (
                    <>
                        <div className="radio-control-row">
                            <label>
                                Anzeige{" "}
                                <select
                                    aria-label="CNN-Anzeige"
                                    value={state.mode}
                                    onChange={(e) =>
                                        dispatch(
                                            setRadioMode(
                                                e.target.value as RadioMode,
                                            ),
                                        )
                                    }
                                >
                                    <option value="raw">
                                        Roher Pfadverlust
                                    </option>
                                    <option
                                        value="smooth"
                                        disabled={!resource.rasterUrl}
                                    >
                                        Glatter Pfadverlust (visuell)
                                    </option>
                                    <option value="criterion">
                                        Konservatives Modellkriterium
                                    </option>
                                    <option value="contours">
                                        5-dB-Konturen
                                    </option>
                                </select>
                            </label>
                            <label>
                                <input
                                    type="checkbox"
                                    checked={state.rawGrid}
                                    onChange={(e) =>
                                        dispatch(
                                            setRadioRawGrid(e.target.checked),
                                        )
                                    }
                                />{" "}
                                Rohzellenraster
                            </label>
                        </div>
                        <p>
                            Glättung ist nur Darstellung: keine zusätzliche
                            physikalische Auflösung, keine neue positive Fläche
                            und keine Paketempfangswahrscheinlichkeit.
                        </p>
                        <RadioLegend />
                        {state.mode === "criterion" && (
                            <p>
                                Grün: Modellkriterium erfüllt · Grau: nicht
                                erfüllt · Ocker: unvalidierte Vorschau. Keine
                                Farbe bestätigt Paketempfang oder Feldabdeckung.
                            </p>
                        )}
                        <p>
                            Budget{" "}
                            {state.metadata?.budget?.toLocaleString("de", {
                                maximumFractionDigits: 7,
                            }) ?? "—"}{" "}
                            dB ·{" "}
                            {state.metadata?.validated
                                ? "qualifizierter Modellbetriebspunkt, Schwelle 0,39"
                                : "unvalidierte Budgetvorschau"}{" "}
                            · {state.metadata?.cells} Rohzellen
                        </p>
                        <details>
                            <summary>Modell und Herkunft</summary>
                            <p>
                                Modellgraph{" "}
                                <code>
                                    {resource.manifest.model_graph_sha256}
                                </code>
                            </p>
                            <p>
                                Modelldaten{" "}
                                <code>
                                    {resource.manifest.model_metadata_sha256}
                                </code>
                            </p>
                            <p>
                                Quelldatensatz{" "}
                                <code>
                                    {resource.manifest.source_hashes.dataset}
                                </code>
                            </p>
                            <p>
                                RX {resource.manifest.receiver?.height_agl_m} m
                                · TX{" "}
                                {resource.manifest.transmitter?.height_agl_m} m
                                über Grund ·{" "}
                                {resource.manifest.transmitter?.ground_source}
                            </p>
                            <p>
                                Modell-only · auch „im Modellbereich“ ist kein
                                Feldnachweis.
                            </p>
                        </details>
                        <div className="radio-control-row">
                            <Button
                                variant="outline"
                                onClick={() => exportRaw("csv")}
                            >
                                <Download size={14} /> Private Rohdaten CSV
                            </Button>
                            <Button
                                variant="outline"
                                onClick={() => exportRaw("geojson")}
                            >
                                Private Rohdaten GeoJSON
                            </Button>
                        </div>
                        <div className="radio-control-row">
                            <label>
                                Zeile (Süd → Nord)
                                <input
                                    aria-label="Rohzellenzeile"
                                    type="number"
                                    min="1"
                                    max="40"
                                    value={row}
                                    onChange={(e) =>
                                        setRow(
                                            Math.max(
                                                1,
                                                Math.min(
                                                    40,
                                                    Number(e.target.value) || 1,
                                                ),
                                            ),
                                        )
                                    }
                                />
                            </label>
                            <label>
                                Spalte (West → Ost)
                                <input
                                    aria-label="Rohzellenspalte"
                                    type="number"
                                    min="1"
                                    max="40"
                                    value={column}
                                    onChange={(e) =>
                                        setColumn(
                                            Math.max(
                                                1,
                                                Math.min(
                                                    40,
                                                    Number(e.target.value) || 1,
                                                ),
                                            ),
                                        )
                                    }
                                />
                            </label>
                        </div>
                        <RadioCellInfo cell={rawCell} />
                        {fallback && (
                            <RadioGeoreferencedPreview resource={resource} />
                        )}
                    </>
                )}
            </div>
        </Card>
    );
}
