import { useLayoutEffect, useRef } from "react";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function PlannerWorkspace({
    name,
    onName,
    locked,
    saved,
    expanded,
    onExpanded,
    onImport,
    headerExtra,
    toolbar,
    map,
    dataStatus,
    children,
    footer,
    modalOpen,
    resultPresent,
}: {
    name: string;
    onName: (name: string) => void;
    locked: boolean;
    saved: boolean;
    expanded: boolean;
    onExpanded: () => void;
    onImport: () => void;
    headerExtra?: ReactNode;
    toolbar: ReactNode;
    map: ReactNode;
    dataStatus: ReactNode;
    children: ReactNode;
    footer: ReactNode;
    modalOpen?: boolean;
    resultPresent?: boolean;
}) {
    const panel = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        if (resultPresent && panel.current) panel.current.scrollTop = 0;
    }, [resultPresent]);
    return (
        <main
            inert={modalOpen}
            className={`mesh-planner-workspace${expanded ? " mesh-planner-expanded" : ""}`}
        >
            <header className="mesh-planner-header">
                <Button variant="ghost" asChild>
                    <Link to="/client-mesh">
                        <ArrowLeft size={16} />
                        <span>Planungen</span>
                    </Link>
                </Button>
                <div className="mesh-planner-name">
                    <Label htmlFor="planning-name" className="sr-only">
                        Planungsname
                    </Label>
                    <Input
                        id="planning-name"
                        maxLength={80}
                        value={name}
                        disabled={locked}
                        onChange={(e) => onName(e.target.value)}
                    />
                </div>
                <span className="mesh-planner-save-status">
                    {saved
                        ? "Privat gespeichert · unverifiziert"
                        : "Lokal · ungespeichert"}
                </span>
                {headerExtra}
                <Button variant="outline" disabled={locked} onClick={onImport}>
                    Importieren
                </Button>
            </header>
            <section
                className="mesh-planner-map"
                aria-label="Kartenarbeitsplatz"
            >
                <div className="mesh-planner-toolbar">
                    {toolbar}
                    <Button
                        className="mesh-planner-expand"
                        variant="ghost"
                        aria-expanded={expanded}
                        onClick={onExpanded}
                    >
                        {expanded ? "Vorgaben zeigen" : "Karte vergrößern"}
                    </Button>
                </div>
                {map}
            </section>
            <aside
                className="mesh-planner-panel"
                aria-label="Vorgaben und Ergebnis"
            >
                <div className="mesh-planner-data">{dataStatus}</div>
                <div ref={panel} className="mesh-planner-panel-scroll">
                    {children}
                </div>
                <footer className="mesh-planner-footer">{footer}</footer>
            </aside>
        </main>
    );
}
