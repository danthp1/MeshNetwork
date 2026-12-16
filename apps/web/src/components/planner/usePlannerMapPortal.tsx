import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

/** React owns one stable portal; only its host moves between the dialog and workspace slots. */
export function usePlannerMapPortal(map: ReactNode) {
    const [host] = useState(() => {
        const element = document.createElement("div");
        element.className = "mesh-planner-map-host";
        return element;
    });
    const workspace = useRef<HTMLDivElement | null>(null);
    const dialog = useRef<HTMLDivElement | null>(null);
    const workspaceRef = useCallback(
        (element: HTMLDivElement | null) => {
            workspace.current = element;
            if (element && !dialog.current) element.appendChild(host);
        },
        [host],
    );
    const dialogRef = useCallback(
        (element: HTMLDivElement | null) => {
            dialog.current = element;
            const target = element ?? workspace.current;
            if (target) target.appendChild(host);
        },
        [host],
    );
    useEffect(() => {
        (dialog.current ?? workspace.current)?.appendChild(host);
        return () => host.remove();
    }, [host]);
    return { portal: createPortal(map, host), workspaceRef, dialogRef };
}
