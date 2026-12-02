import { useEffect, useState } from "react";
import { Link, Navigate, Outlet, useLocation } from "react-router-dom";
import {
    BookOpen,
    ChevronRight,
    ChevronsUpDown,
    FlaskConical,
    LayoutGrid,
    LogOut,
    Menu,
    Network,
    RadioTower,
    X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/lib/supabase";
import {
    enterWorkspace,
    loadWorkspace,
    useAppDispatch,
    useAppSelector,
} from "@/store";
import { LoadingState } from "./States";

export function WorkspaceLayout({ mode }: { mode: "live" | "demo" }) {
    const dispatch = useAppDispatch();
    const { auth, detail } = useAppSelector((state) => state.workspace);
    const location = useLocation();
    const [menuOpen, setMenuOpen] = useState(false);
    const [logoutError, setLogoutError] = useState("");
    const base = mode === "demo" ? "/demo" : "/scenarios";
    useEffect(() => {
        dispatch(enterWorkspace(mode));
        if (mode === "live" && auth.userId) {
            const request = dispatch(loadWorkspace(auth.userId));
            return () => request.abort();
        }
    }, [dispatch, mode, auth.userId]);
    if (mode === "live" && auth.status === "loading") return <LoadingState />;
    if (mode === "live" && auth.status !== "authenticated")
        return (
            <Navigate replace to="/login" state={{ from: location.pathname }} />
        );
    async function logout() {
        setLogoutError("");
        const result = await supabase?.auth.signOut();
        if (result?.error)
            setLogoutError("Abmelden fehlgeschlagen. Bitte erneut versuchen.");
    }
    return (
        <div className="workspace-shell">
            {menuOpen && (
                <button
                    className="mobile-scrim"
                    aria-label="Navigation schließen"
                    onClick={() => setMenuOpen(false)}
                />
            )}
            <aside className={`sidebar ${menuOpen ? "open" : ""}`}>
                <div className="sidebar-brand">
                    <Link to={base} className="wordmark">
                        <Network size={22} />
                        <span>MeshNetwork</span>
                    </Link>
                    <Button
                        variant="ghost"
                        size="icon"
                        className="mobile-close"
                        aria-label="Menü schließen"
                        onClick={() => setMenuOpen(false)}
                    >
                        <X />
                    </Button>
                </div>
                <div className="workspace-switcher">
                    <span className="workspace-monogram">M</span>
                    <div>
                        <strong>
                            {mode === "demo"
                                ? "Demo Workspace"
                                : "Mein Workspace"}
                        </strong>
                        <span>LoRaMesh · Research</span>
                    </div>
                    <ChevronsUpDown size={13} />
                </div>
                <div className="nav-section-label">WORKSPACE</div>
                <nav>
                    <Link
                        to={base}
                        className="nav-link active"
                        onClick={() => setMenuOpen(false)}
                    >
                        <LayoutGrid size={17} /> Szenarien
                    </Link>
                    <a
                        href={`${import.meta.env.BASE_URL}docs/docs/LORA_MESH/`}
                        className="nav-link"
                    >
                        <RadioTower size={17} /> LoRaMesh-Grundlagen
                    </a>
                    <a
                        href={`${import.meta.env.BASE_URL}docs/`}
                        className="nav-link"
                    >
                        <BookOpen size={17} /> Dokumentation
                    </a>
                </nav>
                <div className="sidebar-note">
                    <FlaskConical size={17} />
                    <strong>Von Annahme zu Erkenntnis.</strong>
                    <p>
                        Dieser Workspace ist der Anfang. Funkberechnung und
                        OSM-Import folgen.
                    </p>
                    <a href={`${import.meta.env.BASE_URL}docs/plans/ROADMAP/`}>
                        Roadmap ansehen <ChevronRight size={12} />
                    </a>
                </div>
                <div className="sidebar-bottom">
                    <span className="version">RESEARCH PREVIEW</span>
                    <div className="user-row">
                        <span className="avatar">
                            {mode === "demo"
                                ? "D"
                                : (auth.displayName || "M")
                                      .slice(0, 1)
                                      .toUpperCase()}
                        </span>
                        <div>
                            <strong>
                                {mode === "demo"
                                    ? "Öffentliche Demo"
                                    : auth.displayName || "Mein Konto"}
                            </strong>
                            <span>
                                {mode === "demo"
                                    ? "Nur fiktive Beispieldaten"
                                    : "Privater Workspace"}
                            </span>
                        </div>
                        {mode === "live" && (
                            <Button
                                variant="ghost"
                                size="icon"
                                aria-label="Abmelden"
                                onClick={logout}
                            >
                                <LogOut size={15} />
                            </Button>
                        )}
                    </div>
                    {logoutError && (
                        <p role="alert" className="form-message error">
                            {logoutError}
                        </p>
                    )}
                </div>
            </aside>
            <div className="workspace-main">
                <header className="workspace-toolbar">
                    <Button
                        className="mobile-menu"
                        variant="ghost"
                        size="icon"
                        aria-label="Menü öffnen"
                        onClick={() => setMenuOpen(true)}
                    >
                        <Menu />
                    </Button>
                    <span className="toolbar-workspace">Workspace</span>
                    <ChevronRight size={13} />
                    <Link to={base}>Szenarien</Link>
                    {location.pathname !== base && detail && (
                        <>
                            <ChevronRight size={13} />
                            <span className="toolbar-current">
                                {detail.scenario.name}
                            </span>
                        </>
                    )}
                    <div className="toolbar-right">
                        {mode === "demo" ? (
                            <>
                                <span className="preview-badge">
                                    <FlaskConical size={12} /> DEMO
                                </span>
                                <Button variant="outline" asChild>
                                    <Link to="/login">Anmelden</Link>
                                </Button>
                            </>
                        ) : (
                            <span className="private-badge">
                                Privater Workspace
                            </span>
                        )}
                    </div>
                </header>
                {mode === "demo" && (
                    <div className="demo-banner">
                        <FlaskConical size={14} />
                        <span>
                            Fiktive Beispieldaten. Keine OSM-Karte, keine
                            Funkberechnung.
                        </span>
                    </div>
                )}
                <main className="workspace-content">
                    <Outlet />
                </main>
                <footer className="workspace-footer">
                    <span>
                        <span className="footer-dot" />{" "}
                        {mode === "demo"
                            ? "Lokale Beispieldaten"
                            : "Supabase · geschützter Workspace"}
                    </span>
                    <span>Planung ist der erste Schritt.</span>
                </footer>
            </div>
        </div>
    );
}
