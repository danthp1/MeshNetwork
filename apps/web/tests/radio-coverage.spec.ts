import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { deflateSync } from "node:zlib";
import { demoDetail } from "../src/lib/demo";
import {
    EVALUATION_BUDGET_DB,
    MODEL_METADATA_SHA256,
    VIEW_KEY,
} from "../src/lib/radio-contract";

// Small, explicitly SYNTHETIC display fixture. No real inference, field data or RLS proof.
function syntheticFixture() {
    const m = JSON.parse(
        readFileSync(
            "../../docs/contracts/radio-cache-v1.fixture.json",
            "utf8",
        ),
    );
    const detail = demoDetail("demo-1"),
        scenarioId = "55555555-5555-4555-8555-555555555555",
        siteId = "77777777-7777-4777-8777-777777777777";
    m.kind = "V";
    m.model_metadata_sha256 = MODEL_METADATA_SHA256;
    m.parents[0].kind = "D";
    m.transmitter.easting_m = 391415.3800346331;
    m.transmitter.northing_m = 5818967.452849002;
    m.grid.corners_wgs84 = [
        [13.378811769687822, 52.518995313385155],
        [13.408275440313806, 52.51939531837594],
        [13.408924820887774, 52.50142190651785],
        [13.379473157932926, 52.50102215964941],
    ];
    m.derivation = {
        budget_db: EVALUATION_BUDGET_DB,
        threshold: 0.39,
        operating_point_budget_validated: true,
        mask_policy_version: "strict-model-v1",
        hardware_snapshot_sha256: "a".repeat(64),
        mask_sha256: "b".repeat(64),
    };
    m.display = {
        legend_version: "loss-65-160-5db-v1",
        renderer_version: "SYNTHETIC-test-only",
        lod: 0,
        loss_min_db: 65,
        loss_max_db: 160,
        contour_interval_db: 5,
        vector_crs: "EPSG:4326",
    };
    detail.scenario.id = scenarioId;
    detail.scenario.project_id = m.project_id;
    detail.scenario.name = "Synthetischer CNN-Test";
    detail.scenario.settings.example = false;
    detail.radio_profile.frequency_hz = 869525000;
    detail.scenario.radio_profiles.frequency_hz = 869525000;
    detail.sites = [
        {
            ...detail.sites[0],
            id: siteId,
            name: "Synthetischer Sender",
            location: { type: "Point", coordinates: [13.4, 52.51] },
            mounting_height_m: 10,
            ground_elevation_m: 40,
        },
    ];
    const masks = Buffer.alloc(4800);
    const features = [];
    const point = (r: number, c: number) => [
        13.3794731579 + (c / 40) * 0.02945,
        52.5010221596 + (r / 40) * 0.01797,
    ];
    for (let i = 0; i < 1600; i++) {
        const row = Math.floor(i / 40),
            column = i % 40,
            valid = i < 2;
        masks[i * 3] = valid ? 0 : 2;
        features.push({
            type: "Feature",
            geometry: {
                type: "Polygon",
                coordinates: [
                    [
                        point(row, column),
                        point(row, column + 1),
                        point(row + 1, column + 1),
                        point(row + 1, column),
                        point(row, column),
                    ],
                ],
            },
            properties: {
                cell_id: i.toString(16).padStart(64, "0"),
                row,
                column,
                estimated_path_loss_db: valid
                    ? i === 0
                        ? 80.125
                        : 170.5
                    : null,
                path_found_score: valid ? 0.8 : null,
                scale_db: valid ? 10 : null,
                score: valid ? (i === 0 ? 0.7 : 0.01) : null,
                margin_db: valid ? (i === 0 ? 50 : -40) : null,
                model_criterion: valid ? (i === 0 ? 2 : 1) : 0,
                geometry: valid ? 0 : 2,
                domain: 0,
                reference: 0,
                sampling: "cell_center",
            },
        });
    }
    const assets = new Map<string, { body: Buffer; mime: string }>();
    const collections = {
        raw_grid: { type: "FeatureCollection", features },
        classes: {
            type: "FeatureCollection",
            features: [
                {
                    ...features[0],
                    properties: {
                        model_criterion: 2,
                        reference_confirmed: false,
                        raw_cell_count: 1,
                        sampling: "cell_center",
                    },
                },
            ],
        },
        contours: { type: "FeatureCollection", features: [] },
    };
    m.assets = Object.entries(collections).map(([role, value]) => {
        const body = Buffer.from(JSON.stringify(value)),
            path = `${m.project_id}/${m.entry_id}/${role}.json`;
        assets.set(path, { body, mime: "application/geo+json" });
        return {
            role,
            bucket_id: "radio-artifacts",
            object_path: path,
            sha256: createHash("sha256").update(body).digest("hex"),
            encoded_bytes: body.length,
            expanded_bytes: body.length,
            mime_type: "application/geo+json",
            encoding: "json",
        };
    });
    const maskPath = `${m.project_id}/${m.entry_id}/mask.bin`;
    assets.set(maskPath, { body: masks, mime: "application/octet-stream" });
    m.assets.push({
        role: "mask",
        bucket_id: "radio-artifacts",
        object_path: maskPath,
        sha256: createHash("sha256").update(masks).digest("hex"),
        encoded_bytes: 4800,
        expanded_bytes: 4800,
        mime_type: "application/octet-stream",
        encoding: "binary",
        dtype: "uint8",
        shape: [40, 40, 3],
        order: "C",
    });
    function crc(buffer: Buffer) {
        let crc = 0xffffffff;
        for (const byte of buffer) {
            crc ^= byte;
            for (let j = 0; j < 8; j++)
                crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
        }
        return (crc ^ 0xffffffff) >>> 0;
    }
    function chunk(type: string, bytes: Buffer) {
        const size = Buffer.alloc(4),
            check = Buffer.alloc(4),
            data = Buffer.concat([Buffer.from(type), bytes]);
        size.writeUInt32BE(bytes.length);
        check.writeUInt32BE(crc(data));
        return Buffer.concat([size, data, check]);
    }
    const header = Buffer.alloc(13);
    header.writeUInt32BE(40, 0);
    header.writeUInt32BE(40, 4);
    header[8] = 8;
    header[9] = 6;
    const pixels = Buffer.alloc(40 * 161);
    pixels[39 * 161 + 1] = 40;
    pixels[39 * 161 + 2] = 150;
    pixels[39 * 161 + 3] = 180;
    pixels[39 * 161 + 4] = 190;
    const png = Buffer.concat([
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        chunk("IHDR", header),
        chunk("IDAT", deflateSync(pixels)),
        chunk("IEND", Buffer.alloc(0)),
    ]);
    const pngPath = `${m.project_id}/${m.entry_id}/smooth.png`;
    assets.set(pngPath, { body: png, mime: "image/png" });
    m.assets.push({
        role: "smooth_raster",
        bucket_id: "radio-artifacts",
        object_path: pngPath,
        sha256: createHash("sha256").update(png).digest("hex"),
        encoded_bytes: png.length,
        expanded_bytes: 6400,
        mime_type: "image/png",
        encoding: "png",
    });
    const manifestBytes = Buffer.from(JSON.stringify(m)),
        path = `${m.project_id}/${m.entry_id}/manifest.json`;
    assets.set(path, { body: manifestBytes, mime: "application/json" });
    const pointer = {
        status: "ready",
        entry_id: m.entry_id,
        input_sha256: "e".repeat(64),
        warnings: [],
        manifest_asset: {
            id: randomUUID(),
            role: "manifest",
            bucket_id: "radio-artifacts",
            object_path: path,
            sha256: createHash("sha256").update(manifestBytes).digest("hex"),
            encoded_bytes: manifestBytes.length,
            expanded_bytes: manifestBytes.length,
            mime_type: "application/json",
        },
    };
    return { detail, pointer, assets, scenarioId, siteId };
}

