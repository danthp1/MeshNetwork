import {
    createAsyncThunk,
    createSlice,
    type PayloadAction,
} from "@reduxjs/toolkit";
import { DEFAULT_PREFERENCES, type UserPreferences } from "@/lib/appearance";
import { fetchUserPreferences, persistUserPreferences } from "@/lib/supabase";
import { persistGuestPreferences } from "@/lib/guest-preferences";

type PreferencesState = {
    settingsOpen: boolean;
    settingsSection: "appearance" | "account";
    ownerId: string | null;
    values: UserPreferences;
    draft: UserPreferences;
    status: "idle" | "loading" | "ready" | "error";
    saveStatus: "idle" | "saving" | "saved" | "error";
    error: string | null;
    loadRequest: string | null;
    saveRequest: string | null;
};
const initialState: PreferencesState = {
    settingsOpen: false,
    settingsSection: "appearance",
    ownerId: null,
    values: { ...DEFAULT_PREFERENCES },
    draft: { ...DEFAULT_PREFERENCES },
    status: "idle",
    saveStatus: "idle",
    error: null,
    loadRequest: null,
    saveRequest: null,
};
export const loadPreferences = createAsyncThunk(
    "preferences/load",
    (userId: string) => fetchUserPreferences(userId),
);
export const savePreferences = createAsyncThunk(
    "preferences/save",
    (args: { userId: string; preferences: UserPreferences }) =>
        persistUserPreferences(args.userId, args.preferences),
);
export const saveGuestPreferences = createAsyncThunk(
    "preferences/saveGuest",
    (preferences: UserPreferences) => persistGuestPreferences(preferences),
);
const slice = createSlice({
    name: "preferences",
    initialState,
    reducers: {
        restoreGuestPreferences(state, action: PayloadAction<UserPreferences>) {
            if (state.ownerId !== null) return;
            state.values = action.payload;
            state.draft = { ...action.payload };
            state.status = "ready";
        },
        setSettingsOpen(state, action: PayloadAction<boolean>) {
            state.settingsOpen = action.payload;
            if (action.payload) state.settingsSection = "appearance";
        },
        setSettingsSection(
            state,
            action: PayloadAction<"appearance" | "account">,
        ) {
            state.settingsSection = action.payload;
        },
        setPreferenceOwner(_state, action: PayloadAction<string | null>) {
            return {
                ...initialState,
                values: { ...DEFAULT_PREFERENCES },
                draft: { ...DEFAULT_PREFERENCES },
                ownerId: action.payload,
                status: action.payload ? ("idle" as const) : ("ready" as const),
            };
        },
        updateAppearanceDraft(
            state,
            action: PayloadAction<Partial<UserPreferences>>,
        ) {
            Object.assign(state.draft, action.payload);
            state.saveStatus = "idle";
            state.error = null;
        },
        discardAppearanceDraft(state) {
            state.draft = { ...state.values };
            state.error = null;
            state.saveStatus = "idle";
        },
    },
    extraReducers(builder) {
        builder
            .addCase(loadPreferences.pending, (state, action) => {
                if (state.ownerId !== action.meta.arg) return;
                state.status = "loading";
                state.error = null;
                state.loadRequest = action.meta.requestId;
            })
            .addCase(loadPreferences.fulfilled, (state, action) => {
                if (
                    state.ownerId !== action.meta.arg ||
                    state.loadRequest !== action.meta.requestId
                )
                    return;
                state.values = action.payload;
                state.draft = { ...action.payload };
                state.status = "ready";
            })
            .addCase(loadPreferences.rejected, (state, action) => {
                if (
                    state.ownerId !== action.meta.arg ||
                    state.loadRequest !== action.meta.requestId
                )
                    return;
                state.status = "error";
                state.error =
                    action.error.message ??
                    "Einstellungen konnten nicht geladen werden.";
            })
            .addCase(savePreferences.pending, (state, action) => {
                if (state.ownerId !== action.meta.arg.userId) return;
                state.saveStatus = "saving";
                state.error = null;
                state.saveRequest = action.meta.requestId;
            })
            .addCase(savePreferences.fulfilled, (state, action) => {
                if (
                    state.ownerId !== action.meta.arg.userId ||
                    state.saveRequest !== action.meta.requestId
                )
                    return;
                state.values = action.payload;
                state.draft = { ...action.payload };
                state.saveStatus = "saved";
            })
            .addCase(savePreferences.rejected, (state, action) => {
                if (
                    state.ownerId !== action.meta.arg.userId ||
                    state.saveRequest !== action.meta.requestId
                )
                    return;
                state.saveStatus = "error";
                state.error =
                    action.error.message ?? "Speichern fehlgeschlagen.";
            })
            .addCase(saveGuestPreferences.pending, (state) => {
                if (state.ownerId !== null) return;
                state.saveStatus = "saving";
                state.error = null;
            })
            .addCase(saveGuestPreferences.fulfilled, (state, action) => {
                if (state.ownerId !== null) return;
                state.values = action.payload;
                state.draft = { ...action.payload };
                state.saveStatus = "saved";
            })
            .addCase(saveGuestPreferences.rejected, (state, action) => {
                if (state.ownerId !== null) return;
                state.saveStatus = "error";
                state.error =
                    action.error.message ??
                    "Speicherung im Browser fehlgeschlagen.";
            });
    },
});
export const {
    restoreGuestPreferences,
    setSettingsOpen,
    setSettingsSection,
    setPreferenceOwner,
    updateAppearanceDraft,
    discardAppearanceDraft,
} = slice.actions;
export const preferencesReducer = slice.reducer;
