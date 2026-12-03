import {
    DEFAULT_PREFERENCES,
    parsePreferences,
    type UserPreferences,
} from "./appearance";

const KEY = "meshnetwork.guest-appearance.v1";
export function readGuestPreferences(): UserPreferences {
    try {
        const stored = window.localStorage.getItem(KEY);
        return stored
            ? parsePreferences(JSON.parse(stored))
            : { ...DEFAULT_PREFERENCES };
    } catch {
        return { ...DEFAULT_PREFERENCES };
    }
}
export function persistGuestPreferences(
    preferences: UserPreferences,
): UserPreferences {
    const validated = parsePreferences(preferences);
    try {
        window.localStorage.setItem(KEY, JSON.stringify(validated));
    } catch {
        throw new Error(
            "Dein Browser hat die Speicherung blockiert. Die Änderung ist noch nicht gespeichert.",
        );
    }
    return validated;
}
