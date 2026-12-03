import { useSyncExternalStore } from "react";

const QUERY = "(max-width: 767px)";
const getSnapshot = () =>
    typeof window !== "undefined" &&
    Boolean(window.matchMedia?.(QUERY).matches);
function subscribe(listener: () => void) {
    if (!window.matchMedia) return () => {};
    const media = window.matchMedia(QUERY);
    media.addEventListener("change", listener);
    return () => media.removeEventListener("change", listener);
}
export function useIsMobile() {
    return useSyncExternalStore(subscribe, getSnapshot, () => false);
}
