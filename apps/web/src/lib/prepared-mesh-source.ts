import { validateMeshPacket } from "./client-mesh-core";
import type { Candidate, MeshLink, MeshPacket } from "./client-mesh-core";
import { validateInputs } from "./client-radio-core";
import type { PilotInputs, PilotManifest } from "./client-radio-core";
import { validateBuildingProxy } from "./building-proxy";
import {
    pointInPolygon,
    qualifyPlanningArea,
    validatePlanningPolygon,
} from "./planning-area";
import type { PlanningPolygon } from "./planning-area";

export const PREPARED_SOURCE_SCHEMA = "meshnetwork-prepared-mesh-case-v1";
export const PREPARED_SOURCE_LIMIT = 32 * 1024 * 1024;
export const FROZEN_GNN_SHA256 =
    "b08fc6ac28b5dec71b32112faecf601f6b6f27112fc9d11c86808cdb339489f3";
const FROZEN_PROFILE_SHA256 =
    "fd67a415087d346b44c3385d04ee28edec93a38bc7fbd11192d53e05dc57b1ef";
export type PreparedMeshSource = {
    schema: typeof PREPARED_SOURCE_SCHEMA;
    packet: MeshPacket;
    vertices: Float64Array;
    inputs: Record<string, PilotInputs>;
    source: { label: string; crs: string; origin_m: [number, number] };
    sha256: string;
};
export type PreparedSourceFile = {
    schema: string;
    source: PreparedMeshSource["source"];
    packet: MeshPacket;
    vertices: number[];
    inputs: Record<
        string,
        { profiles: string; features: string; indices: string; masks: string }
    >;
};
const check = (value: unknown) => {
    if (!value) throw new Error("prepared_source_invalid");
};
export async function sourceDigest(bytes: ArrayBuffer) {
    return Array.from(
        new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    )
        .map((n) => n.toString(16).padStart(2, "0"))
        .join("");
}
function decode(value: unknown, bytes: number): ArrayBuffer {
    check(
        typeof value === "string" &&
            value.length === 4 * Math.ceil(bytes / 3) &&
            /^[A-Za-z0-9+/]*={0,2}$/.test(value),
    );
    const raw = atob(value as string);
    check(raw.length === bytes);
    return Uint8Array.from(raw, (c) => c.charCodeAt(0)).buffer;
}
/** Validates a producer's profile bundle; checksums do not grant scientific/field qualification. */
export async function parsePreparedMeshSource(
    text: string,
    signal: AbortSignal,
): Promise<PreparedMeshSource> {
    signal.throwIfAborted();
    check(new TextEncoder().encode(text).byteLength <= PREPARED_SOURCE_LIMIT);
    const value = JSON.parse(text) as PreparedSourceFile;
    check(
        value?.schema === PREPARED_SOURCE_SCHEMA &&
            typeof value.source?.label === "string" &&
            value.source.label.length > 0 &&
            value.source.label.length <= 120,
    );
    check(
        typeof value.source.crs === "string" &&
            /^(EPSG:\d{4,6}|local-metric-v1)$/.test(value.source.crs),
    );
    check(
        Array.isArray(value.source.origin_m) &&
            value.source.origin_m.length === 2 &&
            value.source.origin_m.every(Number.isFinite),
    );
    check(
        Array.isArray(value.vertices) &&
            value.vertices.length === 3362 &&
            value.vertices.every(Number.isFinite),
    );
    const packetKeys = [
        "building_proxy",
        "schema",
        "grid",
        "model_sha256",
        "metadata_sha256",
        "geometry_sha256",
        "source_hashes",
        "profile",
        "profile_sha256",
        "budget_db",
        "link_origin",
        "coverage_origin",
        "candidates",
        "links",
        "gnn_model",
        "vertices",
        "field_validated",
        "development_only",
    ] as const;
    const vertices = new Float64Array(value.vertices),
        packet = structuredClone(
            Object.fromEntries(
                packetKeys.map((key) => [key, value.packet?.[key]]),
            ),
        ) as MeshPacket;
    check(
        packet?.gnn_model?.sha256 === FROZEN_GNN_SHA256 &&
            packet.profile_sha256 === FROZEN_PROFILE_SHA256,
    );
    check(
        ["buildings", "terrain", "dataset"].every((key) =>
            /^[a-f0-9]{64}$/.test(packet.source_hashes?.[key] ?? ""),
        ),
    );
    packet.source_hashes = Object.fromEntries(
        ["buildings", "terrain", "dataset"].map((key) => [
            key,
            packet.source_hashes[key],
        ]),
    );
    check(
        /^[a-f0-9]{64}$/.test(packet.geometry_sha256) &&
            typeof packet.profile === "string" &&
            packet.profile.length <= 120,
    );
    check(Array.isArray(packet.candidates) && Array.isArray(packet.links));
    const nodeKeys = [
        "id",
        "building_id",
        "x",
        "y",
        "wgs84",
        "absolute_elevation_m",
        "roof_height_m",
        "building_height_m",
        "footprint_m2",
        "eligible",
        "profile_count",
        "files",
        "footprint_wgs84",
    ] as const;
    packet.candidates = packet.candidates.map(
        (node) =>
            Object.fromEntries(
                nodeKeys.map((key) => [key, node[key]]),
            ) as Candidate,
    );
    for (const node of packet.candidates)
        node.files = Object.fromEntries(
            ["profiles.f32", "features.f32", "indices.i32", "masks.u8"].map(
                (name) => [
                    name,
                    {
                        bytes: node.files?.[name]?.bytes,
                        sha256: node.files?.[name]?.sha256,
                    },
                ],
            ),
        );
    packet.gnn_model = {
        bytes: packet.gnn_model.bytes,
        sha256: packet.gnn_model.sha256,
    };
    packet.vertices = {
        bytes: packet.vertices.bytes,
        sha256: packet.vertices.sha256,
    };
    packet.grid = {
        rows: packet.grid.rows,
        columns: packet.grid.columns,
        cell_size_m: packet.grid.cell_size_m,
    };
    const linkKeys = [
        "source",
        "target",
        "distance_m",
        "path_loss_db",
        "margin_db",
        "feasibility",
        "reasons",
    ] as const;
    packet.links = packet.links.map(
        (link) =>
            Object.fromEntries(
                linkKeys.map((key) => [key, link[key]]),
            ) as MeshLink,
    );
    const dx = 380000 - value.source.origin_m[0],
        dy = 5818000 - value.source.origin_m[1];
    // Translation only for the legacy numerical frame: physical distances, heights and WGS84 stay unchanged.
    check(Array.isArray(packet.candidates));
    for (const node of packet.candidates) {
        node.x += dx;
        node.y += dy;
    }
    if (packet.building_proxy)
        for (const target of packet.building_proxy.targets) {
            target.x += dx;
            target.y += dy;
        }
    validateMeshPacket(packet);
    for (const node of packet.candidates) {
        check(
            Array.isArray(node.wgs84) &&
                node.wgs84.length === 2 &&
                node.wgs84.every(Number.isFinite) &&
                node.footprint_wgs84,
        );
        const geometry = node.footprint_wgs84!;
        check(
            ["Polygon", "MultiPolygon"].includes(geometry.type) &&
                Array.isArray(geometry.coordinates),
        );
        const polygons = (
            geometry.type === "Polygon"
                ? [geometry.coordinates]
                : geometry.coordinates
        ) as [number, number][][][];
        check(polygons.length > 0 && polygons.length <= 32);
        for (const rings of polygons) {
            check(
                Array.isArray(rings) && rings.length > 0 && rings.length <= 32,
            );
            for (const ring of rings)
                validatePlanningPolygon({
                    type: "Polygon",
                    coordinates: [ring],
                });
        }
        check(
            polygons.some((coordinates) =>
                pointInPolygon(node.wgs84 as [number, number], {
                    type: "Polygon",
                    coordinates,
                }),
            ),
        );
        node.footprint_wgs84 = {
            type: geometry.type,
            coordinates: geometry.coordinates,
        };
        const c = (node.x - 380000) / 50,
            r = (node.y - 5818000) / 50,
            c0 = Math.min(39, Math.floor(c)),
            r0 = Math.min(39, Math.floor(r));
        const coordinate = (axis: number) =>
            [0, 1].reduce(
                (sum, dr) =>
                    sum +
                    [0, 1].reduce(
                        (value, dc) =>
                            value +
                            vertices[((r0 + dr) * 41 + c0 + dc) * 2 + axis] *
                                (dr ? r - r0 : 1 - r + r0) *
                                (dc ? c - c0 : 1 - c + c0),
                        0,
                    ),
                0,
            );
        const lat = ((coordinate(1) + node.wgs84[1]) * Math.PI) / 360;
        check(
            Math.hypot(
                (coordinate(0) - node.wgs84[0]) * 111320 * Math.cos(lat),
                (coordinate(1) - node.wgs84[1]) * 111320,
            ) < 5,
        );
    }
    const ids = new Map(packet.candidates.map((node) => [node.id, node]));
    for (const link of packet.links) {
        const a = ids.get(link.source)!,
            b = ids.get(link.target)!;
        check(
            Math.abs(Math.hypot(a.x - b.x, a.y - b.y) - link.distance_m) < 0.5,
        );
    }
    check((await sourceDigest(vertices.buffer)) === packet.vertices.sha256);
    for (let i = 0; i < 1681; i++)
        check(
            Math.abs(vertices[i * 2]) <= 180 &&
                Math.abs(vertices[i * 2 + 1]) <= 85.051129,
        );
    // The old tensor is physically 40×40 at 50 m, not an arbitrary large-area raster.
    const distance = (a: number, b: number) => {
        const lat =
            ((vertices[a * 2 + 1] + vertices[b * 2 + 1]) * Math.PI) / 360;
        return Math.hypot(
            (vertices[a * 2] - vertices[b * 2]) * 111320 * Math.cos(lat),
            (vertices[a * 2 + 1] - vertices[b * 2 + 1]) * 111320,
        );
    };
    for (let r = 0; r < 41; r++)
        for (let c = 0; c < 41; c++) {
            const i = r * 41 + c;
            if (c < 40)
                check(
                    vertices[(i + 1) * 2] > vertices[i * 2] &&
                        distance(i, i + 1) > 47 &&
                        distance(i, i + 1) < 53,
                );
            if (r < 40)
                check(
                    vertices[(i + 41) * 2 + 1] > vertices[i * 2 + 1] &&
                        distance(i, i + 41) > 47 &&
                        distance(i, i + 41) < 53,
                );
        }
    if (packet.building_proxy)
        validateBuildingProxy(packet.building_proxy, packet);
    check(
        value.inputs &&
            typeof value.inputs === "object" &&
            Object.keys(value.inputs).length === packet.candidates.length,
    );
    const inputs: Record<string, PilotInputs> = {};
    let total = 0;
    for (const node of packet.candidates) {
        signal.throwIfAborted();
        total += node.profile_count;
        check(total <= 8192);
        const raw = value.inputs[node.id];
        check(raw);
        const buffers = {
            profiles: decode(raw.profiles, node.profile_count * 768 * 4),
            features: decode(raw.features, node.profile_count * 16 * 4),
            indices: decode(raw.indices, node.profile_count * 4),
            masks: decode(raw.masks, 4800),
        };
        const names = {
            profiles: "profiles.f32",
            features: "features.f32",
            indices: "indices.i32",
            masks: "masks.u8",
        } as const;
        for (const key of Object.keys(names) as (keyof typeof names)[]) {
            const descriptor = node.files[names[key]];
            check(
                descriptor?.bytes === buffers[key].byteLength &&
                    descriptor.sha256 === (await sourceDigest(buffers[key])),
            );
        }
        const data = {
            profiles: new Float32Array(buffers.profiles),
            features: new Float32Array(buffers.features),
            indices: new Int32Array(buffers.indices),
            masks: new Uint8Array(buffers.masks),
        };
        validateInputs(
            { profile_count: node.profile_count } as PilotManifest,
            data,
        );
        for (let row = 0; row < node.profile_count; row++) {
            const cell = data.indices[row],
                x = 380000 + ((cell % 40) + 0.5) * 50,
                y = 5818000 + (Math.floor(cell / 40) + 0.5) * 50;
            check(
                Math.abs(data.features[row * 16 + 1] - 0.869525) < 1e-7 &&
                    Math.abs(data.features[row * 16 + 2] - node.roof_height_m) <
                        0.01 &&
                    data.features[row * 16 + 3] === 1.5,
            );
            check(
                Math.abs(
                    data.features[row * 16] -
                        Math.log10(Math.hypot(x - node.x, y - node.y)),
                ) < 2e-5,
            );
            for (let i = 0; i < 128; i++) {
                const offset = row * 768;
                check(
                    Math.abs(data.profiles[offset + i]) <= 4 &&
                        Math.abs(data.profiles[offset + 128 + i]) <= 4 &&
                        Math.abs(data.profiles[offset + 512 + i]) <= 1,
                );
                check(
                    [0, 1].includes(data.profiles[offset + 256 + i]) &&
                        [0, 1].includes(data.profiles[offset + 384 + i]) &&
                        Math.abs(data.profiles[offset + 640 + i] - i / 127) <
                            1e-6,
                );
            }
        }
        inputs[node.id] = data;
    }
    signal.throwIfAborted();
    return {
        schema: PREPARED_SOURCE_SCHEMA,
        packet,
        vertices,
        inputs,
        source: {
            label: value.source.label,
            crs: value.source.crs,
            origin_m: [...value.source.origin_m],
        },
        sha256: await sourceDigest(new TextEncoder().encode(text).buffer),
    };
}

