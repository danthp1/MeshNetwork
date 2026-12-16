import { useState } from "react";
import { MapPinPlus, Radio, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CardDescription } from "@/components/ui/card";
import { PlannerPlaceSearch } from "./PlannerPlaceSearch";
import { MAX_EXISTING_SITES, type ExistingSite } from "@/lib/network-mesh-core";

/**
 * Existing nodes of a plan: added by address search or by clicking the map, kept
 * fixed by the planner, which plans the new nodes around them.
 */
export function PlannerExistingSites({
    sites,
    busy,
    placing,
    onPlacing,
    onAdd,
    onRemove,
    onFocus,
}: {
    sites: ExistingSite[];
    busy: boolean;
    placing: boolean;
    onPlacing: (on: boolean) => void;
    onAdd: (point: [number, number], label?: string) => void;
    onRemove: (id: string) => void;
    onFocus: (point: [number, number]) => void;
}) {
    const [query, setQuery] = useState("");
    const full = sites.length >= MAX_EXISTING_SITES;
    return (
        <div className="planner-existing" data-testid="existing-sites">
            <div className="planner-existing-search">
                <PlannerPlaceSearch
                    onQueryChange={setQuery}
                    onLocate={(center) => {
                        if (!busy && !full)
                            onAdd(
                                center,
                                query.trim().slice(0, 120) || undefined,
                            );
                    }}
                />
            </div>
            <Button
                variant={placing ? "secondary" : "outline"}
                size="sm"
                aria-pressed={placing}
                disabled={busy || full}
                onClick={() => onPlacing(!placing)}
            >
                <MapPinPlus />
                {placing
                    ? "Klick auf die Karte setzt Node"
                    : "Auf Karte setzen"}
            </Button>
            {!sites.length && (
                <CardDescription>
                    Bestehende Nodes bleiben fest; neue Nodes werden darum herum
                    geplant.
                </CardDescription>
            )}
            {sites.map((site, index) => (
                <div
                    key={site.id}
                    className="planner-existing-row"
                    data-testid="existing-site"
                >
                    <Button
                        variant="ghost"
                        className="planner-node-item"
                        onClick={() => onFocus(site.point)}
                    >
                        <span className="planner-node-index planner-node-index-existing">
                            <Radio size={12} />
                        </span>
                        <span className="planner-node-text">
                            <span className="planner-node-name">
                                {site.label ?? `Bestand ${index + 1}`}
                            </span>
                            <span className="planner-node-meta">
                                {site.point[1].toFixed(5)},{" "}
                                {site.point[0].toFixed(5)}
                            </span>
                        </span>
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`${site.label ?? `Bestand ${index + 1}`} entfernen`}
                        disabled={busy}
                        onClick={() => onRemove(site.id)}
                    >
                        <X />
                    </Button>
                </div>
            ))}
            {full && (
                <Badge variant="outline">
                    Max. {MAX_EXISTING_SITES} bestehende Nodes
                </Badge>
            )}
        </div>
    );
}
