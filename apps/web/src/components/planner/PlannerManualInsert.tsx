import { useState } from "react";
import { Loader2, MapPinPlus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CardDescription, CardTitle } from "@/components/ui/card";
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover";
import { PlannerPlaceSearch } from "./PlannerPlaceSearch";

/**
 * Inserts a node by hand into a calculated proposal (address or map click). Only
 * the new node is evaluated; the calculated nodes stay as they are.
 */
export function PlannerManualInsert({
    disabled,
    inserting,
    placing,
    error,
    onPlacing,
    onInsert,
}: {
    disabled: boolean;
    inserting: boolean;
    placing: boolean;
    error?: string | null;
    onPlacing: (on: boolean) => void;
    onInsert: (point: [number, number]) => void;
}) {
    const [open, setOpen] = useState(false);
    return (
        <div className="planner-manual-insert" data-testid="manual-insert">
            <Popover open={open} onOpenChange={setOpen}>
                <PopoverTrigger asChild>
                    <Button
                        variant={placing ? "secondary" : "outline"}
                        size="sm"
                        disabled={disabled || inserting}
                    >
                        {inserting ? (
                            <Loader2 className="animate-spin" />
                        ) : (
                            <Plus />
                        )}
                        {inserting
                            ? "Node wird berechnet …"
                            : placing
                              ? "Klick auf die Karte fügt Node ein"
                              : "Node einfügen"}
                    </Button>
                </PopoverTrigger>
                <PopoverContent
                    align="start"
                    className="planner-manual-popover"
                    aria-label="Node einfügen"
                >
                    <div className="planner-popover-head">
                        <CardTitle>Node einfügen</CardTitle>
                        <CardDescription>
                            Nur dieser Node wird berechnet, die übrigen bleiben
                            unverändert.
                        </CardDescription>
                    </div>
                    <PlannerPlaceSearch
                        onLocate={(center) => {
                            setOpen(false);
                            onInsert(center);
                        }}
                    />
                    <Button
                        variant="outline"
                        onClick={() => {
                            setOpen(false);
                            onPlacing(true);
                        }}
                    >
                        <MapPinPlus />
                        Auf der Karte wählen
                    </Button>
                </PopoverContent>
            </Popover>
            {placing && (
                <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onPlacing(false)}
                >
                    Abbrechen
                </Button>
            )}
            {error && (
                <CardDescription role="alert" className="text-destructive">
                    {error}
                </CardDescription>
            )}
        </div>
    );
}
