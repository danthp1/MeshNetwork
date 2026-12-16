import { useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import {
    ArrowRight,
    ArrowUpRight,
    Eye,
    EyeOff,
    LoaderCircle,
    Network,
    ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { supabase } from "@/lib/supabase";
import { useAppSelector } from "@/store";
import { MeshGlyphArtwork } from "@/components/MeshGlyphArtwork";
import { MotionToggle } from "@/components/MotionToggle";

export function AuthPage() {
    const auth = useAppSelector((state) => state.workspace.auth);
    const motionEnabled = useAppSelector(
        (state) => state.workspace.motionEnabled,
    );
    const location = useLocation();
    const [mode, setMode] = useState("login");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const requested = (location.state as { from?: string } | null)?.from;
    if (auth.status === "authenticated")
        return (
            <Navigate
                replace
                to={
                    requested?.startsWith("/scenarios") ||
                    requested === "/client-radio" ||
                    requested === "/client-mesh" ||
                    requested === "/client-mesh/new"
                        ? requested
                        : "/scenarios"
                }
            />
        );
    async function submit(event: React.FormEvent) {
        event.preventDefault();
        setError("");
        setNotice("");
        if (!supabase) {
            setError(
                "Die Anmeldung ist noch nicht konfiguriert. Du kannst die Demo ansehen.",
            );
            return;
        }
        setBusy(true);
        try {
            const result =
                mode === "login"
                    ? await supabase.auth.signInWithPassword({
                          email: email.trim(),
                          password,
                      })
                    : await supabase.auth.signUp({
                          email: email.trim(),
                          password,
                          options: {
                              emailRedirectTo: `${window.location.origin}${import.meta.env.BASE_URL}`,
                          },
                      });
            if (result.error)
                setError(
                    result.error.code === "invalid_credentials"
                        ? "E-Mail oder Passwort stimmen nicht."
                        : result.error.code === "email_not_confirmed"
                          ? "Bitte bestätige zuerst deine E-Mail-Adresse."
                          : "Die Anmeldung war nicht möglich. Prüfe deine Angaben; der E-Mail-Versand kann begrenzt sein.",
                );
            else if (mode === "register" && !result.data.session) {
                setNotice(
                    "Bitte bestätige deine E-Mail-Adresse über den Link in deiner Bestätigungsmail.",
                );
                setPassword("");
            }
        } catch {
            setError(
                "Die Verbindung ist unterbrochen. Bitte versuche es erneut.",
            );
        } finally {
            setBusy(false);
        }
    }
    return (
        <div className="auth-page" data-motion={motionEnabled ? "on" : "off"}>
            <MeshGlyphArtwork />
            <header className="public-header">
                <Link to="/" className="wordmark">
                    <Network size={23} />
                    <span>MeshNetwork</span>
                </Link>
                <MotionToggle />
                <Link to="/client-radio" className="quiet-link">
                    Browser-Funkmodell
                </Link>
                <a
                    href={`${import.meta.env.BASE_URL}docs/`}
                    className="quiet-link"
                >
                    Dokumentation <ArrowUpRight size={14} />
                </a>
            </header>
            <main className="auth-grid">
                <section className="auth-story">
                    <span className="eyebrow">
                        <span className="tiny-diamond" /> LORAMESH PLANNING
                    </span>
                    <h1>
                        Gute Netze.
                        <br />
                        Beginnen mit
                        <br />
                        <em>einem Plan.</em>
                    </h1>
                    <p>
                        Verbindungen zwischen Gebäuden verstehen.
                        <br />
                        Standorte vergleichen. Dein LoRaMesh durchdenken.
                    </p>
                    <div className="auth-proof">
                        <ShieldCheck size={17} />
                        <span>Deine Projekte. Dein privater Workspace.</span>
                    </div>
                    <div className="auth-footnote">
                        01 / PLANEN, BEVOR DU VERBINDEST
                    </div>
                </section>
                <section
                    className="auth-form-panel"
                    aria-labelledby="login-title"
                >
                    <div className="auth-form-heading">
                        <div className="logo-tile">
                            <Network size={24} />
                        </div>
                        <h2 id="login-title">Dein Workspace wartet.</h2>
                        <p>Melde dich an und bring deine Planung weiter.</p>
                    </div>
                    <Tabs
                        value={mode}
                        onValueChange={(value) => {
                            setMode(value);
                            setError("");
                            setNotice("");
                        }}
                    >
                        <TabsList className="auth-tabs">
                            <TabsTrigger value="login">Anmelden</TabsTrigger>
                            <TabsTrigger value="register">
                                Konto erstellen
                            </TabsTrigger>
                        </TabsList>
                    </Tabs>
                    <form onSubmit={submit} className="auth-form">
                        <div>
                            <Label htmlFor="email">E-Mail-Adresse</Label>
                            <Input
                                id="email"
                                type="email"
                                placeholder="du@beispiel.de"
                                autoComplete="email"
                                required
                                value={email}
                                onChange={(event) =>
                                    setEmail(event.target.value)
                                }
                                disabled={busy}
                            />
                        </div>
                        <div>
                            <Label htmlFor="password">Passwort</Label>
                            <div className="password-field">
                                <Input
                                    id="password"
                                    type={showPassword ? "text" : "password"}
                                    placeholder={
                                        mode === "register"
                                            ? "Mindestens 12 Zeichen"
                                            : "Dein Passwort"
                                    }
                                    autoComplete={
                                        mode === "register"
                                            ? "new-password"
                                            : "current-password"
                                    }
                                    minLength={
                                        mode === "register" ? 12 : undefined
                                    }
                                    required
                                    value={password}
                                    onChange={(event) =>
                                        setPassword(event.target.value)
                                    }
                                    disabled={busy}
                                />
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    type="button"
                                    aria-label={
                                        showPassword
                                            ? "Passwort verbergen"
                                            : "Passwort anzeigen"
                                    }
                                    onClick={() =>
                                        setShowPassword((value) => !value)
                                    }
                                >
                                    {showPassword ? <EyeOff /> : <Eye />}
                                </Button>
                            </div>
                        </div>
                        {error && (
                            <p className="form-message error" role="alert">
                                {error}
                            </p>
                        )}
                        {notice && (
                            <p className="form-message" role="status">
                                {notice}
                            </p>
                        )}
                        <Button
                            type="submit"
                            className="auth-submit"
                            disabled={busy}
                        >
                            {busy ? <LoaderCircle className="spinner" /> : null}
                            {mode === "login"
                                ? "Zum Workspace"
                                : "Konto erstellen"}
                            {!busy && <ArrowRight size={16} />}
                        </Button>
                    </form>
                    <div className="auth-divider">
                        <span /> oder erst umsehen <span />
                    </div>
                    <Button variant="outline" className="demo-button" asChild>
                        <Link to="/demo">
                            Beispielszenarien entdecken{" "}
                            <ArrowUpRight size={15} />
                        </Link>
                    </Button>
                    <p className="auth-note">
                        Die Demo ist öffentlich und enthält nur fiktive Daten.
                        Eigene Szenarien sind ausschließlich nach Anmeldung
                        sichtbar.
                    </p>
                </section>
            </main>
            <footer className="public-footer">
                <span>MeshNetwork — von Standort zu Verbindung.</span>
                <span>
                    Research preview <span className="version">v0.1</span>
                </span>
            </footer>
        </div>
    );
}