test("SYNTHETIC ONLY: cached CNN raw/smooth controls, georeferenced fallback, export and zero compute", async ({
    page,
}, info) => {
    test.skip(
        process.env.E2E_RADIO_MOCKS !== "1",
        "Run with E2E_RADIO_MOCKS=1; not real RLS evidence",
    );
    const fixture = syntheticFixture(),
        userId = "88888888-8888-4888-8888-888888888888";
    let computes = 0,
        reads = 0;
    const user = {
        id: userId,
        aud: "authenticated",
        role: "authenticated",
        email: "synthetic@example.test",
        user_metadata: {},
        app_metadata: {},
        created_at: new Date().toISOString(),
    };
    await page.addInitScript(
        ({ user }) => {
            const token = `${btoa(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${btoa(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 }))}.SYNTHETIC`;
            localStorage.setItem(
                "sb-127-auth-token",
                JSON.stringify({
                    access_token: token,
                    refresh_token: "SYNTHETIC",
                    expires_in: 3600,
                    expires_at: Math.floor(Date.now() / 1000) + 3600,
                    token_type: "bearer",
                    user,
                }),
            );
        },
        { user },
    );
    await page.route("http://127.0.0.1:5598/**", async (route) => {
        if (route.request().method() === "POST") computes++;
        await route.fulfill({
            status: 500,
            json: { error_code: "synthetic_no_compute" },
        });
    });
    await page.route("http://127.0.0.1:5599/**", async (route) => {
        const url = route.request().url();
        if (url.includes("get_scenario_radio_view")) {
            reads++;
            await route.fulfill({ json: fixture.pointer });
        } else if (url.includes("get_scenario_detail"))
            await route.fulfill({ json: fixture.detail });
        else if (url.includes("/storage/")) {
            const path = decodeURIComponent(
                url.split("/radio-artifacts/")[1] ?? "",
            );
            const asset = fixture.assets.get(path);
            if (asset)
                await route.fulfill({
                    body: asset.body,
                    contentType: asset.mime,
                });
            else await route.fulfill({ status: 404 });
        } else if (url.includes("user_preferences"))
            await route.fulfill({
                json: { theme_mode: "dark", accent_color: "violet" },
            });
        else if (url.includes("/scenarios")) await route.fulfill({ json: [] });
        else if (url.includes("/auth/")) await route.fulfill({ json: user });
        else await route.fulfill({ status: 404 });
    });
    await page.goto(`#/scenarios/${fixture.scenarioId}`);
    await expect(
        page.getByText("Gespeicherte CNN-Modellschätzung", { exact: true }),
    ).toBeVisible();
    await expect(
        page.getByText(/Georeferenzierte Rohdatenvorschau/),
    ).toBeVisible();
    await expect(
        page.getByRole("button", { name: "CNN berechnen" }),
    ).toBeDisabled();
    await expect(
        page.getByText("Rohzelle 1/1 · 80,13 dB", { exact: true }),
    ).toBeVisible();
    await page
        .getByRole("combobox", { name: "CNN-Anzeige" })
        .selectOption("smooth");
    await page.getByLabel("Rohzellenraster").check();
    await page.getByLabel("Rohzellenspalte").fill("2");
    await expect(
        page.getByText(/170,5 dB · über 160 dB/).first(),
    ).toBeVisible();
    await page.getByLabel("Rohzellenspalte").fill("3");
    await expect(
        page.getByText("Rohzelle 1/3 · Unbekannt", { exact: true }),
    ).toBeVisible();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Private Rohdaten CSV" }).click();
    const download = await downloadPromise;
    const csv = readFileSync((await download.path())!, "utf8");
    expect(csv).toContain("80.125,0.8,10,0.7,50");
    expect(csv).toContain(",0,2,,,,,,0,2,0,0");
    await page.getByRole("tab", { name: "Funkprofil" }).click();
    await page.getByRole("tab", { name: "Übersicht" }).click();
    await page.reload();
    await expect(
        page.getByText("Gespeicherte CNN-Modellschätzung", { exact: true }),
    ).toBeVisible();
    expect(computes).toBe(0);
    expect(reads).toBeGreaterThanOrEqual(2);
    info.annotations.push({
        type: "evidence",
        description:
            "Synthetic HTTP/artifacts only; no inference or RLS proof. Producer source UUID differs, current pointer/stage hashes differ.",
    });
    await page
        .locator(".radio-coverage-controls")
        .screenshot({ path: info.outputPath("radio-synthetic-controls.png") });
});

