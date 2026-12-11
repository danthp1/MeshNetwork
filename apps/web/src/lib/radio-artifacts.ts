import {
    MAX_METADATA_BYTES,
    validateAssetDescriptor,
    validateManifest,
    type RadioAssetDescriptor,
    type RadioCacheManifest,
} from "./radio-contract";
import {
    RadioError,
    validateRawGrid,
    validateVectors,
    type RawGrid,
    type RadioVectors,
} from "./radio-display";

export const MAX_DISPLAY_BYTES = 4 * 1024 * 1024;
export { RadioError } from "./radio-display";
/** Enforce cap while streaming, before parse/decode/allocation. */
export async function readBounded(
    response: Response,
    cap: number,
    signal?: AbortSignal,
): Promise<ArrayBuffer> {
    const length = response.headers.get("content-length");
    if (length && (!/^\d+$/.test(length) || Number(length) > cap)) {
        await response.body?.cancel();
        throw new RadioError("artifact_invalid");
    }
    if (!response.ok) {
        await response.body?.cancel();
        throw new RadioError(
            response.status === 401 || response.status === 403
                ? "auth_required"
                : "network_unavailable",
        );
    }
    if (!response.body) throw new RadioError("artifact_invalid");
    const reader = response.body.getReader(),
        parts: Uint8Array[] = [];
    let size = 0;
    try {
        while (true) {
            signal?.throwIfAborted();
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > cap) {
                await reader.cancel();
                throw new RadioError("artifact_invalid");
            }
            parts.push(value);
        }
    } catch (error) {
        await reader.cancel().catch(() => {});
        throw error;
    } finally {
        reader.releaseLock();
    }
    signal?.throwIfAborted();
    const output = new Uint8Array(size);
    let offset = 0;
    for (const part of parts) {
        output.set(part, offset);
        offset += part.byteLength;
    }
    return output.buffer;
}
export function parseJson(bytes: ArrayBuffer): unknown {
    try {
        return JSON.parse(
            new TextDecoder("utf-8", { fatal: true }).decode(bytes),
        );
    } catch {
        throw new RadioError("artifact_invalid");
    }
}
export async function verifyBytes(
    bytes: ArrayBuffer,
    asset: RadioAssetDescriptor,
): Promise<void> {
    if (bytes.byteLength !== asset.encoded_bytes)
        throw new RadioError("artifact_invalid");
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const hash = Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, "0"),
    ).join("");
    if (hash !== asset.sha256) throw new RadioError("artifact_invalid");
}
export type RadioResource = {
    manifest: RadioCacheManifest;
    raw: RawGrid;
    visible: RawGrid;
    masked: RawGrid;
    classes: RadioVectors;
    contours: RadioVectors;
    rasterUrl?: string;
    bytes: number;
    loadMs: number;
};
export function decodeManifest(
    bytes: ArrayBuffer,
    scope: { project_id: string; entry_id: string },
): RadioCacheManifest {
    if (bytes.byteLength > MAX_METADATA_BYTES)
        throw new RadioError("artifact_invalid");
    const manifest = validateManifest(parseJson(bytes));
    if (
        manifest.kind !== "V" ||
        manifest.project_id !== scope.project_id ||
        manifest.entry_id !== scope.entry_id ||
        manifest.receiver?.height_agl_m !== 1.5
    )
        throw new RadioError("artifact_invalid");
    let size = bytes.byteLength;
    for (const asset of manifest.assets) {
        validateAssetDescriptor(asset, scope);
        size += asset.encoded_bytes;
        if (asset.expanded_bytes > MAX_DISPLAY_BYTES)
            throw new RadioError("artifact_invalid");
    }
    if (size > MAX_DISPLAY_BYTES) throw new RadioError("artifact_invalid");
    return manifest;
}
export function decodeVector(
    bytes: ArrayBuffer,
    role: "raw_grid" | "classes" | "contours",
    manifest: RadioCacheManifest,
): RawGrid | RadioVectors {
    return role === "raw_grid"
        ? validateRawGrid(parseJson(bytes), manifest)
        : validateVectors(parseJson(bytes), role);
}
/** Inspect PNG dimensions before the browser can allocate its decoded image. */
export function validatePng(bytes: ArrayBuffer, expandedBytes?: number): void {
    const view = new DataView(bytes);
    if (
        bytes.byteLength < 33 ||
        view.getUint32(0) !== 0x89504e47 ||
        view.getUint32(4) !== 0x0d0a1a0a ||
        view.getUint32(8) !== 13 ||
        view.getUint32(12) !== 0x49484452 ||
        view.getUint32(16) < 40 ||
        view.getUint32(16) > 640 ||
        view.getUint32(20) < 40 ||
        view.getUint32(20) > 640 ||
        view.getUint8(24) !== 8 ||
        view.getUint8(25) !== 6 ||
        view.getUint8(26) !== 0 ||
        view.getUint8(27) !== 0 ||
        view.getUint8(28) !== 0 ||
        (expandedBytes !== undefined &&
            view.getUint32(16) * view.getUint32(20) * 4 !== expandedBytes)
    )
        throw new RadioError("artifact_invalid");
}
