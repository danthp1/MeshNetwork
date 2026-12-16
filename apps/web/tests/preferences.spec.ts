import { test, expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

async function openSettings(page: Page, mobile: boolean) {
    if (mobile) await page.getByRole("button", { name: "Menü öffnen" }).click();
    await page.getByRole("button", { name: "Benutzermenü öffnen" }).click();
    await page.getByRole("menuitem", { name: "Einstellungen" }).click();
    await expect(
        page.getByRole("dialog", { name: "Einstellungen" }),
    ).toBeVisible();
}

test("modal appearance settings autosave in Supabase and survive reload", async ({
    page,
    request,
    isMobile,
}) => {
    test.skip(
        process.env.E2E_SUPABASE_LOCAL !== "1",
        "Requires isolated local Supabase",
    );
    const status = JSON.parse(
        execFileSync("../../scripts/supabase", ["status", "--output", "json"], {
            encoding: "utf8",
        }),
    );
    const local = process.env.E2E_SUPABASE_URL ?? status.API_URL;
    const headers = {
        apikey: status.SERVICE_ROLE_KEY,
        Authorization: `Bearer ${status.SERVICE_ROLE_KEY}`,
    };
    const email = `preferences-${randomUUID()}@example.test`;
    const password = `${randomUUID()}Aa!`;
    const created = await request.post(`${local}/auth/v1/admin/users`, {
        headers,
        data: { email, password, email_confirm: true },
    });
    expect(created.ok()).toBe(true);
    const user = await created.json();
    try {
        await page.goto("#/login");
        await page.getByLabel("E-Mail-Adresse").fill(email);
        await page.getByLabel("Passwort", { exact: true }).fill(password);
        await page.getByRole("button", { name: "Zum Workspace" }).click();
        await expect(
            page.getByRole("heading", {
                name: "Ein freier Platz für deinen ersten Plan.",
            }),
        ).toBeVisible();
        await openSettings(page, isMobile);
        const dialog = page.getByRole("dialog", { name: "Einstellungen" });
        await expect(page).toHaveURL(/#\/scenarios$/);
        await expect(
            dialog.getByRole("button", { name: "Speichern", exact: true }),
        ).toHaveCount(0);
        await expect(
            dialog.getByRole("button", { name: "Verwerfen" }),
        ).toHaveCount(0);
        await dialog.getByRole("combobox", { name: "Modus" }).click();
        await page.getByRole("option", { name: "Hell", exact: true }).click();
        await expect(dialog.getByRole("status")).toHaveText("Gespeichert.");
        await dialog.getByRole("combobox", { name: "Farbschema" }).click();
        await page.getByRole("option", { name: "Blau", exact: true }).click();
        await expect(dialog.getByRole("status")).toHaveText("Gespeichert.");
        await expect(page.locator("body")).toHaveCSS(
            "background-color",
            "rgb(248, 251, 255)",
        );
        const stored = await request.get(
            `${local}/rest/v1/user_preferences?user_id=eq.${user.id}&select=theme_mode,accent_color`,
            { headers },
        );
        expect(await stored.json()).toEqual([
            { theme_mode: "light", accent_color: "blue" },
        ]);
        await page
            .getByRole("button", { name: "Einstellungen schließen" })
            .click();
        await expect(dialog).toHaveCount(0);
        await page.reload();
        await expect(page.locator("html")).toHaveAttribute(
            "data-theme",
            "light",
        );
        await expect(page.locator("html")).toHaveAttribute(
            "data-color-scheme",
            "blue",
        );
        await openSettings(page, isMobile);
        await expect(
            dialog.getByRole("combobox", { name: "Modus" }),
        ).toHaveText("Hell");
        await expect(
            dialog.getByRole("combobox", { name: "Farbschema" }),
        ).toContainText("Blau");
        await page.keyboard.press("Escape");
        await expect(dialog).toHaveCount(0);
        if (isMobile)
            await page.getByRole("button", { name: "Menü öffnen" }).click();
        await page.getByRole("button", { name: "Benutzermenü öffnen" }).click();
        await page.getByRole("menuitem", { name: "Abmelden" }).click();
        await expect(page.locator("html")).toHaveAttribute(
            "data-theme",
            "dark",
        );
    } finally {
        await request.delete(`${local}/auth/v1/admin/users/${user.id}`, {
            headers,
        });
    }
});
