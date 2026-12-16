import { afterEach, expect, it, vi } from "vitest";
import type { ThunkDispatch, UnknownAction } from "@reduxjs/toolkit";
import type { RootState } from "./store";
import {
    incrementalMesh,
    incrementalMeshReducer,
    recommendNextNode,
    acceptNextNode,
    undoMeshNode,
    clearMeshNodes,
    changeMeshInput,
} from "./incremental-mesh";
import type { IncrementalInput } from "./lib/incremental-mesh-core";

class FakeWorker {
    static current: FakeWorker;
    sent?: { id: string; input: IncrementalInput };
    onmessage?: (event: { data: unknown }) => void;
    onerror?: () => void;
    terminated = false;
    constructor() {
        FakeWorker.current = this;
    }
    postMessage(message: FakeWorker["sent"]) {
        this.sent = message;
    }
    terminate() {
        this.terminated = true;
    }
    complete(proposalId: string | null) {
        this.onmessage?.({
            data: {
                id: this.sent!.id,
                type: "complete",
                result: {
                    step: {
                        input: this.sent!.input,
                        proposal: proposalId ? { id: proposalId } : null,
                    },
                },
            },
        });
    }
}
function harness() {
    let state = {
        incrementalMesh: incrementalMeshReducer(undefined, { type: "init" }),
        clientPersistence: { saving: false },
    } as RootState;
    const dispatch: ThunkDispatch<RootState, undefined, UnknownAction> = ((
        action: unknown,
    ) => {
        if (typeof action === "function")
            return action(dispatch, () => state, undefined);
        state = {
            ...state,
            incrementalMesh: incrementalMeshReducer(
                state.incrementalMesh,
                action as UnknownAction,
            ),
        };
        return action;
    }) as ThunkDispatch<RootState, undefined, UnknownAction>;
    return { dispatch, get: () => state };
}
afterEach(() => {
    incrementalMesh.cancel();
    vi.unstubAllGlobals();
});
it("starts empty, accepts only the current proposal and retains the worker across acceptance/undo/reset", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const h = harness();
    expect(h.get().incrementalMesh.input.selectedIds).toEqual([]);
    const first = h.dispatch(recommendNextNode()),
        worker = FakeWorker.current;
    worker.complete("one");
    await first;
    const accepted = h.dispatch(acceptNextNode());
    expect(h.get().incrementalMesh.input.selectedIds).toEqual(["one"]);
    await h.dispatch(acceptNextNode());
    expect(h.get().incrementalMesh.input.selectedIds).toEqual(["one"]);
    expect(FakeWorker.current).toBe(worker);
    worker.complete("two");
    await accepted;
    const undone = h.dispatch(undoMeshNode());
    expect(h.get().incrementalMesh.input.selectedIds).toEqual([]);
    worker.complete("one");
    await undone;
    h.dispatch(clearMeshNodes());
    expect(h.get().incrementalMesh.proposalId).toBeNull();
    expect(incrementalMesh.result).toBeUndefined();
    expect(worker.terminated).toBe(false);
});
it("purges worker/cache and accepted nodes on area change and ignores a late completion", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const h = harness();
    const first = h.dispatch(recommendNextNode()),
        worker = FakeWorker.current;
    worker.complete("one");
    await first;
    const pending = h.dispatch(acceptNextNode()),
        callback = worker.onmessage,
        id = worker.sent!.id;
    h.dispatch(
        changeMeshInput({
            area: { row0: 20, column0: 0, row1: 40, column1: 40 },
            maxNodes: 8,
        }),
    );
    await pending;
    callback?.({ data: { id, type: "complete", result: { stale: true } } });
    expect(worker.terminated).toBe(true);
    expect(incrementalMesh.result).toBeUndefined();
    expect(h.get().incrementalMesh.input.selectedIds).toEqual([]);
    expect(h.get().incrementalMesh.status).toBe("idle");
});
