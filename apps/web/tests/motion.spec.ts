import { test, expect } from "@playwright/test";

test("auth artwork pauses while scenario nodes are simple static squares", async ({
    page,
}) => {
    await page.goto("#/login");
    const background = page.locator(".mesh-glyph-art__canvas");
    await expect(background).toHaveCSS("animation-name", "mesh-auth-orbit");
    await page.getByRole("button", { name: "Animation pausieren" }).click();
    await expect(background).toHaveCSS("animation-play-state", "paused");
    await page.getByRole("button", { name: "Animation fortsetzen" }).click();
    await expect(background).toHaveCSS("animation-play-state", "running");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(background).toHaveCSS("animation-name", "none");
    await expect(
        page.getByRole("button", { name: "Bewegung reduzieren ist aktiviert" }),
    ).toBeDisabled();

    await page.goto("#/demo/demo-1");
    await expect(
        page.getByRole("heading", { name: "Campus West", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".mesh-node-orbit")).toHaveCount(0);
    const site = page.getByRole("button", {
        name: "Standort Hauptgebäude auswählen",
    });
    const square = site.locator(".mesh-node-frame");
    expect(await square.getAttribute("width")).toBe(
        await square.getAttribute("height"),
    );
    await expect(site.locator("circle")).toHaveCount(0);
    const position = await site.getAttribute("transform");
    await site.click();
    expect(await site.getAttribute("transform")).toBe(position);
    await expect(
        page.getByRole("button", { name: "Animation pausieren" }),
    ).toHaveCount(0);
});
