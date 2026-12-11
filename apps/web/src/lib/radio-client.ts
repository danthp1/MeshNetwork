import { supabase } from "./supabase";
import {
    FREQUENCY_HZ,
    MAX_METADATA_BYTES,
    VIEW_KEY,
    validateAssetDescriptor,
    validateCoverageRequest,
    validateCoverageResponse,
    validateRadioView,
    type CoverageRequest,
    type CoverageResponse,
    type RadioAssetDescriptor,
    type RadioView,
} from "./radio-contract";
import {
    RadioError,
    decodeManifest,
    decodeVector,
    readBounded,
    parseJson,
    verifyBytes,
    validatePng,
    type RadioResource,
} from "./radio-artifacts";
import {
    rawMask,
    visibleRawGrid,
    type RawGrid,
    type RadioVectors,
} from "./radio-display";
import type { Site } from "./types";

export function publicRadioUrl(value: string | undefined): string | null {
    if (!value) return null;
    try {
        const url = new URL(value);
        if (
            url.username ||
            url.password ||
            url.search ||
            url.hash ||
            !["https:", "http:"].includes(url.protocol) ||
            (url.protocol === "http:" &&
                !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
        )
            return null;
        return url.href.replace(/\/$/, "");
    } catch {
        return null;
    }
}
export function pilotUnsupported(
    site: Site | undefined,
    frequency: number,
    mode: "live" | "demo",
): string | null {
    if (mode === "demo") return "Demodaten · keine CNN-Berechnung";
    if (frequency !== FREQUENCY_HZ)
        return "Frequenz nicht unterstützt · Pilot nur 869,525 MHz (kein automatischer Profilwechsel)";
    if (!site || site.mounting_height_m === null)
        return "Montagehöhe unbekannt";
    if (site.mounting_height_m < 5 || site.mounting_height_m > 150)
        return "TX-Höhe nicht unterstützt · 5–150 m über Grund erforderlich";
    return null;
}
type ClientOptions = {
    storageUrl: string;
    publishableKey: string;
    apiUrl?: string;
    cacheEnabled?: boolean;
    fetch?: typeof fetch;
    session: () => Promise<{ userId: string; token: string } | null>;
};
export type RadioScope = {
    userId: string;
    projectId: string;
    scenarioId: string;
    sourceSiteId: string;
    epoch: number;
};
/** All credentials and authenticated request headers live only in this closure. */
export function createRadioClient(options: ClientOptions) {
    const base = publicRadioUrl(options.storageUrl),
        api = publicRadioUrl(options.apiUrl),
        http = options.fetch ?? fetch,
        cacheAvailable = Boolean(base) && options.cacheEnabled !== false;
    const computes = new Map<string, Promise<CoverageResponse>>();
    async function authorized(
        scope: RadioScope,
        url: string,
        init: RequestInit = {},
        includePublishableKey = true,
    ): Promise<Response> {
        const session = await options.session();
        init.signal?.throwIfAborted();
        if (!session || session.userId !== scope.userId)
            throw new RadioError("auth_required");
        const headers = new Headers(init.headers);
        headers.set("Authorization", `Bearer ${session.token}`);
        if (includePublishableKey)
            headers.set("apikey", options.publishableKey);
        try {
            return await http(url, {
                ...init,
                headers,
                cache: "no-store",
                credentials: "omit",
                redirect: "error",
            });
        } catch (error) {
            if (init.signal?.aborted) throw error;
            throw new RadioError("network_unavailable");
        }
    }
    async function view(
        scope: RadioScope,
        signal: AbortSignal,
    ): Promise<RadioView> {
        if (options.cacheEnabled === false)
            throw new RadioError("compute_unavailable");
        if (!base) throw new RadioError("network_unavailable");
        const response = await authorized(
            scope,
            `${base}/rest/v1/rpc/get_scenario_radio_view`,
            {
                method: "POST",
                signal,
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    target_scenario_id: scope.scenarioId,
                    target_site_id: scope.sourceSiteId,
                    target_view_key: VIEW_KEY,
                }),
            },
        );
        const value = parseJson(
            await readBounded(response, MAX_METADATA_BYTES, signal),
        );
        // Foreign/missing bindings deliberately reveal the same empty result.
        return value === null
            ? { status: "missing", warnings: [] }
            : validateRadioView(value);
    }
    async function asset(
        scope: RadioScope,
        descriptor: RadioAssetDescriptor,
        signal: AbortSignal,
    ): Promise<ArrayBuffer> {
        if (options.cacheEnabled === false)
            throw new RadioError("compute_unavailable");
        if (!base) throw new RadioError("network_unavailable");
        const checked = validateAssetDescriptor(descriptor, {
            project_id: scope.projectId,
        });
        const path = checked.object_path
            .split("/")
            .map(encodeURIComponent)
            .join("/");
        const response = await authorized(
            scope,
            `${base}/storage/v1/object/authenticated/radio-artifacts/${path}`,
            { signal },
        );
        const mime = response.headers.get("content-type")?.split(";")[0].trim();
        if (
            mime !== checked.mime_type ||
            (response.headers.get("content-encoding") &&
                response.headers.get("content-encoding") !== "identity")
        ) {
            await response.body?.cancel();
            throw new RadioError("artifact_invalid");
        }
        const bytes = await readBounded(
            response,
            checked.encoded_bytes,
            signal,
        );
        await verifyBytes(bytes, checked);
        signal.throwIfAborted();
        return bytes;
    }
    async function resource(
        scope: RadioScope,
        pointer: RadioView,
        signal: AbortSignal,
    ): Promise<RadioResource> {
        if (
            pointer.status !== "ready" ||
            !pointer.entry_id ||
            !pointer.manifest_asset
        )
            throw new RadioError("artifact_invalid");
        const start = performance.now();
        validateAssetDescriptor(pointer.manifest_asset, {
            project_id: scope.projectId,
            entry_id: pointer.entry_id,
        });
        const bytes = await asset(scope, pointer.manifest_asset, signal);
        const manifest = decodeManifest(bytes, {
            project_id: scope.projectId,
            entry_id: pointer.entry_id,
        });
        // Context hash and stage input hash are intentionally NOT compared. Producer site UUID may differ.
        const values = new Map<string, ArrayBuffer>();
        const roles = new Set<string>();
        for (const descriptor of manifest.assets) {
            if (roles.has(descriptor.role))
                throw new RadioError("artifact_invalid"); // Pilot LOD0 only; no ambiguous chunk selection.
            if (descriptor.lod && descriptor.lod !== manifest.display?.lod)
                throw new RadioError("artifact_invalid");
            roles.add(descriptor.role);
        }
        // Bound network/verification concurrency and cancel siblings on failure.
        // No partial resource or blob URL is published before all assets pass.
        const downloads = new AbortController();
        const downloadSignal = AbortSignal.any([signal, downloads.signal]);
        let next = 0;
        try {
            await Promise.all(
                Array.from(
                    { length: Math.min(4, manifest.assets.length) },
                    async () => {
                        while (next < manifest.assets.length) {
                            downloadSignal.throwIfAborted();
                            const descriptor = manifest.assets[next++];
                            values.set(
                                descriptor.role,
                                await asset(scope, descriptor, downloadSignal),
                            );
                        }
                    },
                ),
            );
        } catch (error) {
            downloads.abort();
            throw error;
        }
        signal.throwIfAborted();
        const raw = decodeVector(
            values.get("raw_grid")!,
            "raw_grid",
            manifest,
        ) as RawGrid;
        const classes = decodeVector(
            values.get("classes")!,
            "classes",
            manifest,
        ) as RadioVectors;
        const contours = decodeVector(
            values.get("contours")!,
            "contours",
            manifest,
        ) as RadioVectors;
        const masks = new Uint8Array(values.get("mask")!);
        if (masks.byteLength !== 4800) throw new RadioError("artifact_invalid");
        for (let i = 0; i < 1600; i++)
            if (
                masks[i * 3] > 5 ||
                masks[i * 3 + 1] > 1 ||
                masks[i * 3 + 2] > 3
            )
                throw new RadioError("artifact_invalid");
        for (const { properties: p } of raw.features) {
            const i = (p.row * 40 + p.column) * 3;
            if (
                p.geometry !== masks[i] ||
                p.domain !== masks[i + 1] ||
                p.reference !== masks[i + 2]
            )
                throw new RadioError("artifact_invalid");
        }
        let rasterUrl: string | undefined;
        const raster = values.get("smooth_raster");
        if (raster) {
            validatePng(
                raster,
                manifest.assets.find((a) => a.role === "smooth_raster")!
                    .expanded_bytes,
            );
            signal.throwIfAborted();
            rasterUrl = URL.createObjectURL(
                new Blob([raster], { type: "image/png" }),
            );
        }
        return {
            manifest,
            raw,
            visible: visibleRawGrid(raw),
            masked: rawMask(raw),
            classes,
            contours,
            rasterUrl,
            bytes:
                bytes.byteLength +
                [...values.values()].reduce((n, b) => n + b.byteLength, 0),
            loadMs: performance.now() - start,
        };
    }
    async function apiCall(
        scope: RadioScope,
        suffix: string,
        method: string,
        signal: AbortSignal,
        body?: CoverageRequest,
        key?: string,
    ): Promise<CoverageResponse> {
        if (!api || !cacheAvailable)
            throw new RadioError("compute_unavailable");
        const response = await authorized(
            scope,
            `${api}/v1/radio/coverage-requests${suffix}`,
            {
                method,
                signal,
                headers: {
                    "Content-Type": "application/json",
                    ...(key ? { "Idempotency-Key": key } : {}),
                },
                ...(body
                    ? { body: JSON.stringify(validateCoverageRequest(body)) }
                    : {}),
            },
            false,
        );
        if (!response.ok) {
            await response.body?.cancel();
            throw new RadioError(
                response.status === 401 || response.status === 403
                    ? "auth_required"
                    : response.status === 422
                      ? "unsupported_input"
                      : response.status === 429
                        ? "quota_exceeded"
                        : "request_failed",
            );
        }
        return validateCoverageResponse(
            parseJson(await readBounded(response, MAX_METADATA_BYTES, signal)),
        );
    }
    return {
        cacheAvailable,
        computeAvailable: Boolean(api) && cacheAvailable,
        view,
        asset,
        resource,
        compute(
            scope: RadioScope,
            body: CoverageRequest,
            signal: AbortSignal,
        ): Promise<CoverageResponse> {
            const checked = validateCoverageRequest(body),
                key = `${scope.userId}:${scope.epoch}:${scope.projectId}:${JSON.stringify(checked)}`;
            const pending = computes.get(key);
            if (pending) return pending;
            const promise = apiCall(
                scope,
                "",
                "POST",
                signal,
                checked,
                crypto.randomUUID(),
            ).finally(() => computes.delete(key));
            computes.set(key, promise);
            return promise;
        },
        status(scope: RadioScope, id: string, signal: AbortSignal) {
            if (!/^[0-9a-f-]{36}$/.test(id))
                throw new RadioError("request_failed");
            return apiCall(scope, `/${id}`, "GET", signal);
        },
        cancel(scope: RadioScope, id: string, signal: AbortSignal) {
            if (!/^[0-9a-f-]{36}$/.test(id))
                throw new RadioError("request_failed");
            return apiCall(scope, `/${id}`, "DELETE", signal);
        },
    };
}
export type RadioClient = ReturnType<typeof createRadioClient>;
export const radioClient = createRadioClient({
    storageUrl: import.meta.env.VITE_SUPABASE_URL ?? "",
    publishableKey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? "",
    apiUrl: import.meta.env.VITE_RADIO_API_URL,
    cacheEnabled: import.meta.env.VITE_RADIO_CACHE_ENABLED !== "0",
    session: async () => {
        const session = (await supabase?.auth.getSession())?.data.session;
        return session
            ? { userId: session.user.id, token: session.access_token }
            : null;
    },
});

