import { test, expect } from "@playwright/test";

test("token-free browser tests use the schematic without live Mapbox requests", async ({
    page,
}) => {
    const requests: string[] = [];
    page.on("request", (request) => {
        if (/mapbox\.(com|cn)/.test(request.url()))
            requests.push(request.url());
    });
    await page.goto("#/demo/demo-1");
    await expect(
        page.getByText("3D-Karte noch nicht konfiguriert.", { exact: false }),
    ).toBeVisible();
    await page
        .getByRole("button", { name: "Standort Hauptgebäude auswählen" })
        .click();
    await expect(page.locator(".selected-site strong")).toHaveText(
        "Hauptgebäude",
    );
    await page.getByRole("tab", { name: "Funkprofil", exact: true }).click();
    await expect(page.locator(".scenario-map-viewer")).toBeHidden();
    await page.getByRole("tab", { name: "Übersicht", exact: true }).click();
    await expect(page.locator(".scenario-map-viewer")).toBeVisible();
    await expect(
        page.getByText(
            "Fiktive Standorte werden nur visuell dem nächsten Gebäude zugeordnet.",
        ),
    ).toBeVisible();
    expect(requests).toEqual([]);
});
