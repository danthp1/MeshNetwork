import { beforeEach, expect, it } from "vitest";
import { DEFAULT_PREFERENCES } from "./appearance";
import {
    persistGuestPreferences,
    readGuestPreferences,
} from "./guest-preferences";

beforeEach(() => window.localStorage.clear());
it("restores guest appearance without storing account or session data", () => {
    persistGuestPreferences({ theme_mode: "light", accent_color: "blue" });
    expect(readGuestPreferences()).toEqual({
        theme_mode: "light",
        accent_color: "blue",
    });
    const stored = JSON.parse(
        window.localStorage.getItem("meshnetwork.guest-appearance.v1")!,
    );
    expect(Object.keys(stored).sort()).toEqual(["accent_color", "theme_mode"]);
});
it("ignores corrupt or unsupported guest appearance values", () => {
    window.localStorage.setItem(
        "meshnetwork.guest-appearance.v1",
        '{"theme_mode":"unknown","accent_color":"invalid"}',
    );
    expect(readGuestPreferences()).toEqual(DEFAULT_PREFERENCES);
});
