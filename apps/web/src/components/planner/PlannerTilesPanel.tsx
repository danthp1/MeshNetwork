import { ArrowUpRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { PlanningTile } from "@/lib/area-tiles";
import type { TileBudget, TileRun } from "@/planner-plans";
import { TILE_STATE_LABEL } from "@/planner-tiles";
import type { TileState } from "@/planner-tiles";

const LIST_LIMIT = 300;

export type PlannerTileRow = PlanningTile & { state: TileState; nodes: number };

export function PlannerTilesPanel({
    tiles,
    sizeKm,
    computable,
    budget,
    run,
    busy,
    onBudget,
    onOpen,
    note,
}: {
    tiles: PlannerTileRow[];
    sizeKm: number;
    computable: boolean;
    budget: TileBudget;
    run: TileRun | undefined;
    busy: boolean;
    onBudget: (budget: TileBudget) => void;
    onOpen: (tile: PlanningTile) => void;
    /** Error from the last batch run. */
    note?: string;
}) {
    const done = tiles.filter((t) => t.state === "computed").length,
        nodes = tiles.reduce((n, t) => n + t.nodes, 0),
        running = run?.status === "running";
    const field = (
        id: string,
        label: string,
        value: number,
        max: number,
        apply: (n: number) => TileBudget,
    ) => (
        <div className="planner-tile-field">
            <Label htmlFor={id}>{label}</Label>
            <Input
                id={id}
                type="number"
                min={1}
                max={max}
                value={value}
                disabled={busy || running}
                onChange={(event) => {
                    const n = Math.round(Number(event.target.value));
                    if (Number.isFinite(n) && n >= 1 && n <= max)
                        onBudget(apply(n));
                }}
            />
        </div>
    );
    return (
        <Card className="planner-nodes-card" data-testid="tile-panel">
            <CardHeader>
                <div className="planner-card-title">
                    <CardTitle>Kacheln</CardTitle>
                    <Badge variant="secondary">{tiles.length}</Badge>
                </div>
                <CardDescription data-testid="tile-summary">
                    {sizeKm.toLocaleString("de")} km · {done}/{tiles.length}{" "}
                    berechnet · {nodes} Nodes
                </CardDescription>
            </CardHeader>
            <CardContent className="planner-tile-controls">
                {computable ? (
                    <div className="planner-tile-budget">
                        {field(
                            "tile-budget-nodes",
                            "Node-Budget",
                            budget.totalNodes,
                            100000,
                            (totalNodes) => ({ ...budget, totalNodes }),
                        )}
                        {field(
                            "tile-budget-tiles",
                            "Kacheln pro Lauf",
                            budget.maxTiles,
                            64,
                            (maxTiles) => ({ ...budget, maxTiles }),
                        )}
                    </div>
                ) : (
                    <CardDescription>
                        Region öffnen, um 1,5-km-Kacheln zu berechnen.
                    </CardDescription>
                )}
                {run && run.total > 0 && (
                    <div className="planner-tile-run" data-testid="tile-run">
                        <Progress value={(run.done / run.total) * 100} />
                        <CardDescription>
                            {run.done}/{run.total}
                            {run.status === "cancelled" && " · abgebrochen"}
                            {run.message && ` · ${run.message}`}
                        </CardDescription>
                    </div>
                )}
                {run && !run.total && run.message && (
                    <CardDescription>{run.message}</CardDescription>
                )}
                {note && (
                    <CardDescription
                        role="alert"
                        className="planner-runtime-message"
                    >
                        {note}
                    </CardDescription>
                )}
            </CardContent>
            <ScrollArea className="planner-tile-list">
                <CardContent>
                    {tiles.slice(0, LIST_LIMIT).map((tile) => (
                        <Card
                            key={tile.id}
                            className="planner-node-item"
                            data-testid="tile-item"
                            data-state={tile.state}
                        >
                            <CardContent className="planner-tile-row">
                                <Button
                                    variant="ghost"
                                    className="planner-node-button"
                                    aria-label={`Kachel ${tile.row + 1}/${tile.col + 1} öffnen`}
                                    disabled={busy || running}
                                    onClick={() => onOpen(tile)}
                                >
                                    <span>
                                        Kachel {tile.row + 1}/{tile.col + 1}
                                    </span>
                                    <ArrowUpRight size={14} />
                                </Button>
                                <div className="planner-node-meta">
                                    <Badge
                                        variant={
                                            tile.state === "error"
                                                ? "destructive"
                                                : tile.state === "computed"
                                                  ? "default"
                                                  : "secondary"
                                        }
                                    >
                                        {TILE_STATE_LABEL[tile.state]}
                                    </Badge>
                                    {tile.nodes > 0 && (
                                        <CardDescription>
                                            {tile.nodes} Nodes
                                        </CardDescription>
                                    )}
                                    {!tile.full && (
                                        <CardDescription>Rand</CardDescription>
                                    )}
                                </div>
                            </CardContent>
                        </Card>
                    ))}
                    {tiles.length > LIST_LIMIT && (
                        <CardDescription>
                            + {tiles.length - LIST_LIMIT} weitere auf der Karte
                        </CardDescription>
                    )}
                </CardContent>
            </ScrollArea>
        </Card>
    );
}
