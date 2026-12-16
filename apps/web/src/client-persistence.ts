/** Private unverified snapshots only; no privileged cache/model publication. */
import { createSlice } from "@reduxjs/toolkit";
import type {
    PayloadAction,
    ThunkAction,
    UnknownAction,
} from "@reduxjs/toolkit";
import type { RootState } from "./store";
import { supabase } from "./lib/supabase";
import type { ClientResult } from "./lib/client-radio-core";
import {
    MODEL_GRAPH_SHA256,
    MODEL_METADATA_SHA256,
} from "./lib/radio-contract";

export type StoredClientRun = {
    id: string;
    project_id: string;
    name?: string;
    kind?: string;
    created_at: string;
    verification_status: "client_unverified";
};
type PersistenceState = {
    saving: boolean;
    operation: string | null;
    error: string | null;
    saved: StoredClientRun | null;
    history: StoredClientRun[];
    loading: boolean;
};
const initial: PersistenceState = {
    saving: false,
    operation: null,
    error: null,
    saved: null,
    history: [],
    loading: false,
};
const slice = createSlice({
    name: "clientPersistence",
    initialState: initial,
    reducers: {
        started(state, action: PayloadAction<string>) {
            state.saving = true;
            state.operation = action.payload;
            state.error = null;
            state.saved = null;
        },
        saved(state, action: PayloadAction<StoredClientRun>) {
            if (state.operation === action.payload.id) {
                state.saving = false;
                state.saved = action.payload;
            }
        },
        failed(state, action: PayloadAction<{ id: string; message: string }>) {
            if (state.operation === action.payload.id) {
                state.saving = false;
                state.error = action.payload.message;
            }
        },
        loading(state) {
            state.loading = true;
            state.error = null;
        },
        history(state, action: PayloadAction<StoredClientRun[]>) {
            state.loading = false;
            state.history = action.payload;
        },
        historyFailed(state) {
            state.loading = false;
            state.error =
                "Gespeicherte Client-Läufe konnten nicht geladen werden.";
        },
        resetClientPersistence() {
            return initial;
        },
    },
});
export const clientPersistenceReducer = slice.reducer;
export const { resetClientPersistence } = slice.actions;
type Command<T> = ThunkAction<T, RootState, undefined, UnknownAction>;
export type ClientSnapshot = {
    kind: "client_radio" | "client_mesh";
    name: string;
    input: Record<string, unknown>;
    result: Record<string, unknown>;
    resource: object;
};
const operations = new WeakMap<object, Map<string, string>>();
function operation(snapshot: ClientSnapshot, owner: string) {
    let map = operations.get(snapshot.resource);
    if (!map) {
        map = new Map();
        operations.set(snapshot.resource, map);
    }
    const key = owner + "/" + snapshot.name;
    let id = map.get(key);
    if (!id) {
        id = crypto.randomUUID();
        map.set(key, id);
    }
    return id;
}
const numbers = (values: Float32Array) =>
    Array.from(values, (n) => (Number.isFinite(n) ? n : null));
export function radioSnapshot(result: ClientResult): ClientSnapshot {
    return {
        kind: "client_radio",
        name: "Browser-Funkmodell",
        resource: result,
        input: {
            kind: "client_radio",
            model_sha256: MODEL_GRAPH_SHA256,
            metadata_sha256: MODEL_METADATA_SHA256,
            budget_db: result.summary.budget,
            profiles_sha256: result.manifest.files["profiles.f32"].sha256,
            source_hashes: result.manifest.source_hashes,
            grid: result.manifest.grid,
            transmitter: result.manifest.transmitter,
        },
        result: {
            source: "client_prediction",
            field_validated: false,
            coefficients: numbers(result.coefficients),
            masks: Array.from(result.masks),
            derived: numbers(result.derived),
            summary: result.summary,
        },
    };
}
export const saveClientSnapshot =
    (snapshot: ClientSnapshot): Command<Promise<void>> =>
    async (dispatch, getState) => {
        const owner = getState().workspace.auth.userId;
        if (!owner || !supabase || getState().clientPersistence.saving) return;
        const id = operation(snapshot, owner);
        dispatch(slice.actions.started(id));
        try {
            if (
                JSON.stringify(snapshot.input).length > 262144 ||
                JSON.stringify(snapshot.result).length > 262144
            )
                throw new Error("large");
            const { data: identity, error: identityError } =
                await supabase.auth.getUser();
            if (
                identityError ||
                identity.user?.id !== owner ||
                getState().workspace.auth.userId !== owner
            )
                throw new Error("owner");
            const { data, error } = await supabase.rpc(
                "save_client_planning_run",
                {
                    p_id: id,
                    p_expected_owner: owner,
                    p_project_id: null,
                    p_name: snapshot.name,
                    p_input: snapshot.input,
                    p_result: snapshot.result,
                },
            );
            if (
                error ||
                !data ||
                data.id !== id ||
                data.verification_status !== "client_unverified"
            )
                throw new Error("save");
            if (getState().workspace.auth.userId !== owner) return;
            dispatch(slice.actions.saved(data as StoredClientRun));
        } catch {
            if (getState().workspace.auth.userId === owner)
                dispatch(
                    slice.actions.failed({
                        id,
                        message:
                            "Nicht gespeichert. Anmeldung, Internet und Supabase-Migration prüfen; Ergebnis bleibt lokal.",
                    }),
                );
        }
    };
export const loadClientRuns =
    (): Command<Promise<void>> => async (dispatch, getState) => {
        const owner = getState().workspace.auth.userId;
        if (!owner || !supabase) return;
        dispatch(slice.actions.loading());
        try {
            const { data, error } = await supabase
                .from("client_planning_runs")
                .select(
                    "id,project_id,name,kind,created_at,verification_status",
                )
                .order("created_at", { ascending: false })
                .limit(20);
            if (getState().workspace.auth.userId !== owner) return;
            if (error || !data) throw new Error("read");
            dispatch(slice.actions.history(data as StoredClientRun[]));
        } catch {
            if (getState().workspace.auth.userId === owner)
                dispatch(slice.actions.historyFailed());
        }
    };
