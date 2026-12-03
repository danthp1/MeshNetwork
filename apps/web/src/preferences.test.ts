import { describe, expect, it } from "vitest";
import { DEFAULT_PREFERENCES, parsePreferences } from "@/lib/appearance";
import {
    preferencesReducer,
    setPreferenceOwner,
    loadPreferences,
    savePreferences,
    updateAppearanceDraft,
    discardAppearanceDraft,
    restoreGuestPreferences,
} from "@/preferences";

describe("account preferences", () => {
    it("does not replace account preferences with a guest browser cache", () => {
        let state = preferencesReducer(undefined, setPreferenceOwner("alice"));
        state = preferencesReducer(
            state,
            loadPreferences.pending("load", "alice"),
        );
        state = preferencesReducer(
            state,
            loadPreferences.fulfilled(
                { theme_mode: "dark", accent_color: "green" },
                "load",
                "alice",
            ),
        );
        state = preferencesReducer(
            state,
            restoreGuestPreferences({
                theme_mode: "light",
                accent_color: "blue",
            }),
        );
        expect(state.values).toEqual({
            theme_mode: "dark",
            accent_color: "green",
        });
    });
    it("loads account settings and ignores a previous user response", () => {
        let state = preferencesReducer(undefined, setPreferenceOwner("alice"));
        state = preferencesReducer(
            state,
            loadPreferences.pending("a", "alice"),
        );
        state = preferencesReducer(
            state,
            loadPreferences.fulfilled(
                { theme_mode: "light", accent_color: "blue" },
                "a",
                "alice",
            ),
        );
        expect(state.draft.theme_mode).toBe("light");
        state = preferencesReducer(state, setPreferenceOwner("bob"));
        state = preferencesReducer(
            state,
            loadPreferences.fulfilled(
                { theme_mode: "light", accent_color: "blue" },
                "a",
                "alice",
            ),
        );
        expect(state.ownerId).toBe("bob");
        expect(state.draft).toEqual(DEFAULT_PREFERENCES);
        state = preferencesReducer(
            state,
            loadPreferences.pending("stale", "alice"),
        );
        expect(state.status).toBe("idle");
    });
    it("distinguishes previewed values from saved values", () => {
        let state = preferencesReducer(undefined, setPreferenceOwner("alice"));
        state = preferencesReducer(
            state,
            updateAppearanceDraft({ theme_mode: "light" }),
        );
        expect(state.values.theme_mode).toBe("dark");
        expect(state.draft.theme_mode).toBe("light");
        state = preferencesReducer(state, discardAppearanceDraft());
        expect(state.draft).toEqual(state.values);
    });
    it("ignores a save completion after logout", () => {
        let state = preferencesReducer(undefined, setPreferenceOwner("alice"));
        const arg = {
            userId: "alice",
            preferences: {
                theme_mode: "light" as const,
                accent_color: "green" as const,
            },
        };
        state = preferencesReducer(state, savePreferences.pending("save", arg));
        state = preferencesReducer(state, setPreferenceOwner(null));
        state = preferencesReducer(
            state,
            savePreferences.fulfilled(arg.preferences, "save", arg),
        );
        expect(state.draft).toEqual(DEFAULT_PREFERENCES);
        expect(state.saveStatus).toBe("idle");
    });
    it("rejects unsupported theme and accent values", () => {
        expect(() =>
            parsePreferences({ theme_mode: "invalid", accent_color: "blue" }),
        ).toThrow();
        expect(() =>
            parsePreferences({
                theme_mode: "light",
                accent_color: "arbitrary-css",
            }),
        ).toThrow();
    });
});
