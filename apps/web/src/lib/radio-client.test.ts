import { webcrypto } from "node:crypto";
import fixtureSource from "../../../../docs/contracts/radio-cache-v1.fixture.json?raw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
    createRadioClient,
    pilotUnsupported,
    publicRadioUrl,
    RadioResourceCache,
    type RadioScope,
} from "./radio-client";
import {
    GRID_VERSION,
    EVALUATION_BUDGET_DB,
    MODEL_METADATA_SHA256,
    VIEW_KEY,
    type RadioAssetDescriptor,
    type RadioView,
} from "./radio-contract";
import type { RadioResource } from "./radio-artifacts";
import { demoDetail } from "./demo";
const project = "11111111-1111-4111-8111-111111111111",
    entry = "22222222-2222-4222-8222-222222222222";
const scope: RadioScope = {
    userId: "owner",
    projectId: project,
    scenarioId: entry,
    sourceSiteId: project,
    epoch: 0,
};
beforeEach(() => {
    vi.stubGlobal("crypto", webcrypto);
});
const options = {
    storageUrl: "http://127.0.0.1:55321",
    publishableKey: "sb_publishable_test",
    apiUrl: "http://127.0.0.1:5585",
    session: async () => ({ userId: "owner", token: "PRIVATE-JWT" }),
};
async function displayFixture() {
    const manifest = JSON.parse(fixtureSource);
    manifest.kind = "V";
    manifest.model_metadata_sha256 = MODEL_METADATA_SHA256;
    manifest.parents[0].kind = "D";
    manifest.derivation = {
        budget_db: EVALUATION_BUDGET_DB,
        threshold: 0.39,
        operating_point_budget_validated: true,
        mask_policy_version: "strict-model-v1",
        hardware_snapshot_sha256: "a".repeat(64),
        mask_sha256: "b".repeat(64),
    };
    manifest.display = {
        legend_version: "loss-65-160-5db-v1",
        renderer_version: "synthetic-unit-test",
        lod: 0,
        loss_min_db: 65,
        loss_max_db: 160,
        contour_interval_db: 5,
        vector_crs: "EPSG:4326",
    };
    const blobs = new Map<string, { body: ArrayBuffer; mime: string }>();
    async function descriptor(
        role: string,
        body: ArrayBuffer,
        mime: string,
        extra = {},
    ) {
        const path = `${project}/${entry}/${role}`;
        blobs.set(path, { body, mime });
        return {
            role,
            bucket_id: "radio-artifacts",
            object_path: path,
            sha256: Buffer.from(
                await webcrypto.subtle.digest("SHA-256", body),
            ).toString("hex"),
            encoded_bytes: body.byteLength,
            expanded_bytes: body.byteLength,
            mime_type: mime,
            ...extra,
        };
    }
    const json = new TextEncoder().encode(
        '{"type":"FeatureCollection","features":[]}',
    ).buffer;
    const png = new ArrayBuffer(33),
        v = new DataView(png);
    v.setUint32(0, 0x89504e47);
    v.setUint32(4, 0x0d0a1a0a);
    v.setUint32(8, 13);
    v.setUint32(12, 0x49484452);
    v.setUint32(16, 40);
    v.setUint32(20, 40);
    v.setUint8(24, 8);
    v.setUint8(25, 6);
    manifest.assets = await Promise.all([
        ...["raw_grid", "classes", "contours"].map((role) =>
            descriptor(role, json, "application/geo+json", {
                encoding: "json",
            }),
        ),
        descriptor("mask", new ArrayBuffer(4800), "application/octet-stream", {
            encoding: "binary",
            dtype: "uint8",
            shape: [40, 40, 3],
            order: "C",
        }),
        descriptor("smooth_raster", png, "image/png", {
            encoding: "png",
            expanded_bytes: 6400,
        }),
    ]);
    const manifestAsset = await descriptor(
        "manifest",
        new TextEncoder().encode(JSON.stringify(manifest)).buffer,
        "application/json",
    );
    return {
        blobs,
        manifest,
        pointer: {
            status: "ready",
            entry_id: entry,
            manifest_asset: manifestAsset,
            warnings: [],
        } as RadioView,
    };
}
describe("authenticated radio client", () => {
    it("does not access unpublished cache RPCs or compute in a frontend-only release", async () => {
        const http = vi.fn();
        const client = createRadioClient({
            ...options,
            cacheEnabled: false,
            fetch: http,
        });
        expect(client.cacheAvailable).toBe(false);
        expect(client.computeAvailable).toBe(false);
        await expect(
            client.view(scope, new AbortController().signal),
        ).rejects.toThrow("compute_unavailable");
        await expect(
            client.status(scope, entry, new AbortController().signal),
        ).rejects.toThrow("compute_unavailable");
        expect(http).not.toHaveBeenCalled();
    });
    it("downloads at most four assets concurrently and returns only after every verification", async () => {
        const { blobs, pointer } = await displayFixture();
        const pending: (() => void)[] = [];
        let active = 0,
            peak = 0;
        const http = vi.fn<typeof fetch>(async (url) => {
            const path = String(url).split("radio-artifacts/")[1],
                blob = blobs.get(path)!;
            if (path.endsWith("manifest"))
                return new Response(blob.body, {
                    headers: { "content-type": blob.mime },
                });
            active++;
            peak = Math.max(peak, active);
            await new Promise<void>((resolve) =>
                pending.push(() => {
                    active--;
                    resolve();
                }),
            );
            return new Response(blob.body, {
                headers: { "content-type": blob.mime },
            });
        });
        const create = vi.fn(() => "blob:verified");
        vi.spyOn(URL, "createObjectURL").mockImplementation(create);
        const client = createRadioClient({ ...options, fetch: http });
        let complete = false;
        const result = client
            .resource(scope, pointer, new AbortController().signal)
            .then((r) => {
                complete = true;
                return r;
            });
        await vi.waitFor(() => expect(pending).toHaveLength(4));
        expect(http).toHaveBeenCalledTimes(5);
        expect(complete).toBe(false);
        expect(create).not.toHaveBeenCalled();
        pending[0]();
        await vi.waitFor(() => expect(pending).toHaveLength(5));
        expect(complete).toBe(false);
        expect(create).not.toHaveBeenCalled();
        pending.slice(1).forEach((release) => release());
        expect((await result).rasterUrl).toBe("blob:verified");
        expect(peak).toBe(4);
        vi.restoreAllMocks();
    });
    it.each(["sha", "abort"])(
        "cancels sibling downloads on %s without a partial resource or blob",
        async (failure) => {
            const { blobs, pointer } = await displayFixture();
            const controller = new AbortController();
            const requests: { signal: AbortSignal; resolve: () => void }[] = [];
            const create = vi.fn();
            vi.spyOn(URL, "createObjectURL").mockImplementation(create);
            const http = vi.fn<typeof fetch>(async (url, init) => {
                const path = String(url).split("radio-artifacts/")[1],
                    blob = blobs.get(path)!;
                if (path.endsWith("manifest"))
                    return new Response(blob.body, {
                        headers: { "content-type": blob.mime },
                    });
                const signal = init!.signal!;
                await new Promise<void>((resolve, reject) => {
                    requests.push({ signal, resolve });
                    signal.addEventListener(
                        "abort",
                        () => reject(signal.reason),
                        { once: true },
                    );
                });
                return new Response(
                    path.endsWith("raw_grid") ? "incorrect hash" : blob.body,
                    { headers: { "content-type": blob.mime } },
                );
            });
            const result = createRadioClient({
                ...options,
                fetch: http,
            }).resource(scope, pointer, controller.signal);
            const rejected = expect(result).rejects.toThrow();
            await vi.waitFor(() => expect(requests).toHaveLength(4));
            if (failure === "abort") controller.abort();
            else requests[0].resolve();
            await rejected;
            expect(requests.every((r) => r.signal.aborted)).toBe(true);
            expect(http).toHaveBeenCalledTimes(5);
            expect(create).not.toHaveBeenCalled();
            vi.restoreAllMocks();
        },
    );
    it.each([
        "https://user:secret@example.org",
        "javascript:alert(1)",
        "http://remote.test",
        "https://example.org?token=secret",
        "https://example.org/#private",
    ])("rejects unsafe public URL %s", (url) => {
        expect(publicRadioUrl(url)).toBeNull();
    });
    it("keeps cache reading independent of API availability and uses exact RPC binding", async () => {
        const http = vi.fn(
            async () =>
                new Response('{"status":"missing","warnings":[]}', {
                    headers: { "content-type": "application/json" },
                }),
        );
        const client = createRadioClient({
            ...options,
            apiUrl: undefined,
            fetch: http,
        });
        expect(client.computeAvailable).toBe(false);
        expect(await client.view(scope, new AbortController().signal)).toEqual({
            status: "missing",
            warnings: [],
        });
        const [url, init] = http.mock.calls[0] as unknown as [
            string,
            RequestInit,
        ];
        expect(url).toContain("55321/rest/v1/rpc/get_scenario_radio_view");
        expect(JSON.parse(init.body as string)).toEqual({
            target_scenario_id: entry,
            target_site_id: project,
            target_view_key: VIEW_KEY,
        });
        expect(new Headers(init.headers).get("Authorization")).toBe(
            "Bearer PRIVATE-JWT",
        );
    });
    it("deduplicates concurrent explicit computes and never sends owner/result fields", async () => {
        let complete!: (response: Response) => void;
        const http = vi.fn<typeof fetch>(
            () =>
                new Promise<Response>((resolve) => {
                    complete = resolve;
                }),
        );
        const client = createRadioClient({ ...options, fetch: http });
        const body = {
            scenario_id: entry,
            source_site_id: project,
            region_id: entry,
            grid_version: GRID_VERSION,
            rx_height_agl_m: 1.5 as const,
        };
        const a = client.compute(scope, body, new AbortController().signal),
            b = client.compute(scope, body, new AbortController().signal);
        expect(a).toBe(b);
        await vi.waitFor(() => expect(http).toHaveBeenCalledTimes(1));
        complete(
            new Response(
                JSON.stringify({
                    request_id: entry,
                    job_id: project,
                    status: "queued",
                    cache_hit: false,
                    view_key: VIEW_KEY,
                    progress: 0.25,
                }),
            ),
        );
        expect((await a).progress).toBe(0.25);
        const init = http.mock.calls[0][1] as RequestInit;
        expect(JSON.parse(init.body as string)).toEqual(body);
        expect(new Headers(init.headers).has("Idempotency-Key")).toBe(true);
        expect(new Headers(init.headers).has("apikey")).toBe(false);
        expect(init.body).not.toMatch(/owner|model|PRIVATE-JWT|coverage/);
    });
    it("rejects wrong owner before download and unsafe/cross-project paths before fetch", async () => {
        const http = vi.fn();
        const client = createRadioClient({ ...options, fetch: http });
        await expect(
            client.view(
                { ...scope, userId: "foreign" },
                new AbortController().signal,
            ),
        ).rejects.toThrow("auth_required");
        const asset: RadioAssetDescriptor = {
            role: "manifest",
            bucket_id: "radio-artifacts",
            object_path: `${entry}/${entry}/a.json`,
            sha256: "a".repeat(64),
            encoded_bytes: 20,
            expanded_bytes: 20,
            mime_type: "application/json",
        };
        await expect(
            client.asset(scope, asset, new AbortController().signal),
        ).rejects.toThrow();
        await expect(
            client.asset(
                scope,
                { ...asset, object_path: `${project}/${entry}/../a.json` },
                new AbortController().signal,
            ),
        ).rejects.toThrow();
        expect(http).not.toHaveBeenCalled();
    });
    it.each([422, 429, 401, 500])(
        "maps HTTP %s to a bounded safe code",
        async (status) => {
            const client = createRadioClient({
                ...options,
                fetch: vi.fn(
                    async () =>
                        new Response("PRIVATE-JWT and internal paths", {
                            status,
                        }),
                ),
            });
            await expect(
                client.status(scope, entry, new AbortController().signal),
            ).rejects.toThrow(
                status === 422
                    ? "unsupported_input"
                    : status === 429
                      ? "quota_exceeded"
                      : status === 401
                        ? "auth_required"
                        : "request_failed",
            );
        },
    );
    it("does not silently switch demo frequency or clamp unsupported TX", () => {
        const site = demoDetail("demo-1").sites[0];
        expect(pilotUnsupported(site, 868100000, "live")).toContain(
            "nicht unterstützt",
        );
        expect(
            pilotUnsupported(
                { ...site, mounting_height_m: 200 },
                869525000,
                "live",
            ),
        ).toContain("TX-Höhe");
        expect(pilotUnsupported(site, 869525000, "demo")).toContain(
            "Demodaten",
        );
    });
});
describe("ephemeral auth-scoped radio resource cache", () => {
    it("purges/cancels/revokes/terminates on owner change and rejects stale puts", () => {
        const cache = new RadioResourceCache();
        cache.changeOwner("owner");
        const own = { ...scope, epoch: cache.epoch };
        const revoke = vi.fn();
        vi.stubGlobal("URL", { revokeObjectURL: revoke });
        const resource = {
            manifest: { entry_id: entry },
            rasterUrl: "blob:private",
        } as RadioResource;
        const controller = cache.controller(),
            worker = { terminate: vi.fn() } as unknown as Worker;
        cache.trackWorker(worker);
        expect(cache.put(own, resource)).toBe(true);
        expect(cache.get(own, entry)).toBe(resource);
        cache.put(own, resource);
        expect(revoke).not.toHaveBeenCalled();
        cache.changeOwner("foreign");
        expect(controller.signal.aborted).toBe(true);
        expect(worker.terminate).toHaveBeenCalledOnce();
        expect(revoke).toHaveBeenCalledWith("blob:private");
        expect(cache.get(own, entry)).toBeUndefined();
        expect(cache.put(own, resource)).toBe(false);
        vi.unstubAllGlobals();
    });
    it("expires private buffers and never shares entries across projects", () => {
        const cache = new RadioResourceCache();
        cache.changeOwner("owner");
        const own = { ...scope, epoch: cache.epoch };
        const resource = { manifest: { entry_id: entry } } as RadioResource;
        cache.put(own, resource);
        expect(cache.get({ ...own, projectId: entry }, entry)).toBeUndefined();
        expect(cache.get(own, entry, Date.now() + 300001)).toBeUndefined();
    });
});
