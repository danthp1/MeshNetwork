import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { demoDetail } from "./lib/demo";
import { radioResources, type RadioClient } from "./lib/radio-client";
import {
    authChanged,
    enterWorkspace,
    loadDetail,
    selectSite,
    setDetailTab,
    store,
    useAppDispatch,
} from "./store";
import {
    computeRadio,
    cancelRadio,
    refreshRadioRequest,
    loadRadio,
    radioLoaded,
    radioLoading,
    radioReducer,
    resetRadio,
    setRadioMode,
} from "./radio";
import { GRID_VERSION } from "./lib/radio-contract";
const selection = {
    scenarioId: "demo-1",
    sourceSiteId: "site-1",
    projectId: "project-1",
};
beforeEach(() => {
    vi.stubGlobal("crypto", webcrypto);
    const dispatch = store.getState().dispatch;
    dispatch(
        authChanged({
            userId: "owner",
            status: "authenticated",
            displayName: "",
        }),
    );
    dispatch(enterWorkspace("live"));
    const detail = demoDetail("demo-1");
    selection.scenarioId = detail.scenario.id;
    selection.sourceSiteId = detail.sites[0].id;
    selection.projectId = detail.scenario.project_id;
    dispatch(
        loadDetail.pending("fixture", { id: detail.scenario.id, mode: "live" }),
    );
    dispatch(
        loadDetail.fulfilled(detail, "fixture", {
            id: detail.scenario.id,
            mode: "live",
        }),
    );
    radioResources.changeOwner("owner");
});
afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});
it("root reducer preserves radio when unrelated actions arrive and clears it on logout", () => {
    store.getState().dispatch(setRadioMode("contours"));
    store.getState().dispatch(setDetailTab("sites"));
    expect(store.getState().radio.mode).toBe("contours");
    store
        .getState()
        .dispatch(
            radioLoading({ ...selection, epoch: 4, requestHash: "request" }),
        );
    store
        .getState()
        .dispatch(
            authChanged({ userId: null, status: "anonymous", displayName: "" }),
        );
    expect(store.getState().radio.entryId).toBeNull();
    expect(store.getState().radio.scenarioId).toBeNull();
});
it("ignores out-of-order responses by scenario/site/request epoch", () => {
    const old = { ...selection, epoch: 1, requestHash: "old" },
        fresh = { ...selection, epoch: 2, requestHash: "new" };
    let state = radioReducer(undefined, radioLoading(old));
    state = radioReducer(state, radioLoading(fresh));
    state = radioReducer(
        state,
        radioLoaded({
            binding: old,
            status: "ready",
            entryId: "private",
            contextHash: null,
            metadata: null,
        }),
    );
    expect(state.status).toBe("loading");
    expect(state.entryId).toBeNull();
    state = radioReducer(state, resetRadio());
    expect(state.epoch).toBe(3);
});
it("captures every plain dispatch, including meta/arg, without credentials or non-serializable resources", async () => {
    const fakeJWT = "TEST-JWT-NEVER-DISPATCH",
        fakePassword = "TEST-PASSWORD-NEVER-DISPATCH",
        fakeSignedUrl =
            "https://private.invalid/asset?token=TEST-SIGNED-CAPABILITY";
    const client = {
        view: vi.fn(async () => {
            throw new Error(`${fakeJWT} ${fakePassword} ${fakeSignedUrl}`);
        }),
        dependency: {
            token: fakeJWT,
            password: fakePassword,
            signedUrl: fakeSignedUrl,
            values: Array(1600).fill(1),
            buffer: new ArrayBuffer(4800),
        },
    } as unknown as RadioClient;
    // State.dispatch delegates to this redux middleware API, including nested/reset actions.
    // Capture the original argument BEFORE DevTools sanitization, not state snapshots or JSON-only copies.
    const originalDispatch = store.getState().dispatch;
    const dispatch = vi.spyOn(store.getState(), "dispatch");
    try {
        const args = { id: selection.scenarioId, mode: "live" as const };
        store.getState().dispatch(loadDetail.pending("security-fixture", args));
        store
            .getState()
            .dispatch(
                loadDetail.fulfilled(
                    demoDetail(selection.scenarioId),
                    "security-fixture",
                    args,
                ),
            );
        const request = useAppDispatch()(loadRadio(selection, client));
        await request.done;
        expect(store.getState().radio.error).toBe("artifact_invalid");
        const actions = dispatch.mock.calls.map(([action]) => action);
        expect(
            actions.some((action) => action.type === "radio/radioLoading"),
        ).toBe(true);
        expect(
            actions.some((action) => action.type === "radio/radioFailed"),
        ).toBe(true);
        expect(
            actions.some(
                (action) =>
                    action.meta &&
                    (action.meta as { arg?: typeof args }).arg?.id === args.id,
            ),
        ).toBe(true);
        function assertSafe(value: unknown, depth = 0): void {
            expect(depth).toBeLessThanOrEqual(12);
            expect(value).not.toBe(client);
            expect(
                ["function", "symbol", "bigint"].includes(typeof value),
            ).toBe(false);
            if (typeof value === "string") {
                for (const secret of [fakeJWT, fakePassword, fakeSignedUrl])
                    expect(value).not.toContain(secret);
            } else if (typeof value === "number")
                expect(Number.isFinite(value)).toBe(true);
            else if (Array.isArray(value)) {
                expect(value.length).toBeLessThanOrEqual(32);
                value.forEach((item) => assertSafe(item, depth + 1));
            } else if (value !== null && typeof value === "object") {
                expect([Object.prototype, null]).toContain(
                    Object.getPrototypeOf(value),
                );
                Object.values(value).forEach((item) =>
                    assertSafe(item, depth + 1),
                );
            }
        }
        actions.forEach((action) => assertSafe(action));
        // Negative controls ensure meta/arg and JSON-invisible resources would actually fail this assertion.
        for (const invalid of [
            fakeJWT,
            fakePassword,
            fakeSignedUrl,
            client,
            new ArrayBuffer(4800),
            new Uint8Array(4800),
            Array(1600).fill(1),
            () => client,
        ]) {
            expect(() =>
                assertSafe({ type: "test/unsafe", meta: { arg: { invalid } } }),
            ).toThrow();
        }
    } finally {
        dispatch.mockRestore();
        // Zustand merges the dispatch function into subsequent state objects; restore that live slot too.
        store.setState({ dispatch: originalDispatch });
    }
});
it("selection changes cancel obsolete reads; tabs and modes never compute", async () => {
    let resolve!: (view: { status: "missing"; warnings: string[] }) => void;
    const client = {
        view: vi.fn(
            () =>
                new Promise((r) => {
                    resolve = r;
                }),
        ),
        compute: vi.fn(),
    } as unknown as RadioClient;
    const request = useAppDispatch()(loadRadio(selection, client));
    store.getState().dispatch(selectSite("obsolete"));
    resolve({ status: "missing", warnings: [] });
    await request.done;
    expect(store.getState().radio.status).toBe("idle");
    store.getState().dispatch(setDetailTab("radio"));
    store.getState().dispatch(setRadioMode("smooth"));
    expect(client.compute).not.toHaveBeenCalled();
});
it("guards doubleclick commands before making a second POST", async () => {
    const client = {
        view: vi.fn(async () => ({ status: "missing", warnings: [] })),
        compute: vi.fn(async () => ({
            request_id: "request",
            status: "cancelled",
            progress: 0,
        })),
    } as unknown as RadioClient;
    await useAppDispatch()(loadRadio(selection, client)).done;
    const body = {
        scenario_id: selection.scenarioId,
        source_site_id: selection.sourceSiteId,
        region_id: "11111111-1111-4111-8111-111111111111",
        grid_version: GRID_VERSION,
        rx_height_agl_m: 1.5 as const,
    };
    await Promise.all([
        useAppDispatch()(computeRadio(body, client)),
        useAppDispatch()(computeRadio(body, client)),
    ]);
    expect(client.compute).toHaveBeenCalledTimes(1);
});

