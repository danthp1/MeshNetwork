import { createSlice } from "@reduxjs/toolkit";
import type {
    PayloadAction,
    ThunkAction,
    UnknownAction,
} from "@reduxjs/toolkit";
import { MeshClient } from "./client-mesh";
import type { MeshResult } from "./client-mesh";
import type {
    IncrementalInput,
    IncrementalStep,
} from "./lib/incremental-mesh-core";
import type { RootState } from "./store";
import type { ClientSnapshot } from "./client-persistence";

export type IncrementalResult = Omit<MeshResult, "plan"> & {
    step: IncrementalStep;
};
export const incrementalMesh = new MeshClient<
    IncrementalResult,
    IncrementalInput
>();
const initial = {
    input: {
        area: { row0: 0, column0: 0, row1: 40, column1: 40 },
        maxNodes: 8,
        selectedIds: [],
    } as IncrementalInput,
    status: "idle" as "idle" | "running" | "ready" | "error" | "cancelled",
    request: null as string | null,
    progress: 0,
    error: null as string | null,
    proposalId: null as string | null,
};
const slice = createSlice({
    name: "incrementalMesh",
    initialState: initial,
    reducers: {
        inputChanged(
            state,
            action: PayloadAction<Omit<IncrementalInput, "selectedIds">>,
        ) {
            const areaChanged =
                JSON.stringify(state.input.area) !==
                JSON.stringify(action.payload.area);
            state.input = {
                ...action.payload,
                selectedIds: areaChanged ? [] : state.input.selectedIds,
            };
            state.status = "idle";
            state.request = null;
            state.proposalId = null;
            state.error = null;
        },
        sequenceChanged(state, action: PayloadAction<string[]>) {
            state.input.selectedIds = action.payload;
            state.status = "idle";
            state.proposalId = null;
            state.request = null;
        },
        started(state, action: PayloadAction<string>) {
            state.status = "running";
            state.request = action.payload;
            state.error = null;
            state.proposalId = null;
            state.progress = 0;
        },
        progress(
            state,
            action: PayloadAction<{ id: string; progress: number }>,
        ) {
            if (state.request === action.payload.id)
                state.progress = action.payload.progress;
        },
        ready(
            state,
            action: PayloadAction<{ id: string; proposalId: string | null }>,
        ) {
            if (state.request === action.payload.id) {
                state.status = "ready";
                state.progress = 1;
                state.proposalId = action.payload.proposalId;
            }
        },
        failed(state, action: PayloadAction<{ id: string; message: string }>) {
            if (state.request === action.payload.id) {
                state.status = "error";
                state.error = action.payload.message;
            }
        },
        cancelled(state) {
            state.status = "cancelled";
            state.request = null;
            state.proposalId = null;
        },
        resetIncrementalMesh() {
            return initial;
        },
    },
});
export const incrementalMeshReducer = slice.reducer;
export const { resetIncrementalMesh } = slice.actions;
type Command<T> = ThunkAction<T, RootState, undefined, UnknownAction>;
export const changeMeshInput =
    (input: Omit<IncrementalInput, "selectedIds">): Command<void> =>
    (dispatch, getState) => {
        const current = getState().incrementalMesh.input;
        if (input.maxNodes < current.selectedIds.length) return;
        if (
            JSON.stringify(current.area) !== JSON.stringify(input.area) ||
            incrementalMesh.pending
        )
            incrementalMesh.cancel();
        else incrementalMesh.result = undefined;
        dispatch(slice.actions.inputChanged(input));
    };
export const recommendNextNode =
    (): Command<Promise<void>> => async (dispatch, getState) => {
        if (getState().incrementalMesh.status === "running") return;
        const input = structuredClone(getState().incrementalMesh.input),
            id = crypto.randomUUID();
        dispatch(slice.actions.started(id));
        try {
            const result = await incrementalMesh.run(input, (progress) =>
                dispatch(slice.actions.progress({ id, progress })),
            );
            if (getState().incrementalMesh.request !== id) return;
            dispatch(
                slice.actions.ready({
                    id,
                    proposalId: result.step.proposal?.id ?? null,
                }),
            );
        } catch (error) {
            if (error instanceof Error && error.message === "cancelled") return;
            dispatch(
                slice.actions.failed({
                    id,
                    message:
                        error instanceof Error
                            ? error.message
                            : "mesh_runtime_failed",
                }),
            );
        }
    };
export const acceptNextNode =
    (): Command<Promise<void>> => async (dispatch, getState) => {
        const state = getState().incrementalMesh,
            result = incrementalMesh.result;
        if (
            state.status !== "ready" ||
            !state.proposalId ||
            result?.step.proposal?.id !== state.proposalId ||
            JSON.stringify(state.input) !== JSON.stringify(result.step.input) ||
            state.input.selectedIds.length >= state.input.maxNodes ||
            getState().clientPersistence.saving
        )
            return;
        const ids = [...state.input.selectedIds, state.proposalId];
        incrementalMesh.result = undefined;
        dispatch(slice.actions.sequenceChanged(ids));
        await dispatch(recommendNextNode());
    };
export const undoMeshNode =
    (): Command<Promise<void>> => async (dispatch, getState) => {
        const state = getState().incrementalMesh;
        if (
            !state.input.selectedIds.length ||
            state.status === "running" ||
            getState().clientPersistence.saving
        )
            return;
        incrementalMesh.result = undefined;
        dispatch(
            slice.actions.sequenceChanged(state.input.selectedIds.slice(0, -1)),
        );
        await dispatch(recommendNextNode());
    };
export const clearMeshNodes = (): Command<void> => (dispatch, getState) => {
    if (getState().clientPersistence.saving) return;
    if (incrementalMesh.pending) incrementalMesh.cancel();
    else incrementalMesh.result = undefined;
    dispatch(slice.actions.sequenceChanged([]));
};
export const cancelRecommendation = (): Command<void> => (dispatch) => {
    incrementalMesh.cancel();
    dispatch(slice.actions.cancelled());
};
export function incrementalSnapshot(
    result: IncrementalResult,
): ClientSnapshot | undefined {
    if (!result.step.selected_nodes.length) return undefined;
    return {
        kind: "client_mesh",
        name: "Schrittweiser Mesh-Pilot",
        resource: result,
        input: {
            kind: "client_mesh",
            placement_mode: "incremental_building_nodes",
            model_sha256: result.packet.model_sha256,
            metadata_sha256: result.packet.metadata_sha256,
            gnn_model_sha256: result.packet.gnn_model.sha256,
            link_origin: result.packet.link_origin,
            coverage_origin: result.packet.coverage_origin,
            budget_db: result.packet.budget_db,
            area: result.area,
            area_grid: result.step.input.area,
            max_nodes: result.step.input.maxNodes,
            selected_sequence: result.step.input.selectedIds,
            source_hashes: result.packet.source_hashes,
            profile_sha256: result.packet.profile_sha256,
            manifest_sha256: result.manifestSha,
        },
        result: {
            ...result.step,
            source: "client_prediction",
            field_validated: false,
            timings: result.timings,
        },
    };
}
