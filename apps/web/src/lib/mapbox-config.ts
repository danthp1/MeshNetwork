// Shared by Vite's preflight and the viewer. Never include a supplied value in errors.
export function publicMapboxToken(
    value: unknown,
    required = false,
): string | null {
    const candidate = typeof value === "string" ? value.trim() : value;
    if (candidate === undefined || candidate === null || candidate === "") {
        if (required)
            throw new Error(
                "MAPBOX_PUBLIC_TOKEN fehlt: öffentliches Repository-Secret für den Main-Build anlegen.",
            );
        return null;
    }
    if (
        typeof candidate !== "string" ||
        !/^pk\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(candidate)
    ) {
        throw new Error(
            "Mapbox benötigt einen öffentlichen pk.-Token. Geheime oder ungültige Tokens dürfen nicht ins Frontend.",
        );
    }
    return candidate;
}
