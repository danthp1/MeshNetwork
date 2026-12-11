import {
    createSlice,
    type PayloadAction,
    type ThunkAction,
    type UnknownAction,
} from "@reduxjs/toolkit";
import type { RootState } from "./store";
import {
    radioClient,
    radioResources,
    type RadioClient,
    type RadioScope,
} from "./lib/radio-client";
import { RadioError } from "./lib/radio-artifacts";
import type {
    CoverageRequest,
    CoverageResponse,
    RadioView,
} from "./lib/radio-contract";
import { pilotEastingNorthing, type RadioMode } from "./lib/radio-display";

export type RadioState = {
    scenarioId: string | null;
    sourceSiteId: string | null;
    projectId: string | null;
    epoch: number;
    requestHash: string | null;
    contextHash: string | null;
    status: "idle" | "loading" | RadioView["status"] | "error";
    entryId: string | null;
    error: RadioError["code"] | null;
    mode: RadioMode;
    rawGrid: boolean;
    job: {
        requestId: string;
        status: CoverageResponse["status"];
        progress: number;
    } | null;
    computePending: boolean;
    metadata: {
        budget: number | null;
        validated: boolean;
        cells: number;
        bytes: number;
        loadMs: number;
        graph: string;
        dataset: string;
    } | null;
};
const initial: RadioState = {
    scenarioId: null,
    sourceSiteId: null,
    projectId: null,
    epoch: 0,
    requestHash: null,
    contextHash: null,
    status: "idle",
    entryId: null,
    error: null,
    mode: "raw",
    rawGrid: false,
    job: null,
    computePending: false,
    metadata: null,
};
type Binding = {
    scenarioId: string;
    sourceSiteId: string;
    projectId: string;
    epoch: number;
    requestHash: string;
};
function same(state: RadioState, binding: Binding) {
    return (
        state.epoch === binding.epoch &&
        state.requestHash === binding.requestHash &&
        state.scenarioId === binding.scenarioId &&
        state.sourceSiteId === binding.sourceSiteId &&
        state.projectId === binding.projectId
    );
}
const slice = createSlice({
    name: "radio",
    initialState: initial,
    reducers: {
        resetRadio(state) {
            return {
                ...initial,
                epoch: state.epoch + 1,
                mode: state.mode,
                rawGrid: state.rawGrid,
            };
        },
        setRadioMode(state, action: PayloadAction<RadioMode>) {
            state.mode = action.payload;
        },
        setRadioRawGrid(state, action: PayloadAction<boolean>) {
            state.rawGrid = action.payload;
        },
        radioLoading(state, action: PayloadAction<Binding>) {
            Object.assign(
                state,
                initial,
                { mode: state.mode, rawGrid: state.rawGrid },
                action.payload,
                { status: "loading" },
            );
        },
        radioLoaded(
            state,
            action: PayloadAction<{
                binding: Binding;
                status: RadioView["status"];
                entryId: string | null;
                contextHash: string | null;
                metadata: RadioState["metadata"];
            }>,
        ) {
            if (!same(state, action.payload.binding)) return;
            Object.assign(state, {
                status: action.payload.status,
                entryId: action.payload.entryId,
                contextHash: action.payload.contextHash,
                metadata: action.payload.metadata,
                error: null,
            });
        },
        radioFailed(
            state,
            action: PayloadAction<{
                binding: Binding;
                code: RadioError["code"];
            }>,
        ) {
            if (same(state, action.payload.binding)) {
                state.status = "error";
                state.error = action.payload.code;
                state.computePending = false;
            }
        },
        radioComputing(state, action: PayloadAction<Binding>) {
            if (same(state, action.payload)) {
                state.computePending = true;
                state.error = null;
                state.job = null;
            }
        },
        radioProgress(
            state,
            action: PayloadAction<{
                binding: Binding;
                job: NonNullable<RadioState["job"]>;
            }>,
        ) {
            if (same(state, action.payload.binding)) {
                state.job = action.payload.job;
                state.computePending = ["queued", "running"].includes(
                    action.payload.job.status,
                );
            }
        },
        radioPollingPaused(state, action: PayloadAction<Binding>) {
            if (same(state, action.payload)) {
                state.computePending = false;
                state.error = null;
                if (
                    state.job &&
                    ["queued", "running"].includes(state.job.status)
                )
                    state.status = "building";
            }
        },
    },
});
export const {
    resetRadio,
    setRadioMode,
    setRadioRawGrid,
    radioLoading,
    radioLoaded,
    radioFailed,
    radioComputing,
    radioProgress,
    radioPollingPaused,
} = slice.actions;
export const radioReducer = slice.reducer;
type Command<T> = ThunkAction<T, RootState, undefined, UnknownAction>;
type Selection = {
    scenarioId: string;
    sourceSiteId: string;
    projectId: string;
};
function selected(state: RootState, selection: Selection): boolean {
    const workspace = state.workspace;
    return (
        workspace.mode === "live" &&
        workspace.auth.status === "authenticated" &&
        workspace.detail?.scenario.id === selection.scenarioId &&
        workspace.detail.scenario.project_id === selection.projectId &&
        (workspace.selectedSite ?? workspace.detail.sites[0]?.id) ===
            selection.sourceSiteId
    );
}
function safeError(error: unknown): RadioError["code"] {
    return error instanceof RadioError ? error.code : "artifact_invalid";
}
let active: AbortController | null = null;
export function abortRadio(): void {
    active?.abort();
    active = null;
}
export function loadRadio(
    selection: Selection,
    client: RadioClient = radioClient,
): Command<{ abort: () => void; done: Promise<void> }> {
    return (dispatch, getState) => {
        abortRadio();
        const controller = radioResources.controller();
        active = controller;
        const userId = getState().workspace.auth.userId;
        const binding = {
            ...selection,
            epoch: getState().radio.epoch + 1,
            requestHash: crypto.randomUUID(),
        };
        if (!userId || !selected(getState(), selection))
            return { abort: () => controller.abort(), done: Promise.resolve() };
        const scope: RadioScope = {
            userId,
            projectId: selection.projectId,
            scenarioId: selection.scenarioId,
            sourceSiteId: selection.sourceSiteId,
            epoch: radioResources.epoch,
        };
        dispatch(radioLoading(binding));
        const current = () =>
            !controller.signal.aborted &&
            radioResources.epoch === scope.epoch &&
            getState().workspace.auth.userId === scope.userId &&
            selected(getState(), selection) &&
            same(getState().radio, binding);
        const timeout = setTimeout(() => {
            if (current()) dispatch(radioFailed({ binding, code: "timeout" }));
            controller.abort();
        }, 90000);
        const done = (async () => {
            try {
                const view = await client.view(scope, controller.signal);
                if (!current()) return;
                let metadata: RadioState["metadata"] = null;
                if (view.status === "ready" && view.entry_id) {
                    const resource =
                        radioResources.get(scope, view.entry_id) ??
                        (await client.resource(scope, view, controller.signal));
                    if (!current()) {
                        radioResources.revoke(resource);
                        return;
                    }
                    // The authoritative current pointer is the physical binding, not producer site UUID.
                    const site = getState().workspace.detail?.sites.find(
                        (s) => s.id === selection.sourceSiteId,
                    );
                    if (
                        !site ||
                        site.mounting_height_m !==
                            resource.manifest.transmitter?.height_agl_m
                    ) {
                        radioResources.revoke(resource);
                        throw new RadioError("artifact_invalid");
                    }
                    const [x, y] = pilotEastingNorthing(
                            ...site.location.coordinates,
                        ),
                        tx = resource.manifest.transmitter!;
                    // 2 cm is a transformation numerical tolerance, NOT TX snapping/cache quantization.
                    if (
                        Math.abs(x - tx.easting_m) > 0.02 ||
                        Math.abs(y - tx.northing_m) > 0.02 ||
                        (site.ground_elevation_m !== null &&
                            Math.abs(
                                site.ground_elevation_m - tx.ground_elevation_m,
                            ) > 1e-6)
                    ) {
                        radioResources.revoke(resource);
                        throw new RadioError("artifact_invalid");
                    }
                    radioResources.put(scope, resource);
                    metadata = {
                        budget: resource.manifest.derivation?.budget_db ?? null,
                        validated:
                            resource.manifest.derivation
                                ?.operating_point_budget_validated ?? false,
                        cells: resource.raw.features.length,
                        bytes: resource.bytes,
                        loadMs: resource.loadMs,
                        graph: resource.manifest.model_graph_sha256!,
                        dataset: resource.manifest.source_hashes.dataset,
                    };
                }
                if (current())
                    dispatch(
                        radioLoaded({
                            binding,
                            status: view.status,
                            entryId:
                                view.status === "ready"
                                    ? (view.entry_id ?? null)
                                    : null,
                            contextHash: view.input_sha256 ?? null,
                            metadata,
                        }),
                    );
            } catch (error) {
                if (current())
                    dispatch(radioFailed({ binding, code: safeError(error) }));
            } finally {
                clearTimeout(timeout);
                radioResources.release(controller);
                if (active === controller) active = null;
            }
        })();
        return { abort: () => controller.abort(), done };
    };
}
function wait(milliseconds: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
        const abort = () => {
            clearTimeout(timer);
            reject(new DOMException("Aborted", "AbortError"));
        };
        const timer = setTimeout(() => {
            signal.removeEventListener("abort", abort);
            resolve();
        }, milliseconds);
        signal.addEventListener("abort", abort, { once: true });
        if (signal.aborted) abort();
    });
}
export function computeRadio(
    body: CoverageRequest,
    client: RadioClient = radioClient,
): Command<Promise<void>> {
    return async (dispatch, getState) => {
        const state = getState(),
            radio = state.radio;
        if (
            radio.computePending ||
            (radio.job && ["queued", "running"].includes(radio.job.status)) ||
            !["missing", "stale", "failed", "error"].includes(radio.status) ||
            !radio.projectId ||
            !radio.requestHash ||
            !state.workspace.auth.userId
        )
            return;
        const binding: Binding = {
            scenarioId: body.scenario_id,
            sourceSiteId: body.source_site_id,
            projectId: radio.projectId,
            epoch: radio.epoch,
            requestHash: radio.requestHash,
        };
        if (!same(radio, binding) || !selected(state, binding)) return;
        const scope = {
            userId: state.workspace.auth.userId,
            scenarioId: binding.scenarioId,
            sourceSiteId: binding.sourceSiteId,
            projectId: binding.projectId,
            epoch: radioResources.epoch,
        };
        const controller = radioResources.controller();
        active = controller;
        const current = () =>
            !controller.signal.aborted &&
            scope.epoch === radioResources.epoch &&
            selected(getState(), binding) &&
            same(getState().radio, binding);
        dispatch(radioComputing(binding));
        const deadline = Date.now() + 90000;
        const timeout = setTimeout(() => {
            if (current()) dispatch(radioFailed({ binding, code: "timeout" }));
            controller.abort();
        }, 90000);
        try {
            let response = await client.compute(scope, body, controller.signal),
                polls = 0;
            while (current()) {
                dispatch(
                    radioProgress({
                        binding,
                        job: {
                            requestId: response.request_id,
                            status: response.status,
                            progress: response.progress ?? 0,
                        },
                    }),
                );
                if (response.status === "complete") {
                    dispatch(loadRadio(binding, client));
                    return;
                }
                if (response.status === "failed")
                    throw new RadioError(
                        response.error_code === "unsupported_input"
                            ? "unsupported_input"
                            : "request_failed",
                    );
                if (response.status === "cancelled") return;
                if (Date.now() >= deadline || polls >= 30)
                    throw new RadioError("timeout");
                await wait(
                    Math.min(5000, 1000 * (1 + polls)),
                    controller.signal,
                );
                if (typeof document !== "undefined" && document.hidden)
                    continue; // pause requests, not the overall deadline
                polls++;
                response = await client.status(
                    scope,
                    response.request_id,
                    controller.signal,
                );
            }
        } catch (error) {
            if (current())
                dispatch(radioFailed({ binding, code: safeError(error) }));
        } finally {
            clearTimeout(timeout);
            radioResources.release(controller);
            if (active === controller) active = null;
        }
    };
}
export function cancelRadio(
    client: RadioClient = radioClient,
): Command<Promise<void>> {
    return async (dispatch, getState) => {
        const state = getState(),
            r = state.radio;
        if (
            !r.job ||
            !r.projectId ||
            !r.scenarioId ||
            !r.sourceSiteId ||
            !r.requestHash ||
            !state.workspace.auth.userId
        )
            return;
        abortRadio();
        const binding = {
            scenarioId: r.scenarioId,
            sourceSiteId: r.sourceSiteId,
            projectId: r.projectId,
            epoch: r.epoch,
            requestHash: r.requestHash,
        };
        const controller = radioResources.controller();
        const timer = setTimeout(() => {
            if (
                !controller.signal.aborted &&
                selected(getState(), binding) &&
                same(getState().radio, binding)
            )
                dispatch(radioFailed({ binding, code: "timeout" }));
            controller.abort();
        }, 15000);
        try {
            const response = await client.cancel(
                {
                    userId: state.workspace.auth.userId,
                    scenarioId: r.scenarioId,
                    sourceSiteId: r.sourceSiteId,
                    projectId: r.projectId,
                    epoch: radioResources.epoch,
                },
                r.job.requestId,
                controller.signal,
            );
            if (
                selected(getState(), binding) &&
                same(getState().radio, binding)
            ) {
                dispatch(
                    radioProgress({
                        binding,
                        job: {
                            requestId: response.request_id,
                            // DELETE cancels this subscription, not necessarily another subscriber's physical job.
                            status:
                                response.status === "complete"
                                    ? "complete"
                                    : "cancelled",
                            progress: response.progress ?? 0,
                        },
                    }),
                );
                if (response.status === "complete")
                    dispatch(loadRadio(binding, client));
            }
        } catch (error) {
            if (!controller.signal.aborted && same(getState().radio, binding))
                dispatch(radioFailed({ binding, code: safeError(error) }));
        } finally {
            clearTimeout(timer);
            radioResources.release(controller);
        }
    };
}

