import { describe, expect, it } from "vitest";
import {
    toggleMotion,
    authChanged,
    enterWorkspace,
    loadDetail,
    selectSite,
    workspaceReducer,
    store,
} from "./store";
import { demoDetail } from "./lib/demo";
describe("workspace state", () => {
    it("dispatches reducer actions through the Zustand redux middleware", () => {
        const initial = store.getState().workspace.motionEnabled;
        let updates = 0;
        const unsubscribe = store.subscribe(() => {
            updates += 1;
        });
        store.getState().dispatch(toggleMotion());
        expect(store.getState().workspace.motionEnabled).toBe(!initial);
        expect(updates).toBe(1);
        store.getState().dispatch(toggleMotion());
        unsubscribe();
    });
    it("preserves the motion pause preference when authentication changes", () => {
        let state = workspaceReducer(undefined, toggleMotion());
        state = workspaceReducer(
            state,
            authChanged({
                status: "authenticated",
                userId: "alice",
                displayName: "Alice",
            }),
        );
        expect(state.motionEnabled).toBe(false);
    });
    it("keeps demo data explicitly separate from authentication", () => {
        const state = workspaceReducer(undefined, enterWorkspace("demo"));
        expect(state.scenarios).toHaveLength(3);
        expect(state.auth.userId).toBeNull();
        expect(state.scenarios.every((item) => item.settings.example)).toBe(
            true,
        );
    });
    it("clears private data when the user changes", () => {
        let state = workspaceReducer(
            undefined,
            authChanged({
                status: "authenticated",
                userId: "alice",
                displayName: "Alice",
            }),
        );
        state = workspaceReducer(
            state,
            loadDetail.pending("request", { id: "demo-1", mode: "live" }),
        );
        state = workspaceReducer(
            state,
            loadDetail.fulfilled(demoDetail("demo-1"), "request", {
                id: "demo-1",
                mode: "live",
            }),
        );
        state = workspaceReducer(state, selectSite("private-site"));
        state = workspaceReducer(
            state,
            authChanged({ status: "anonymous", userId: null, displayName: "" }),
        );
        expect(state.detail).toBeNull();
        expect(state.selectedSite).toBeNull();
        expect(state.scenarios).toEqual([]);
        expect(JSON.stringify(state)).not.toMatch(
            /access_token|refresh_token|password/,
        );
    });
    it("ignores a stale detail response after another selection", () => {
        let state = workspaceReducer(undefined, enterWorkspace("demo"));
        state = workspaceReducer(
            state,
            loadDetail.pending("old", { id: "demo-1", mode: "demo" }),
        );
        state = workspaceReducer(
            state,
            loadDetail.pending("new", { id: "demo-2", mode: "demo" }),
        );
        state = workspaceReducer(
            state,
            loadDetail.fulfilled(demoDetail("demo-1"), "old", {
                id: "demo-1",
                mode: "demo",
            }),
        );
        expect(state.detail).toBeNull();
    });
});
