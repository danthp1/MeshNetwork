import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

test("real local login, private examples, detail reload and logout", async ({
    page,
    request,
    isMobile,
}) => {
    test.skip(
        process.env.E2E_SUPABASE_LOCAL !== "1",
        "Requires the isolated local Supabase test stack",
    );
    const status = JSON.parse(
        execFileSync("../../scripts/supabase", ["status", "--output", "json"], {
            encoding: "utf8",
        }),
    );
    const local = process.env.E2E_SUPABASE_URL ?? status.API_URL;
    const email = `ui-${randomUUID()}@example.test`;
    const password = `${randomUUID()}Aa!`;
    const headers = {
        apikey: status.SERVICE_ROLE_KEY,
        Authorization: `Bearer ${status.SERVICE_ROLE_KEY}`,
    };
    const created = await request.post(`${local}/auth/v1/admin/users`, {
        headers,
        data: { email, password, email_confirm: true },
    });
    expect(created.ok()).toBe(true);
    const user = await created.json();
    try {
        await page.goto("#/login");
        await expect(page.locator(".mesh-glyph-art")).toBeVisible();
        await page.getByLabel("E-Mail-Adresse").fill(email);
        await page.getByLabel("Passwort", { exact: true }).fill(password);
        await page.getByRole("button", { name: "Zum Workspace" }).click();
        await expect(
            page.getByRole("heading", {
                name: "Ein freier Platz für deinen ersten Plan.",
            }),
        ).toBeVisible();
        await expect(page.locator(".mesh-glyph-art")).toHaveCount(0);
        await page
            .getByRole("button", { name: "Beispielprojekt anlegen" })
            .click();
        await page.getByRole("link", { name: "Campus West öffnen" }).click();
        await expect(
            page.getByRole("heading", { name: "Campus West", exact: true }),
        ).toBeVisible();
        await page.getByRole("tab", { name: /Standorte/ }).click();
        await expect(
            page.getByRole("cell", { name: "Hauptgebäude" }),
        ).toBeVisible();
        await page.reload();
        await expect(
            page.getByRole("heading", { name: "Campus West", exact: true }),
        ).toBeVisible();
        if (isMobile)
            await page.getByRole("button", { name: "Menü öffnen" }).click();
        await page.getByRole("button", { name: "Benutzermenü öffnen" }).click();
        await page.getByRole("menuitem", { name: "Abmelden" }).click();
        await expect(
            page.getByRole("heading", { name: "Dein Workspace wartet." }),
        ).toBeVisible();
    } finally {
        await request.delete(`${local}/auth/v1/admin/users/${user.id}`, {
            headers,
        });
    }
});
