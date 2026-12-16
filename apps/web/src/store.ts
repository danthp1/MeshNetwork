import {
    combineReducers,
    createAsyncThunk,
    createSlice,
} from "@reduxjs/toolkit";
import type {
    PayloadAction,
    ThunkAction,
    ThunkDispatch,
    UnknownAction,
} from "@reduxjs/toolkit";
import { create } from "zustand";
import { devtools, redux } from "zustand/middleware";
import { demoDetail, demoScenarios } from "@/lib/demo";
import {
    createExamples,
    fetchScenarioDetail,
    fetchScenarios,
} from "@/lib/supabase";
import type { Scenario, ScenarioDetail } from "@/lib/types";
import { preferencesReducer } from "@/preferences";
import { abortRadio, radioReducer, resetRadio } from "@/radio";
import { radioResources } from "@/lib/radio-client";
import { clientRadioReducer, resetClientRadio } from "@/client-radio";
import { clientRadio } from "@/lib/client-radio-client";
import { clientMesh, clientMeshReducer, resetClientMesh } from "@/client-mesh";
import {
    networkMesh,
    networkMeshReducer,
    resetNetworkMesh,
} from "@/network-mesh";
import {
    incrementalMesh,
    incrementalMeshReducer,
    resetIncrementalMesh,
} from "@/incremental-mesh";
import {
    clientPersistenceReducer,
    resetClientPersistence,
} from "@/client-persistence";
import {
    plannerPlansReducer,
    plannerPlanResources,
    resetPlannerPlans,
} from "@/planner-plans";
import { preparedNetworkSource } from "@/lib/prepared-mesh-source";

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
const combinedReducer = combineReducers({
    workspace: slice.reducer,
    preferences: preferencesReducer,
    radio: radioReducer,
    clientRadio: clientRadioReducer,
    clientPersistence: clientPersistenceReducer,
    clientMesh: clientMeshReducer,
    incrementalMesh: incrementalMeshReducer,
    networkMesh: networkMeshReducer,
    plannerPlans: plannerPlansReducer,
});
export type RootState = ReturnType<typeof combinedReducer>;
const rootReducer = (
    state: RootState | undefined,
    action: UnknownAction,
): RootState =>
    combinedReducer(
        state
            ? {
                  workspace: state.workspace,
                  preferences: state.preferences,
                  radio: state.radio,
                  clientRadio: state.clientRadio,
                  clientPersistence: state.clientPersistence,
                  clientMesh: state.clientMesh,
                  incrementalMesh: state.incrementalMesh,
                  networkMesh: state.networkMesh,
                  plannerPlans: state.plannerPlans,
              }
            : undefined,
        action,
    );
export const store = create(
    devtools(redux(rootReducer, rootReducer(undefined, { type: "@@INIT" })), {
        name: "MeshNetwork · Workspace",
        enabled: true,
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
    }),
);
type AppDispatch = ThunkDispatch<RootState, undefined, UnknownAction>;
// redux() handles plain reducer actions. This adapter also runs cancellable
// async commands; it does not create another Redux store or React provider.
const appDispatch: AppDispatch = ((
    action:
        | UnknownAction
        | ThunkAction<unknown, RootState, undefined, UnknownAction>,
) =>
    typeof action === "function"
        ? action(appDispatch, () => store.getState(), undefined)
        : store.getState().dispatch(action)) as AppDispatch;
export const useAppDispatch = () => appDispatch;
export const useAppSelector = <T>(selector: (state: RootState) => T): T =>
    store(selector);
export const workspaceReducer = slice.reducer;

// Purge private resources synchronously on auth/mode changes; reducers stay pure.
store.subscribe((next, previous) => {
    const a = next.workspace,
        b = previous.workspace;
    if (
        a.auth.userId !== b.auth.userId ||
        a.auth.status !== b.auth.status ||
        a.mode !== b.mode
    ) {
        abortRadio();
        clientRadio.cancel();
        clientMesh.cancel();
        incrementalMesh.cancel();
        networkMesh.cancel();
        preparedNetworkSource.clear();
        if (a.auth.userId !== b.auth.userId) {
            plannerPlanResources.clear();
            next.dispatch(resetPlannerPlans());
        }
        radioResources.purge();
        radioResources.changeOwner(
            a.auth.status === "authenticated" && a.mode === "live"
                ? a.auth.userId
                : null,
        );
        next.dispatch(resetRadio());
        next.dispatch(resetClientRadio());
        next.dispatch(resetClientPersistence());
        next.dispatch(resetClientMesh());
        next.dispatch(resetIncrementalMesh());
        next.dispatch(resetNetworkMesh());
    } else if (
        a.detailRequest !== b.detailRequest ||
        a.selectedSite !== b.selectedSite
    ) {
        abortRadio();
        next.dispatch(resetRadio());
    }
});
