import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Palette, UserRound, X } from "lucide-react";
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { ErrorState, LoadingState } from "@/components/States";
import { COLOR_SCHEMES, getColorSchemeTokens } from "@/lib/color-schemes";
import type { UserPreferences } from "@/lib/appearance";
import { supabase } from "@/lib/supabase";
import {
    loadPreferences,
    savePreferences,
    saveGuestPreferences,
    setSettingsOpen,
    setSettingsSection,
    updateAppearanceDraft,
} from "@/preferences";
import { useAppDispatch, useAppSelector } from "@/store";

export function SettingsDialog() {
    const dispatch = useAppDispatch();
    const navigate = useNavigate();
    const { auth } = useAppSelector((state) => state.workspace);
    const preferences = useAppSelector((state) => state.preferences);
    const [accountError, setAccountError] = useState("");
    const live = auth.status === "authenticated" && Boolean(auth.userId);
    const saving = preferences.saveStatus === "saving";
    const ownerMatches = preferences.ownerId === auth.userId;
    const ready =
        auth.status !== "loading" &&
        (live
            ? ownerMatches && preferences.status === "ready"
            : !auth.userId ||
              (ownerMatches &&
                  preferences.status !== "idle" &&
                  preferences.status !== "loading"));
    const name = live ? auth.displayName || "Mein Konto" : "Demo Workspace";

    async function persist(values: UserPreferences) {
        try {
            if (live && auth.userId)
                await dispatch(
                    savePreferences({
                        userId: auth.userId,
                        preferences: values,
                    }),
                ).unwrap();
            else await dispatch(saveGuestPreferences(values)).unwrap();
        } catch {
            /* Keep the unsaved state and expose retry. */
        }
    }
    function change(partial: Partial<UserPreferences>) {
        if (!ready || saving) return;
        const next = { ...preferences.draft, ...partial };
        dispatch(updateAppearanceDraft(partial));
        void persist(next);
    }
    async function logout() {
        setAccountError("");
        const result = await supabase?.auth.signOut();
        if (result?.error)
            setAccountError("Abmelden fehlgeschlagen. Bitte erneut versuchen.");
    }

    return (
        <Dialog
            open={preferences.settingsOpen}
            onOpenChange={(open) => dispatch(setSettingsOpen(open))}
        >
            <DialogContent
                className="settings-modal"
                showCloseButton={false}
                onCloseAutoFocus={(event) => {
                    event.preventDefault();
                    const candidates = [
                        ...document.querySelectorAll<HTMLElement>(
                            '[aria-label="Benutzermenü öffnen"], [data-slot="sidebar-trigger"]',
                        ),
                    ];
                    candidates
                        .find((element) => element.getClientRects().length > 0)
                        ?.focus();
                }}
            >
                <div className="settings-modal-nav">
                    <DialogTitle>Einstellungen</DialogTitle>
                    <DialogDescription className="sr-only">
                        Persönliche Darstellung und Konto. Dein Workspace bleibt
                        im Hintergrund geöffnet.
                    </DialogDescription>
                    <nav aria-label="Einstellungsbereiche">
                        <Button
                            variant="ghost"
                            className={
                                preferences.settingsSection === "appearance"
                                    ? "selected"
                                    : ""
                            }
                            aria-current={
                                preferences.settingsSection === "appearance"
                                    ? "page"
                                    : undefined
                            }
                            onClick={() =>
                                dispatch(setSettingsSection("appearance"))
                            }
                        >
                            <Palette size={16} />
                            Darstellung
                        </Button>
                        <Button
                            variant="ghost"
                            className={
                                preferences.settingsSection === "account"
                                    ? "selected"
                                    : ""
                            }
                            aria-current={
                                preferences.settingsSection === "account"
                                    ? "page"
                                    : undefined
                            }
                            onClick={() =>
                                dispatch(setSettingsSection("account"))
                            }
                        >
                            <UserRound size={16} />
                            Konto
                        </Button>
                    </nav>
                </div>
                <DialogClose asChild>
                    <Button
                        variant="ghost"
                        size="icon"
                        className="settings-modal-close"
                        aria-label="Einstellungen schließen"
                    >
                        <X size={16} />
                    </Button>
                </DialogClose>
                <div className="settings-modal-body">
                    {preferences.settingsSection === "appearance" ? (
                        <>
                            <header>
                                <h2>Darstellung</h2>
                                <p>
                                    Ein Farbschema für deinen gesamten
                                    Workspace.
                                </p>
                            </header>
                            {!ready ? (
                                preferences.status === "error" ? (
                                    <ErrorState
                                        message={preferences.error ?? ""}
                                        retry={() => {
                                            if (auth.userId)
                                                dispatch(
                                                    loadPreferences(
                                                        auth.userId,
                                                    ),
                                                );
                                        }}
                                    />
                                ) : (
                                    <LoadingState text="Einstellungen werden geladen …" />
                                )
                            ) : (
                                <>
                                    <div className="modal-preference-row">
                                        <div>
                                            <Label htmlFor="modal-theme-mode">
                                                Modus
                                            </Label>
                                            <p>
                                                Hell, dunkel oder wie dein
                                                System.
                                            </p>
                                        </div>
                                        <Select
                                            value={preferences.draft.theme_mode}
                                            disabled={saving}
                                            onValueChange={(value) =>
                                                change({
                                                    theme_mode:
                                                        value as UserPreferences["theme_mode"],
                                                })
                                            }
                                        >
                                            <SelectTrigger
                                                id="modal-theme-mode"
                                                aria-label="Modus"
                                            >
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="dark">
                                                    Dunkel
                                                </SelectItem>
                                                <SelectItem value="light">
                                                    Hell
                                                </SelectItem>
                                                <SelectItem value="system">
                                                    System
                                                </SelectItem>
                                            </SelectContent>
                                        </Select>
                                    </div>
                                    <div className="modal-preference-row">
                                        <div>
                                            <Label htmlFor="modal-color-scheme">
                                                Farbschema
                                            </Label>
                                            <p>
                                                Farben für Flächen, Navigation
                                                und Aktionen.
                                            </p>
                                        </div>
                                        <Select
                                            value={
                                                preferences.draft.accent_color
                                            }
                                            disabled={saving}
                                            onValueChange={(value) =>
                                                change({
                                                    accent_color:
                                                        value as UserPreferences["accent_color"],
                                                })
                                            }
                                        >
                                            <SelectTrigger
                                                id="modal-color-scheme"
                                                aria-label="Farbschema"
                                            >
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                                {Object.entries(
                                                    COLOR_SCHEMES,
                                                ).map(([key, scheme]) => {
                                                    const tokens =
                                                        getColorSchemeTokens(
                                                            key as UserPreferences["accent_color"],
                                                            preferences.draft
                                                                .theme_mode !==
                                                                "light",
                                                        );
                                                    return (
                                                        <SelectItem
                                                            key={key}
                                                            value={key}
                                                        >
                                                            <span className="scheme-option">
                                                                <span
                                                                    className="scheme-swatches"
                                                                    aria-hidden="true"
                                                                >
                                                                    {[
                                                                        scheme.color,
                                                                        tokens[
                                                                            "--muted"
                                                                        ],
                                                                        tokens[
                                                                            "--card"
                                                                        ],
                                                                    ].map(
                                                                        (
                                                                            color,
                                                                            index,
                                                                        ) => (
                                                                            <i
                                                                                key={
                                                                                    index
                                                                                }
                                                                                style={{
                                                                                    backgroundColor:
                                                                                        color,
                                                                                }}
                                                                            />
                                                                        ),
                                                                    )}
                                                                </span>
                                                                {scheme.label}
                                                            </span>
                                                        </SelectItem>
                                                    );
                                                })}
                                            </SelectContent>
                                        </Select>
                                    </div>
                                    <div className="modal-save-status">
                                        <p role="status" aria-live="polite">
                                            {saving
                                                ? "Wird gespeichert …"
                                                : preferences.saveStatus ===
                                                    "error"
                                                  ? "Änderungen nicht gespeichert."
                                                  : preferences.saveStatus ===
                                                      "saved"
                                                    ? "Gespeichert."
                                                    : "Änderungen werden automatisch gespeichert."}
                                        </p>
                                        <p className="storage-scope">
                                            {live
                                                ? "Für dein Konto in Supabase."
                                                : "Ohne Anmeldung: Speicherung in diesem Browser."}
                                        </p>
                                        {preferences.saveStatus === "error" && (
                                            <>
                                                <p
                                                    role="alert"
                                                    className="form-message error"
                                                >
                                                    {preferences.error}
                                                </p>
                                                <Button
                                                    variant="outline"
                                                    onClick={() =>
                                                        void persist(
                                                            preferences.draft,
                                                        )
                                                    }
                                                >
                                                    Erneut speichern
                                                </Button>
                                            </>
                                        )}
                                    </div>
                                </>
                            )}
                        </>
                    ) : (
                        <>
                            <header>
                                <h2>Konto</h2>
                                <p>Dein persönlicher Workspace.</p>
                            </header>
                            <div className="modal-account">
                                <Avatar>
                                    <AvatarFallback>
                                        {name.slice(0, 2).toUpperCase()}
                                    </AvatarFallback>
                                </Avatar>
                                <div>
                                    <strong>{name}</strong>
                                    <p>
                                        {live
                                            ? "Persönliche Einstellungen werden für dieses Konto in Supabase gespeichert."
                                            : "Deine Darstellung wird lokal im Browser gespeichert. Es werden keine Kontodaten angelegt."}
                                    </p>
                                </div>
                            </div>
                            {live ? (
                                <Button
                                    variant="outline"
                                    onClick={() => void logout()}
                                >
                                    Abmelden
                                </Button>
                            ) : (
                                <Button
                                    variant="outline"
                                    onClick={() => {
                                        dispatch(setSettingsOpen(false));
                                        navigate("/login");
                                    }}
                                >
                                    Zur Anmeldung
                                </Button>
                            )}
                            {accountError && (
                                <p role="alert" className="form-message error">
                                    {accountError}
                                </p>
                            )}
                        </>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}
