import { afterEach, expect, it, vi } from "vitest";
import type { RootState } from "./store";
const mocks = vi.hoisted(() => ({ user: vi.fn(), rpc: vi.fn() }));
vi.mock("./lib/supabase", () => ({
    supabase: { auth: { getUser: mocks.user }, rpc: mocks.rpc },
}));
import { saveClientSnapshot } from "./client-persistence";
const snapshot = () => ({
    kind: "client_mesh" as const,
    name: "Test",
    input: { kind: "client_mesh" },
    result: { source: "client_prediction" },
    resource: {},
});
afterEach(() => vi.clearAllMocks());
it("does not send snapshots after an account change", async () => {
    const dispatch = vi.fn();
    mocks.user.mockResolvedValue({
        data: { user: { id: "new-owner" } },
        error: null,
    });
    const state = {
        workspace: { auth: { userId: "old-owner" } },
        clientPersistence: { saving: false },
    } as unknown as RootState;
    await saveClientSnapshot(snapshot())(dispatch, () => state, undefined);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(dispatch.mock.calls.at(-1)?.[0].type).toBe(
        "clientPersistence/failed",
    );
});
it("binds RPC to expected account and only acknowledges unverified metadata", async () => {
    const dispatch = vi.fn();
    mocks.user.mockResolvedValue({
        data: { user: { id: "owner" } },
        error: null,
    });
    mocks.rpc.mockImplementation((_name: string, params: { p_id: string }) =>
        Promise.resolve({
            data: {
                id: params.p_id,
                project_id: "project",
                created_at: "2026-12-14",
                verification_status: "client_unverified",
            },
            error: null,
        }),
    );
    const state = {
        workspace: { auth: { userId: "owner" } },
        clientPersistence: { saving: false },
    } as unknown as RootState;
    await saveClientSnapshot(snapshot())(dispatch, () => state, undefined);
    expect(mocks.rpc.mock.calls[0][0]).toBe("save_client_planning_run");
    expect(mocks.rpc.mock.calls[0][1].p_expected_owner).toBe("owner");
    expect(dispatch.mock.calls.at(-1)?.[0].type).toBe(
        "clientPersistence/saved",
    );
    expect(
        dispatch.mock.calls.some(([action]) => action.payload?.coefficients),
    ).toBe(false);
});
