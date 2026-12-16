import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import {
    preparedCaseFixture,
    preparedCasePolygon,
} from "./fixtures/client-mesh/prepared-case";
const area = {
    type: "Polygon",
    coordinates: [
        [
            [11.57, 48.13],
            [11.58, 48.13],
            [11.58, 48.14],
            [11.57, 48.14],
            [11.57, 48.13],
        ],
    ],
};
test.beforeEach(async ({ context }) => {
    await context.route("**/api/interpreter", (route) => route.abort());
});
async function createPlan(
    page: Page,
    name = "Testplanung",
    polygon: unknown = area,
) {
    if (!page.url().includes("/MeshNetwork/")) await page.goto("#/client-mesh");
    else if (!page.url().endsWith("#/client-mesh"))
        await page
            .getByRole("link", { name: "Zu den Planungen", exact: true })
            .click();
    await page
        .getByLabel("Ort oder Koordinaten", { exact: true })
        .fill("48.137, 11.576");
    await page.getByRole("button", { name: "Suchen", exact: true }).click();
    const modal = page.getByRole("dialog", {
        name: "Gebiet bestätigen",
        exact: true,
    });
    await expect(modal).toBeVisible();
    await page.getByLabel("Planungsname", { exact: true }).fill(name);
    await page.getByLabel("GeoJSON verwenden", { exact: true }).setInputFiles({
        name: "gebiet.geojson",
        mimeType: "application/geo+json",
        buffer: Buffer.from(JSON.stringify(polygon)),
    });
    await expect(modal).toBeVisible();
    await page
        .getByRole("button", { name: "Planung anlegen", exact: true })
        .click();
    await expect(page).toHaveURL(/#\/client-mesh\/[a-f0-9-]{36}$/);
    await expect(page.locator(".planner-detail")).toBeVisible();
    return page.url();
}
async function sourceMenu(page: Page) {
    await page
        .getByRole("button", { name: "Weitere Aktionen", exact: true })
        .click();
    await page
        .getByRole("menuitem", { name: "Datenquelle", exact: true })
        .click();
}
test("search, area preview, table item and detail are one deliberate flow; cancelling creates no record", async ({
    page,
}) => {
    const requests: string[] = [];
    page.on("request", (r) => requests.push(r.url()));
    await page.goto("#/client-mesh");
    await expect(
        page.getByText("Noch keine Planung", { exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId("planning-row")).toHaveCount(0);
    await page
        .getByLabel("Ort oder Koordinaten", { exact: true })
        .fill("48.137, 11.576");
    await page.getByRole("button", { name: "Suchen", exact: true }).click();
    await expect(
        page.getByRole("dialog", { name: "Gebiet bestätigen", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Abbrechen", exact: true }).click();
    await expect(page.getByTestId("planning-row")).toHaveCount(0);
    const url = await createPlan(page, "München Nord");
    await expect(
        page.getByText("Noch keine Nodes", { exact: true }),
    ).toBeVisible();
    await page
        .getByRole("link", { name: "Zu den Planungen", exact: true })
        .click();
    await expect(page.getByTestId("planning-row")).toHaveCount(1);
    await expect(page.getByTestId("planning-row")).toContainText("Entwurf");
    await page.getByRole("link", { name: "München Nord", exact: true }).click();
    await expect(page).toHaveURL(url);
    expect(
        requests.some(
            (r) =>
                r.includes("/api/interpreter") ||
                r.includes("/iterative-v1/manifest.json") ||
                r.endsWith("/model.onnx"),
        ),
    ).toBe(false);
});
test("parameter popover accepts 128, cancels without changes and preserves the mounted map", async ({
    page,
}) => {
    await createPlan(page);
    const map = await page.getByTestId("mesh-map").elementHandle();
    await page.getByRole("button", { name: "Parameter", exact: true }).click();
    await page.getByLabel("Max. Nodes", { exact: true }).fill("128");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Parameter", exact: true }).click();
    await expect(page.getByLabel("Max. Nodes", { exact: true })).toHaveValue(
        "8",
    );
    await page.getByLabel("Max. Nodes", { exact: true }).fill("128");
    await page
        .getByRole("button", { name: "Parameter übernehmen", exact: true })
        .click();
    await page.getByRole("button", { name: "Parameter", exact: true }).click();
    await expect(page.getByLabel("Max. Nodes", { exact: true })).toHaveValue(
        "128",
    );
    await page.keyboard.press("Escape");
    expect(
        await map!.evaluate(
            (el) => el === document.querySelector('[data-testid="mesh-map"]'),
        ),
    ).toBe(true);
    await expect(
        page.getByRole("button", { name: "Berechnen", exact: true }),
    ).toBeEnabled();
    await expect(page.getByTestId("model-data-status")).toContainText(
        "CNN/GNN bereit",
    );
});
test("original CNN/GNN recalculates from the popover, lists nodes left and survives table/detail navigation", async ({
    page,
}) => {
    const file = preparedCaseFixture();
    const url = await createPlan(
        page,
        "Modellplanung",
        preparedCasePolygon(file),
    );
    const map = await page.getByTestId("mesh-map").elementHandle();
    await sourceMenu(page);
    await page
        .getByLabel("Modell-Rechendaten (.json, max. 32 MiB)", { exact: true })
        .setInputFiles({
            name: "quelle.json",
            mimeType: "application/json",
            buffer: Buffer.from(JSON.stringify(file)),
        });
    await expect(page.getByTestId("model-source-preview")).toBeVisible();
    await page
        .getByRole("button", { name: "Rechendaten übernehmen", exact: true })
        .click();
    await page.getByRole("button", { name: "Parameter", exact: true }).click();
    await page.getByLabel("Gebäudenziel (%)", { exact: true }).fill("");
    // The single-profile fixture has no area to gain; keep the old 0 % area goal.
    await page.getByLabel("Flächenziel (%)", { exact: true }).fill("0");
    await page.getByLabel("Max. Nodes", { exact: true }).fill("128");
    await page
        .locator('[data-slot="popover-content"]')
        .getByRole("button", { name: "Neu berechnen", exact: true })
        .click();
    await expect(
        page.getByRole("button", { name: "Neu berechnen", exact: true }),
    ).toBeEnabled({ timeout: 90000 });
    await expect(page.locator(".planner-node-item").first()).toBeVisible();
    await expect(
        page.locator(".planner-node-item").count(),
    ).resolves.toBeGreaterThan(0);
    expect(
        await map!.evaluate(
            (el) => el === document.querySelector('[data-testid="mesh-map"]'),
        ),
    ).toBe(true);
    const download = page.waitForEvent("download");
    await page
        .getByRole("button", { name: "Weitere Aktionen", exact: true })
        .click();
    await page
        .getByRole("menuitem", { name: "Mesh-JSON exportieren", exact: true })
        .click();
    const result = JSON.parse(
        readFileSync((await (await download).path())!, "utf8"),
    );
    expect(result.model_sha256).toBe(file.packet.model_sha256);
    expect(result.gnn_model_sha256).toBe(file.packet.gnn_model.sha256);
    expect(result.network.input.maxNodes).toBe(128);
    expect(result.timings.newInference).toBe(1);
    expect(result.network.known_cells.length).toBeLessThanOrEqual(1);
    expect(result.network.deployment_ready).toBe(false);
    await page
        .getByRole("link", { name: "Zu den Planungen", exact: true })
        .click();
    await expect(page.getByTestId("planning-row")).toContainText(
        "Modellvorschlag",
    );
    await page
        .getByRole("link", { name: "Modellplanung", exact: true })
        .click();
    await expect(page).toHaveURL(url);
    await expect(page.locator(".planner-node-item").first()).toBeVisible();
    expect(await page.locator(".planner-node-item").count()).toBeGreaterThan(0);
});
test("Berechnen directly loads the compatible packaged profile, then runs the existing CNN/GNN without a manual file step", async ({
    page,
}) => {
    const raw = readFileSync("public/client-mesh/iterative-v1/vertices.f64"),
        manifest = JSON.parse(
            readFileSync(
                "public/client-mesh/iterative-v1/manifest.json",
                "utf8",
            ),
        ),
        vertices = new Float64Array(
            raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength),
        );
    const point = (r: number, c: number) => [
            vertices[(r * 41 + c) * 2],
            vertices[(r * 41 + c) * 2 + 1],
        ],
        polygon = {
            type: "Polygon",
            coordinates: [
                [
                    point(4, 4),
                    point(4, 36),
                    point(36, 36),
                    point(36, 4),
                    point(4, 4),
                ],
            ],
        },
        requests: string[] = [];
    page.on("request", (request) => requests.push(request.url()));
    await createPlan(page, "Direkt berechnen", polygon);
    expect(requests.some((url) => url.includes("/profiles.f32"))).toBe(false);
    const calculate = page.getByRole("button", {
        name: "Berechnen",
        exact: true,
    });
    await expect(calculate).toBeEnabled();
    await calculate.click();
    await expect(
        page.getByRole("button", { name: "Neu berechnen", exact: true }),
    ).toBeEnabled({ timeout: 120000 });
    await expect(page.locator(".planner-node-item").first()).toBeVisible();
    await expect(
        page.locator(".planner-node-item").count(),
    ).resolves.toBeGreaterThan(0);
    expect(
        requests.filter((url) => url.includes("/profiles.f32")).length,
    ).toBeGreaterThan(0);
    const download = page.waitForEvent("download");
    await page
        .getByRole("button", { name: "Weitere Aktionen", exact: true })
        .click();
    await page
        .getByRole("menuitem", { name: "Mesh-JSON exportieren", exact: true })
        .click();
    const result = JSON.parse(
        readFileSync((await (await download).path())!, "utf8"),
    );
    expect(result.model_sha256).toBe(manifest.model_sha256);
    expect(result.gnn_model_sha256).toBe(manifest.gnn_model.sha256);
    expect(result.network.deployment_ready).toBe(false);
});
test("Berechnen computes any arbitrary region outside Berlin dynamically using the real CNN/GNN models", async ({
    page,
}) => {
    const manifest = JSON.parse(
        readFileSync("public/client-mesh/iterative-v1/manifest.json", "utf8"),
    );
    const requests: string[] = [];
    page.on("request", (request) => requests.push(request.url()));
    await createPlan(page, "München dynamisch", {
        type: "Polygon",
        coordinates: [
            [
                [11.57, 48.13],
                [11.58, 48.13],
                [11.58, 48.14],
                [11.57, 48.14],
                [11.57, 48.13],
            ],
        ],
    });
    await expect(
        page.getByRole("button", { name: "Berechnen", exact: true }),
    ).toBeEnabled();
    await page.getByRole("button", { name: "Berechnen", exact: true }).click();
    await expect(
        page.getByRole("button", { name: "Neu berechnen", exact: true }),
    ).toBeEnabled({ timeout: 120000 });
    await expect(page.locator(".planner-node-item").first()).toBeVisible();
    const coverageToggle = page.getByRole("button", {
        name: "Funkabdeckung",
        exact: true,
    });
    await expect(coverageToggle).toHaveAttribute("aria-pressed", "false");
    await coverageToggle.click();
    await expect(coverageToggle).toHaveAttribute("aria-pressed", "true");
    const firstNode = page.locator(".planner-node-item").first();
    await firstNode.click();
    await expect(firstNode).toHaveAttribute("data-selected", "true");
    await expect(firstNode).toContainText("Funkzellen");
    await page.getByRole("button", { name: "Alle", exact: true }).click();
    await expect(firstNode).not.toHaveAttribute("data-selected", "true");
    expect(requests.some((url) => url.includes("/profiles.f32"))).toBe(false);
    expect(requests.some((url) => url.endsWith("/model.onnx"))).toBe(true);
    const download = page.waitForEvent("download");
    await page
        .getByRole("button", { name: "Weitere Aktionen", exact: true })
        .click();
    await page
        .getByRole("menuitem", { name: "Mesh-JSON exportieren", exact: true })
        .click();
    const result = JSON.parse(
        readFileSync((await (await download).path())!, "utf8"),
    );
    expect(result.model_sha256).toBe(manifest.model_sha256);
    expect(result.gnn_model_sha256).toBe(manifest.gnn_model.sha256);
    expect(result.network.selected_nodes.length).toBeGreaterThan(0);
    expect(result.network.deployment_ready).toBe(false);
});
test("failure simulation: node, building, scenario and reset change reachability and survive navigation", async ({
    page,
}) => {
    const raw = readFileSync("public/client-mesh/iterative-v1/vertices.f64"),
        vertices = new Float64Array(
            raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength),
        );
    const point = (r: number, c: number) => [
        vertices[(r * 41 + c) * 2],
        vertices[(r * 41 + c) * 2 + 1],
    ];
    const url = await createPlan(page, "Ausfalltest", {
        type: "Polygon",
        coordinates: [
            [
                point(3, 3),
                point(3, 37),
                point(37, 37),
                point(37, 3),
                point(3, 3),
            ],
        ],
    });
    const simulation = page.getByRole("button", {
        name: "Simulation",
        exact: true,
    });
    await expect(simulation).toBeDisabled();
    await page.getByRole("button", { name: "Berechnen", exact: true }).click();
    await expect(
        page.getByRole("button", { name: "Neu berechnen", exact: true }),
    ).toBeEnabled({ timeout: 120000 });
    const modelRequests: string[] = [];
    page.on("request", (request) => {
        if (request.url().includes("/iterative-v1/"))
            modelRequests.push(request.url());
    });
    await simulation.click();
    const metrics = page.getByTestId("simulation-metrics"),
        rows = page.locator(".planner-simulation-row");
    await expect(metrics).toBeVisible();
    await expect(page.getByTestId("resilience-grade")).toBeVisible();
    await expect(page.getByTestId("simulation-legend")).toBeVisible();
    const total = await rows.count();
    expect(total).toBeGreaterThan(1);
    await expect(metrics).toContainText(`${total}/${total}`);
    await page.getByRole("button", { name: "Szenario", exact: true }).click();
    await page
        .getByRole("menuitem", { name: "Kritischster Node", exact: true })
        .click();
    await expect(
        page.locator(".planner-simulation-row[data-state=failed]"),
    ).toHaveCount(1);
    await expect(metrics).not.toContainText(`${total}/${total}`);
    await page
        .locator(
            ".planner-simulation-row[data-state=active] [role=checkbox], .planner-simulation-row[data-state=isolated] [role=checkbox]",
        )
        .first()
        .click();
    await expect(
        page.locator(".planner-simulation-row[data-state=failed]"),
    ).toHaveCount(2);
    await page.getByRole("tab", { name: "Robustheit", exact: true }).click();
    await expect(
        page.getByTestId("robustness-table").getByRole("progressbar").first(),
    ).toBeVisible();
    await page.getByRole("radio", { name: "Fläche", exact: true }).click();
    await expect(page.locator("#outage-radius [role=slider]")).toBeVisible();
    await page
        .getByRole("link", { name: "Zu den Planungen", exact: true })
        .click();
    await page.getByRole("link", { name: "Ausfalltest", exact: true }).click();
    await expect(page).toHaveURL(url);
    await page.getByRole("button", { name: "Simulation", exact: true }).click();
    await expect(
        page.locator(".planner-simulation-row[data-state=failed]"),
    ).toHaveCount(2);
    await page
        .getByRole("button", { name: "Ausfälle zurücksetzen", exact: true })
        .click();
    await expect(metrics).toContainText(`${total}/${total}`);
    expect(modelRequests).toEqual([]);
});
test("two plans keep their own parameters and invalid source imports do not replace a plan", async ({
    page,
}) => {
    const a = await createPlan(page, "Plan A");
    await page.getByRole("button", { name: "Parameter", exact: true }).click();
    await page.getByLabel("Max. Nodes", { exact: true }).fill("64");
    await page
        .getByRole("button", { name: "Parameter übernehmen", exact: true })
        .click();
    await createPlan(page, "Plan B");
    await page.getByRole("button", { name: "Parameter", exact: true }).click();
    await expect(page.getByLabel("Max. Nodes", { exact: true })).toHaveValue(
        "8",
    );
    await page.keyboard.press("Escape");
    await sourceMenu(page);
    await page
        .getByLabel("Modell-Rechendaten (.json, max. 32 MiB)", { exact: true })
        .setInputFiles({
            name: "invalid.json",
            mimeType: "application/json",
            buffer: Buffer.from("{}"),
        });
    await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
    await page
        .getByRole("dialog")
        .getByRole("button", { name: "Abbrechen", exact: true })
        .click();
    await page
        .getByRole("link", { name: "Zu den Planungen", exact: true })
        .click();
    await expect(page.getByTestId("planning-row")).toHaveCount(2);
    await page.getByRole("link", { name: "Plan A", exact: true }).click();
    await expect(page).toHaveURL(a);
    await page.getByRole("button", { name: "Parameter", exact: true }).click();
    await expect(page.getByLabel("Max. Nodes", { exact: true })).toHaveValue(
        "64",
    );
});
test("shadcn table, node list and parameter popover fit light/dark desktop/mobile without overflowing", async ({
    context,
}, info) => {
    const size =
            info.project.name === "mobile-chromium"
                ? { width: 390, height: 844 }
                : { width: 1440, height: 900 },
        folder = `../../.build/planner-flow-screenshots/${Date.now()}-${info.project.name}`;
    mkdirSync(folder, { recursive: true });
    for (const theme of ["light", "dark"]) {
        const page = await context.newPage();
        await page.setViewportSize(size);
        await page.goto("#/client-mesh");
        await page.evaluate(
            (theme) =>
                localStorage.setItem(
                    "meshnetwork.guest-appearance.v1",
                    JSON.stringify({
                        theme_mode: theme,
                        accent_color: "lavender",
                    }),
                ),
            theme,
        );
        await page.reload();
        await page.screenshot({
            path: `${folder}/${theme}-table.png`,
            animations: "disabled",
            scale: "css",
        });
        await createPlan(page, "Meine Netzwerkplanung");
        await page.screenshot({
            path: `${folder}/${theme}-detail.png`,
            animations: "disabled",
            scale: "css",
        });
        const metrics = await page.evaluate(() => ({
            width: innerWidth,
            scrollWidth: document.documentElement.scrollWidth,
            bottom: document
                .querySelector(".planner-panel-status")!
                .getBoundingClientRect().bottom,
            map: document
                .querySelector("[data-testid=mesh-map]")!
                .getBoundingClientRect().height,
        }));
        expect(metrics.scrollWidth).toBeLessThanOrEqual(size.width);
        expect(metrics.bottom).toBeLessThanOrEqual(size.height);
        expect(metrics.map).toBeGreaterThan(120);
        await page
            .getByRole("button", { name: "Parameter", exact: true })
            .click();
        await expect(
            page.locator('[data-slot="popover-content"]'),
        ).toBeInViewport({ ratio: 1 });
        await page.screenshot({
            path: `${folder}/${theme}-parameters.png`,
            animations: "disabled",
            scale: "css",
        });
        await page.close();
    }
});
test("radio/demo routes and original numerical worker parity stay intact", async ({
    page,
}) => {
    await page.goto("#/client-radio");
    await expect(
        page.getByRole("button", { name: "Im Browser berechnen", exact: true }),
    ).toBeVisible();
    await page.goto("#/demo");
    await expect(page.locator("main")).toBeVisible();
    await page.goto("#/client-mesh");
    const url =
        process.env.CLIENT_TEST_PREVIEW === "1"
            ? `/MeshNetwork/assets/${readdirSync("dist/assets").find((name) => /^client-mesh\.worker-.*\.js$/.test(name))}`
            : "/MeshNetwork/src/lib/client-mesh.worker.ts?worker_file&type=module";
    const result = await page.evaluate(async (url) => {
        const worker = new Worker(url, { type: "module" });
        try {
            return await new Promise<any>((resolve, reject) => {
                worker.onmessage = ({ data }) => {
                    if (data.type === "progress") return;
                    if (data.type === "error") reject(new Error(data.message));
                    else resolve(data.result);
                };
                worker.postMessage({
                    id: "unchanged-worker",
                    input: {
                        area: { row0: 0, column0: 0, row1: 40, column1: 40 },
                        maxNodes: 4,
                    },
                });
            });
        } finally {
            worker.terminate();
        }
    }, url);
    const reference = JSON.parse(
        readFileSync(
            "tests/fixtures/client-mesh/python-reference.json",
            "utf8",
        ),
    );
    expect(result.plan.selected_nodes.map((n: { id: string }) => n.id)).toEqual(
        reference.expected.selected_ids,
    );
});

const preparedVertices = () => {
    const raw = readFileSync("public/client-mesh/iterative-v1/vertices.f64");
    return new Float64Array(
        raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength),
    );
};
/** ~3.5 × 3.6 km starting inside the bundled Berlin profile area: tile 1/1 is prepared. */
function berlinTiledArea() {
    const v = preparedVertices();
    let w = Infinity,
        s = Infinity;
    for (let i = 0; i < v.length; i += 2) {
        w = Math.min(w, v[i]);
        s = Math.min(s, v[i + 1]);
    }
    const W = w + 0.003,
        S = s + 0.003;
    return {
        type: "Polygon",
        coordinates: [
            [
                [W, S],
                [W + 0.05, S],
                [W + 0.05, S + 0.032],
                [W, S + 0.032],
                [W, S],
            ],
        ],
    };
}
const germanyArea = {
    type: "Polygon",
    coordinates: [
        [
            [5.8, 47.2],
            [15.1, 47.2],
            [15.1, 55.1],
            [5.8, 55.1],
            [5.8, 47.2],
        ],
    ],
};
test("a large area is shown and calculated as one area; its sections stay invisible", async ({
    page,
}) => {
    const url = await createPlan(page, "Berlin groß", berlinTiledArea());
    await expect(page.locator(".planner-detail")).toHaveAttribute(
        "data-tiled",
        "true",
    );
    await expect(page.getByTestId("mesh-map")).toHaveAttribute(
        "data-tiles",
        "0",
    );
    await expect(page.getByTestId("tile-item")).toHaveCount(0);
    await expect(
        page.getByText("Noch keine Nodes", { exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Berechnen", exact: true }).click();
    await expect(page.getByTestId("area-status")).not.toContainText(" 0 %", {
        timeout: 120000,
    });
    await expect(
        page.getByRole("button", { name: "Abbrechen", exact: true }),
    ).toHaveCount(0, { timeout: 300000 });
    await expect(page.locator(".planner-node-item").first()).toBeVisible();
    await expect(page.getByTestId("mesh-map")).not.toHaveAttribute(
        "data-area-nodes",
        "0",
    );
    // A node click shows its radio coverage, as in the normal view.
    await page.locator(".planner-node-item").first().click();
    await expect(page.getByTestId("mesh-map")).not.toHaveAttribute(
        "data-area-cells",
        "0",
    );
    await page.getByRole("button", { name: "Simulation", exact: true }).click();
    await expect(page.getByTestId("simulation-metrics")).toBeVisible();
    await page.getByRole("button", { name: "Simulation", exact: true }).click();
    await page
        .getByRole("link", { name: "Zu den Planungen", exact: true })
        .click();
    await expect(page.getByTestId("planning-row")).toHaveCount(1);
    await page.getByRole("link", { name: "Berlin groß", exact: true }).click();
    await expect(page).toHaveURL(url);
    await expect(page.locator(".planner-node-item").first()).toBeVisible();
});
test("a country-sized area stays one area and explains that it is too large to calculate", async ({
    page,
}) => {
    await createPlan(page, "Deutschland", germanyArea);
    await expect(page.getByTestId("tile-item")).toHaveCount(0);
    await expect(
        page.getByRole("button", { name: "Berechnen", exact: true }),
    ).toBeDisabled();
    await expect(page.getByTestId("area-panel")).toContainText("zu groß");
});

test("existing nodes can be added by coordinates, stay fixed in the result and can be removed", async ({
    page,
}) => {
    await createPlan(page, "Mit Bestand");
    await page.getByRole("tab", { name: /Bestand/ }).click();
    const sites = page.getByTestId("existing-sites");
    await sites
        .getByLabel("Ort oder Koordinaten", { exact: true })
        .fill("48.135, 11.575");
    await sites.getByRole("button", { name: "Suchen", exact: true }).click();
    await expect(page.getByTestId("existing-site")).toHaveCount(1);
    await page.getByRole("button", { name: "Berechnen", exact: true }).click();
    await expect(
        page.getByRole("button", { name: "Neu berechnen", exact: true }),
    ).toBeEnabled({ timeout: 120000 });
    await page.getByRole("tab", { name: /Platziert/ }).click();
    await expect(
        page.locator(".planner-node-item").filter({ hasText: "Bestand" }),
    ).toHaveCount(1);
    await page.getByRole("tab", { name: /Bestand/ }).click();
    await page.getByRole("button", { name: /entfernen$/ }).click();
    await expect(page.getByTestId("existing-site")).toHaveCount(0);
});

test("a node can be inserted by hand into a calculated proposal and removed again", async ({
    page,
}) => {
    await createPlan(page, "Manuell");
    await page.getByRole("button", { name: "Berechnen", exact: true }).click();
    await expect(
        page.getByRole("button", { name: "Neu berechnen", exact: true }),
    ).toBeEnabled({ timeout: 120000 });
    const before = await page.locator(".planner-node-item").count();
    await page
        .getByRole("button", { name: "Node einfügen", exact: true })
        .click();
    const dialog = page.getByRole("dialog", { name: "Node einfügen" });
    await dialog
        .getByLabel("Ort oder Koordinaten", { exact: true })
        .fill("48.1352, 11.5752");
    await dialog.getByRole("button", { name: "Suchen", exact: true }).click();
    const manual = page
        .locator(".planner-node-item")
        .filter({ hasText: "Manuell" });
    await expect(manual).toHaveCount(1, { timeout: 120000 });
    await expect(page.locator(".planner-node-item")).toHaveCount(before + 1);
    await page
        .getByRole("button", { name: /entfernen$/ })
        .first()
        .click();
    await expect(manual).toHaveCount(0);
    await expect(page.locator(".planner-node-item")).toHaveCount(before);
});
