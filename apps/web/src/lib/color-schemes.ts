import { ACCENT_PRESETS, type UserPreferences } from "./appearance";

export const COLOR_SCHEMES = ACCENT_PRESETS;
type Tone = {
    background: string;
    surface: string;
    muted: string;
    border: string;
    text: string;
    secondary: string;
};
const TONES: Record<
    UserPreferences["accent_color"],
    { dark: Tone; light: Tone }
> = {
    lavender: {
        dark: {
            background: "#08070e",
            surface: "#111019",
            muted: "#1b1827",
            border: "#302b40",
            text: "#f6f3fc",
            secondary: "#aaa3bb",
        },
        light: {
            background: "#fcfbff",
            surface: "#ffffff",
            muted: "#f2eef9",
            border: "#e4ddee",
            text: "#241e31",
            secondary: "#71657f",
        },
    },
    blue: {
        dark: {
            background: "#080d14",
            surface: "#101823",
            muted: "#192738",
            border: "#2b3c52",
            text: "#f1f6fc",
            secondary: "#9aadc5",
        },
        light: {
            background: "#f8fbff",
            surface: "#ffffff",
            muted: "#edf3fb",
            border: "#dbe5f2",
            text: "#172438",
            secondary: "#5c6e85",
        },
    },
    green: {
        dark: {
            background: "#080e0b",
            surface: "#111c16",
            muted: "#1b2a20",
            border: "#2d4034",
            text: "#f0f8f3",
            secondary: "#9eb7a5",
        },
        light: {
            background: "#f8fcf9",
            surface: "#ffffff",
            muted: "#edf5ef",
            border: "#dce9df",
            text: "#1d2d22",
            secondary: "#657a6b",
        },
    },
    amber: {
        dark: {
            background: "#100c08",
            surface: "#1a150e",
            muted: "#2a2117",
            border: "#443626",
            text: "#fbf6ee",
            secondary: "#bbad98",
        },
        light: {
            background: "#fffcf7",
            surface: "#ffffff",
            muted: "#f8f1e7",
            border: "#ece0cf",
            text: "#30271a",
            secondary: "#7b6b54",
        },
    },
    rose: {
        dark: {
            background: "#11090e",
            surface: "#1c1118",
            muted: "#2c1b26",
            border: "#463040",
            text: "#fcf2f8",
            secondary: "#bea0b3",
        },
        light: {
            background: "#fffbfd",
            surface: "#ffffff",
            muted: "#f8edf3",
            border: "#eddae5",
            text: "#321f2b",
            secondary: "#846477",
        },
    },
    neutral: {
        dark: {
            background: "#09090b",
            surface: "#111113",
            muted: "#202023",
            border: "#303034",
            text: "#fafafa",
            secondary: "#a1a1aa",
        },
        light: {
            background: "#ffffff",
            surface: "#ffffff",
            muted: "#f4f4f5",
            border: "#e4e4e7",
            text: "#18181b",
            secondary: "#71717a",
        },
    },
};

export function getColorSchemeTokens(
    scheme: UserPreferences["accent_color"],
    dark: boolean,
): Record<string, string> {
    const tone = TONES[scheme][dark ? "dark" : "light"];
    const accent = COLOR_SCHEMES[scheme];
    return {
        "--background": tone.background,
        "--foreground": tone.text,
        "--card": tone.surface,
        "--popover": tone.surface,
        "--secondary": tone.muted,
        "--muted": tone.muted,
        "--muted-foreground": tone.secondary,
        "--accent": tone.muted,
        "--border": tone.border,
        "--input": tone.border,
        "--sidebar": tone.surface,
        "--sidebar-accent": tone.muted,
        "--input-surface": tone.surface,
        "--detail-surface": tone.surface,
        "--primary": accent.color,
        "--primary-foreground": accent.foreground,
        "--ring": accent.color,
        "--sketch-line": tone.secondary,
        "--destructive": dark ? "#fda4af" : "#b91c1c",
    };
}
