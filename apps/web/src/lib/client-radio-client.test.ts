import { afterEach, expect, it, vi } from "vitest";
import { clientRadio } from "./client-radio-client";

class FakeWorker {
    static current: FakeWorker;
    onerror?: () => void;
    onmessage?: (event: { data: unknown }) => void;
    sent?: { id: string; type: string; budget: number };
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
}
afterEach(() => {
    clientRadio.cancel();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});
it("terminates cancelled work and ignores an old completion", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const first = clientRadio.run(130, vi.fn());
    const rejected = expect(first).rejects.toThrow("cancelled");
    const worker = FakeWorker.current,
        callback = worker.onmessage;
    clientRadio.cancel();
    await rejected;
    expect(worker.terminated).toBe(true);
    callback?.({
        data: {
            type: "complete",
            id: worker.sent?.id,
            result: { stale: true },
        },
    });
    expect(clientRadio.result).toBeUndefined();
});
it("reports timeout rather than leaving a cancelled request loading", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("Worker", FakeWorker);
    const promise = clientRadio.run(130, vi.fn());
    const rejected = expect(promise).rejects.toThrow("timeout");
    await vi.advanceTimersByTimeAsync(120000);
    await rejected;
    expect(FakeWorker.current.terminated).toBe(true);
});
it("reports runtime failure and releases the failed worker", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const promise = clientRadio.run(130, vi.fn());
    const rejected = expect(promise).rejects.toThrow("runtime_unavailable");
    FakeWorker.current.onerror?.();
    await rejected;
    expect(FakeWorker.current.terminated).toBe(true);
});
