import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { EVALUATION_BUDGET_DB } from "../src/lib/radio-contract";

test("real WASM worker matches Python and reuses coefficients for budget changes", async ({
    page,
}, info) => {
    const requests: string[] = [];
    page.on("request", (request) => requests.push(request.url()));
    const errors: string[] = [];
    page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
    });
    await page.goto("#/client-radio");
    await page
        .getByRole("button", { name: "Im Browser berechnen", exact: true })
        .click();
    await expect(
        page.getByTestId("client-result"),
        errors.join("\n"),
    ).toBeVisible({ timeout: 90000 });
    await expect(page.getByTestId("client-summary")).toHaveAttribute(
        "data-cache-hit",
        "false",
    );
    const timings = await page
        .getByTestId("client-summary")
        .evaluate((element) => ({
            inferenceMs: Number(element.getAttribute("data-inference-ms")),
            totalMs: Number(element.getAttribute("data-total-ms")),
        }));
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Modell-CSV exportieren" }).click();
    const file = await (await download).path();
    expect(file).not.toBeNull();
    const rows = readFileSync(file!, "utf8")
        .trim()
        .split("\n")
        .slice(1)
        .map((line) => line.split(","));
    const reference = new DataView(
        new Uint8Array(
            readFileSync("tests/fixtures/client-radio/python-coefficients.f32"),
        ).buffer,
    );
    const masks = readFileSync("tests/fixtures/client-radio/python-masks.u8");
    let valid = 0,
        maxLoss = 0,
        maxPath = 0,
        maxScale = 0;
    for (let i = 0; i < 1600; i++) {
        expect(Number(rows[i][8])).toBe(masks[i * 3]);
        expect(Number(rows[i][9])).toBe(masks[i * 3 + 1]);
        expect(Number(rows[i][10])).toBe(masks[i * 3 + 2]);
        if (masks[i * 3] !== 0) {
            expect(rows[i][3]).toBe("");
            continue;
        }
        valid++;
        maxLoss = Math.max(
            maxLoss,
            Math.abs(Number(rows[i][3]) - reference.getFloat32(i * 12, true)),
        );
        maxPath = Math.max(
            maxPath,
            Math.abs(
                Number(rows[i][4]) - reference.getFloat32(i * 12 + 4, true),
            ),
        );
        maxScale = Math.max(
            maxScale,
            Math.abs(
                Number(rows[i][5]) - reference.getFloat32(i * 12 + 8, true),
            ),
        );
    }
    expect(valid).toBe(93);
    expect(maxLoss).toBeLessThan(0.0002);
    expect(maxPath).toBeLessThan(0.000002);
    expect(maxScale).toBeLessThan(0.00002);
    const before = requests.length;
    await page.getByLabel("Signalbudget (dB)").fill("140");
    await page
        .getByRole("button", { name: "Budget im Browser übernehmen" })
        .click();
    await expect(page.getByTestId("client-summary")).toHaveAttribute(
        "data-cache-hit",
        "true",
    );
    await expect(
        page.getByText("Unvalidierte Budgetvorschau", { exact: false }),
    ).toBeVisible();
    expect(
        requests
            .slice(before)
            .filter((url) => /client-radio\/(v1|runtime)\//.test(url)),
    ).toEqual([]);
    expect(
        requests.some((url) =>
            /coverage-requests|\/rest\/v1\/|\/rpc\//.test(url),
        ),
    ).toBe(false);
    await info.attach("real-browser-parity", {
        body: JSON.stringify({
            valid,
            maxLoss,
            maxPath,
            maxScale,
            budget: EVALUATION_BUDGET_DB,
            wasm: true,
            fieldQualified: false,
            timings,
        }),
        contentType: "application/json",
    });
    await page.screenshot({
        path: info.outputPath("client-model.png"),
        fullPage: true,
    });
});

test("cancelled downloads cannot publish a late result and bad input stays unknown", async ({
    page,
}) => {
    let entered!: () => void, release!: () => void;
    const started = new Promise<void>((resolve) => {
        entered = resolve;
    });
    const gate = new Promise<void>((resolve) => {
        release = resolve;
    });
    await page.route("**/client-radio/v1/manifest.json", async (route) => {
        entered();
        await gate;
        await route.continue().catch(() => {});
    });
    await page.goto("#/client-radio");
    await page
        .getByRole("button", { name: "Im Browser berechnen", exact: true })
        .click();
    await started;
    await page.getByRole("button", { name: "Abbrechen", exact: true }).click();
    release();
    await expect(page.getByTestId("client-phase")).toContainText("Abgebrochen");
    await expect(page.getByTestId("client-result")).toHaveCount(0);
    await page.unroute("**/client-radio/v1/manifest.json");
    await page.route("**/client-radio/v1/profiles.f32", (route) =>
        route.fulfill({
            body: "invalid",
            contentType: "application/octet-stream",
        }),
    );
    await page
        .getByRole("button", { name: "Im Browser berechnen", exact: true })
        .click();
    await expect(page.getByRole("alert")).toContainText("Prüfsumme ungültig", {
        timeout: 15000,
    });
    await expect(page.getByTestId("client-result")).toHaveCount(0);
});