/** Bounded, auth-epoch/project/entry scoped memory; never persistent or in Redux. */
export class RadioResourceCache {
    private entries = new Map<
        string,
        { resource: RadioResource; expires: number }
    >();
    private controllers = new Set<AbortController>();
    private workers = new Set<Worker>();
    private owner: string | null = null;
    private generation = 0;
    get epoch() {
        return this.generation;
    }
    changeOwner(owner: string | null): void {
        if (this.owner !== owner) {
            this.purge();
            this.owner = owner;
        }
    }
    controller(): AbortController {
        const controller = new AbortController();
        this.controllers.add(controller);
        return controller;
    }
    release(controller: AbortController): void {
        this.controllers.delete(controller);
    }
    trackWorker(worker: Worker): void {
        this.workers.add(worker);
    }
    key(scope: RadioScope, entry: string): string {
        return `${scope.userId}:${scope.epoch}:${scope.projectId}:${entry}`;
    }
    get(
        scope: RadioScope,
        entry: string,
        now = Date.now(),
    ): RadioResource | undefined {
        const key = this.key(scope, entry),
            item = this.entries.get(key);
        if (!item) return undefined;
        if (
            item.expires <= now ||
            scope.epoch !== this.generation ||
            scope.userId !== this.owner
        ) {
            this.drop(key);
            return undefined;
        }
        this.entries.delete(key);
        this.entries.set(key, item);
        return item.resource;
    }
    put(scope: RadioScope, resource: RadioResource): boolean {
        if (scope.epoch !== this.generation || scope.userId !== this.owner) {
            this.revoke(resource);
            return false;
        }
        const key = this.key(scope, resource.manifest.entry_id);
        if (this.entries.get(key)?.resource === resource) return true;
        this.drop(key);
        this.entries.set(key, { resource, expires: Date.now() + 300000 });
        while (this.entries.size > 4)
            this.drop(this.entries.keys().next().value!);
        return true;
    }
    revoke(resource: RadioResource): void {
        if (resource.rasterUrl) URL.revokeObjectURL(resource.rasterUrl);
    }
    private drop(key: string): void {
        const item = this.entries.get(key);
        if (item) this.revoke(item.resource);
        this.entries.delete(key);
    }
    purge(): void {
        this.generation++;
        for (const controller of this.controllers) controller.abort();
        this.controllers.clear();
        for (const worker of this.workers) worker.terminate();
        this.workers.clear();
        for (const key of this.entries.keys()) this.drop(key);
    }
}
export const radioResources = new RadioResourceCache();
