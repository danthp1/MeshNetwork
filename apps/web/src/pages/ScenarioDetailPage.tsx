import { useEffect } from "react";
import { Link, useParams } from "react-router-dom";
import {
    ArrowLeft,
    ArrowUpRight,
    CircleDashed,
    Download,
    Info,
    MapPin,
    RadioTower,
    Route,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Card } from "@/components/ui/card";
import { ScenarioMapViewer } from "@/components/ScenarioMapViewer";
import { RadioCoverageControls } from "@/components/RadioCoverageControls";
import { radioResources } from "@/lib/radio-client";
import { publicMapboxToken } from "@/lib/mapbox-config";
import { ErrorState, LoadingState } from "@/components/States";
import {
    loadDetail,
    selectSite,
    setDetailTab,
    useAppDispatch,
    useAppSelector,
} from "@/store";

export function ScenarioDetailPage() {
    const { id = "" } = useParams();
    const dispatch = useAppDispatch();
    const state = useAppSelector((value) => value.workspace);
    const radio = useAppSelector((value) => value.radio);
    useEffect(() => {
        const request = dispatch(loadDetail({ id, mode: state.mode }));
        return () => request.abort();
    }, [dispatch, id, state.mode]);
    if (state.detailStatus === "error")
        return (
            <ErrorState
                message={state.detailError ?? ""}
                retry={() => dispatch(loadDetail({ id, mode: state.mode }))}
            />
        );
    if (!state.detail || state.detailStatus !== "ready")
        return <LoadingState text="Szenario wird geöffnet …" />;
    const detail = state.detail;
    const site = detail.sites.find((item) => item.id === state.selectedSite);
    const sourceSite = site ?? detail.sites[0];
    const resource =
        radio.status === "ready" &&
        radio.entryId &&
        state.auth.userId &&
        radio.scenarioId === detail.scenario.id &&
        radio.sourceSiteId === sourceSite?.id
            ? radioResources.get(
                  {
                      userId: state.auth.userId,
                      projectId: detail.scenario.project_id,
                      scenarioId: detail.scenario.id,
                      sourceSiteId: sourceSite.id,
                      epoch: radioResources.epoch,
                  },
                  radio.entryId,
              )
            : undefined;
    let mapConfigured = false;
    try {
        mapConfigured = Boolean(
            publicMapboxToken(import.meta.env.VITE_MAPBOX_PUBLIC_TOKEN),
        );
    } catch {
        /* Invalid public configuration uses fallback. */
    }
    function exportScenario() {
        const url = URL.createObjectURL(
            new Blob([JSON.stringify(detail, null, 2)], {
                type: "application/json",
            }),
        );
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `meshnetwork-${id}.json`;
        anchor.click();
        URL.revokeObjectURL(url);
    }
    const parameters = [
        [
            "Frequenz",
            `${(detail.radio_profile.frequency_hz / 1e6).toLocaleString("de")} MHz`,
        ],
        ["Spreading Factor", `SF${detail.radio_profile.spreading_factor}`],
        ["Bandbreite", `${detail.radio_profile.bandwidth_hz / 1000} kHz`],
        ["Coding Rate", `4/${detail.radio_profile.coding_rate_denominator}`],
        ["Sendeleistung", `${detail.radio_profile.tx_power_dbm} dBm`],
        ["Link-Marge", `${detail.scenario.minimum_link_margin_db} dB`],
        ["Hop-Limit", `${detail.scenario.max_hops} Hops`],
    ];
    const radioParameters = [
        ...parameters,
        [
            "Empfindlichkeit",
            `${detail.radio_profile.receiver_sensitivity_dbm} dBm`,
        ],
        [
            "Protokollversion",
            detail.radio_profile.protocol_version ?? "Noch offen",
        ],
        ["Funkregion", detail.project.region_code],
        [
            "Duty Cycle",
            detail.radio_profile.max_duty_cycle === null
                ? "Nicht verifiziert"
                : `${detail.radio_profile.max_duty_cycle * 100} %`,
        ],
        ["Paketgröße", `${detail.scenario.packet_size_bytes} Byte`],
        ["Nachrichten", `${detail.scenario.messages_per_hour} / Stunde`],
    ];
    return (
        <>
            <Link
                className="back-link"
                to={state.mode === "demo" ? "/demo" : "/scenarios"}
            >
                <ArrowLeft size={14} /> Alle Szenarien
            </Link>
            <div className="detail-heading">
                <div>
                    <div className="detail-title-row">
                        <h1>{detail.scenario.name}</h1>
                        <Badge variant="outline">
                            <CircleDashed size={11} /> Entwurf
                        </Badge>
                        {detail.scenario.settings.example && (
                            <Badge variant="outline">Beispiel</Badge>
                        )}
                    </div>
                    <p>
                        {detail.scenario.settings.description ??
                            "Privates LoRaMesh-Planungsszenario"}
                    </p>
                </div>
                <Button variant="outline" onClick={exportScenario}>
                    <Download size={14} /> JSON exportieren
                </Button>
            </div>
            <div className="detail-meta">
                <span>
                    <MapPin size={14} /> {detail.sites.length} Standorte
                </span>
                <span>
                    <RadioTower size={14} /> LoRaMesh
                </span>
                <span>
                    <Route size={14} /> {detail.scenario.max_hops} Hops
                </span>
                <span>{detail.project.name}</span>
            </div>
            <Tabs
                value={state.detailTab}
                onValueChange={(value) => dispatch(setDetailTab(value))}
                className="detail-tabs"
            >
                <TabsList>
                    <TabsTrigger value="overview">Übersicht</TabsTrigger>
                    <TabsTrigger value="sites">
                        Standorte{" "}
                        <span className="tab-count">{detail.sites.length}</span>
                    </TabsTrigger>
                    <TabsTrigger value="radio">Funkprofil</TabsTrigger>
                </TabsList>
                <TabsContent
                    value="overview"
                    forceMount
                    hidden={state.detailTab !== "overview"}
                >
                    <div className="detail-grid">
                        <div>
                            <Card className="map-panel">
                                <div className="panel-header">
                                    <div>
                                        <h2>Standorte im Zusammenhang</h2>
                                        <p>
                                            3D-Kartenansicht · Mapbox Standard
                                        </p>
                                    </div>
                                    <span className="preview-badge">
                                        {detail.scenario.settings.example
                                            ? "FIKTIVE DATEN"
                                            : "NUR VIEWER"}
                                    </span>
                                </div>
                                <ScenarioMapViewer
                                    sites={detail.sites}
                                    selected={state.selectedSite}
                                    onSelect={(value) =>
                                        dispatch(selectSite(value))
                                    }
                                    variant={
                                        detail.scenario.settings.illustration
                                    }
                                    radio={resource}
                                    radioMode={radio.mode}
                                    rawGrid={radio.rawGrid}
                                />
                                <div className="map-legend">
                                    <span>
                                        <i className="legend-building" />{" "}
                                        Gebäudeknoten
                                    </span>
                                    <span>
                                        <i className="legend-building-selected" />{" "}
                                        Ausgewähltes Gebäude
                                    </span>
                                    <span>
                                        <i className="legend-connection" />{" "}
                                        Entwurfsverbindung
                                    </span>
                                    <span>
                                        <i className="legend-coverage" />{" "}
                                        {resource
                                            ? "CNN-Modellschätzung · keine Feldzusage"
                                            : "Qualitative Reichweite · kein CNN"}
                                    </span>
                                    <span className="sketch-disclaimer">
                                        {detail.scenario.settings.example
                                            ? "Fiktive Standorte werden nur visuell dem nächsten Gebäude zugeordnet."
                                            : "Gebäudezuordnung im Viewer ist noch nicht persistent."}
                                    </span>
                                </div>
                            </Card>
                            <RadioCoverageControls
                                detail={detail}
                                site={sourceSite}
                                resource={resource}
                                fallback={!mapConfigured}
                            />
                            {site && (
                                <div className="selected-site">
                                    <MapPin size={18} />
                                    <div>
                                        <strong>{site.name}</strong>
                                        <p>
                                            {site.mounting_height_m ?? "—"} m
                                            Montagehöhe ·{" "}
                                            {site.ground_elevation_m === null
                                                ? "Geländehöhe unbekannt"
                                                : `${site.ground_elevation_m} m Gelände`}
                                        </p>
                                    </div>
                                    <Badge variant="outline">
                                        {site.is_required
                                            ? "Pflichtstandort"
                                            : "Kandidat"}
                                    </Badge>
                                </div>
                            )}
                            <Card className="calculation-panel">
                                <div className="calculation-icon">
                                    <CircleDashed size={24} />
                                </div>
                                <div>
                                    <h2>
                                        {detail.runs.length
                                            ? "Gespeicherte Berechnungsläufe"
                                            : "Ein guter Anfang. Noch kein Ergebnis."}
                                    </h2>
                                    <p>
                                        {detail.runs.length
                                            ? `${detail.runs.length} Lauf/Läufe gespeichert. Letzter Status: ${detail.runs[0].status}.`
                                            : "Noch kein Planungslauf. Die experimentelle CNN-Funkfläche ist davon getrennt."}
                                    </p>
                                    <a
                                        href={`${import.meta.env.BASE_URL}docs/plans/ROADMAP/`}
                                    >
                                        Was als Nächstes kommt{" "}
                                        <ArrowUpRight size={13} />
                                    </a>
                                </div>
                            </Card>
                        </div>
                        <aside className="parameter-panel">
                            <div className="panel-header">
                                <div>
                                    <h2>Dein Funkprofil</h2>
                                    <p>Parameter dieses Szenarios</p>
                                </div>
                                <RadioTower size={18} />
                            </div>
                            <dl>
                                {parameters.map(([label, value]) => (
                                    <div key={label}>
                                        <dt>{label}</dt>
                                        <dd>{value}</dd>
                                    </div>
                                ))}
                            </dl>
                            <div className="parameter-note">
                                <Info size={16} />
                                <p>
                                    Illustrative Werte, keine
                                    Hardware-Empfehlung. Funkregion und
                                    Protokollversion sind noch zu prüfen.
                                </p>
                            </div>
                            <Button
                                variant="outline"
                                onClick={() => dispatch(setDetailTab("radio"))}
                            >
                                Funkprofil ansehen <ArrowUpRight size={13} />
                            </Button>
                        </aside>
                    </div>
                </TabsContent>
                <TabsContent value="sites">
                    <Card className="site-table">
                        <div className="panel-header">
                            <div>
                                <h2>Deine Standorte</h2>
                                <p>
                                    Montagehöhe über dem Boden. Fehlende
                                    Geländehöhen bleiben unbekannt.
                                </p>
                            </div>
                        </div>
                        <div className="table-scroll">
                            <table>
                                <thead>
                                    <tr>
                                        <th>Standort</th>
                                        <th>Rolle</th>
                                        <th>Montagehöhe</th>
                                        <th>Geländehöhe</th>
                                        <th>Koordinaten</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {detail.sites.map((item) => (
                                        <tr key={item.id}>
                                            <td>
                                                <MapPin size={14} />
                                                {item.name}
                                            </td>
                                            <td>
                                                <Badge variant="outline">
                                                    {item.is_required
                                                        ? "Pflichtstandort"
                                                        : "Relaiskandidat"}
                                                </Badge>
                                            </td>
                                            <td>
                                                {item.mounting_height_m === null
                                                    ? "Unbekannt"
                                                    : `${item.mounting_height_m} m`}
                                            </td>
                                            <td>
                                                {item.ground_elevation_m ===
                                                null
                                                    ? "Unbekannt"
                                                    : `${item.ground_elevation_m} m`}
                                            </td>
                                            <td className="mono">
                                                {item.location.coordinates[1].toFixed(
                                                    5,
                                                )}
                                                ,{" "}
                                                {item.location.coordinates[0].toFixed(
                                                    5,
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </Card>
                </TabsContent>
                <TabsContent value="radio">
                    <Card className="radio-card">
                        <div className="panel-header">
                            <div>
                                <h2>{detail.radio_profile.name}</h2>
                                <p>
                                    Funkparameter und Annahmen, getrennt von
                                    berechneten Ergebnissen.
                                </p>
                            </div>
                            <RadioTower size={20} />
                        </div>
                        <dl className="radio-grid">
                            {radioParameters.map(([label, value]) => (
                                <div key={label}>
                                    <dt>{label}</dt>
                                    <dd>{value}</dd>
                                </div>
                            ))}
                        </dl>
                        <div className="parameter-note">
                            <Info size={16} />
                            <p>
                                LoRaMesh-Implementierung, Geräteprofil und
                                regionale Funkregeln müssen vor einer
                                belastbaren Berechnung bestätigt werden.
                            </p>
                        </div>
                    </Card>
                </TabsContent>
            </Tabs>
        </>
    );
}
