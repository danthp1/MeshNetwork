import { createSlice } from "@reduxjs/toolkit";
import type {
    PayloadAction,
    ThunkAction,
    UnknownAction,
} from "@reduxjs/toolkit";
import type { RootState } from "./store";
import { clientRadio } from "./lib/client-radio-client";
import { ClientRadioError } from "./lib/client-radio-core";
import type { ClientSummary } from "./lib/client-radio-core";

type ClientState = {
    status: "idle" | "loading" | "running" | "ready" | "error" | "cancelled";
    request: string | null;
    progress: number;
    summary: ClientSummary | null;
    error: string | null;
};
const initialState: ClientState = {
    status: "idle",
    request: null,
    progress: 0,
    summary: null,
    error: null,
};
const slice = createSlice({
    name: "clientRadio",
    initialState,
    reducers: {
        started(state, action: PayloadAction<string>) {
            Object.assign(state, initialState, {
                status: "loading",
                request: action.payload,
            });
        },
        progressed(
            state,
            action: PayloadAction<{
                id: string;
                phase: "loading" | "running";
                value: number;
            }>,
        ) {
            if (state.request === action.payload.id) {
                state.status = action.payload.phase;
                state.progress = action.payload.value;
            }
        },
        completed(
            state,
            action: PayloadAction<{ id: string; summary: ClientSummary }>,
        ) {
            if (state.request === action.payload.id) {
                state.status = "ready";
                state.summary = action.payload.summary;
                state.progress = 1;
            }
        },
        failed(state, action: PayloadAction<{ id: string; code: string }>) {
            if (state.request === action.payload.id) {
                state.status = "error";
                state.error = action.payload.code;
            }
        },
        cancelled(state) {
            Object.assign(state, initialState, { status: "cancelled" });
        },
        resetClientRadio() {
            return initialState;
        },
    },
});
export const clientRadioReducer = slice.reducer;
export const { resetClientRadio } = slice.actions;
type Command<T> = ThunkAction<T, RootState, undefined, UnknownAction>;
export const runClientRadio =
    (budget: number): Command<Promise<void>> =>
    async (dispatch) => {
        const id = crypto.randomUUID();
        dispatch(slice.actions.started(id));
        try {
            const result = await clientRadio.run(budget, (phase, value) =>
                dispatch(slice.actions.progressed({ id, phase, value })),
            );
            dispatch(slice.actions.completed({ id, summary: result.summary }));
        } catch (error) {
            if (error instanceof Error && error.message === "cancelled") return;
            dispatch(
                slice.actions.failed({
                    id,
                    code:
                        error instanceof ClientRadioError
                            ? error.code
                            : "runtime_unavailable",
                }),
            );
        }
    };
export const cancelClientRadio = (): Command<void> => (dispatch) => {
    clientRadio.cancel();
    dispatch(slice.actions.cancelled());
};