test("REAL LOCAL: two-user Auth and current-pointer isolation (no ready-artifact claim)", async ({
    page,
    request,
    isMobile,
}) => {
    test.skip(
        process.env.E2E_SUPABASE_LOCAL !== "1" ||
            !existsSync(
                "../../supabase/migrations/20261210120000_radio_cache_artifacts.sql",
            ),
        "Requires local radio cache schema; frontend-only releases test existing Auth/RLS separately",
    );
    const status = JSON.parse(
            execFileSync(
                "../../scripts/supabase",
                ["status", "--output", "json"],
                { encoding: "utf8" },
            ),
        ),
        base = process.env.E2E_SUPABASE_URL ?? status.API_URL;
    const admin = {
        apikey: status.SERVICE_ROLE_KEY,
        Authorization: `Bearer ${status.SERVICE_ROLE_KEY}`,
    };
    const created: string[] = [];
    try {
        const accounts = [];
        for (let i = 0; i < 2; i++) {
            const email = `radio-${randomUUID()}@example.test`,
                password = `${randomUUID()}Aa!`;
            const response = await request.post(`${base}/auth/v1/admin/users`, {
                headers: admin,
                data: { email, password, email_confirm: true },
            });
            expect(response.ok()).toBe(true);
            const user = await response.json();
            created.push(user.id);
            const login = await request.post(
                `${base}/auth/v1/token?grant_type=password`,
                {
                    headers: { apikey: status.PUBLISHABLE_KEY },
                    data: { email, password },
                },
            );
            expect(login.ok()).toBe(true);
            const session = await login.json();
            const headers = {
                apikey: status.PUBLISHABLE_KEY,
                Authorization: `Bearer ${session.access_token}`,
            };
            const examples = await request.post(
                `${base}/rest/v1/rpc/create_example_scenarios`,
                { headers, data: {} },
            );
            expect(examples.ok()).toBe(true);
            const scenarios = await request.get(
                `${base}/rest/v1/scenarios?select=id&limit=1`,
                { headers },
            );
            const scenarioId = (await scenarios.json())[0].id;
            const detailResponse = await request.post(
                `${base}/rest/v1/rpc/get_scenario_detail`,
                { headers, data: { target_scenario_id: scenarioId } },
            );
            const detail = await detailResponse.json();
            accounts.push({ email, password, headers, detail });
        }
        const a = accounts[0],
            b = accounts[1],
            args = {
                target_scenario_id: a.detail.scenario.id,
                target_site_id: a.detail.sites[0].id,
                target_view_key: VIEW_KEY,
            };
        const own = await request.post(
            `${base}/rest/v1/rpc/get_scenario_radio_view`,
            { headers: a.headers, data: args },
        );
        expect(own.ok()).toBe(true);
        expect((await own.json()).status).toBe("missing");
        const foreign = await request.post(
            `${base}/rest/v1/rpc/get_scenario_radio_view`,
            { headers: b.headers, data: args },
        );
        expect(foreign.ok()).toBe(true);
        expect(await foreign.json()).toBeNull();
        const denied = await request.get(
            `${base}/storage/v1/object/authenticated/radio-artifacts/${a.detail.scenario.project_id}/${randomUUID()}/absent.json`,
            { headers: b.headers },
        );
        expect(denied.ok()).toBe(false);
        await page.goto("#/login");
        await page.getByLabel("E-Mail-Adresse").fill(a.email);
        await page.getByLabel("Passwort", { exact: true }).fill(a.password);
        await page.getByRole("button", { name: "Zum Workspace" }).click();
        await page.goto(`#/scenarios/${a.detail.scenario.id}`);
        await expect(
            page.getByText("Kein gespeichertes CNN-Ergebnis", { exact: true }),
        ).toBeVisible();
        await expect(
            page.getByText(/Frequenz nicht unterstützt/),
        ).toBeVisible();
        await expect(
            page.getByRole("button", { name: "CNN berechnen" }),
        ).toBeDisabled();
        await page.reload();
        await expect(
            page.getByText("Kein gespeichertes CNN-Ergebnis", { exact: true }),
        ).toBeVisible();
        if (isMobile)
            await page.getByRole("button", { name: "Menü öffnen" }).click();
        await page.getByRole("button", { name: "Benutzermenü öffnen" }).click();
        await page.getByRole("menuitem", { name: "Abmelden" }).click();
        await expect(
            page.getByRole("heading", { name: "Dein Workspace wartet." }),
        ).toBeVisible();
        await expect(page.locator(".radio-geo-preview")).toHaveCount(0);
    } finally {
        for (const id of created)
            await request.delete(`${base}/auth/v1/admin/users/${id}`, {
                headers: admin,
            });
    }
});

