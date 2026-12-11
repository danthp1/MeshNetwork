import { webcrypto } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import fixtureSource from "../../../../docs/contracts/radio-cache-v1.fixture.json?raw";
import {
    decodeManifest,
    parseJson,
    readBounded,
    validatePng,
    verifyBytes,
} from "./radio-artifacts";
import type { RadioAssetDescriptor } from "./radio-contract";
beforeEach(() => {
    vi.stubGlobal("crypto", webcrypto);
});
const bytes = () => new TextEncoder().encode('{"small":true}').buffer;
describe("bounded private artifact decoding", () => {
    it("caps declared and streaming bytes before parsing", async () => {
        await expect(
            readBounded(
                new Response("xxx", { headers: { "content-length": "500" } }),
                10,
            ),
        ).rejects.toThrow("artifact_invalid");
        const stream = new ReadableStream({
            start(c) {
                c.enqueue(new Uint8Array(6));
                c.enqueue(new Uint8Array(6));
                c.close();
            },
        });
        await expect(readBounded(new Response(stream), 10)).rejects.toThrow(
            "artifact_invalid",
        );
        expect(
            parseJson(await readBounded(new Response(bytes()), 100)),
        ).toEqual({ small: true });
    });
    it("verifies SHA256 and exact size before decode", async () => {
        const buffer = bytes(),
            hash = Buffer.from(
                await webcrypto.subtle.digest("SHA-256", buffer),
            ).toString("hex");
        const asset = {
            encoded_bytes: buffer.byteLength,
            sha256: hash,
        } as RadioAssetDescriptor;
        await expect(verifyBytes(buffer, asset)).resolves.toBeUndefined();
        await expect(
            verifyBytes(buffer, { ...asset, sha256: "b".repeat(64) }),
        ).rejects.toThrow("artifact_invalid");
        await expect(
            verifyBytes(buffer, { ...asset, encoded_bytes: 1 }),
        ).rejects.toThrow("artifact_invalid");
    });
    it("rejects malformed UTF8/JSON and non-display manifests", () => {
        expect(() => parseJson(new Uint8Array([255]).buffer)).toThrow();
        const fixture = JSON.parse(fixtureSource);
        expect(() =>
            decodeManifest(
                new TextEncoder().encode(JSON.stringify(fixture)).buffer,
                { project_id: fixture.project_id, entry_id: fixture.entry_id },
            ),
        ).toThrow();
    });
    it("inspects PNG dimensions before image allocation; no scanline reversal", () => {
        const png = new ArrayBuffer(33),
            v = new DataView(png);
        v.setUint32(0, 0x89504e47);
        v.setUint32(4, 0x0d0a1a0a);
        v.setUint32(8, 13);
        v.setUint32(12, 0x49484452);
        v.setUint32(16, 320);
        v.setUint32(20, 320);
        v.setUint8(24, 8);
        v.setUint8(25, 6);
        const copy = png.slice(0);
        expect(() => validatePng(png)).not.toThrow();
        expect(png).toEqual(copy);
        v.setUint32(16, 100000);
        expect(() => validatePng(png)).toThrow();
    });
    it("aborts reads and never returns raw HTTP error bodies", async () => {
        const controller = new AbortController();
        controller.abort();
        await expect(
            readBounded(new Response(bytes()), 100, controller.signal),
        ).rejects.toThrow();
        await expect(
            readBounded(
                new Response("secret-token-raw-error", { status: 403 }),
                100,
            ),
        ).rejects.toThrow("auth_required");
    });
});
