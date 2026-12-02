import { test, expect } from "@playwright/test";
test("private routes require login", async ({ page }) => {
    await page.goto("#/scenarios/private-id");
    await expect(
        page.getByRole("heading", { name: "Dein Workspace wartet." }),
    ).toBeVisible();
    await expect(page.getByLabel("E-Mail-Adresse")).toBeVisible();
    await expect(page.getByLabel("Passwort", { exact: true })).toBeVisible();
});
test("select a scenario, inspect its sites and radio profile", async ({
    page,
}) => {
    await page.goto("#/demo");
    await expect(
        page.getByRole("link", { name: "Campus West öffnen" }),
    ).toBeVisible();
    await page.getByLabel("Szenarien durchsuchen").fill("campus");
    await expect(
        page.getByRole("link", { name: "Quartier am Fluss öffnen" }),
    ).toHaveCount(0);
    await page.getByRole("link", { name: "Campus West öffnen" }).click();
    await expect(
        page.getByRole("heading", { name: "Campus West", exact: true }),
    ).toBeVisible();
    await expect(
        page.getByText("Ein guter Anfang. Noch kein Ergebnis."),
    ).toBeVisible();
    await page.getByRole("tab", { name: /Standorte/ }).click();
    await expect(
        page.getByRole("cell", { name: "Hauptgebäude" }),
    ).toBeVisible();
    await page.getByRole("tab", { name: "Funkprofil", exact: true }).click();
    await expect(
        page.getByText("Nicht verifiziert", { exact: true }),
    ).toBeVisible();
    await page.reload();
    await expect(
        page.getByRole("heading", { name: "Campus West", exact: true }),
    ).toBeVisible();
    const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);
});
