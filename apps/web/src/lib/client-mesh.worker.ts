/// <reference lib="webworker" />
import * as ort from "onnxruntime-web/wasm";
import {
    deriveClient,
    eligible,
    RUNTIME_VERSION,
    setBaseBatch,
    validateInputs,
} from "./client-radio-core";
import type { PilotManifest } from "./client-radio-core";
import {
    areaCandidates,
    planMesh,
    targets,
    validateGnn,
    validateMeshInput,
    validateMeshPacket,
} from "./client-mesh-core";
import type {
    CandidateOutputs,
    GnnModel,
    MeshInput,
    MeshPacket,
} from "./client-mesh-core";
import { MODEL_GRAPH_SHA256 } from "./radio-contract";
import {
    recommendNode,
    validateIncrementalInput,
    validateIncrementalModel,
} from "./incremental-mesh-core";
import {
    FROZEN_GNN_SHA256,
    PREPARED_SOURCE_SCHEMA,
} from "./prepared-mesh-source";
import type { PreparedMeshSource } from "./prepared-mesh-source";
import { proposeNetwork, validateNetworkInput } from "./network-mesh-core";
import type { NetworkInput } from "./network-mesh-core";
import { validateBuildingProxy } from "./building-proxy";
import type { BuildingProxy } from "./building-proxy";
import { pointInPolygon, qualifyPlanningArea } from "./planning-area";
import type {
    IncrementalInput,
    IncrementalModel,
} from "./incremental-mesh-core";

const scope = self as DedicatedWorkerGlobalScope;
let root = new URL(
    `${import.meta.env.BASE_URL}client-mesh/v1/`,
    scope.location.origin,
);
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;
ort.env.wasm.initTimeout = 30000;
ort.env.logLevel = "error";
ort.env.wasm.wasmPaths = new URL(
    `${import.meta.env.BASE_URL}client-radio/runtime/${RUNTIME_VERSION}/`,
    scope.location.origin,
).href;
let packet: MeshPacket | undefined,
    model: GnnModel | IncrementalModel | undefined,
    vertices: Float64Array | undefined,
    session: ort.InferenceSession | undefined,
    manifestSha = "",
    busy = false,
    incremental: boolean | undefined;
