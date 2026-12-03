import {
    configureStore,
    createAsyncThunk,
    createSlice,
} from "@reduxjs/toolkit";
import type { PayloadAction } from "@reduxjs/toolkit";
import { useDispatch, useSelector } from "react-redux";
import { demoDetail, demoScenarios } from "@/lib/demo";
import {
    createExamples,
    fetchScenarioDetail,
    fetchScenarios,
} from "@/lib/supabase";
import type { Scenario, ScenarioDetail } from "@/lib/types";

type WorkspaceState = {
    motionEnabled: boolean;
    auth: {
        status: "loading" | "authenticated" | "anonymous";
        userId: string | null;
        displayName: string;
    };
    mode: "live" | "demo";
    scenarios: Scenario[];
    status: "idle" | "loading" | "ready" | "error";
    error: string | null;
    search: string;
    sort: "newest" | "name";
    detail: ScenarioDetail | null;
    detailStatus: "idle" | "loading" | "ready" | "error";
    detailError: string | null;
    detailRequest: string | null;
    selectedSite: string | null;
    detailTab: string;
    creating: boolean;
};

const initialState: WorkspaceState = {
    motionEnabled: true,
    auth: { status: "loading", userId: null, displayName: "" },
    mode: "live",
    scenarios: [],
    status: "idle",
    error: null,
    search: "",
    sort: "newest",
    detail: null,
    detailStatus: "idle",
    detailError: null,
    detailRequest: null,
    selectedSite: null,
    detailTab: "overview",
    creating: false,
};

export const loadWorkspace = createAsyncThunk(
    "workspace/load",
    async (userId: string) => {
        return { userId, scenarios: await fetchScenarios() };
    },
);
export const initializeExamples = createAsyncThunk(
    "workspace/examples",
    async () => {
        await createExamples();
    },
);
export const loadDetail = createAsyncThunk(
    "workspace/detail",
    async (args: { id: string; mode: "live" | "demo" }) => {
        return args.mode === "demo"
            ? demoDetail(args.id)
            : fetchScenarioDetail(args.id);
    },
);

const slice = createSlice({
    name: "workspace",
    initialState,
    reducers: {
        toggleMotion(state) {
            state.motionEnabled = !state.motionEnabled;
        },
        authChanged(state, action: PayloadAction<WorkspaceState["auth"]>) {
            if (state.auth.userId !== action.payload.userId) {
                const mode = state.mode;
                const motionEnabled = state.motionEnabled;
                Object.assign(state, initialState, { mode, motionEnabled });
            }
            state.auth = action.payload;
        },
        enterWorkspace(state, action: PayloadAction<"live" | "demo">) {
            if (state.mode !== action.payload) {
                state.detail = null;
                state.detailStatus = "idle";
                state.detailRequest = null;
                state.search = "";
                state.selectedSite = null;
            }
            state.mode = action.payload;
            state.scenarios = action.payload === "demo" ? demoScenarios : [];
            state.status = action.payload === "demo" ? "ready" : "idle";
            state.error = null;
        },
        setSearch(state, action: PayloadAction<string>) {
            state.search = action.payload;
        },
        setSort(state, action: PayloadAction<WorkspaceState["sort"]>) {
            state.sort = action.payload;
        },
        selectSite(state, action: PayloadAction<string | null>) {
            state.selectedSite = action.payload;
        },
        setDetailTab(state, action: PayloadAction<string>) {
            state.detailTab = action.payload;
        },
    },
    extraReducers(builder) {
        builder
            .addCase(loadWorkspace.pending, (state) => {
                state.status = "loading";
                state.error = null;
            })
            .addCase(loadWorkspace.fulfilled, (state, action) => {
                if (
                    state.auth.userId !== action.meta.arg ||
                    state.mode !== "live"
                )
                    return;
                state.scenarios = action.payload.scenarios;
                state.status = "ready";
            })
            .addCase(loadWorkspace.rejected, (state, action) => {
                if (
                    state.auth.userId !== action.meta.arg ||
                    state.mode !== "live"
                )
                    return;
                state.status = "error";
                state.error =
                    action.error.message ??
                    "Szenarien konnten nicht geladen werden.";
            })
            .addCase(initializeExamples.pending, (state) => {
                state.creating = true;
                state.error = null;
            })
            .addCase(initializeExamples.fulfilled, (state) => {
                state.creating = false;
            })
            .addCase(initializeExamples.rejected, (state, action) => {
                state.creating = false;
                state.error = action.error.message ?? "Bitte erneut versuchen.";
            })
            .addCase(loadDetail.pending, (state, action) => {
                state.detail = null;
                state.detailStatus = "loading";
                state.detailError = null;
                state.detailRequest = action.meta.requestId;
                state.selectedSite = null;
                state.detailTab = "overview";
            })
            .addCase(loadDetail.fulfilled, (state, action) => {
                if (
                    state.detailRequest !== action.meta.requestId ||
                    state.mode !== action.meta.arg.mode
                )
                    return;
                state.detail = action.payload;
                state.detailStatus = "ready";
            })
            .addCase(loadDetail.rejected, (state, action) => {
                if (state.detailRequest !== action.meta.requestId) return;
                state.detailStatus = "error";
                state.detailError =
                    action.error.message ?? "Bitte erneut versuchen.";
            });
    },
});

export const {
    toggleMotion,
    authChanged,
    enterWorkspace,
    setSearch,
    setSort,
    selectSite,
    setDetailTab,
} = slice.actions;
export const store = configureStore({
    reducer: { workspace: slice.reducer },
    devTools: {
        name: "MeshNetwork · Workspace",
        stateSanitizer: <S>(state: S): S => {
            const value = state as { workspace: WorkspaceState };
            return {
                ...value,
                workspace: {
                    ...value.workspace,
                    auth: { status: value.workspace.auth.status },
                },
            } as unknown as S;
        },
        actionSanitizer: <A extends { type: string }>(action: A): A =>
            action.type === authChanged.type
                ? ({ ...action, payload: "[auth summary redacted]" } as A)
                : action,
    },
});
export type RootState = ReturnType<typeof store.getState>;
export const useAppDispatch = useDispatch.withTypes<typeof store.dispatch>();
export const useAppSelector = useSelector.withTypes<RootState>();
export const workspaceReducer = slice.reducer;
