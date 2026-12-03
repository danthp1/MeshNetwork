import { ACCENT_PRESETS, type UserPreferences } from "@/lib/appearance";
import {
    discardAppearanceDraft,
    loadPreferences,
    savePreferences,
    updateAppearanceDraft,
} from "@/preferences";
import { useAppDispatch, useAppSelector } from "@/store";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { ErrorState, LoadingState } from "@/components/States";

export function SettingsPage() {
    const dispatch = useAppDispatch();
    const { auth, mode } = useAppSelector((state) => state.workspace);
    const preferences = useAppSelector((state) => state.preferences);
    const live = mode === "live" && Boolean(auth.userId);
    if (
        live &&
        (preferences.ownerId !== auth.userId ||
            preferences.status === "idle" ||
            preferences.status === "loading")
    )
        return <LoadingState text="Einstellungen werden geladen …" />;
    if (live && preferences.status === "error")
        return (
            <ErrorState
                message={preferences.error ?? ""}
                retry={() => {
                    if (auth.userId) dispatch(loadPreferences(auth.userId));
                }}
            />
        );
    const dirty =
        JSON.stringify(preferences.draft) !==
        JSON.stringify(preferences.values);
    const saving = preferences.saveStatus === "saving";
    async function save() {
        if (!auth.userId || !live) return;
        try {
            await dispatch(
                savePreferences({
                    userId: auth.userId,
                    preferences: preferences.draft,
                }),
            ).unwrap();
        } catch {
            /* The store exposes the save error. */
        }
    }
    return (
        <section className="settings-page" aria-labelledby="settings-title">
            <div className="settings-heading">
                <h1 id="settings-title">Einstellungen</h1>
                <p>Die Darstellung deines Workspaces.</p>
            </div>
            <div className="settings-panel">
                <div className="settings-row">
                    <div>
                        <Label htmlFor="theme-mode">Darstellung</Label>
                        <p>Hell, dunkel oder passend zu deinem System.</p>
                    </div>
                    <Select
                        value={preferences.draft.theme_mode}
                        disabled={saving}
                        onValueChange={(value) =>
                            dispatch(
                                updateAppearanceDraft({
                                    theme_mode:
                                        value as UserPreferences["theme_mode"],
                                }),
                            )
                        }
                    >
                        <SelectTrigger id="theme-mode" aria-label="Darstellung">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="dark">Dunkel</SelectItem>
                            <SelectItem value="light">Hell</SelectItem>
                            <SelectItem value="system">System</SelectItem>
                        </SelectContent>
                    </Select>
                </div>
                <div className="settings-row">
                    <div>
                        <Label id="accent-label">Akzentfarbe</Label>
                        <p>Für Aktionen, Fokus und Navigation.</p>
                    </div>
                    <RadioGroup
                        value={preferences.draft.accent_color}
                        disabled={saving}
                        aria-labelledby="accent-label"
                        className="accent-options"
                        onValueChange={(value) =>
                            dispatch(
                                updateAppearanceDraft({
                                    accent_color:
                                        value as UserPreferences["accent_color"],
                                }),
                            )
                        }
                    >
                        {Object.entries(ACCENT_PRESETS).map(
                            ([value, preset]) => (
                                <div className="accent-option" key={value}>
                                    <RadioGroupItem
                                        value={value}
                                        id={`accent-${value}`}
                                        aria-label={preset.label}
                                    />
                                    <Label htmlFor={`accent-${value}`}>
                                        <span
                                            className="accent-swatch"
                                            style={{
                                                backgroundColor: preset.color,
                                            }}
                                        />
                                        {preset.label}
                                    </Label>
                                </div>
                            ),
                        )}
                    </RadioGroup>
                </div>
                <div className="settings-footer">
                    <div>
                        {!live ? (
                            <p>
                                Demo: Änderungen werden nicht in der Datenbank
                                gespeichert.
                            </p>
                        ) : preferences.saveStatus === "saved" && !dirty ? (
                            <p role="status">Gespeichert.</p>
                        ) : (
                            <p>
                                {dirty
                                    ? "Nicht gespeichert."
                                    : "Für dein Konto in Supabase gespeichert."}
                            </p>
                        )}
                        {live && preferences.error && (
                            <p className="form-message error" role="alert">
                                {preferences.error}
                            </p>
                        )}
                    </div>
                    <div className="settings-actions">
                        <Button
                            variant="ghost"
                            disabled={!dirty || saving}
                            onClick={() => dispatch(discardAppearanceDraft())}
                        >
                            Verwerfen
                        </Button>
                        <Button
                            disabled={!live || !dirty || saving}
                            onClick={save}
                        >
                            {saving ? "Speichert …" : "Speichern"}
                        </Button>
                    </div>
                </div>
            </div>
        </section>
    );
}
