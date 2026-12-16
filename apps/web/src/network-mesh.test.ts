import { afterEach, expect, it, vi } from "vitest";
import type { ThunkDispatch, UnknownAction } from "@reduxjs/toolkit";
import type { RootState } from "./store";
import { authChanged, store } from "./store";
import {
    networkMesh,
    networkMeshReducer,
    changeNetworkInput,
    runNetworkPlanner,
} from "./network-mesh";
import type { NetworkInput } from "./lib/network-mesh-core";
class FakeWorker {
    static current: FakeWorker;
    sent?: { id: string; input: NetworkInput };
    terminated = false;
    onmessage?: (event: { data: unknown }) => void;
    constructor() {
        FakeWorker.current = this;
    }
    postMessage(message: FakeWorker["sent"]) {
        this.sent = message;
    }
    terminate() {
        this.terminated = true;
    }
    complete() {
        this.onmessage?.({
            data: {
                type: "complete",
                id: this.sent!.id,
                result: { network: { input: this.sent!.input } },
            },
        });
    }
}
function harness() {
    let state = {
        networkMesh: networkMeshReducer(undefined, { type: "init" }),
        clientPersistence: { saving: false },
    } as RootState;
    const dispatch: ThunkDispatch<RootState, undefined, UnknownAction> = ((
        action: unknown,
    ) => {
        if (typeof action === "function")
            return action(dispatch, () => state, undefined);
        state = {
            ...state,
            networkMesh: networkMeshReducer(
                state.networkMesh,
                action as UnknownAction,
            ),
        };
        return action;
    }) as ThunkDispatch<RootState, undefined, UnknownAction>;
    return { dispatch, get: () => state };
}
afterEach(() => {
    networkMesh.cancel();
    vi.unstubAllGlobals();
});
it("reuses the worker across parameter changes and retains fixed existing nodes", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const h = harness(),
        existing = ["00000000-0000-4000-8000-000000000001"];
    h.dispatch(
        changeNetworkInput({
            ...h.get().networkMesh.input,
            selectedIds: existing,
        }),
    );
    const first = h.dispatch(runNetworkPlanner()),
        worker = FakeWorker.current;
    worker.complete();
    await first;
    h.dispatch(
        changeNetworkInput({ ...h.get().networkMesh.input, maxNodes: 16 }),
    );
    expect(worker.terminated).toBe(false);
    expect(networkMesh.result).toBeUndefined();
    const second = h.dispatch(runNetworkPlanner());
    expect(FakeWorker.current).toBe(worker);
    worker.complete();
    await second;
    expect(h.get().networkMesh.input.selectedIds).toEqual(existing);
});
it("cancels and purges an area-changed request without publishing a late network", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const h = harness(),
        pending = h.dispatch(runNetworkPlanner());
    const worker = FakeWorker.current,
        callback = worker.onmessage,
        id = worker.sent!.id;
    h.dispatch(
        changeNetworkInput({
            ...h.get().networkMesh.input,
            area: { row0: 20, column0: 0, row1: 40, column1: 40 },
        }),
    );
    await pending;
    callback?.({ data: { type: "complete", id, result: { stale: true } } });
    expect(worker.terminated).toBe(true);
    expect(networkMesh.result).toBeUndefined();
    expect(h.get().networkMesh.status).toBe("idle");
});
it("purges the network worker synchronously on authenticated-owner changes", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const h = harness(),
        pending = networkMesh.run(h.get().networkMesh.input, vi.fn());
    const rejected = expect(pending).rejects.toThrow("cancelled"),
        worker = FakeWorker.current;
    store.getState().dispatch(
        authChanged({
            status: "authenticated",
            userId: "new-owner",
            displayName: "",
        }),
    );
    await rejected;
    expect(worker.terminated).toBe(true);
    expect(networkMesh.result).toBeUndefined();
    expect(store.getState().networkMesh.input.selectedIds).toEqual([]);
    store
        .getState()
        .dispatch(
            authChanged({ status: "anonymous", userId: null, displayName: "" }),
        );
});