it("pauses hidden-tab GETs, resumes bounded polling and stops at terminal failure", async () => {
    vi.useFakeTimers();
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    const client = {
        view: vi.fn(async () => ({ status: "missing", warnings: [] })),
        compute: vi.fn(async () => ({
            request_id: "request",
            status: "queued",
            progress: 0.1,
        })),
        status: vi.fn(async () => ({
            request_id: "request",
            status: "failed",
            progress: 0.5,
            error_code: "unsupported_input",
        })),
    } as unknown as RadioClient;
    await useAppDispatch()(loadRadio(selection, client)).done;
    const body = {
        scenario_id: selection.scenarioId,
        source_site_id: selection.sourceSiteId,
        region_id: "11111111-1111-4111-8111-111111111111",
        grid_version: GRID_VERSION,
        rx_height_agl_m: 1.5 as const,
    };
    const running = useAppDispatch()(computeRadio(body, client));
    await vi.advanceTimersByTimeAsync(6000);
    expect(client.status).not.toHaveBeenCalled();
    hidden.mockReturnValue(false);
    await vi.advanceTimersByTimeAsync(1000);
    await running;
    expect(client.status).toHaveBeenCalledTimes(1);
    expect(store.getState().radio.error).toBe("unsupported_input");
    expect(store.getState().radio.computePending).toBe(false);
    await vi.advanceTimersByTimeAsync(20000);
    expect(client.status).toHaveBeenCalledTimes(1);
});

