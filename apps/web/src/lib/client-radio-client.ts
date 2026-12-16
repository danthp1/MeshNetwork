import { ClientRadioError } from "./client-radio-core";
import type { ClientResult } from "./client-radio-core";

/** Large arrays and the model session stay out of Zustand/actions/DevTools. */
class ClientRadioClient {
    private worker?: Worker;
    private pending?: {
        id: string;
        reject: (reason: Error) => void;
        timer: ReturnType<typeof setTimeout>;
    };
    result?: ClientResult;
    async run(
        budget: number,
        progress: (phase: "loading" | "running", value: number) => void,
    ): Promise<ClientResult> {
        if (this.pending) this.cancel();
        if (!this.worker)
            this.worker = new Worker(
                new URL("./client-radio.worker.ts", import.meta.url),
                { type: "module" },
            );
        const worker = this.worker,
            id = crypto.randomUUID();
        this.result = undefined;
        return new Promise((resolve, reject) => {
            const timer = setTimeout(
                () => this.cancel(new ClientRadioError("timeout")),
                120000,
            );
            this.pending = { id, reject, timer };
            worker.onerror = () =>
                this.cancel(new ClientRadioError("runtime_unavailable"));
            worker.onmessage = (event) => {
                if (!event.data || typeof event.data !== "object") return;
                if (
                    this.worker !== worker ||
                    this.pending?.id !== id ||
                    event.data.id !== id
                )
                    return;
                const value = event.data;
                if (value.type === "progress") {
                    progress(value.phase, value.progress);
                    return;
                }
                if (value.type !== "error" && value.type !== "complete") {
                    this.cancel(new ClientRadioError("runtime_unavailable"));
                    return;
                }
                clearTimeout(timer);
                this.pending = undefined;
                if (value.type === "error") {
                    this.result = undefined;
                    reject(new ClientRadioError(value.code));
                    return;
                }
                if (value.type === "complete") {
                    this.result = value.result;
                    resolve(value.result);
                }
            };
            worker.postMessage({ type: "run", id, budget });
        });
    }
    cancel(reason: Error = new Error("cancelled")): void {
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
export const clientRadio = new ClientRadioClient();
