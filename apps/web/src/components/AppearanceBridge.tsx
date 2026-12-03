import { useEffect, useLayoutEffect, useSyncExternalStore } from "react";
import { useLocation } from "react-router-dom";
import { ACCENT_PRESETS, DEFAULT_PREFERENCES } from "@/lib/appearance";
import { loadPreferences, setPreferenceOwner } from "@/preferences";
import { useAppDispatch, useAppSelector } from "@/store";

const mediaQuery = "(prefers-color-scheme: dark)";
const systemDark = () =>
    typeof window !== "undefined" &&
    Boolean(window.matchMedia?.(mediaQuery).matches);
function subscribe(listener: () => void) {
    if (!window.matchMedia) return () => {};
    const media = window.matchMedia(mediaQuery);
    media.addEventListener("change", listener);
    return () => media.removeEventListener("change", listener);
}

export function AppearanceBridge() {
    const dispatch = useAppDispatch();
    const userId = useAppSelector((state) => state.workspace.auth.userId);
    const preferences = useAppSelector((state) => state.preferences);
    const { pathname } = useLocation();
    const darkSystem = useSyncExternalStore(subscribe, systemDark, () => true);
    useEffect(() => {
        dispatch(setPreferenceOwner(userId));
        if (userId) {
            const request = dispatch(loadPreferences(userId));
            return () => request.abort();
        }
    }, [dispatch, userId]);
    const values =
        preferences.ownerId === userId
            ? preferences.draft
            : DEFAULT_PREFERENCES;
    // The auth artwork stays on its deliberately black canvas.
    const dark =
        pathname === "/login" ||
        values.theme_mode === "dark" ||
        (values.theme_mode === "system" && darkSystem);
    const accent = ACCENT_PRESETS[values.accent_color];
    useLayoutEffect(() => {
        const root = document.documentElement;
        root.classList.toggle("dark", dark);
        root.classList.toggle("light", !dark);
        root.dataset.theme = dark ? "dark" : "light";
        root.dataset.accent = values.accent_color;
        root.style.setProperty("--primary", accent.color);
        root.style.setProperty("--primary-foreground", accent.foreground);
        root.style.setProperty("--ring", accent.color);
        document
            .querySelector('meta[name="theme-color"]')
            ?.setAttribute("content", dark ? "#000000" : "#ffffff");
    }, [dark, accent, values.accent_color]);
    return null;
}