function encodeBase64(bytes: Uint8Array) {
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 0x8000)
        binary += String.fromCharCode(
            ...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)),
        );
    return btoa(binary);
}
async function readBoundedPrepared(
    response: Response,
    limit: number,
    signal: AbortSignal,
) {
    if (!Number.isInteger(limit) || limit < 0 || limit > 2 * 1024 * 1024)
        throw new Error("prepared_source_limit");
    if (!response.body) {
        if (limit === 0) return new Uint8Array();
        throw new Error("prepared_source_missing");
    }
    const reader = response.body.getReader(),
        chunks: Uint8Array[] = [];
    let size = 0;
    try {
        while (true) {
            signal.throwIfAborted();
            const next = await reader.read();
            if (next.done) break;
            size += next.value.byteLength;
            if (size > limit) {
                await reader.cancel();
                throw new Error("prepared_source_limit");
            }
            chunks.push(next.value);
        }
    } finally {
        reader.releaseLock();
    }
    if (size !== limit) throw new Error("prepared_source_invalid");
    const result = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
        result.set(chunk, offset);
        offset += chunk.length;
    }
    return result;
}
/** Explicitly loads the existing prepared profile case only when the whole plan fits its WGS84 vertices. */
export async function loadCompatibleBuiltInSource(
    polygon: PlanningPolygon,
    signal: AbortSignal,
    onProgress?: (loaded: number, total: number) => void,
) {
    const root = `${import.meta.env.BASE_URL}client-mesh/iterative-v1/`;
    const fetchJson = async (path: string, limit: number) => {
        const response = await fetch(root + path, {
            credentials: "omit",
            redirect: "error",
            cache: "force-cache",
            signal,
        });
        if (
            !response.ok ||
            Number(response.headers.get("content-length")) > limit
        )
            throw new Error("prepared_source_missing");
        const text = await response.text();
        check(new TextEncoder().encode(text).byteLength <= limit);
        return JSON.parse(text);
    };
    const manifest = (await fetchJson(
        "manifest.json",
        1024 * 1024,
    )) as MeshPacket & {
        incremental_model?: { bytes: number; sha256: string };
    };
    validateMeshPacket(manifest);
    check(
        manifest.gnn_model.sha256 === FROZEN_GNN_SHA256 &&
            manifest.profile_sha256 === FROZEN_PROFILE_SHA256,
    );
    const verticesResponse = await fetch(root + "vertices.f64", {
        credentials: "omit",
        redirect: "error",
        cache: "force-cache",
        signal,
    });
    if (
        !verticesResponse.ok ||
        Number(verticesResponse.headers.get("content-length")) > 26896
    )
        throw new Error("prepared_source_missing");
    const verticesBytes = await verticesResponse.arrayBuffer();
    check(
        verticesBytes.byteLength === manifest.vertices.bytes &&
            (await sourceDigest(verticesBytes)) === manifest.vertices.sha256,
    );
    const vertices = new Float64Array(verticesBytes);
    check(vertices.length === 3362);
    const qualified = qualifyPlanningArea(polygon, vertices);
    if (!qualified.supported)
        return { status: "unsupported" as const, source: undefined };
    const candidates = manifest.candidates;
    if (
        candidates.length > 128 ||
        candidates.reduce((n, node) => n + node.profile_count, 0) > 8192
    )
        throw new Error("prepared_source_limit");
    const inputs: PreparedSourceFile["inputs"] = {};
    let completed = 0,
        next = 0;
    await Promise.all(
        Array.from({ length: Math.min(4, candidates.length) }, async () => {
            while (next < candidates.length) {
                signal.throwIfAborted();
                const node = candidates[next++],
                    outputs = {} as PreparedSourceFile["inputs"][string];
                for (const [key, name] of [
                    ["profiles", "profiles.f32"],
                    ["features", "features.f32"],
                    ["indices", "indices.i32"],
                    ["masks", "masks.u8"],
                ] as const) {
                    const descriptor = node.files[name],
                        limits: Record<string, number> = {
                            "profiles.f32": node.profile_count * 768 * 4,
                            "features.f32": node.profile_count * 16 * 4,
                            "indices.i32": node.profile_count * 4,
                            "masks.u8": 4800,
                        };
                    check(
                        descriptor.bytes === limits[name] &&
                            descriptor.bytes <= 2 * 1024 * 1024,
                    );
                    const response = await fetch(root + `${node.id}/${name}`, {
                        credentials: "omit",
                        redirect: "error",
                        cache: "force-cache",
                        signal,
                    });
                    if (
                        !response.ok ||
                        Number(response.headers.get("content-length")) >
                            descriptor.bytes
                    )
                        throw new Error("prepared_source_missing");
                    const bytes = await readBoundedPrepared(
                        response,
                        descriptor.bytes,
                        signal,
                    );
                    check(
                        (await sourceDigest(bytes.buffer as ArrayBuffer)) ===
                            descriptor.sha256,
                    );
                    outputs[key] = encodeBase64(bytes);
                }
                inputs[node.id] = outputs;
                onProgress?.(++completed, candidates.length);
            }
        }),
    );
    signal.throwIfAborted();
    const proxyDescriptor = (await fetchJson(
        "building-proxy-v1.descriptor.json",
        1024,
    )) as { bytes: number; sha256: string };
    if (
        !Number.isInteger(proxyDescriptor.bytes) ||
        proxyDescriptor.bytes <= 0 ||
        proxyDescriptor.bytes > 2097152 ||
        !/^[a-f0-9]{64}$/.test(proxyDescriptor.sha256)
    )
        throw new Error("prepared_source_invalid");
    const proxyResponse = await fetch(root + "building-proxy-v1.json", {
        credentials: "omit",
        redirect: "error",
        cache: "force-cache",
        signal,
    });
    if (
        !proxyResponse.ok ||
        Number(proxyResponse.headers.get("content-length")) >
            proxyDescriptor.bytes
    )
        throw new Error("prepared_source_missing");
    const proxyBytes = await proxyResponse.arrayBuffer();
    check(
        proxyBytes.byteLength === proxyDescriptor.bytes &&
            (await sourceDigest(proxyBytes)) === proxyDescriptor.sha256,
    );
    const proxy = JSON.parse(new TextDecoder().decode(proxyBytes));
    proxy.sha256 = proxyDescriptor.sha256;
    const file: PreparedSourceFile = {
        schema: PREPARED_SOURCE_SCHEMA,
        source: {
            label: "Vorbereitete Berlin-Modellprofile",
            crs: "EPSG:25833",
            origin_m: [380000, 5818000],
        },
        packet: { ...manifest, building_proxy: proxy },
        vertices: Array.from(vertices),
        inputs,
    };
    return {
        status: "ready" as const,
        source: await parsePreparedMeshSource(JSON.stringify(file), signal),
    };
}
export async function checkBuiltInCoverage(
    polygon: PlanningPolygon,
    signal: AbortSignal,
) {
    const { vertices, profileCandidates } =
        await builtInCoverageVertices(signal);
    return {
        supported: qualifyPlanningArea(polygon, vertices).supported,
        profileCandidates,
        vertices: vertices.length,
    };
}
/** Verified vertices of the bundled profile case, to test coverage without loading any profiles. */
export async function builtInCoverageVertices(signal: AbortSignal) {
    const root = `${import.meta.env.BASE_URL}client-mesh/iterative-v1/`;
    const manifestResponse = await fetch(root + "manifest.json", {
        credentials: "omit",
        redirect: "error",
        cache: "force-cache",
        signal,
    });
    if (
        !manifestResponse.ok ||
        Number(manifestResponse.headers.get("content-length")) > 1024 * 1024
    )
        throw new Error("prepared_source_missing");
    const manifest = (await manifestResponse.json()) as MeshPacket;
    validateMeshPacket(manifest);
    if (
        manifest.gnn_model.sha256 !== FROZEN_GNN_SHA256 ||
        manifest.profile_sha256 !== FROZEN_PROFILE_SHA256
    )
        throw new Error("prepared_source_invalid");
    const response = await fetch(root + "vertices.f64", {
        credentials: "omit",
        redirect: "error",
        cache: "force-cache",
        signal,
    });
    if (!response.ok || Number(response.headers.get("content-length")) > 26896)
        throw new Error("prepared_source_missing");
    const bytes = await readBoundedPrepared(response, 26896, signal);
    if (
        (await sourceDigest(bytes.buffer as ArrayBuffer)) !==
        manifest.vertices.sha256
    )
        throw new Error("prepared_source_invalid");
    const vertices = new Float64Array(bytes);
    return { vertices, profileCandidates: manifest.candidates.length };
}
export function preparedSourceReason(
    source: PreparedMeshSource | undefined,
    polygon: PlanningPolygon | undefined,
    buildingGoal: number | null,
    selectedIds: string[] = [],
) {
    if (!polygon) return "Zuerst ein Gebiet wählen.";
    if (!source)
        return "Kompatible Gelände- und Funkprofile fehlen. Rechendaten laden; Mapbox-Gebäude allein sind kein Modelleingang.";
    const area = qualifyPlanningArea(polygon, source.vertices);
    if (!area.supported)
        return area.reason === "planning_polygon_too_small"
            ? "Das Gebiet enthält keine 50-m-Modellzelle. Gebiet vergrößern."
            : "Das Rechendatenpaket deckt dieses Gebiet nicht ab. Es wird nicht auf seinen Ausschnitt zugeschnitten.";
    const candidates = source.packet.candidates.filter((node) =>
        pointInPolygon(node.wgs84 as [number, number], polygon),
    );
    if (!candidates.length)
        return "Keine Profilstandorte im Gebiet. Passendes Paket laden oder Gebiet ändern.";
    if (selectedIds.some((id) => !candidates.some((node) => node.id === id)))
        return "Ein Bestandsstandort fehlt im Rechendatenpaket oder liegt außerhalb des Gebiets. Standort ausdrücklich entfernen oder Gebiet/Daten ändern.";
    if (!source.packet.candidates.some((n) => n.profile_count > 0))
        return "Das Paket enthält keine berechenbaren CNN-Profile.";
    if ((buildingGoal ?? 0) > 0 && !source.packet.building_proxy)
        return "Für dieses Gebäudeziel fehlt ein kompatibler Gebäude-Proxy. Gebäudeziel entfernen oder passendes Paket laden.";
    return null;
}
/** Owner and polygon bound, in memory only, never in the Zustand store/actions. */
export class PreparedSourceResource {
    private entry?: {
        owner: string | null;
        polygonKey: string;
        value: PreparedMeshSource;
    };
    set(
        value: PreparedMeshSource,
        owner: string | null,
        polygon: PlanningPolygon,
    ) {
        this.entry = { owner, polygonKey: JSON.stringify(polygon), value };
    }
    get(owner: string | null, polygon: PlanningPolygon | undefined) {
        return this.entry?.owner === owner &&
            this.entry.polygonKey === JSON.stringify(polygon)
            ? this.entry.value
            : undefined;
    }
    clear() {
        this.entry = undefined;
    }
}
export const preparedNetworkSource = new PreparedSourceResource();
