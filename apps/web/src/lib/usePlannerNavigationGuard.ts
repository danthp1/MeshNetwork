import { useEffect, useRef } from "react";
import { useBlocker, useLocation, useNavigate } from "react-router-dom";
import type { NavigateOptions } from "react-router-dom";

/** Local protection only; never carries a draft through authentication. */
export function usePlannerNavigationGuard({
    dirty,
    saving,
    owner,
    onDiscard,
}: {
    dirty: boolean;
    saving: boolean;
    owner: string | null;
    onDiscard: () => void;
}) {
    const navigate = useNavigate(),
        location = useLocation(),
        allowed = useRef<string | null>(null),
        previousOwner = useRef(owner);
    const blocker = useBlocker(({ currentLocation }) => {
        if (allowed.current === currentLocation.key) {
            allowed.current = null;
            return false;
        }
        return saving || dirty;
    });
    useEffect(() => {
        allowed.current = null;
    }, [location.key]);
    useEffect(() => {
        if (!dirty) return;
        const beforeUnload = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = "";
        };
        window.addEventListener("beforeunload", beforeUnload);
        return () => window.removeEventListener("beforeunload", beforeUnload);
    }, [dirty]);
    useEffect(() => {
        if (previousOwner.current === owner) return;
        previousOwner.current = owner;
        allowed.current = null;
        if (blocker.state === "blocked") blocker.reset();
    }, [owner, blocker]);
    return {
        blocked: blocker.state === "blocked",
        stay: () => {
            if (blocker.state === "blocked") blocker.reset();
        },
        discard: () => {
            if (saving || blocker.state !== "blocked") return;
            // proceed() authorizes only the already-blocked transition itself.
            allowed.current = null;
            onDiscard();
            blocker.proceed();
        },
        navigateDiscarded: (path: string, options?: NavigateOptions) => {
            if (saving) return;
            // One use, bound to the current location, even if this hook stays mounted.
            allowed.current = location.key;
            onDiscard();
            navigate(path, options);
        },
    };
}
