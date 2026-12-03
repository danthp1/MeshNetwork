import { test, expect } from "@playwright/test";

test("Zensical supports navigation, theme switching and local search", async ({
    page,
    isMobile,
}) => {
    const externalFonts: string[] = [];
    page.on("request", (request) => {
        if (/fonts\.(googleapis|gstatic)\.com/.test(request.url()))
            externalFonts.push(request.url());
    });
    await page.goto("./");
    await expect(page.locator(".md-content h1")).toContainText("MeshNetwork");
    if (process.env.DOCS_SCREENSHOT_DIR && !isMobile) {
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({
            path: `${process.env.DOCS_SCREENSHOT_DIR}/meshnetwork-zensical-light.png`,
            fullPage: true,
        });
    }
    await page.locator('label[for="__palette_1"]').click();
    await expect(page.locator("body")).toHaveAttribute(
        "data-md-color-scheme",
        "slate",
    );
    if (process.env.DOCS_SCREENSHOT_DIR && !isMobile) {
        await page.screenshot({
            path: `${process.env.DOCS_SCREENSHOT_DIR}/meshnetwork-zensical-dark.png`,
            fullPage: true,
        });
    }
    await page.locator('label[for="__palette_0"]').click();
    await expect(page.locator("body")).toHaveAttribute(
        "data-md-color-scheme",
        "default",
    );
    if (isMobile) await page.locator('label[for="__search"]').click();
    else await page.locator(".md-search__button").click();
    const input = page
        .locator(
            'input[type="search"]:visible, input[type="text"]:visible, input:not([type]):visible',
        )
        .first();
    await input.fill("Supabase");
    await expect(
        page.getByRole("option", { name: /Supabase/ }).first(),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await page.goto("docs/PROJECT/");
    await expect(page.locator(".md-content h1")).toContainText("LoRaMesh");
    expect(externalFonts).toEqual([]);
});
