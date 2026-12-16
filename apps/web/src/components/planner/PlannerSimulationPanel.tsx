import { useMemo } from "react";
import {
    Building2,
    ChevronDown,
    CircleDot,
    LocateFixed,
    Radar,
    RotateCcw,
    Shuffle,
    Zap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Card,
    CardAction,
    CardContent,
    CardDescription,
    CardFooter,
    CardHeader,
    CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
    Field,
    FieldDescription,
    FieldLabel,
    FieldLegend,
    FieldSet,
} from "@/components/ui/field";
import {
    Item,
    ItemActions,
    ItemContent,
    ItemDescription,
    ItemGroup,
    ItemMedia,
    ItemTitle,
} from "@/components/ui/item";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
    Tooltip,
    TooltipContent,
    TooltipTrigger,
} from "@/components/ui/tooltip";
import {
    criticalNodes,
    randomFailures,
    resilienceGrade,
    robustness,
    seededRandom,
    simulateFailures,
} from "@/lib/mesh-simulation";
import type { SimulationBase } from "@/lib/mesh-simulation";

export type SimulationClickMode = "node" | "building" | "area";

const percent = (value: number | null) =>
    value === null
        ? "–"
        : value.toLocaleString("de", {
              style: "percent",
              maximumFractionDigits: 0,
          });
const points = (now: number | null, before: number | null) =>
    now === null || before === null ? null : Math.round((now - before) * 100);
type NodeStateValue = "failed" | "isolated" | "active";

