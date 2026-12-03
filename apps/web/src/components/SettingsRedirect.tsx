import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { setSettingsOpen } from "@/preferences";
import { useAppDispatch, useAppSelector } from "@/store";
import { LoadingState } from "./States";

// Preserve previously published settings URLs, but open a modal over the list.
export function SettingsRedirect({ mode }: { mode: "live" | "demo" }) {
    const dispatch = useAppDispatch();
    const navigate = useNavigate();
    const auth = useAppSelector((state) => state.workspace.auth);
    const preferences = useAppSelector((state) => state.preferences);
    const ready =
        preferences.ownerId === auth.userId &&
        (mode === "demo"
            ? preferences.status !== "idle"
            : preferences.status === "ready" || preferences.status === "error");
    useEffect(() => {
        if (!ready) return;
        dispatch(setSettingsOpen(true));
        navigate(mode === "demo" ? "/demo" : "/scenarios", { replace: true });
    }, [ready, dispatch, navigate, mode]);
    return <LoadingState text="Einstellungen werden geöffnet …" />;
}
