import { test, expect } from "@playwright/test";

test("settings open over the selected scenario without navigating away", async ({
    page,
    isMobile,
}) => {
    await page.goto("#/demo/demo-1");
    await expect(
        page.getByRole("heading", { name: "Campus West", exact: true }),
    ).toBeVisible();
    if (isMobile)
        await page.getByRole("button", { name: "Menü öffnen" }).click();
    await page.getByRole("button", { name: "Benutzermenü öffnen" }).click();
    await page.getByRole("menuitem", { name: "Einstellungen" }).click();
    const dialog = page.getByRole("dialog", { name: "Einstellungen" });
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(/#\/demo\/demo-1$/);
    await expect(
        dialog.getByRole("navigation", { name: "Einstellungsbereiche" }),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Konto", exact: true }).click();
    await expect(
        dialog.getByRole("heading", { name: "Konto", exact: true }),
    ).toBeVisible();
    await dialog
        .getByRole("button", { name: "Darstellung", exact: true })
        .click();
    await expect(
        dialog.getByRole("combobox", { name: "Farbschema" }),
    ).toBeVisible();
    await expect(
        dialog.getByRole("button", { name: "Speichern", exact: true }),
    ).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(
        page.getByRole("button", {
            name: isMobile ? "Menü öffnen" : "Benutzermenü öffnen",
        }),
    ).toBeFocused();
    await expect(
        page.getByRole("heading", { name: "Campus West", exact: true }),
    ).toBeVisible();
});

test("published legacy settings URLs open the new modal", async ({ page }) => {
    await page.goto("#/demo/settings");
    await expect(
        page.getByRole("dialog", { name: "Einstellungen" }),
    ).toBeVisible();
    await expect(page).toHaveURL(/#\/demo$/);
    const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);
});

test("guest color scheme also survives a page reload", async ({
    page,
    isMobile,
}) => {
    await page.goto("#/demo/settings");
    const dialog = page.getByRole("dialog", { name: "Einstellungen" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("combobox", { name: "Modus" }).click();
    await page.getByRole("option", { name: "Hell", exact: true }).click();
    await expect(dialog.getByRole("status")).toHaveText("Gespeichert.");
    await dialog.getByRole("combobox", { name: "Farbschema" }).click();
    await page.getByRole("option", { name: "Blau", exact: true }).click();
    await expect(dialog.getByRole("status")).toHaveText("Gespeichert.");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(page.locator("html")).toHaveAttribute(
        "data-color-scheme",
        "blue",
    );
    if (isMobile)
        await page.getByRole("button", { name: "Menü öffnen" }).click();
    await page.getByRole("button", { name: "Benutzermenü öffnen" }).click();
    await page.getByRole("menuitem", { name: "Einstellungen" }).click();
    await expect(dialog.getByRole("combobox", { name: "Modus" })).toHaveText(
        "Hell",
    );
    await expect(
        dialog.getByRole("combobox", { name: "Farbschema" }),
    ).toContainText("Blau");
    await expect(
        dialog.getByText("Ohne Anmeldung: Speicherung in diesem Browser."),
    ).toBeVisible();
});
