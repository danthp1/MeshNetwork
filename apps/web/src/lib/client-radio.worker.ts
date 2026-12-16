/// <reference lib="webworker" />
import * as ort from "onnxruntime-web/wasm";
import {
    ASSET_NAMES,
    CELLS,
    ClientRadioError,
    deriveClient,
    RUNTIME_VERSION,
    setBaseBatch,
    summarizeClient,
    validateInputs,
    validatePilot,
} from "./client-radio-core";
import type {
    AssetName,
    PilotInputs,
    PilotManifest,
} from "./client-radio-core";

const scope = self as DedicatedWorkerGlobalScope;
const root = new URL(
    `${import.meta.env.BASE_URL}client-radio/v1/`,
    scope.location.origin,
);
const runtime = new URL(
    `${import.meta.env.BASE_URL}client-radio/runtime/${RUNTIME_VERSION}/`,
    scope.location.origin,
);
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;
ort.env.wasm.initTimeout = 30000;
ort.env.wasm.wasmPaths = runtime.href;
ort.env.logLevel = "error";
let session: ort.InferenceSession | undefined;
let manifest: PilotManifest | undefined;
let inputs: PilotInputs | undefined;
let coefficients: Float32Array | undefined;
let inferenceMs = 0;
let busy = false;

async function bytes(
    name: string,
    max: number,
    expected?: { bytes: number; sha256: string },
): Promise<ArrayBuffer> {
    let response: Response;
    try {
        response = await fetch(new URL(name, root), {
            credentials: "omit",
            redirect: "error",
            cache: "force-cache",
            signal: AbortSignal.timeout(30000),
        });
    } catch {
        throw new ClientRadioError("asset_missing");
    }
    if (!response.ok || !response.body)
        throw new ClientRadioError("asset_missing");
    const reader = response.body.getReader(),
        chunks: Uint8Array[] = [];
    let size = 0;
    try {
        while (true) {
            const part = await reader.read();
            if (part.done) break;
            size += part.value.length;
            if (size > max) throw new ClientRadioError("asset_invalid");
            chunks.push(part.value);
        }
    } catch (error) {
        await reader.cancel();
        throw error;
    }
    const data = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
        data.set(chunk, offset);
        offset += chunk.length;
    }
    if (expected) {
        const digest = Array.from(
            new Uint8Array(await crypto.subtle.digest("SHA-256", data)),
        )
            .map((n) => n.toString(16).padStart(2, "0"))
            .join("");
        if (size !== expected.bytes || digest !== expected.sha256)
            throw new ClientRadioError("asset_invalid");
    }
    return data.buffer;
}
async function initialize(id: string): Promise<void> {
    manifest = validatePilot(
        JSON.parse(
            new TextDecoder().decode(await bytes("manifest.json", 32768)),
        ),
    );
    const loaded = {} as Record<AssetName, ArrayBuffer>;
    for (let i = 0; i < ASSET_NAMES.length; i++) {
        const name = ASSET_NAMES[i],
            descriptor = manifest.files[name];
        loaded[name] = await bytes(name, descriptor.bytes, descriptor);
        scope.postMessage({
            type: "progress",
            id,
            phase: "loading",
            progress: (i + 1) / 12,
        });
    }
    const metadata = JSON.parse(new TextDecoder().decode(loaded["model.json"]));
    if (
        metadata.graph_sha256 !== manifest.model_sha256 ||
        metadata.release_status !== "experimental"
    )
        throw new ClientRadioError("asset_invalid");
    if (new Uint8Array(new Uint32Array([1]).buffer)[0] !== 1)
        throw new ClientRadioError("runtime_unavailable");
    inputs = {
        profiles: new Float32Array(loaded["profiles.f32"]),
        features: new Float32Array(loaded["features.f32"]),
        indices: new Int32Array(loaded["indices.i32"]),
        masks: new Uint8Array(loaded["masks.u8"]),
    };
    validateInputs(manifest, inputs);
    scope.postMessage({
        type: "progress",
        id,
        phase: "running",
        progress: 0.5,
    });
    session = await ort.InferenceSession.create(loaded["model.onnx"], {
        executionProviders: ["wasm"],
        graphOptimizationLevel: "all",
    });
    if (
        session.inputNames.join("/") !== "profiles/features" ||
        session.outputNames.length !== 3
    )
        throw new ClientRadioError("asset_invalid");
}
scope.onmessage = async (
    event: MessageEvent<{ type: "run"; id: string; budget: number }>,
) => {
    const { type, id, budget } = event.data;
    if (type !== "run" || typeof id !== "string" || busy) return;
    busy = true;
    const start = performance.now(),
        cacheHit = coefficients !== undefined;
    try {
        if (!Number.isFinite(budget) || budget < 100 || budget > 145)
            throw new ClientRadioError("unsupported_budget");
        if (!session || !manifest || !inputs) await initialize(id);
        if (!session || !manifest || !inputs)
            throw new ClientRadioError("runtime_unavailable");
        if (!coefficients) {
            const base = new Float32Array(CELLS * 3).fill(NaN);
            const inferenceStart = performance.now();
            for (
                let offset = 0;
                offset < manifest.profile_count;
                offset += 128
            ) {
                const count = Math.min(128, manifest.profile_count - offset);
                const outputs = await session.run({
                    profiles: new ort.Tensor(
                        "float32",
                        inputs.profiles.subarray(
                            offset * 768,
                            (offset + count) * 768,
                        ),
                        [count, 6, 128],
                    ),
                    features: new ort.Tensor(
                        "float32",
                        inputs.features.subarray(
                            offset * 16,
                            (offset + count) * 16,
                        ),
                        [count, 16],
                    ),
                });
                const values = session.outputNames.map((name) => outputs[name]);
                if (
                    values.some(
                        (value) =>
                            value.type !== "float32" ||
                            value.data.length !== count,
                    )
                )
                    throw new ClientRadioError("asset_invalid");
                setBaseBatch(
                    base,
                    inputs,
                    offset,
                    values[0].data as Float32Array,
                    values[1].data as Float32Array,
                    values[2].data as Float32Array,
                );
                values.forEach((value) => value.dispose());
                scope.postMessage({
                    type: "progress",
                    id,
                    phase: "running",
                    progress:
                        0.5 + (0.5 * (offset + count)) / manifest.profile_count,
                });
            }
            coefficients = base;
            inferenceMs = performance.now() - inferenceStart;
        }
        const derived = deriveClient(coefficients, inputs.masks, budget);
        const summary = summarizeClient(coefficients, inputs.masks, derived, {
            budget,
            cacheHit,
            inferenceMs: cacheHit ? 0 : inferenceMs,
            totalMs: performance.now() - start,
            inputBytes: Object.values(manifest.files).reduce(
                (n, file) => n + file.bytes,
                0,
            ),
        });
        const result = {
            manifest,
            summary,
            coefficients: coefficients.slice(),
            masks: inputs.masks.slice(),
            derived,
        };
        scope.postMessage({ type: "complete", id, result }, [
            result.coefficients.buffer,
            result.masks.buffer,
            result.derived.buffer,
        ]);
    } catch (error) {
        if (import.meta.env.DEV)
            console.error("Client radio diagnostic", error);
        scope.postMessage({
            type: "error",
            id,
            code:
                error instanceof ClientRadioError
                    ? error.code
                    : "runtime_unavailable",
        });
    } finally {
        busy = false;
    }
};