it("times out hidden polling instead of running forever and explicit status GET never computes", async () => {
    vi.useFakeTimers();
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    const client = {
        view: vi.fn(async () => ({ status: "missing", warnings: [] })),
        compute: vi.fn(async () => ({
            request_id: "request",
            status: "queued",
            progress: 0,
        })),
        status: vi.fn(async () => ({
            request_id: "request",
            status: "running",
            progress: 0.5,
        })),
    } as unknown as RadioClient;
    await useAppDispatch()(loadRadio(selection, client)).done;
    const body = {
        scenario_id: selection.scenarioId,
        source_site_id: selection.sourceSiteId,
        region_id: "11111111-1111-4111-8111-111111111111",
        grid_version: GRID_VERSION,
        rx_height_agl_m: 1.5 as const,
    };
    const running = useAppDispatch()(computeRadio(body, client));
    await vi.advanceTimersByTimeAsync(90000);
    await running;
    expect(store.getState().radio.error).toBe("timeout");
    expect(client.status).not.toHaveBeenCalled();
    await useAppDispatch()(refreshRadioRequest(client));
    expect(client.status).toHaveBeenCalledTimes(1);
    expect(client.compute).toHaveBeenCalledTimes(1);
    expect(store.getState().radio.computePending).toBe(false);
});

it("cancels only the subscription even when another subscriber keeps the physical job running", async () => {
    vi.useFakeTimers();
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    const client = {
        view: vi.fn(async () => ({ status: "missing", warnings: [] })),
        compute: vi.fn(async () => ({
            request_id: "request",
            status: "queued",
            progress: 0,
        })),
        cancel: vi.fn(async () => ({
            request_id: "request",
            status: "running",
            progress: 0.2,
        })),
    } as unknown as RadioClient;
    await useAppDispatch()(loadRadio(selection, client)).done;
    const body = {
        scenario_id: selection.scenarioId,
        source_site_id: selection.sourceSiteId,
        region_id: "11111111-1111-4111-8111-111111111111",
        grid_version: GRID_VERSION,
        rx_height_agl_m: 1.5 as const,
    };
    const running = useAppDispatch()(computeRadio(body, client));
    await vi.advanceTimersByTimeAsync(1);
    await useAppDispatch()(cancelRadio(client));
    await running;
    expect(client.cancel).toHaveBeenCalledTimes(1);
    expect(store.getState().radio.job?.status).toBe("cancelled");
    expect(store.getState().radio.computePending).toBe(false);
});
