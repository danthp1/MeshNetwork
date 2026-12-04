import { expect, it } from "vitest";
import { publicMapboxToken } from "./mapbox-config";

it("permits offline development but requires a production token", () => {
    expect(publicMapboxToken(undefined)).toBeNull();
    expect(publicMapboxToken("")).toBeNull();
    expect(publicMapboxToken(" ")).toBeNull();
    expect(() => publicMapboxToken("", true)).toThrow(
        "MAPBOX_PUBLIC_TOKEN fehlt",
    );
});
it("accepts only public browser tokens and trims surrounding whitespace", () => {
    expect(publicMapboxToken(" pk.public-test.signature ")).toBe(
        "pk.public-test.signature",
    );
    for (const value of [
        "sk.private-secret.signature",
        "pk.invalid",
        "https://example.org/token",
        123,
    ]) {
        try {
            publicMapboxToken(value);
            throw new Error("accepted invalid token");
        } catch (error) {
            expect(String(error)).toContain("öffentlichen pk.-Token");
            expect(String(error)).not.toContain(String(value));
        }
    }
});
