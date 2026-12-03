import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

test("appearance preferences persist in Supabase and survive reload", async ({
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
    const local = "http://127.0.0.1:54321";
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
        if (isMobile)
            await page.getByRole("button", { name: "Menü öffnen" }).click();
        await page.getByRole("button", { name: "Benutzermenü öffnen" }).click();
        await page.getByRole("menuitem", { name: "Einstellungen" }).click();
        await expect(
            page.getByRole("heading", { name: "Einstellungen", exact: true }),
        ).toBeVisible();
        await page.getByRole("combobox", { name: "Darstellung" }).click();
        await page.getByRole("option", { name: "Hell", exact: true }).click();
        await page.getByRole("radio", { name: "Blau", exact: true }).click();
        await expect(page.locator("body")).toHaveCSS(
            "background-color",
            "rgb(255, 255, 255)",
        );
        await expect(
            page.getByRole("button", { name: "Speichern", exact: true }),
        ).toHaveCSS("background-color", "rgb(37, 99, 235)");
        await page
            .getByRole("button", { name: "Speichern", exact: true })
            .click();
        await expect(page.getByRole("status")).toHaveText("Gespeichert.");
        const stored = await request.get(
            `${local}/rest/v1/user_preferences?user_id=eq.${user.id}&select=theme_mode,accent_color`,
            { headers },
        );
        expect(await stored.json()).toEqual([
            { theme_mode: "light", accent_color: "blue" },
        ]);
        await page.reload();
        await expect(page.locator("html")).toHaveAttribute(
            "data-theme",
            "light",
        );
        await expect(page.locator("html")).toHaveAttribute(
            "data-accent",
            "blue",
        );
        await expect(
            page.getByRole("combobox", { name: "Darstellung" }),
        ).toHaveText("Hell");
        await expect(
            page.getByRole("radio", { name: "Blau", exact: true }),
        ).toBeChecked();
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
