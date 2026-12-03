import { useSyncExternalStore } from "react";
import { Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toggleMotion, useAppDispatch, useAppSelector } from "@/store";

const query = "(prefers-reduced-motion: reduce)";
const getReducedMotion = () =>
    typeof window !== "undefined" &&
    Boolean(window.matchMedia?.(query).matches);
function subscribe(listener: () => void) {
    if (!window.matchMedia) return () => {};
    const media = window.matchMedia(query);
    media.addEventListener("change", listener);
    return () => media.removeEventListener("change", listener);
}

export function MotionToggle() {
    const dispatch = useAppDispatch();
    const enabled = useAppSelector((state) => state.workspace.motionEnabled);
    const reduced = useSyncExternalStore(
        subscribe,
        getReducedMotion,
        () => true,
    );
    const label = reduced
        ? "Bewegung reduzieren ist aktiviert"
        : enabled
          ? "Animation pausieren"
          : "Animation fortsetzen";
    return (
        <Button
            variant="ghost"
            size="icon"
            className="motion-toggle"
            aria-label={label}
            title={label}
            disabled={reduced}
            onClick={() => dispatch(toggleMotion())}
        >
            {enabled && !reduced ? <Pause size={14} /> : <Play size={14} />}
        </Button>
    );
}