/** One explicit status read after timeout/terminal display; never starts another compute. */
export function refreshRadioRequest(
    client: RadioClient = radioClient,
): Command<Promise<void>> {
    return async (dispatch, getState) => {
        const state = getState(),
            r = state.radio;
        if (
            !r.job ||
            r.computePending ||
            !r.projectId ||
            !r.scenarioId ||
            !r.sourceSiteId ||
            !r.requestHash ||
            !state.workspace.auth.userId
        )
            return;
        const binding = {
            scenarioId: r.scenarioId,
            sourceSiteId: r.sourceSiteId,
            projectId: r.projectId,
            epoch: r.epoch,
            requestHash: r.requestHash,
        };
        const scope = {
            userId: state.workspace.auth.userId,
            scenarioId: r.scenarioId,
            sourceSiteId: r.sourceSiteId,
            projectId: r.projectId,
            epoch: radioResources.epoch,
        };
        const controller = radioResources.controller();
        const current = () =>
            !controller.signal.aborted &&
            scope.epoch === radioResources.epoch &&
            selected(getState(), binding) &&
            same(getState().radio, binding);
        const timer = setTimeout(() => {
            if (current()) dispatch(radioFailed({ binding, code: "timeout" }));
            controller.abort();
        }, 15000);
        try {
            const response = await client.status(
                scope,
                r.job.requestId,
                controller.signal,
            );
            if (!current()) return;
            if (response.status === "complete")
                dispatch(loadRadio(binding, client));
            else {
                dispatch(
                    radioProgress({
                        binding,
                        job: {
                            requestId: response.request_id,
                            status: response.status,
                            progress: response.progress ?? 0,
                        },
                    }),
                );
                // A single GET does not pretend to resume a polling loop.
                dispatch(radioPollingPaused(binding));
            }
        } catch (error) {
            if (current())
                dispatch(radioFailed({ binding, code: safeError(error) }));
        } finally {
            clearTimeout(timer);
            radioResources.release(controller);
        }
    };
}