export function PlannerSimulationPanel({
    base,
    failedIds,
    onFailures,
    clickMode,
    onClickMode,
    radiusM,
    onRadius,
    onFocus,
}: {
    base: SimulationBase;
    failedIds: string[];
    onFailures: (ids: string[]) => void;
    clickMode: SimulationClickMode;
    onClickMode: (mode: SimulationClickMode) => void;
    radiusM: number;
    onRadius: (m: number) => void;
    onFocus: (id: string) => void;
}) {
    const baseline = useMemo(() => simulateFailures(base, []), [base]),
        outcome = useMemo(
            () => simulateFailures(base, failedIds),
            [base, failedIds],
        ),
        critical = useMemo(() => criticalNodes(base), [base]),
        grade = useMemo(() => resilienceGrade(base), [base]),
        rows = useMemo(() => robustness(base, 3, 2000, 200), [base]);
    const failed = new Set(failedIds),
        isolated = new Set(outcome.isolatedIds),
        number = new Map(base.nodes.map((n, i) => [n.id, i + 1]));
    const stateOf = (id: string): NodeStateValue =>
        failed.has(id) ? "failed" : isolated.has(id) ? "isolated" : "active";
    const toggle = (id: string) =>
        onFailures(
            failed.has(id)
                ? failedIds.filter((n) => n !== id)
                : [...failedIds, id],
        );
    const random = (count: number) =>
        onFailures(
            randomFailures(
                base.nodes.map((n) => n.id),
                count,
                seededRandom(Date.now()),
            ),
        );
    const maxRandom = Math.max(0, Math.min(3, base.nodes.length - 1));
    const reachable = base.nodes.length
        ? (outcome.mainIds.length / base.nodes.length) * 100
        : 0;
    return (
        <Card className="planner-nodes-card planner-simulation">
            <CardHeader className="planner-simulation-header">
                <CardTitle>Ausfallsimulation</CardTitle>
                <CardDescription>
                    {failedIds.length
                        ? `${failedIds.length} ${failedIds.length === 1 ? "Node" : "Nodes"} ausgefallen`
                        : "Ausfälle auf der Karte oder in der Liste setzen"}
                </CardDescription>
                <CardAction className="planner-simulation-action">
                    <Badge
                        variant={grade.variant}
                        data-testid="resilience-grade"
                    >
                        {grade.label}
                    </Badge>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label="Ausfälle zurücksetzen"
                                disabled={!failedIds.length}
                                onClick={() => onFailures([])}
                            >
                                <RotateCcw />
                            </Button>
                        </TooltipTrigger>
                        <TooltipContent>Zurücksetzen</TooltipContent>
                    </Tooltip>
                </CardAction>
            </CardHeader>

            <CardContent
                className="planner-simulation-section"
                data-testid="simulation-metrics"
            >
                <Item variant="outline" size="sm">
                    <ItemContent>
                        <ItemDescription>Netz erreichbar</ItemDescription>
                        <ItemTitle className="planner-simulation-value">
                            {outcome.mainIds.length}/{base.nodes.length}
                            <span>Nodes</span>
                        </ItemTitle>
                    </ItemContent>
                    <ItemActions>
                        <Delta
                            value={
                                outcome.mainIds.length - base.nodes.length ||
                                null
                            }
                        />
                    </ItemActions>
                    <Progress
                        value={reachable}
                        aria-label="Anteil erreichbarer Nodes"
                        className="planner-simulation-progress"
                    />
                </Item>
                <div className="planner-simulation-metrics">
                    <Metric
                        label="Teilnetze"
                        value={String(outcome.components.length)}
                    />
                    <Metric
                        label="Fläche"
                        value={percent(outcome.areaRatio)}
                        delta={points(outcome.areaRatio, baseline.areaRatio)}
                    />
                    <Metric
                        label="Gebäude"
                        value={percent(outcome.buildingRatio)}
                        delta={points(
                            outcome.buildingRatio,
                            baseline.buildingRatio,
                        )}
                    />
                </div>
            </CardContent>

            <Separator />

            <CardContent className="planner-simulation-section">
                <FieldSet>
                    <FieldLegend variant="label">Ausfall auslösen</FieldLegend>
                    <ToggleGroup
                        type="single"
                        variant="outline"
                        size="sm"
                        value={clickMode}
                        onValueChange={(v) =>
                            v && onClickMode(v as SimulationClickMode)
                        }
                        aria-label="Klick auf Karte"
                        className="planner-simulation-modes"
                    >
                        <ToggleGroupItem value="node">
                            <CircleDot />
                            Node
                        </ToggleGroupItem>
                        <ToggleGroupItem value="building">
                            <Building2 />
                            Gebäude
                        </ToggleGroupItem>
                        <ToggleGroupItem value="area">
                            <Radar />
                            Fläche
                        </ToggleGroupItem>
                    </ToggleGroup>
                    {clickMode === "area" && (
                        <Field>
                            <div className="planner-simulation-radius">
                                <FieldLabel htmlFor="outage-radius">
                                    Radius
                                </FieldLabel>
                                <span>{radiusM.toLocaleString("de")} m</span>
                            </div>
                            <Slider
                                id="outage-radius"
                                aria-label="Radius"
                                min={50}
                                max={2000}
                                step={50}
                                value={[radiusM]}
                                onValueChange={([v]) => onRadius(v)}
                            />
                            <FieldDescription>
                                Auf die Karte klicken, um den Bereich
                                auszuschalten.
                            </FieldDescription>
                        </Field>
                    )}
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button
                                variant="outline"
                                size="sm"
                                className="planner-simulation-scenario"
                            >
                                Szenario
                                <ChevronDown data-icon="inline-end" />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start">
                            <DropdownMenuLabel>
                                Szenario anwenden
                            </DropdownMenuLabel>
                            <DropdownMenuItem
                                disabled={!critical.length}
                                onSelect={() => onFailures([critical[0].id])}
                            >
                                <Zap />
                                Kritischster Node
                            </DropdownMenuItem>
                            {!!maxRandom && <DropdownMenuSeparator />}
                            {Array.from(
                                { length: maxRandom },
                                (_, i) => i + 1,
                            ).map((k) => (
                                <DropdownMenuItem
                                    key={k}
                                    onSelect={() => random(k)}
                                >
                                    <Shuffle />
                                    {k} zufällig
                                </DropdownMenuItem>
                            ))}
                        </DropdownMenuContent>
                    </DropdownMenu>
                </FieldSet>
            </CardContent>

            <Separator />

            <Tabs defaultValue="nodes" className="planner-nodes-tabs">
                <TabsList className="planner-simulation-tabs">
                    <TabsTrigger value="nodes">
                        Nodes
                        {!!failedIds.length && (
                            <Badge variant="destructive">
                                {failedIds.length}
                            </Badge>
                        )}
                    </TabsTrigger>
                    <TabsTrigger value="robustness">Robustheit</TabsTrigger>
                </TabsList>
                <TabsContent value="nodes" className="planner-nodes-content">
                    <ScrollArea className="h-full">
                        <ItemGroup className="planner-simulation-list">
                            {base.nodes.map((n) => {
                                const state = stateOf(n.id);
                                return (
                                    <Item
                                        key={n.id}
                                        size="xs"
                                        className="planner-simulation-row"
                                        data-state={state}
                                    >
                                        <ItemMedia>
                                            <Checkbox
                                                checked={state === "failed"}
                                                onCheckedChange={() =>
                                                    toggle(n.id)
                                                }
                                                aria-label={`Node ${number.get(n.id)} ausfallen lassen`}
                                            />
                                        </ItemMedia>
                                        <ItemContent>
                                            <ItemTitle className="planner-node-name">
                                                Node {number.get(n.id)}
                                            </ItemTitle>
                                            <ItemDescription className="planner-node-name">
                                                {n.building_id}
                                            </ItemDescription>
                                        </ItemContent>
                                        <ItemActions>
                                            <NodeState state={state} />
                                            <Tooltip>
                                                <TooltipTrigger asChild>
                                                    <Button
                                                        variant="ghost"
                                                        size="icon-xs"
                                                        aria-label={`Node ${number.get(n.id)} auf Karte zeigen`}
                                                        onClick={() =>
                                                            onFocus(n.id)
                                                        }
                                                    >
                                                        <LocateFixed />
                                                    </Button>
                                                </TooltipTrigger>
                                                <TooltipContent>
                                                    Auf Karte zeigen
                                                </TooltipContent>
                                            </Tooltip>
                                        </ItemActions>
                                    </Item>
                                );
                            })}
                        </ItemGroup>
                    </ScrollArea>
                </TabsContent>
                <TabsContent
                    value="robustness"
                    className="planner-nodes-content"
                >
                    <ScrollArea className="h-full">
                        <div
                            className="planner-simulation-robustness"
                            data-testid="robustness-table"
                        >
                            <ItemGroup>
                                {rows.map((r) => (
                                    <Item key={r.failures} size="xs">
                                        <ItemContent>
                                            <ItemTitle>
                                                {r.failures}{" "}
                                                {r.failures === 1
                                                    ? "Ausfall"
                                                    : "Ausfälle"}
                                                {!r.exact && (
                                                    <Badge variant="outline">
                                                        Stichprobe
                                                    </Badge>
                                                )}
                                            </ItemTitle>
                                            <ItemDescription>
                                                Ø {percent(r.meanReachable)}{" "}
                                                erreichbar · schlechtester Fall{" "}
                                                {percent(r.worstReachable)}
                                            </ItemDescription>
                                        </ItemContent>
                                        <Progress
                                            value={r.meanReachable * 100}
                                            aria-label={`${r.failures} Ausfälle: durchschnittlich erreichbar`}
                                            className="planner-simulation-progress"
                                        />
                                    </Item>
                                ))}
                            </ItemGroup>
                            <Separator />
                            <div className="planner-simulation-subhead">
                                <ItemTitle>Kritische Nodes</ItemTitle>
                                <ItemDescription>
                                    {grade.splits
                                        ? `${grade.splits} teilen das Netz`
                                        : "Keiner teilt das Netz"}
                                </ItemDescription>
                            </div>
                            <ItemGroup>
                                {critical.slice(0, 5).map((c) => (
                                    <Item key={c.id} size="xs">
                                        <ItemMedia
                                            variant="icon"
                                            className="planner-node-index"
                                        >
                                            {number.get(c.id)}
                                        </ItemMedia>
                                        <ItemContent>
                                            <ItemTitle>
                                                {percent(c.reachableRatio)}{" "}
                                                erreichbar
                                                {c.splits && (
                                                    <Badge variant="outline">
                                                        Teilt
                                                    </Badge>
                                                )}
                                            </ItemTitle>
                                            {c.areaRatio !== null && (
                                                <ItemDescription>
                                                    {percent(c.areaRatio)}{" "}
                                                    Fläche übrig
                                                </ItemDescription>
                                            )}
                                        </ItemContent>
                                        <ItemActions>
                                            <Button
                                                variant="outline"
                                                size="xs"
                                                onClick={() =>
                                                    onFailures([c.id])
                                                }
                                            >
                                                Simulieren
                                            </Button>
                                        </ItemActions>
                                    </Item>
                                ))}
                            </ItemGroup>
                        </div>
                    </ScrollArea>
                </TabsContent>
            </Tabs>

            <CardFooter className="planner-simulation-footer">
                <CardDescription>
                    Graph-Simulation auf Modelllinks · keine
                    Funk-/Hardwareprüfung
                </CardDescription>
            </CardFooter>
        </Card>
    );
}