test("REAL READY/API gate: request→persist→reload→private ready asset and zero G/P/ONNX reuse", async ({
    page,
    request,
    isMobile,
}, info) => {
    test.skip(
        process.env.E2E_SUPABASE_LOCAL !== "1" ||
            !process.env.E2E_RADIO_READY_FIXTURE ||
            !process.env.E2E_RADIO_API_URL,
        "Pending API-owner local pilot fixture/publication/instrumentation; missing-cache Auth is not this release gate.",
    );
    // API owner prepares an isolated test project/users and an instrumented counter file.
    // Nothing is seeded/fabricated as a trusted result by this frontend test.
    const root = resolve("../..");
    const privateFile = (path: string) => {
        const full = resolve(root, path);
        if (!full.startsWith(`${root}/.build/`))
            throw new Error(
                "Ready fixtures/counters must stay in this worktree's .build",
            );
        return full;
    };
    const fixtures = JSON.parse(
        readFileSync(privateFile(process.env.E2E_RADIO_READY_FIXTURE!), "utf8"),
    );
    const fixture = fixtures.projects[info.project.name]; // separate fresh project/counters for each browser project
    const api = new URL(process.env.E2E_RADIO_API_URL!);
    expect(["127.0.0.1", "localhost"]).toContain(api.hostname);
    expect(api.protocol).toBe("http:");
    expect(api.port).not.toBe("54321");
    const status = JSON.parse(
            execFileSync(
                "../../scripts/supabase",
                ["status", "--output", "json"],
                { encoding: "utf8" },
            ),
        ),
        base = process.env.E2E_SUPABASE_URL ?? status.API_URL;
    const login = async (account: { email: string; password: string }) => {
        const response = await request.post(
            `${base}/auth/v1/token?grant_type=password`,
            { headers: { apikey: status.PUBLISHABLE_KEY }, data: account },
        );
        expect(response.ok()).toBe(true);
        const session = await response.json();
        return {
            apikey: status.PUBLISHABLE_KEY,
            Authorization: `Bearer ${session.access_token}`,
        };
    };
    const a = await login(fixture.user_a),
        b = await login(fixture.user_b);
    const body = {
        scenario_id: fixture.scenario_id,
        source_site_id: fixture.source_site_id,
        region_id: fixture.region_id,
        grid_version: "berlin-2km-50m-v1",
        rx_height_agl_m: 1.5,
    };
    expect(process.env.E2E_RADIO_REGION_ID).toBe(fixture.region_id);
    const args = {
        target_scenario_id: fixture.scenario_id,
        target_site_id: fixture.source_site_id,
        target_view_key: VIEW_KEY,
    };
    const counters = () => {
        const data = JSON.parse(
            readFileSync(privateFile(fixture.counters_file), "utf8"),
        );
        return {
            geometry_calls: data.geometry_calls,
            profile_calls: data.profile_calls,
            onnx_calls: data.onnx_calls,
        };
    };
    const initialCounters = counters();
    for (const value of Object.values(initialCounters))
        expect(Number.isInteger(value)).toBe(true);
    const initialView = await request.post(
        `${base}/rest/v1/rpc/get_scenario_radio_view`,
        { headers: a, data: args },
    );
    expect(initialView.ok()).toBe(true);
    expect((await initialView.json()).status).toBe("missing");
    let posts = 0;
    page.on("request", (req) => {
        if (req.url().startsWith(api.origin) && req.method() === "POST")
            posts++;
    });
    await page.goto("#/login");
    await page.getByLabel("E-Mail-Adresse").fill(fixture.user_a.email);
    await page
        .getByLabel("Passwort", { exact: true })
        .fill(fixture.user_a.password);
    await page.getByRole("button", { name: "Zum Workspace" }).click();
    await page.goto(`#/scenarios/${fixture.scenario_id}`);
    await page
        .getByRole("button", {
            name: `Standort ${fixture.source_site_name} auswählen`,
        })
        .click();
    await expect(
        page.getByText("Kein gespeichertes CNN-Ergebnis", { exact: true }),
    ).toBeVisible();
    await expect(
        page.getByRole("button", { name: "CNN berechnen" }),
    ).toBeEnabled();
    await page.getByRole("button", { name: "CNN berechnen" }).dblclick();
    await expect(
        page.getByText("Gespeicherte CNN-Modellschätzung", { exact: true }),
    ).toBeVisible({ timeout: 95000 });
    expect(posts).toBe(1);
    const viewResponse = await request.post(
        `${base}/rest/v1/rpc/get_scenario_radio_view`,
        { headers: a, data: args },
    );
    const view = await viewResponse.json();
    expect(view.status).toBe("ready");
    const asset = view.manifest_asset;
    expect(asset.object_path).toMatch(
        new RegExp(`^${fixture.project_id}/${view.entry_id}/`),
    );
    const download = await request.get(
        `${base}/storage/v1/object/authenticated/radio-artifacts/${asset.object_path}`,
        { headers: a },
    );
    expect(download.ok()).toBe(true);
    expect(
        createHash("sha256")
            .update(await download.body())
            .digest("hex"),
    ).toBe(asset.sha256);
    const deniedView = await request.post(
        `${base}/rest/v1/rpc/get_scenario_radio_view`,
        { headers: b, data: args },
    );
    expect(await deniedView.json()).toBeNull();
    const deniedAsset = await request.get(
        `${base}/storage/v1/object/authenticated/radio-artifacts/${asset.object_path}`,
        { headers: b },
    );
    expect(deniedAsset.ok()).toBe(false); // registered existing asset, not an absent-path proxy
    const afterCompute = counters();
    expect(afterCompute.onnx_calls).toBeGreaterThan(initialCounters.onnx_calls);
    await page.reload();
    await expect(
        page.getByText("Gespeicherte CNN-Modellschätzung", { exact: true }),
    ).toBeVisible();
    expect(posts).toBe(1);
    // Explicit integration requests: final cache hit and a budget-only derivation must reuse G/P/L.
    const call = async (data: Record<string, unknown>) => {
        const response = await request.post(
            `${api.href.replace(/\/$/, "")}/v1/radio/coverage-requests`,
            {
                headers: {
                    Authorization: a.Authorization,
                    "Idempotency-Key": randomUUID(),
                },
                data,
            },
        );
        expect(response.ok()).toBe(true);
        return response.json();
    };
    expect((await call(body)).cache_hit).toBe(true);
    expect(counters()).toEqual(afterCompute);
    let preview = await call({ ...body, budget_preview_db: 120 });
    if (["queued", "running"].includes(preview.status)) {
        await expect
            .poll(
                async () => {
                    const response = await request.get(
                        `${api.href.replace(/\/$/, "")}/v1/radio/coverage-requests/${preview.request_id}`,
                        { headers: { Authorization: a.Authorization } },
                    );
                    expect(response.ok()).toBe(true);
                    preview = await response.json();
                    return !["queued", "running"].includes(preview.status);
                },
                { timeout: 90000, intervals: [1000, 2000, 5000] },
            )
            .toBe(true);
    }
    expect(preview.status).toBe("complete");
    expect(counters()).toEqual(afterCompute);
    const foreignCompute = await request.post(
        `${api.href.replace(/\/$/, "")}/v1/radio/coverage-requests`,
        {
            headers: {
                Authorization: b.Authorization,
                "Idempotency-Key": randomUUID(),
            },
            data: body,
        },
    );
    expect(foreignCompute.status()).toBe(404);
    if (isMobile)
        await page.getByRole("button", { name: "Menü öffnen" }).click();
    await page.getByRole("button", { name: "Benutzermenü öffnen" }).click();
    await page.getByRole("menuitem", { name: "Abmelden" }).click();
    await expect(page.locator(".radio-geo-preview")).toHaveCount(0);
});
