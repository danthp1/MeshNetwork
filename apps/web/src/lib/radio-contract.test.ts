/// <reference types="node" />
import { webcrypto } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import fixtureSource from "../../../../docs/contracts/radio-cache-v1.fixture.json?raw";
import * as c from "./radio-contract";

// Synthetic descriptors only; these paths/hashes do not name real stored blobs.
const fixture = JSON.parse(fixtureSource) as c.RadioCacheManifest;
beforeAll(() => {
    Object.defineProperty(globalThis, "crypto", {
        value: webcrypto,
        configurable: true,
    });
});
const fresh = () => structuredClone(fixture);
const lInputs = () => ({
    project_id: fixture.project_id,
    p_key: "a".repeat(64),
    profiles_sha256: "a".repeat(64),
    features_sha256: "b".repeat(64),
    model_graph_sha256: c.MODEL_GRAPH_SHA256,
    feature_contract_version: c.FEATURE_CONTRACT_VERSION,
    runtime_output_version: c.RUNTIME_OUTPUT_VERSION,
});
const pInputs = () => ({
    project_id: fixture.project_id,
    g_key: "a".repeat(64),
    transmitter: fresh().transmitter!,
    receiver: fresh().receiver!,
    grid: fresh().grid,
    frequency_hz: c.FREQUENCY_HZ,
    antenna_pattern: "isotropic",
    feature_contract_version: c.FEATURE_CONTRACT_VERSION,
    mask_sha256: "a".repeat(64),
});