let preparedSha = "";
const cache = new Map<string, CandidateOutputs>();
async function digest(data: ArrayBuffer) {
    return Array.from(
        new Uint8Array(await crypto.subtle.digest("SHA-256", data)),
    )
        .map((n) => n.toString(16).padStart(2, "0"))
        .join("");
}
async function read(
    url: URL,
    limit: number,
    expected?: { bytes: number; sha256: string },
) {
    const response = await fetch(url, {
        credentials: "omit",
        redirect: "error",
        cache: "force-cache",
        signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error("mesh_asset_missing");
    if (!response.body) {
        const empty = new ArrayBuffer(0);
        if (
            limit === 0 &&
            expected?.bytes === 0 &&
            (await digest(empty)) === expected.sha256
        )
            return empty;
        throw new Error("mesh_asset_missing");
    }
    const stream = response.body.getReader(),
        chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
        const next = await stream.read();
        if (next.done) break;
        size += next.value.length;
        if (size > limit) {
            await stream.cancel();
            throw new Error("mesh_asset_invalid");
        }
        chunks.push(next.value);
    }
    const data = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
        data.set(chunk, offset);
        offset += chunk.length;
    }
    if (
        expected &&
        (data.byteLength !== expected.bytes ||
            (await digest(data.buffer)) !== expected.sha256)
    )
        throw new Error("mesh_asset_invalid");
    return data.buffer;
}
async function initialize() {
    const data = await read(
        new URL("manifest.json", root),
        incremental ? 524288 : 262144,
    );
    manifestSha = await digest(data);
    packet = JSON.parse(new TextDecoder().decode(data));
    validateMeshPacket(packet!);
    model = JSON.parse(
        new TextDecoder().decode(
            await read(
                new URL(
                    incremental ? "incremental-gnn.json" : "gnn.json",
                    root,
                ),
                131072,
                packet!.gnn_model,
            ),
        ),
    );
    if (incremental)
        validateIncrementalModel(model as IncrementalModel, packet!);
    else validateGnn(model as GnnModel, packet!);
    vertices = new Float64Array(
        await read(new URL("vertices.f64", root), 26896, packet!.vertices),
    );
    if (!vertices.every(Number.isFinite)) throw new Error("mesh_asset_invalid");
}
scope.onmessage = async (
    event: MessageEvent<{
        id: string;
        input: MeshInput | IncrementalInput | NetworkInput;
        prepared?: PreparedMeshSource;
    }>,
) => {
    const { id, input, prepared } = event.data;
    if (typeof id !== "string" || busy) return;
    busy = true;
    const started = performance.now();
    try {
        const network = "goals" in input;
        if (network) validateNetworkInput(input as NetworkInput);
        const nextMode = "selectedIds" in input;
        if (incremental !== undefined && incremental !== nextMode)
            throw new Error("mesh_input_invalid");
        incremental = nextMode;
        root = new URL(
            `${import.meta.env.BASE_URL}client-mesh/${incremental ? "iterative-v1" : "v1"}/`,
            scope.location.origin,
        );
        // Network inputs were validated above; there existing nodes do not use Max. Nodes.
        if (incremental && !network)
            validateIncrementalInput(input as IncrementalInput);
        validateMeshInput(input);
        if (prepared) {
            if (
                !network ||
                prepared.schema !== PREPARED_SOURCE_SCHEMA ||
                !/^[a-f0-9]{64}$/.test(prepared.sha256) ||
                prepared.packet.gnn_model.sha256 !== FROZEN_GNN_SHA256 ||
                !(prepared.vertices instanceof Float64Array) ||
                prepared.vertices.length !== 3362 ||
                !prepared.vertices.every(Number.isFinite)
            )
                throw new Error("mesh_asset_invalid");
            if (preparedSha !== prepared.sha256) {
                validateMeshPacket(prepared.packet);
                cache.clear();
                packet = prepared.packet;
                vertices = prepared.vertices;
                manifestSha = prepared.sha256;
                if (
                    (await digest(vertices.buffer as ArrayBuffer)) !==
                    packet.vertices.sha256
                )
                    throw new Error("mesh_asset_invalid");
                model = JSON.parse(
                    new TextDecoder().decode(
                        await read(
                            new URL("incremental-gnn.json", root),
                            131072,
                            packet.gnn_model,
                        ),
                    ),
                );
                validateIncrementalModel(model as IncrementalModel, packet);
                let total = 0;
                for (const node of packet.candidates) {
                    total += node.profile_count;
                    if (total > 65536) throw new Error("mesh_asset_invalid");
                    const data = prepared.inputs[node.id];
                    if (
                        !data ||
                        !(data.profiles instanceof Float32Array) ||
                        !(data.features instanceof Float32Array) ||
                        !(data.indices instanceof Int32Array) ||
                        !(data.masks instanceof Uint8Array)
                    )
                        throw new Error("mesh_asset_invalid");
                    validateInputs(
                        { profile_count: node.profile_count } as PilotManifest,
                        data,
                    );
                    for (const [key, name] of [
                        ["profiles", "profiles.f32"],
                        ["features", "features.f32"],
                        ["indices", "indices.i32"],
                        ["masks", "masks.u8"],
                    ] as const) {
                        const bytes = data[key].buffer.slice(
                            data[key].byteOffset,
                            data[key].byteOffset + data[key].byteLength,
                        ) as ArrayBuffer;
                        if (
                            node.files[name].bytes !== bytes.byteLength ||
                            (await digest(bytes)) !== node.files[name].sha256
                        )
                            throw new Error("mesh_asset_invalid");
                    }
                }
                preparedSha = prepared.sha256;
            }
        } else {
            if (preparedSha) {
                packet = undefined;
                model = undefined;
                vertices = undefined;
                preparedSha = "";
                cache.clear();
            }
            if (!packet || !model || !vertices) await initialize();
        }
        if (network && !prepared && !packet!.building_proxy) {
            const descriptor = JSON.parse(
                new TextDecoder().decode(
                    await read(
                        new URL("building-proxy-v1.descriptor.json", root),
                        512,
                    ),
                ),
            ) as { bytes: number; sha256: string };
            if (
                !Number.isInteger(descriptor.bytes) ||
                descriptor.bytes <= 0 ||
                descriptor.bytes > 2097152 ||
                !/^[a-f0-9]{64}$/.test(descriptor.sha256)
            )
                throw new Error("building_proxy_invalid");
            const proxy = JSON.parse(
                new TextDecoder().decode(
                    await read(
                        new URL("building-proxy-v1.json", root),
                        2097152,
                        descriptor,
                    ),
                ),
            ) as BuildingProxy;
            validateBuildingProxy(proxy, packet!);
            packet!.building_proxy = { ...proxy, sha256: descriptor.sha256 };
        }
        const polygon = network ? (input as NetworkInput).polygon : undefined;
        if (polygon) {
            const qualified = qualifyPlanningArea(polygon, vertices!);
            if (!qualified.supported) throw new Error(qualified.reason!);
        }
        const nodes = areaCandidates(
            packet!,
            polygon
                ? {
                      ...input,
                      area: { row0: 0, column0: 0, row1: 40, column1: 40 },
                  }
                : input,
        ).filter(
            (n) =>
                !polygon ||
                pointInPolygon(n.wgs84 as [number, number], polygon),
        );
        if (!nodes.length) throw new Error("no_candidates_in_area");
        if (!network && nodes.every((n) => !n.profile_count))
            throw new Error("no_radio_profiles");
        let newInference = 0,
            cached = 0,
            inferenceMs = 0;
        for (let index = 0; index < nodes.length; index++) {
            const n = nodes[index];
            if (cache.has(n.id)) {
                cached++;
                continue;
            }
            scope.postMessage({
                type: "progress",
                id,
                progress: index / nodes.length,
                phase: "running",
            });
            const load = async (name: string) =>
                read(
                    new URL(n.id + "/" + name, root),
                    n.files[name].bytes,
                    n.files[name],
                );
            const data = prepared
                ? prepared.inputs[n.id]
                : {
                      profiles: new Float32Array(await load("profiles.f32")),
                      features: new Float32Array(await load("features.f32")),
                      indices: new Int32Array(await load("indices.i32")),
                      masks: new Uint8Array(await load("masks.u8")),
                  };
            validateInputs(
                { profile_count: n.profile_count } as PilotManifest,
                data,
            );
            const coefficients = new Float32Array(4800).fill(NaN);
            if (n.profile_count) {
                if (!session) {
                    const graph = await read(
                        new URL(
                            `${import.meta.env.BASE_URL}client-radio/v1/model.onnx`,
                            scope.location.origin,
                        ),
                        57070,
                        { bytes: 57070, sha256: MODEL_GRAPH_SHA256 },
                    );
                    session = await ort.InferenceSession.create(graph, {
                        executionProviders: ["wasm"],
                        graphOptimizationLevel: "all",
                    });
                }
                const start = performance.now();
                for (let offset = 0; offset < n.profile_count; offset += 128) {
                    const count = Math.min(128, n.profile_count - offset),
                        output = await session.run({
                            profiles: new ort.Tensor(
                                "float32",
                                data.profiles.subarray(
                                    offset * 768,
                                    (offset + count) * 768,
                                ),
                                [count, 6, 128],
                            ),
                            features: new ort.Tensor(
                                "float32",
                                data.features.subarray(
                                    offset * 16,
                                    (offset + count) * 16,
                                ),
                                [count, 16],
                            ),
                        });
                    const values = session.outputNames.map(
                        (name) => output[name],
                    );
                    if (
                        values.some(
                            (v) =>
                                v.type !== "float32" || v.data.length !== count,
                        )
                    )
                        throw new Error("mesh_asset_invalid");
                    setBaseBatch(
                        coefficients,
                        data,
                        offset,
                        values[0].data as Float32Array,
                        values[1].data as Float32Array,
                        values[2].data as Float32Array,
                    );
                    values.forEach((v) => v.dispose());
                }
                inferenceMs += performance.now() - start;
                newInference++;
            }
            cache.set(n.id, {
                coefficients,
                masks: data.masks,
                derived: deriveClient(
                    coefficients,
                    data.masks,
                    packet!.budget_db,
                ),
            });
        }
        const planningStart = performance.now(),
            planned = network
                ? {
                      network: proposeNetwork(
                          packet!,
                          input as NetworkInput,
                          cache,
                          model as IncrementalModel,
                          vertices,
                      ),
                  }
                : incremental
                  ? {
                        step: recommendNode(
                            packet!,
                            input as IncrementalInput,
                            cache,
                            model as IncrementalModel,
                        ),
                    }
                  : {
                        plan: planMesh(
                            packet!,
                            input,
                            cache,
                            model as GnnModel,
                        ),
                    };
        const a = input.area,
            position = (r: number, c: number) =>
                Array.from(
                    vertices!.subarray((r * 41 + c) * 2, (r * 41 + c) * 2 + 2),
                );
        const area = polygon ?? {
            type: "Polygon",
            coordinates: [
                [
                    position(a.row0, a.column0),
                    position(a.row0, a.column1),
                    position(a.row1, a.column1),
                    position(a.row1, a.column0),
                    position(a.row0, a.column0),
                ],
            ],
        };
        const cellList =
            "network" in planned && planned.network
                ? polygon
                    ? qualifyPlanningArea(polygon, vertices!).cells
                    : targets(input.area)
                : [];
        const nodeCoverage: Record<string, number[]> | undefined =
            "network" in planned && planned.network ? {} : undefined;
        const nodeCellLoss: Record<string, number[]> | undefined =
            "network" in planned && planned.network ? {} : undefined;
        const cellLoss: Record<number, number> | undefined =
            "network" in planned && planned.network ? {} : undefined;
        if (
            "network" in planned &&
            planned.network &&
            nodeCoverage &&
            nodeCellLoss &&
            cellLoss
        ) {
            for (const node of planned.network.selected_nodes) {
                const out = cache.get(node.id);
                const covered: number[] = [];
                const losses: number[] = [];
                if (out) {
                    for (const i of cellList) {
                        if (
                            eligible(out.masks, i) &&
                            out.derived[i * 3 + 2] === 2
                        ) {
                            const loss = out.coefficients[i * 3];
                            covered.push(i);
                            losses.push(loss);
                            if (cellLoss[i] === undefined || loss < cellLoss[i])
                                cellLoss[i] = loss;
                        }
                    }
                }
                nodeCoverage[node.id] = covered;
                nodeCellLoss[node.id] = losses;
            }
        }
        scope.postMessage({
            type: "complete",
            id,
            result: {
                packet,
                ...planned,
                ...(nodeCoverage
                    ? { nodeCoverage, nodeCellLoss, cellLoss }
                    : {}),
                area,
                manifestSha,
                ...(prepared
                    ? {
                          preparedSource: {
                              ...prepared.source,
                              sha256: prepared.sha256,
                          },
                      }
                    : {}),
                timings: {
                    inferenceMs,
                    planningMs: performance.now() - planningStart,
                    totalMs: performance.now() - started,
                    newInference,
                    cached,
                },
            },
        });
    } catch (error) {
        const allowed = [
            "no_candidates_in_area",
            "no_radio_profiles",
            "mesh_input_invalid",
            "mesh_asset_missing",
            "mesh_asset_invalid",
            "incremental_input_invalid",
            "network_input_invalid",
            "population_data_unavailable",
            "unsupported_population_goal",
            "building_proxy_missing",
            "building_proxy_invalid",
            "planning_polygon_invalid",
            "planning_source_data_missing",
            "planning_polygon_too_small",
        ];
        const message =
            error instanceof Error && allowed.includes(error.message)
                ? error.message
                : "mesh_runtime_failed";
        scope.postMessage({ type: "error", id, message });
    } finally {
        busy = false;
    }
};
