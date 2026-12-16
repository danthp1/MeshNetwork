import { createSlice } from "@reduxjs/toolkit";
import type {
    PayloadAction,
    ThunkAction,
    UnknownAction,
} from "@reduxjs/toolkit";
import { MeshClient } from "./client-mesh";
import type { MeshResult } from "./client-mesh";
import {
    DEFAULT_NETWORK_GOALS,
    validateNetworkInput,
} from "./lib/network-mesh-core";
import type { NetworkInput, NetworkPlan } from "./lib/network-mesh-core";
import type { RootState } from "./store";
import type { ClientSnapshot } from "./client-persistence";
import { preparedNetworkSource } from "./lib/prepared-mesh-source";
export type NetworkResult = Omit<MeshResult, "plan"> & {
    network: NetworkPlan;
    nodeCoverage?: Record<string, number[]>;
    nodeCellLoss?: Record<string, number[]>;
    cellLoss?: Record<number, number>;
    preparedSource?: {
        label: string;
        crs: string;
        origin_m: [number, number];
        sha256: string;
    };
};
export const networkMesh = new MeshClient<NetworkResult, NetworkInput>();
const initial = {
    input: {
        area: { row0: 0, column0: 0, row1: 40, column1: 40 },
        maxNodes: 8,
        selectedIds: [],
        name: "Neue Mesh-Planung",
        goals: { ...DEFAULT_NETWORK_GOALS, areaCoverage: 0 },
    } as NetworkInput,
    status: "idle" as "idle" | "running" | "ready" | "error" | "cancelled",
    request: null as string | null,
    progress: 0,
    error: null as string | null,
};
const slice = createSlice({
    name: "networkMesh",
    initialState: initial,
    reducers: {
        changed(state, action: PayloadAction<NetworkInput>) {
            state.input = action.payload;
            state.status = "idle";
            state.request = null;
            state.error = null;
        },
        started(state, action: PayloadAction<string>) {
            state.status = "running";
            state.request = action.payload;
            state.progress = 0;
            state.error = null;
        },
        progress(
            state,
            action: PayloadAction<{ id: string; progress: number }>,
        ) {
            if (state.request === action.payload.id)
                state.progress = action.payload.progress;
        },
        ready(state, action: PayloadAction<string>) {
            if (state.request === action.payload) {
                state.status = "ready";
                state.progress = 1;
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
        },
        resetNetworkMesh() {
            return initial;
        },
    },
});
export const networkMeshReducer = slice.reducer;
export const { resetNetworkMesh } = slice.actions;
type Command<T> = ThunkAction<T, RootState, undefined, UnknownAction>;
export const changeNetworkInput =
    (input: NetworkInput): Command<void> =>
    (dispatch, getState) => {
        if (getState().clientPersistence.saving) return;
        if (
            networkMesh.pending ||
            JSON.stringify(input.area) !==
                JSON.stringify(getState().networkMesh.input.area) ||
            JSON.stringify(input.polygon) !==
                JSON.stringify(getState().networkMesh.input.polygon)
        )
            networkMesh.cancel();
        else networkMesh.result = undefined;
        dispatch(slice.actions.changed(input));
    };
export const runNetworkPlanner =
    (options?: { requirePrepared?: boolean }): Command<Promise<void>> =>
    async (dispatch, getState) => {
        if (
            getState().networkMesh.status === "running" ||
            getState().clientPersistence.saving
        )
            return;
        const id = crypto.randomUUID(),
            input = structuredClone(getState().networkMesh.input);
        dispatch(slice.actions.started(id));
        try {
            validateNetworkInput(input);
            const prepared = options?.requirePrepared
                ? preparedNetworkSource.get(
                      getState().workspace.auth.userId,
                      input.polygon,
                  )
                : undefined;
            if (options?.requirePrepared && !prepared)
                throw new Error("prepared_source_required");
            const result = await networkMesh.run(
                input,
                (progress) =>
                    dispatch(slice.actions.progress({ id, progress })),
                prepared,
            );
            if (
                getState().networkMesh.request !== id ||
                JSON.stringify(result.network.input) !== JSON.stringify(input)
            )
                return;
            dispatch(slice.actions.ready(id));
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
export const cancelNetworkPlanner = (): Command<void> => (dispatch) => {
    networkMesh.cancel();
    dispatch(slice.actions.cancelled());
};
export const clearNetworkProposal =
    (): Command<void> => (dispatch, getState) => {
        dispatch(
            changeNetworkInput(structuredClone(getState().networkMesh.input)),
        );
    };
export function networkSnapshot(
    result: NetworkResult,
): ClientSnapshot | undefined {
    const plan = result.network;
    if (!plan.selected_nodes.length) return undefined;
    return {
        kind: "client_mesh",
        name: plan.input.name?.trim() || "Automatischer Mesh-Pilot",
        resource: result,
        input: {
            kind: "client_mesh",
            placement_mode: "network_proposal_v1",
            model_sha256: result.packet.model_sha256,
            metadata_sha256: result.packet.metadata_sha256,
            gnn_model_sha256: result.packet.gnn_model.sha256,
            link_origin: result.packet.link_origin,
            coverage_origin: result.packet.coverage_origin,
            budget_db: result.packet.budget_db,
            area: result.area,
            planning_polygon: plan.input.polygon ?? result.area,
            building_proxy: plan.building_proxy,
            area_grid: plan.input.area,
            max_nodes: plan.input.maxNodes,
            goals: plan.input.goals,
            existing_ids: plan.existing_ids,
            selected_sequence: plan.selected_nodes.map((n) => n.id),
            source_hashes: result.packet.source_hashes,
            profile_sha256: result.packet.profile_sha256,
            manifest_sha256: result.manifestSha,
            ...(result.preparedSource
                ? { prepared_source: result.preparedSource }
                : {}),
        },
        result: {
            ...plan,
            source: "client_prediction",
            field_validated: false,
            timings: result.timings,
        },
    };
}
