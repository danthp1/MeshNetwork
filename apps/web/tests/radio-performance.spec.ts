import { test, expect } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

test("SYNTHETIC ONLY: bounded 1600-cell decode/filter and numeric hover performance", async ({
    page,
}, info) => {
    await page.goto("#/demo");
    const timings = await page.evaluate(async () => {
        // Import pure display helpers from the local dev server, never private DB arrays.
        const display = await import("/MeshNetwork/src/lib/radio-display.ts");
        const features = Array.from({ length: 1600 }, (_, i) => ({
            type: "Feature",
            geometry: {
                type: "Polygon",
                coordinates: [
                    [
                        [
                            13 + (i % 40) * 0.001,
                            52 + Math.floor(i / 40) * 0.001,
                        ],
                        [
                            13.001 + (i % 40) * 0.001,
                            52 + Math.floor(i / 40) * 0.001,
                        ],
                        [
                            13.001 + (i % 40) * 0.001,
                            52.001 + Math.floor(i / 40) * 0.001,
                        ],
                        [
                            13 + (i % 40) * 0.001,
                            52.001 + Math.floor(i / 40) * 0.001,
                        ],
                        [
                            13 + (i % 40) * 0.001,
                            52 + Math.floor(i / 40) * 0.001,
                        ],
                    ],
                ],
            },
            properties: {
                cell_id: i.toString(16).padStart(64, "0"),
                row: Math.floor(i / 40),
                column: i % 40,
                estimated_path_loss_db: i % 7 ? 100 : null,
                path_found_score: i % 7 ? 0.8 : null,
                scale_db: i % 7 ? 10 : null,
                score: null,
                margin_db: null,
                model_criterion: 0,
                geometry: i % 7 ? 0 : 2,
                domain: 0,
                reference: 0,
                sampling: "cell_center",
            },
        }));
        const encoded = JSON.stringify({ type: "FeatureCollection", features }),
            times = [];
        for (let n = 0; n < 30; n++) {
            const start = performance.now();
            const grid = display.validateRawGrid(JSON.parse(encoded), {
                grid: {},
                derivation: undefined,
            });
            display.visibleRawGrid(grid);
            display.findRawCell(grid, 13.0395, 52.0395);
            times.push(performance.now() - start);
        }
        times.sort((a, b) => a - b);
        return {
            p50Ms: times[15],
            p95Ms: times[28],
            bytes: new TextEncoder().encode(encoded).length,
            samples: 30,
            userAgent: navigator.userAgent,
        };
    });
    expect(timings.bytes).toBeLessThan(1024 * 1024);
    expect(timings.p95Ms).toBeLessThan(50);
    info.annotations.push({
        type: "synthetic-display-performance",
        description: JSON.stringify(timings),
    });
    writeFileSync(
        info.outputPath("synthetic-display-performance.json"),
        JSON.stringify(timings, null, 2),
    );
    await info.attach("synthetic-display-performance.json", {
        body: JSON.stringify(timings, null, 2),
        contentType: "application/json",
    });
});

test("REAL warm authenticated cachedread→numeric fallback first-overlay SLO gate (not WebGL FPS)", async ({
    page,
}, info) => {
    test.skip(
        process.env.E2E_SUPABASE_LOCAL !== "1" ||
            !process.env.E2E_RADIO_READY_FIXTURE,
        "Pending real published V fixture; synthetic decode is not end-to-end performance.",
    );
    const root = resolve("../.."),
        path = resolve(root, process.env.E2E_RADIO_READY_FIXTURE!);
    if (!path.startsWith(`${root}/.build/`))
        throw new Error(
            "Private test fixture must stay in this worktree's .build",
        );
    const fixture = JSON.parse(readFileSync(path, "utf8")).projects[
        info.project.name
    ];
    await page.goto("#/login");
    await page.getByLabel("E-Mail-Adresse").fill(fixture.user_a.email);
    await page
        .getByLabel("Passwort", { exact: true })
        .fill(fixture.user_a.password);
    await page.getByRole("button", { name: "Zum Workspace" }).click();
    let computes = 0;
    page.on("request", (req) => {
        if (
            req.url().includes("/v1/radio/coverage-requests") &&
            req.method() === "POST"
        )
            computes++;
    });
    await page.goto(`#/scenarios/${fixture.scenario_id}`);
    await expect(
        page.getByText("Gespeicherte CNN-Modellschätzung", { exact: true }),
    ).toBeVisible();
    const times: number[] = [];
    const samples: unknown[] = [];
    for (let i = 0; i < 16; i++) {
        const start = Date.now();
        await page.reload();
        await expect(
            page.getByText("Gespeicherte CNN-Modellschätzung", { exact: true }),
        ).toBeVisible();
        await expect(page.locator(".radio-geo-preview svg")).toBeVisible();
        times.push(Date.now() - start);
        // Durations and role labels only: no authenticated URLs, headers,
        // tokens, scenario IDs or response bodies in retained diagnostics.
        samples.push(
            await page.evaluate(() => ({
                navigation: performance
                    .getEntriesByType("navigation")
                    .map((e) => {
                        const n = e as PerformanceNavigationTiming;
                        return {
                            responseEndMs: n.responseEnd,
                            domContentLoadedMs: n.domContentLoadedEventEnd,
                            loadMs: n.loadEventEnd,
                        };
                    }),
                requests: performance
                    .getEntriesByType("resource")
                    .filter(
                        (e) =>
                            e.name.includes("/rest/v1/") ||
                            e.name.includes("/storage/v1/"),
                    )
                    .map((e) => ({
                        kind: e.name.includes("/storage/v1/")
                            ? "artifact"
                            : "rpc",
                        startMs: e.startTime,
                        durationMs: e.duration,
                    })),
            })),
        );
    }
    const elapsedMs = [...times];
    times.sort((a, b) => a - b);
    const result = {
        p50Ms: times[8],
        p95Ms: times[15],
        samples: 16,
        elapsedMs,
        timing: samples,
        computes,
        renderer: "numeric WGS84 fallback, no WebGL/pan-frame claim",
    };
    writeFileSync(
        info.outputPath("real-cachedread-performance.json"),
        JSON.stringify(result, null, 2),
    );
    await info.attach("real-cachedread-performance.json", {
        body: JSON.stringify(result, null, 2),
        contentType: "application/json",
    });
    expect(computes).toBe(0);
    expect(result.p50Ms).toBeLessThanOrEqual(500);
    expect(result.p95Ms).toBeLessThanOrEqual(1500);
});