describe("radio cache v1", () => {
    it("validates the shared synthetic manifest", () => {
        expect(c.validateManifest(fresh())).toEqual(fixture);
    });
    it("distinguishes opaque DB identity from local physical content hashes", () => {
        expect(fixture.identity_protocol).toBe(c.LOCAL_IDENTITY_PROTOCOL);
        const legacy = fresh();
        delete legacy.identity_protocol;
        expect(c.validateManifest(legacy)).toEqual(legacy);
        const db = {
            ...fresh(),
            identity_protocol: c.DB_IDENTITY_PROTOCOL,
            cache_key: "d".repeat(64),
            input_sha256: "e".repeat(64),
        };
        expect(c.validateManifest(db)).toEqual(db);
    });
    it("hydrates completed L runtime inputs without P arrays or DB-key equality", async () => {
        const inputs = lInputs(),
            m = {
                ...fresh(),
                identity_protocol: c.DB_IDENTITY_PROTOCOL,
                cache_key: "d".repeat(64),
                input_sha256: "e".repeat(64),
                runtime_inputs: inputs,
            };
        expect(c.validateRuntimeInputs("L", inputs, m.project_id)).toEqual(
            inputs,
        );
        expect(c.validateManifest(m).runtime_inputs).toEqual(inputs);
        expect(await c.cacheKey("L", inputs)).not.toBe(m.cache_key);
        expect(inputs.profiles_sha256).toBe("a".repeat(64));
        expect(fixture.runtime_inputs).toBeUndefined();
        expect(c.MAX_RUNTIME_INPUT_BYTES).toBe(8192);
    });
    it.each([
        { project_id: "22222222-2222-4222-8222-222222222222" },
        { profiles_sha256: "not-a-hash" },
        { features_sha256: [] },
        { runtime_output_version: "future" },
        { token: "secret" },
        { profiles: [[1, 2, 3]] },
        { padding: Array(9).fill("x".repeat(1000)) },
    ])(
        "rejects invalid runtime input scope/hash/type/arrays/size %j",
        (extra) => {
            const inputs = { ...lInputs(), ...extra };
            expect(() =>
                c.validateRuntimeInputs("L", inputs, fixture.project_id),
            ).toThrow();
            expect(() =>
                c.validateManifest({ ...fresh(), runtime_inputs: inputs }),
            ).toThrow();
        },
    );
    it.each(["G", "P", "D"] as const)(
        "validates small %s producer inputs with the cacheKey schema",
        async (kind) => {
            const inputs =
                kind === "P"
                    ? pInputs()
                    : kind === "G"
                      ? {
                            project_id: fixture.project_id,
                            grid: fixture.grid,
                            source_hashes: fixture.source_hashes,
                            geometry_version: "geometry-v1",
                            halo_m: 0,
                            vertical_datum: "datum-v1",
                            height_assumption_m: 12,
                            material_version: "material-v1",
                            terrain_sampling_version: "triangles-v1",
                            roof_raster_size: 400,
                        }
                      : {
                            project_id: fixture.project_id,
                            l_key: "a".repeat(64),
                            model_metadata_sha256: c.MODEL_METADATA_SHA256,
                            budget_db: c.EVALUATION_BUDGET_DB,
                            threshold: c.COVERAGE_THRESHOLD,
                            mask_policy_version: c.MASK_POLICY_VERSION,
                            mask_sha256: "a".repeat(64),
                            hardware_snapshot: {
                                profile_id: fixture.entry_id,
                                tx_power_dbm: 14,
                                tx_gain_dbi: 0,
                                rx_gain_dbi: 0,
                                tx_cable_loss_db: 0,
                                rx_cable_loss_db: 0,
                                receiver_sensitivity_dbm: -126.52059991327963,
                                minimum_margin_db: 10,
                            },
                        };
            expect(
                c.validateRuntimeInputs(kind, inputs, fixture.project_id),
            ).toEqual(inputs);
            expect(await c.cacheKey(kind, inputs)).toMatch(/^[0-9a-f]{64}$/);
        },
    );
    it.each([null, "postgres-jsonb-v1", "future", 1])(
        "rejects unknown identity protocol %s",
        (protocol) => {
            expect(() =>
                c.validateManifest({ ...fresh(), identity_protocol: protocol }),
            ).toThrow("identity protocol");
        },
    );
    it("keeps the producer site UUID as audit metadata, not P/L physical identity", async () => {
        const data = pInputs(),
            before = await c.cacheKey("P", data);
        const changed = structuredClone(data);
        changed.transmitter.source_site_id = fixture.entry_id;
        const after = await c.cacheKey("P", changed);
        expect(after).toBe(before);
        expect(await c.cacheKey("L", { ...lInputs(), p_key: before })).toBe(
            await c.cacheKey("L", { ...lInputs(), p_key: after }),
        );
        expect(data.transmitter.source_site_id).not.toBe(
            changed.transmitter.source_site_id,
        );
        changed.project_id = fixture.entry_id;
        expect(await c.cacheKey("P", changed)).not.toBe(before);
        changed.transmitter.source_site_id = "not-a-uuid";
        await expect(c.cacheKey("P", changed)).rejects.toThrow();
    });
    it("requires D parent for DB-published V, retaining local-only L-parent V", () => {
        const m = fresh();
        m.kind = "V";
        m.model_metadata_sha256 = c.MODEL_METADATA_SHA256;
        m.parents[0].kind = "D";
        m.assets = [
            m.assets[1],
            ...(["raw_grid", "classes", "contours"] as const).map((role) => ({
                role,
                bucket_id: "radio-artifacts" as const,
                object_path: `${m.project_id}/${m.entry_id}/${role}.json`,
                sha256: "a".repeat(64),
                encoded_bytes: 512,
                expanded_bytes: 512,
                mime_type: "application/geo+json",
            })),
        ];
        m.derivation = {
            budget_db: c.EVALUATION_BUDGET_DB,
            threshold: c.COVERAGE_THRESHOLD,
            operating_point_budget_validated: true,
            mask_policy_version: c.MASK_POLICY_VERSION,
            hardware_snapshot_sha256: "a".repeat(64),
            mask_sha256: "b".repeat(64),
        };
        m.display = {
            legend_version: c.LEGEND_VERSION,
            renderer_version: "display-v1",
            lod: 0,
            loss_min_db: 65,
            loss_max_db: 160,
            contour_interval_db: 5,
            vector_crs: "EPSG:4326",
        };
        m.identity_protocol = c.DB_IDENTITY_PROTOCOL;
        m.runtime_inputs = {
            project_id: m.project_id,
            numeric_key: "a".repeat(64),
            numeric_kind: "D",
            legend_version: c.LEGEND_VERSION,
            renderer_version: "display-v1",
            lod: 0,
            mask_sha256: "b".repeat(64),
        };
        expect(c.validateManifest(m)).toEqual(m);
        m.parents[0].kind = "L";
        delete m.derivation;
        expect(() => c.validateManifest(m)).toThrow("DB V requires D parent");
        m.identity_protocol = c.LOCAL_IDENTITY_PROTOCOL;
        m.runtime_inputs.numeric_kind = "L";
        expect(c.validateManifest(m)).toEqual(m);
        m.runtime_inputs.numeric_kind = "D";
        expect(() => c.validateManifest(m)).toThrow(
            "Runtime V parent kind mismatch",
        );
    });
    it("has exact Python-compatible canonical numbers/order/zeros", async () => {
        expect(c.canonicalJson({ b: 1.5, a: 1, zero: -0 })).toBe(
            '{"a":{"$f64":"3ff0000000000000"},"b":{"$f64":"3ff8000000000000"},"zero":{"$f64":"0000000000000000"}}',
        );
        expect(await c.canonicalHash({ x: 1 })).toBe(
            await c.canonicalHash({ x: 1.0 }),
        );
        const data = lInputs();
        expect(await c.canonicalHash({ x: 1 })).toBe(
            "9b217ca1f080a89a28e3965c68769298fc03768341931db07638e2d898895b26",
        );
        expect(await c.cacheKey("L", data)).toBe(
            "bd5278e5db7ee15fc302f45134b3912b1bb1a9ef65faca0461cf023fdb32cb9e",
        );
        expect(await c.cacheKey("L", data)).toBe(
            await c.cacheKey(
                "L",
                Object.fromEntries(Object.entries(data).reverse()),
            ),
        );
    });
    it("preserves exact TX/own-roof/grid/height and project identity", async () => {
        const data = pInputs(),
            before = await c.cacheKey("P", data);
        for (const field of ["easting_m", "northing_m"] as const) {
            const changed = structuredClone(data);
            changed.transmitter[field] += 0.01;
            expect(await c.cacheKey("P", changed)).not.toBe(before);
        }
        for (const mutation of [
            (d: ReturnType<typeof pInputs>) => {
                d.transmitter.source_building_sha256 = "c".repeat(64);
            },
            (d: ReturnType<typeof pInputs>) => {
                d.receiver.height_agl_m = 4;
            },
            (d: ReturnType<typeof pInputs>) => {
                d.grid.origin_easting_m += 0.01;
            },
            (d: ReturnType<typeof pInputs>) => {
                d.transmitter.height_agl_m += 0.01;
                d.transmitter.absolute_elevation_m += 0.01;
            },
            (d: ReturnType<typeof pInputs>) => {
                d.project_id = fixture.entry_id;
            },
        ]) {
            const changed = structuredClone(data);
            mutation(changed);
            expect(await c.cacheKey("P", changed)).not.toBe(before);
        }
    });
    it("keeps budget/metadata/threshold/hardware/display out of L", async () => {
        const data = lInputs(),
            before = await c.cacheKey("L", data);
        expect(await c.cacheKey("L", data)).toBe(before);
        for (const name of [
            "budget_db",
            "threshold",
            "hardware_snapshot",
            "model_metadata_sha256",
            "theme",
            "token",
        ])
            await expect(
                c.cacheKey("L", { ...data, [name]: 1 }),
            ).rejects.toThrow("Unknown");
        const d = {
            project_id: fixture.project_id,
            l_key: before,
            model_metadata_sha256: c.MODEL_METADATA_SHA256,
            hardware_snapshot: {
                profile_id: fixture.entry_id,
                tx_power_dbm: 14,
                tx_gain_dbi: 0,
                rx_gain_dbi: 0,
                tx_cable_loss_db: 0,
                rx_cable_loss_db: 0,
                receiver_sensitivity_dbm: -126.52059991327963,
                minimum_margin_db: 10,
            },
            budget_db: c.EVALUATION_BUDGET_DB,
            threshold: c.COVERAGE_THRESHOLD,
            mask_policy_version: c.MASK_POLICY_VERSION,
            mask_sha256: "a".repeat(64),
        };
        expect(await c.cacheKey("D", d)).not.toBe(
            await c.cacheKey("D", { ...d, budget_db: 120 }),
        );
        const v = {
            project_id: fixture.project_id,
            numeric_key: before,
            numeric_kind: "L",
            legend_version: c.LEGEND_VERSION,
            renderer_version: "display-v1",
            lod: 0,
            mask_sha256: "a".repeat(64),
        };
        expect(await c.cacheKey("V", v)).not.toBe(
            await c.cacheKey("V", { ...v, lod: 1 }),
        );
    });
    it.each([NaN, Infinity, -Infinity, 2 ** 53])(
        "rejects invalid finite JSON %s",
        (value) => {
            expect(() => c.canonicalJson({ x: value })).toThrow();
        },
    );
    it.each([0, 1.4, 2, 8.1, 20, NaN])(
        "rejects unsupported RX %s, never clamps",
        (height) => {
            expect(() =>
                c.validateReceiver({
                    ...fixture.receiver,
                    height_agl_m: height,
                }),
            ).toThrow();
        },
    );
    it.each(["frequency_hz", "antenna_pattern", "feature_contract_version"])(
        "rejects unsupported radio %s",
        async (field) => {
            await expect(
                c.cacheKey("P", { ...pInputs(), [field]: "unsupported" }),
            ).rejects.toThrow();
        },
    );
    it.each([
        ["epsg", 4326],
        ["rows", 41],
        ["cell_size_m", 100],
        ["origin_easting_m", NaN],
        ["origin_northing_m", 0],
        ["corner_order", "sw_se_ne_nw"],
        ["row_order", "north_to_south"],
    ])("rejects invalid grid %s", (field, value) => {
        expect(() =>
            c.validateGrid({ ...fixture.grid, [field as string]: value }),
        ).toThrow();
    });
    it.each([
        ["bucket_id", "public"],
        ["object_path", "../secret"],
        ["encoded_bytes", c.MAX_ASSET_BYTES + 1],
        ["expanded_bytes", 2 ** 40],
        ["sha256", "A".repeat(64)],
        ["dtype", "float64"],
        ["shape", [1600, 1600, 1600, 1600]],
        ["mime_type", "text/html"],
        ["order", "F"],
        ["url", "https://example.test"],
    ])("rejects unsafe asset %s", (field, value) => {
        expect(() =>
            c.validateAssetDescriptor({
                ...fixture.assets[0],
                [field as string]: value,
            }),
        ).toThrow();
    });
    it("rejects cross-project assets and unpublished manifests", () => {
        expect(() =>
            c.validateAssetDescriptor(fixture.assets[0], {
                project_id: fixture.entry_id,
            }),
        ).toThrow("Cross-project");
        const manifest: c.RadioAssetDescriptor = {
            role: "manifest",
            bucket_id: "radio-artifacts",
            object_path: `${fixture.project_id}/${fixture.entry_id}/manifest.json`,
            sha256: "a".repeat(64),
            encoded_bytes: 4096,
            expanded_bytes: 4096,
            mime_type: "application/json",
            encoding: "json",
        };
        const ready = {
            status: "ready",
            entry_id: fixture.entry_id,
            manifest_asset: manifest,
            warnings: [],
        };
        expect(c.validateRadioView(ready).status).toBe("ready");
        const rpc = {
            ...ready,
            input_sha256: "f".repeat(64),
            manifest_asset: { ...manifest, id: fixture.entry_id },
        };
        expect(c.validateRadioView(rpc)).toEqual(rpc);
        expect(rpc.input_sha256).not.toBe(fixture.input_sha256); // Current DB context is not the artifact stage snapshot.
        expect(() =>
            c.validateRadioView({ ...rpc, input_sha256: "not-a-hash" }),
        ).toThrow();
        expect(() =>
            c.validateRadioView({
                ...ready,
                manifest_asset: { ...manifest, id: "bad-uuid" },
            }),
        ).toThrow();
        for (const extra of [
            { dtype: "float32" },
            { dtype: "<f4" },
            { encoding: "identity" },
            { chunk_index: 0 },
        ])
            expect(() =>
                c.validateAssetDescriptor({ ...fixture.assets[0], ...extra }),
            ).toThrow(); // DB registration fields require explicit mapping, never a layout reinterpretation.
        expect(
            c.validateRadioView({ status: "missing", warnings: [] }).status,
        ).toBe("missing");
        expect(() =>
            c.validateRadioView({ ...ready, status: "building" }),
        ).toThrow();
        expect(() =>
            c.validateRadioView({ status: "ready", warnings: [] }),
        ).toThrow();
    });
    it("rejects false publication/parent/model claims", () => {
        for (const mutation of [
            (m: c.RadioCacheManifest) => {
                (m as unknown as Record<string, unknown>).field_validated =
                    true;
            },
            (m: c.RadioCacheManifest) => {
                m.model_graph_sha256 = "c".repeat(64);
            },
            (m: c.RadioCacheManifest) => {
                m.model_metadata_sha256 = "c".repeat(64);
            },
            (m: c.RadioCacheManifest) => {
                m.parents = [];
            },
            (m: c.RadioCacheManifest) => {
                m.parents[0].kind = "G";
            },
            (m: c.RadioCacheManifest) => {
                m.assets.push(structuredClone(m.assets[0]));
            },
            (m: c.RadioCacheManifest) => {
                m.assets = m.assets.slice(1);
            },
        ]) {
            const m = fresh();
            mutation(m);
            expect(() => c.validateManifest(m)).toThrow();
        }
    });
    it("enforces exact budget validity and raw-feature bounds without normalization", () => {
        expect(c.isValidatedBudget(c.EVALUATION_BUDGET_DB + 0.5e-6)).toBe(true);
        expect(c.isValidatedBudget(c.EVALUATION_BUDGET_DB + 2e-6)).toBe(false);
        const features = c.FEATURE_NAMES.map(
            (name) =>
                (c.FEATURE_BOUNDS[name][0] + c.FEATURE_BOUNDS[name][1]) / 2,
        );
        expect(c.featureDomainReasons(features)).toEqual([]);
        features[2] = 151;
        expect(c.featureDomainReasons(features)).toEqual(["tx_height_agl_m"]);
        features[0] = NaN;
        expect(() => c.featureDomainReasons(features)).toThrow();
    });
    it("has deterministic cell IDs and independent reference/domain masks", async () => {
        expect(await c.cellId(fixture.grid, 0, 0)).toBe(
            "a2a4ffa052a61086ccf2ebfdadb962885bab85e2d6b0f9b9c98d9eb905a74c32",
        );
        expect(await c.cellId(fixture.grid, 0, 0)).not.toBe(
            await c.cellId(fixture.grid, 1, 0),
        );
        await expect(c.cellId(fixture.grid, 40, 0)).rejects.toThrow();
        const data = new ArrayBuffer(c.COEFFICIENT_BYTES),
            masks = new ArrayBuffer(c.MASK_BYTES),
            view = new DataView(data),
            states = new Uint8Array(masks);
        for (let cell = 0; cell < 1600; cell++) {
            view.setFloat32((cell * 3 + 1) * 4, 0.8, true);
            view.setFloat32((cell * 3 + 2) * 4, 4, true);
        }
        expect(() => c.validateCoefficientBuffers(data, masks)).not.toThrow(); // No reference != no inference.
        view.setFloat32(0, NaN, true);
        expect(() => c.validateCoefficientBuffers(data, masks)).toThrow(
            "NaN on valid",
        );
        states[0] = c.GeometryMask.NO_DATA;
        states[1] = c.DomainMask.OOD;
        expect(() => c.validateCoefficientBuffers(data, masks)).not.toThrow();
        states[2] = 4;
        expect(() => c.validateCoefficientBuffers(data, masks)).toThrow(
            "mask code",
        );
        states[2] = 0;
        view.setFloat32(0, Infinity, true);
        expect(() => c.validateCoefficientBuffers(data, masks)).toThrow(
            "Infinite",
        );
    });
    it("bounds requests/statuses and rejects invented trusted fields", () => {
        const request = {
            scenario_id: fixture.entry_id,
            source_site_id: fixture.entry_id,
            region_id: fixture.entry_id,
            rx_height_agl_m: 1.5,
            grid_version: c.GRID_VERSION,
        };
        expect(c.validateCoverageRequest(request)).toEqual(request);
        for (const extra of [
            { owner_id: fixture.project_id },
            { features: [] },
            { budget_preview_db: 146 },
            { rx_height_agl_m: 4 },
        ])
            expect(() =>
                c.validateCoverageRequest({ ...request, ...extra }),
            ).toThrow();
        const response = {
            request_id: fixture.entry_id,
            job_id: fixture.entry_id,
            status: "complete",
            cache_hit: true,
            view_key: c.VIEW_KEY,
            result_entry_id: fixture.entry_id,
            progress: 1,
        };
        expect(c.validateCoverageResponse(response)).toEqual(response);
        for (const extra of [
            { status: "succeeded" },
            { progress: 2 },
            { token: "secret" },
        ])
            expect(() =>
                c.validateCoverageResponse({ ...response, ...extra }),
            ).toThrow();
    });
});
