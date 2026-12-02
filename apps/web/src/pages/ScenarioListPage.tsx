import { Link } from "react-router-dom";
import {
    ArrowRight,
    ArrowUpRight,
    CircleDashed,
    Layers,
    MapPin,
    Plus,
    RadioTower,
    Search,
    SlidersHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { NetworkSketch } from "@/components/NetworkSketch";
import { ErrorState, LoadingState } from "@/components/States";
import {
    initializeExamples,
    loadWorkspace,
    setSearch,
    setSort,
    useAppDispatch,
    useAppSelector,
} from "@/store";

export function ScenarioListPage() {
    const dispatch = useAppDispatch();
    const state = useAppSelector((value) => value.workspace);
    const base = state.mode === "demo" ? "/demo" : "/scenarios";
    const filtered = state.scenarios
        .filter((item) =>
            `${item.name} ${item.settings.description ?? ""} ${item.projects.name}`
                .toLocaleLowerCase()
                .includes(state.search.toLocaleLowerCase()),
        )
        .toSorted((a, b) =>
            state.sort === "name"
                ? a.name.localeCompare(b.name, "de")
                : b.created_at.localeCompare(a.created_at),
        );
    const siteCount = state.scenarios.reduce(
        (sum, item) => sum + item.scenario_sites.length,
        0,
    );
    async function addExamples() {
        try {
            await dispatch(initializeExamples()).unwrap();
            if (state.auth.userId) dispatch(loadWorkspace(state.auth.userId));
        } catch {
            /* Redux renders the error. */
        }
    }
    return (
        <>
            <section className="page-intro">
                <div>
                    <div className="eyebrow">DEIN PLANUNGSRAUM</div>
                    <h1>Szenarien</h1>
                    <p>LoRaMesh-Planungen zwischen Gebäuden.</p>
                </div>
                <div className="intro-action">
                    {state.mode === "live" ? (
                        <Button onClick={addExamples} disabled={state.creating}>
                            <Plus size={15} />
                            {state.creating
                                ? "Wird angelegt …"
                                : "Beispielprojekt anlegen"}
                        </Button>
                    ) : (
                        <Button asChild>
                            <Link to="/login">
                                Eigenen Workspace starten{" "}
                                <ArrowUpRight size={15} />
                            </Link>
                        </Button>
                    )}
                    <span>
                        {state.mode === "demo"
                            ? "Anmelden. Privat planen."
                            : "Drei fiktive Szenarien zum Einstieg."}
                    </span>
                </div>
            </section>
            <div className="summary-strip">
                <div>
                    <Layers size={17} />
                    <strong>{state.scenarios.length}</strong>
                    <span>Szenarien</span>
                </div>
                <div>
                    <MapPin size={17} />
                    <strong>{siteCount}</strong>
                    <span>Standorte</span>
                </div>
                <div>
                    <RadioTower size={17} />
                    <strong>LoRaMesh</strong>
                    <span>Netzwerktyp</span>
                </div>
                <div>
                    <CircleDashed size={17} />
                    <strong>Entwurf</strong>
                    <span>Planungsphase</span>
                </div>
            </div>
            <section aria-labelledby="scenario-list-heading">
                <div className="list-toolbar">
                    <div className="list-title">
                        <h2 id="scenario-list-heading">Alle Szenarien</h2>
                        <Badge variant="outline">
                            {state.scenarios.length}
                        </Badge>
                    </div>
                    <div className="list-tools">
                        <div className="search-field">
                            <Search size={15} />
                            <Input
                                aria-label="Szenarien durchsuchen"
                                placeholder="Szenarien durchsuchen …"
                                value={state.search}
                                onChange={(event) =>
                                    dispatch(setSearch(event.target.value))
                                }
                            />
                        </div>
                        <Select
                            value={state.sort}
                            onValueChange={(value) =>
                                dispatch(setSort(value as "newest" | "name"))
                            }
                        >
                            <SelectTrigger aria-label="Sortierung">
                                <SlidersHorizontal size={14} />
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="newest">
                                    Zuletzt erstellt
                                </SelectItem>
                                <SelectItem value="name">Name A–Z</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                </div>
                {state.status === "loading" ? (
                    <LoadingState text="Deine Szenarien werden geladen …" />
                ) : state.status === "error" ? (
                    <ErrorState
                        message={state.error ?? ""}
                        retry={() => {
                            if (state.auth.userId)
                                dispatch(loadWorkspace(state.auth.userId));
                        }}
                    />
                ) : state.scenarios.length === 0 ? (
                    <div className="empty-state">
                        <div className="empty-icon">
                            <Layers size={26} />
                        </div>
                        <h2>Ein freier Platz für deinen ersten Plan.</h2>
                        <p>
                            Lege das Beispielprojekt an und entdecke drei
                            fiktive Szenarien.
                            <br />
                            OSM-Import und eigene Planung kommen im nächsten
                            Schritt.
                        </p>
                    </div>
                ) : filtered.length === 0 ? (
                    <div className="empty-state">
                        <Search size={24} />
                        <h2>Kein passendes Szenario.</h2>
                        <p>Versuche einen anderen Namen.</p>
                        <Button
                            variant="outline"
                            onClick={() => dispatch(setSearch(""))}
                        >
                            Suche zurücksetzen
                        </Button>
                    </div>
                ) : (
                    <div className="scenario-grid">
                        {filtered.map((scenario, index) => (
                            <Card key={scenario.id} className="scenario-card">
                                <Link
                                    to={`${base}/${scenario.id}`}
                                    className="scenario-card-link"
                                    aria-label={`${scenario.name} öffnen`}
                                >
                                    <div className="scenario-preview">
                                        <NetworkSketch
                                            compact
                                            variant={
                                                scenario.settings
                                                    .illustration ?? index + 1
                                            }
                                        />
                                        <span className="preview-tag">
                                            STANDORTSKIZZE
                                        </span>
                                        <span className="scenario-number">
                                            0{index + 1}
                                        </span>
                                    </div>
                                    <div className="scenario-card-body">
                                        <div className="card-status">
                                            <span className="draft-dot" />{" "}
                                            Entwurf{" "}
                                            {scenario.settings.example && (
                                                <span className="example-label">
                                                    Beispiel
                                                </span>
                                            )}
                                        </div>
                                        <h3>
                                            {scenario.name}
                                            <ArrowUpRight size={17} />
                                        </h3>
                                        <p>
                                            {scenario.settings.description ??
                                                "Ein privates Planungsszenario für dein LoRaMesh."}
                                        </p>
                                        <div className="scenario-card-meta">
                                            <span>
                                                <MapPin size={13} />{" "}
                                                {scenario.scenario_sites.length}{" "}
                                                Standorte
                                            </span>
                                            <span>
                                                SF
                                                {
                                                    scenario.radio_profiles
                                                        .spreading_factor
                                                }
                                            </span>
                                            <span>
                                                {scenario.max_hops} Hops
                                            </span>
                                        </div>
                                        <div className="card-footer">
                                            <span>
                                                {scenario.projects.name}
                                            </span>
                                            <ArrowRight size={14} />
                                        </div>
                                    </div>
                                </Link>
                            </Card>
                        ))}
                    </div>
                )}
                {state.error && state.status !== "error" && (
                    <p role="alert" className="form-message error">
                        {state.error}
                    </p>
                )}
            </section>
            <div className="workspace-disclaimer">
                <CircleDashed size={15} />
                <p>
                    Ein Entwurf ist noch kein funktionierendes Netz.
                    Funkparameter, Gelände und Protokoll müssen vor einer
                    Berechnung bestätigt werden.
                </p>
            </div>
        </>
    );
}
