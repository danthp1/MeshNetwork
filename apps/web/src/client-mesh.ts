import { createSlice } from "@reduxjs/toolkit";
import type {
    PayloadAction,
    ThunkAction,
    UnknownAction,
} from "@reduxjs/toolkit";
import type { RootState } from "./store";
import type { MeshInput, MeshPacket, MeshPlan } from "./lib/client-mesh-core";
import type { ClientSnapshot } from "./client-persistence";
import type { PreparedMeshSource } from "./lib/prepared-mesh-source";

export type MeshResult = {
    packet: MeshPacket;
    plan: MeshPlan;
    area: { type: "Polygon"; coordinates: number[][][] };
    manifestSha: string;
    timings: {
        inferenceMs: number;
        planningMs: number;
        totalMs: number;
        newInference: number;
        cached: number;
    };
};
export class MeshClient<Result = MeshResult, Input = MeshInput> {
    worker?: Worker;
    result?: Result;
    pending?: {
        id: string;
        reject: (error: Error) => void;
        timer: ReturnType<typeof setTimeout>;
    };
    run(
        input: Input,
        progress: (n: number) => void,
        prepared?: PreparedMeshSource,
    ): Promise<Result> {
        if (this.pending) this.cancel();
        this.result = undefined;
        if (!this.worker)
            this.worker = new Worker(
                new URL("./lib/client-mesh.worker.ts", import.meta.url),
                { type: "module" },
            );
        const worker = this.worker,
            id = crypto.randomUUID();
        return new Promise((resolve, reject) => {
            const timer = setTimeout(
                () => this.cancel(new Error("mesh_timeout")),
                180000,
            );
            this.pending = { id, reject, timer };
            worker.onerror = () =>
                this.cancel(new Error("mesh_runtime_failed"));
            worker.onmessage = (event) => {
                const data = event.data;
                if (
                    this.worker !== worker ||
                    this.pending?.id !== id ||
                    data?.id !== id
                )
                    return;
                if (data.type === "progress") {
                    progress(data.progress);
                    return;
                }
                clearTimeout(timer);
                this.pending = undefined;
                if (data.type === "complete") {
                    this.result = data.result;
                    resolve(data.result);
                } else reject(new Error(data.message ?? "mesh_runtime_failed"));
            };
            worker.postMessage({
                id,
                input,
                ...(prepared ? { prepared } : {}),
            });
        });
    }
    cancel(reason = new Error("cancelled")) {
        const pending = this.pending;
        this.pending = undefined;
        this.worker?.terminate();
        this.worker = undefined;
        this.result = undefined;
        if (pending) {
            clearTimeout(pending.timer);
            pending.reject(reason);
        }
    }
}
export const clientMesh = new MeshClient();
type MeshState = {
    status: "idle" | "running" | "ready" | "error" | "cancelled";
    request: string | null;
    progress: number;
    error: string | null;
    summary: {
        nodes: number;
        links: number;
        areaRatio: number;
        inferenceMs: number;
        planningMs: number;
        totalMs: number;
        cached: number;
        newInference: number;
    } | null;
};
const initial: MeshState = {
    status: "idle",
    request: null,
    progress: 0,
    error: null,
    summary: null,
};
const slice = createSlice({
    name: "clientMesh",
    initialState: initial,
    reducers: {
        started(state, action: PayloadAction<string>) {
            Object.assign(state, initial, {
                status: "running",
                request: action.payload,
            });
        },
        progress(state, action: PayloadAction<{ id: string; n: number }>) {
            if (state.request === action.payload.id)
                state.progress = action.payload.n;
        },
        ready(
            state,
            action: PayloadAction<{
                id: string;
                summary: NonNullable<MeshState["summary"]>;
            }>,
        ) {
            if (state.request === action.payload.id) {
                state.status = "ready";
                state.summary = action.payload.summary;
                state.progress = 1;
            }
        },
        error(state, action: PayloadAction<{ id: string; message: string }>) {
            if (state.request === action.payload.id) {
                state.status = "error";
                state.error = action.payload.message;
            }
        },
        cancelled(state) {
            Object.assign(state, initial, { status: "cancelled" });
        },
        resetClientMesh() {
            return initial;
        },
    },
});
export const clientMeshReducer = slice.reducer;
export const { resetClientMesh } = slice.actions;
type Command<T> = ThunkAction<T, RootState, undefined, UnknownAction>;
export const runClientMesh =
    (input: MeshInput): Command<Promise<void>> =>
    async (dispatch) => {
        const id = crypto.randomUUID();
        dispatch(slice.actions.started(id));
        try {
            const result = await clientMesh.run(input, (n) =>
                dispatch(slice.actions.progress({ id, n })),
            );
            dispatch(
                slice.actions.ready({
                    id,
                    summary: {
                        nodes: result.plan.selected_nodes.length,
                        links: result.plan.selected_links.length,
                        areaRatio: result.plan.area_coverage_ratio,
                        ...result.timings,
                    },
                }),
            );
        } catch (error) {
            if (error instanceof Error && error.message === "cancelled") return;
            dispatch(
                slice.actions.error({
                    id,
                    message:
                        error instanceof Error
                            ? error.message
                            : "mesh_runtime_failed",
                }),
            );
        }
    };
export const cancelClientMesh = (): Command<void> => (dispatch) => {
    clientMesh.cancel();
    dispatch(slice.actions.cancelled());
};
export function meshSnapshot(result: MeshResult): ClientSnapshot {
    return {
        kind: "client_mesh",
        name: "Hybrid Mesh-Pilot",
        resource: result,
        input: {
            kind: "client_mesh",
            model_sha256: result.packet.model_sha256,
            gnn_model_sha256: result.packet.gnn_model.sha256,
            link_origin: result.packet.link_origin,
            coverage_origin: result.packet.coverage_origin,
            budget_db: result.packet.budget_db,
            area: result.area,
            area_grid: result.plan.input.area,
            max_nodes: result.plan.input.maxNodes,
            source_hashes: result.packet.source_hashes,
            manifest_sha256: result.manifestSha,
        },
        result: {
            source: "client_prediction",
            field_validated: false,
            ...result.plan,
            timings: result.timings,
        },
    };
}
