export const THEME_MODES = ["dark", "light", "system"] as const;
export const ACCENT_PRESETS = {
    lavender: { label: "Lavendel", color: "#5e6ad2", foreground: "#ffffff" },
    blue: { label: "Blau", color: "#2563eb", foreground: "#ffffff" },
    green: { label: "Grün", color: "#15803d", foreground: "#ffffff" },
    amber: { label: "Amber", color: "#b45309", foreground: "#ffffff" },
    rose: { label: "Rosa", color: "#be185d", foreground: "#ffffff" },
    neutral: { label: "Neutral", color: "#71717a", foreground: "#ffffff" },
} as const;
export type UserPreferences = {
    theme_mode: (typeof THEME_MODES)[number];
    accent_color: keyof typeof ACCENT_PRESETS;
};
export const DEFAULT_PREFERENCES: UserPreferences = {
    theme_mode: "dark",
    accent_color: "lavender",
};
export function parsePreferences(value: unknown): UserPreferences {
    if (!value || typeof value !== "object")
        throw new Error("Ungültige Einstellungen.");
    const record = value as Record<string, unknown>;
    if (
        !THEME_MODES.includes(
            record.theme_mode as UserPreferences["theme_mode"],
        ) ||
        !Object.hasOwn(ACCENT_PRESETS, String(record.accent_color))
    )
        throw new Error("Ungültige Darstellungseinstellungen.");
    return {
        theme_mode: record.theme_mode as UserPreferences["theme_mode"],
        accent_color: record.accent_color as UserPreferences["accent_color"],
    };
}
