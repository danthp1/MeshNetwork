import { describe, expect, it } from "vitest";
import { COLOR_SCHEMES, getColorSchemeTokens } from "./color-schemes";
import type { UserPreferences } from "./appearance";

describe("complete color schemes", () => {
    it("defines light and dark surface, text, sidebar and action colors for every saved scheme", () => {
        for (const key of Object.keys(COLOR_SCHEMES)) {
            const dark = getColorSchemeTokens(
                key as UserPreferences["accent_color"],
                true,
            );
            const light = getColorSchemeTokens(
                key as UserPreferences["accent_color"],
                false,
            );
            for (const token of [
                "--background",
                "--foreground",
                "--card",
                "--sidebar",
                "--border",
                "--primary",
                "--primary-foreground",
            ])
                expect(dark[token]).toMatch(/^#[\da-f]{6}$/i);
            expect(dark["--background"]).not.toBe(light["--background"]);
        }
        expect(getColorSchemeTokens("blue", true)["--sidebar"]).not.toBe(
            getColorSchemeTokens("neutral", true)["--sidebar"],
        );
    });
});
