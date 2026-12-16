import { Link, useLocation } from "react-router-dom";
import { useEffect } from "react";
import { Button } from "./ui/button";
import { useAppDispatch, useAppSelector } from "@/store";
import { loadClientRuns, saveClientSnapshot } from "@/client-persistence";
import type { ClientSnapshot } from "@/client-persistence";

export function ClientRunStorage({
    snapshot,
    variant = "default",
    currentSaved = false,
    onSave,
    onEdit,
    onExport,
    onLogin,
    primaryActive = true,
    saveError,
}: {
    snapshot: ClientSnapshot | undefined;
    variant?: "default" | "planner" | "history";
    currentSaved?: boolean;
    onSave?: () => void;
    onEdit?: () => void;
    onExport?: () => void;
    onLogin?: () => void;
    primaryActive?: boolean;
    saveError?: string | null;
}) {
    const location = useLocation();
    const dispatch = useAppDispatch(),
        auth = useAppSelector((s) => s.workspace.auth),
        state = useAppSelector((s) => s.clientPersistence);
    useEffect(() => {
        if (variant === "history" && auth.status === "authenticated")
            void dispatch(loadClientRuns());
    }, [variant, auth.status, auth.userId, dispatch]);
    if (variant === "history")
        return (
            <section className="mesh-planner-history">
                <h2>Gespeicherte Vorschläge</h2>
                {auth.status !== "authenticated" ? (
                    <>
                        <p>
                            Ohne Anmeldung kannst du lokal planen. Privates
                            Speichern benötigt ein Konto.
                        </p>
                        <Button variant="outline" asChild>
                            <Link to="/login" state={{ from: "/client-mesh" }}>
                                Anmelden
                            </Link>
                        </Button>
                    </>
                ) : (
                    <>
                        <Button
                            variant="outline"
                            disabled={state.loading}
                            onClick={() => void dispatch(loadClientRuns())}
                        >
                            {state.loading ? "Wird geladen …" : "Aktualisieren"}
                        </Button>
                        {state.error && <p role="alert">{state.error}</p>}
                        {!state.loading && !state.history.length && (
                            <p>Noch keine gespeicherten Vorschläge.</p>
                        )}
                        <ul>
                            {state.history.map((run) => (
                                <li key={run.id}>
                                    {run.name || "Mesh-Vorschlag"} ·{" "}
                                    {new Date(run.created_at).toLocaleString(
                                        "de",
                                    )}{" "}
                                    · Unverifiziert
                                </li>
                            ))}
                        </ul>
                    </>
                )}
            </section>
        );
    if (variant === "planner")
        return (
            <>
                {currentSaved ? (
                    <Button
                        data-primary-action={primaryActive || undefined}
                        disabled={state.saving}
                        onClick={onEdit}
                    >
                        Vorgaben ändern
                    </Button>
                ) : auth.status === "authenticated" ? (
                    <Button
                        data-primary-action={primaryActive || undefined}
                        disabled={!snapshot || state.saving}
                        onClick={onSave}
                    >
                        {state.saving
                            ? "Privat speichern …"
                            : "Privat speichern"}
                    </Button>
                ) : (
                    <Button
                        data-primary-action={primaryActive || undefined}
                        disabled={!snapshot}
                        onClick={onExport}
                    >
                        Mesh-JSON exportieren
                    </Button>
                )}
                {auth.status === "authenticated" && snapshot && (
                    <Button
                        variant="ghost"
                        disabled={state.saving}
                        onClick={onExport}
                    >
                        Mesh-JSON exportieren
                    </Button>
                )}
                {auth.status !== "authenticated" && snapshot && (
                    <Button variant="ghost" onClick={onLogin}>
                        Zum Speichern anmelden
                    </Button>
                )}
                {currentSaved && (
                    <p role="status">Privat gespeichert · unverifiziert</p>
                )}
                {saveError && auth.status === "authenticated" && (
                    <p role="alert">
                        Nicht gespeichert. Ergebnis bleibt lokal. Erneut
                        speichern oder JSON exportieren.
                    </p>
                )}
            </>
        );
    return (
        <section className="client-run-storage">
            <h2>Private Postgres-Läufe</h2>
            <p>
                Browser-Vorhersagen werden getrennt von Messungen gespeichert
                und bleiben serverseitig unverifiziert. Maximal 20 private
                Client-Läufe pro Konto.
            </p>
            {auth.status !== "authenticated" ? (
                <Button variant="outline" asChild>
                    <Link to="/login" state={{ from: location.pathname }}>
                        Zum Speichern anmelden
                    </Link>
                </Button>
            ) : (
                <div className="client-radio-actions">
                    <Button
                        disabled={!snapshot || state.saving}
                        onClick={() =>
                            snapshot &&
                            void dispatch(saveClientSnapshot(snapshot))
                        }
                    >
                        {state.saving
                            ? "In Postgres speichern …"
                            : "Privat in Postgres speichern"}
                    </Button>
                    <Button
                        variant="outline"
                        disabled={state.loading}
                        onClick={() => void dispatch(loadClientRuns())}
                    >
                        Gespeicherte Läufe laden
                    </Button>
                </div>
            )}
            {state.error && <p role="alert">{state.error}</p>}
            {state.saved && (
                <p role="status">
                    Zuletzt in Postgres gespeichert · {state.saved.id} ·
                    Client-Modell, nicht serverseitig verifiziert.
                </p>
            )}
            <ul>
                {state.history.map((run) => (
                    <li key={run.id}>
                        {run.name} ·{" "}
                        {new Date(run.created_at).toLocaleString("de")} ·
                        unverifiziert · <code>{run.id}</code>
                    </li>
                ))}
            </ul>
        </section>
    );
}