function Delta({ value }: { value: number | null | undefined }) {
    if (!value) return null;
    return (
        <Badge variant={value < 0 ? "destructive" : "secondary"}>
            {value > 0 ? "+" : "−"}
            {Math.abs(value)}
        </Badge>
    );
}

function Metric({
    label,
    value,
    delta,
}: {
    label: string;
    value: string;
    delta?: number | null;
}) {
    return (
        <Item variant="outline" size="xs" className="planner-simulation-metric">
            <ItemContent>
                <ItemDescription>{label}</ItemDescription>
                <ItemTitle className="planner-simulation-value">
                    {value}
                </ItemTitle>
            </ItemContent>
            {!!delta && (
                <ItemDescription
                    className="planner-simulation-delta"
                    data-direction={delta < 0 ? "down" : "up"}
                >
                    {delta > 0 ? "+" : "−"}
                    {Math.abs(delta)} pp
                </ItemDescription>
            )}
        </Item>
    );
}

function NodeState({ state }: { state: NodeStateValue }) {
    return state === "failed" ? (
        <Badge variant="destructive">Ausgefallen</Badge>
    ) : state === "isolated" ? (
        <Badge variant="outline">Abgeschnitten</Badge>
    ) : (
        <Badge variant="secondary">Aktiv</Badge>
    );
}

export function PlannerSimulationLegend({
    clickMode,
}: {
    clickMode: SimulationClickMode;
}) {
    return (
        <Card
            size="sm"
            className="planner-simulation-legend"
            data-testid="simulation-legend"
        >
            <CardContent>
                <CardDescription className="planner-simulation-hint">
                    {clickMode === "node"
                        ? "Node anklicken: Ausfall an/aus"
                        : clickMode === "building"
                          ? "Gebäude anklicken: alle Nodes darauf"
                          : "Karte anklicken: Flächenausfall"}
                </CardDescription>
                <ul>
                    <li data-key="active">Aktiv</li>
                    <li data-key="failed">Ausgefallen</li>
                    <li data-key="isolated">Abgeschnitten</li>
                    <li data-key="lost">Verlorene Abdeckung</li>
                </ul>
            </CardContent>
        </Card>
    );
}
