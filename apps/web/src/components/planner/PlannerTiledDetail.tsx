import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
    Activity,
    AlertCircle,
    ArrowLeft,
    Building2,
    Download,
    Loader2,
    MoreHorizontal,
    Pencil,
    Play,
    Radio,
    X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Progress } from "@/components/ui/progress";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
    Empty,
    EmptyDescription,
    EmptyHeader,
    EmptyTitle,
} from "@/components/ui/empty";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { IncrementalMeshMap } from "@/components/IncrementalMeshMap";
import type {
    AreaOverlay,
    MeshDrawingControls,
} from "@/components/IncrementalMeshMap";
import { PlannerAreaPicker } from "./PlannerAreaPicker";
import { PlannerParametersPopover } from "./PlannerParametersPopover";
import {
    PlannerSimulationLegend,
    PlannerSimulationPanel,
} from "./PlannerSimulationPanel";
import type { SimulationClickMode } from "./PlannerSimulationPanel";
import {
    BASE_TILE_KM,
    MAX_OVERVIEW_TILES,
    batchOrder,
    polygonExtentKm,
} from "@/lib/area-tiles";
import type { planningTiles } from "@/lib/area-tiles";
import {
    mergeAreaNetwork,
    redundantNodes,
    withoutNodes,
} from "@/lib/area-network";
import type { AreaSection } from "@/lib/area-network";
import {
    nodesInRadius,
    nodesOnBuilding,
    simulateFailures,
} from "@/lib/mesh-simulation";
import { validateNetworkInput } from "@/lib/network-mesh-core";
import type { ExistingSite } from "@/lib/network-mesh-core";
import { pointInPolygon } from "@/lib/planning-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PlannerExistingSites } from "./PlannerExistingSites";
import {
    addManualPlannerNode,
    plannerPlanResources,
    removeManualPlannerNode,
    tileBudgetChanged,
    updateLocalPlannerPlan,
} from "@/planner-plans";
import { PlannerManualInsert } from "./PlannerManualInsert";
import type { LocalPlannerPlan } from "@/planner-plans";
import {
    cancelTiledPlan,
    childPlans,
    descendantPoints,
    runTiledPlan,
    tileState,
} from "@/planner-tiles";
import { useAppDispatch, useAppSelector } from "@/store";

const NO_AREA = { row0: 0, column0: 0, row1: 40, column1: 40 };
const MAX_AREA_KM2 = MAX_OVERVIEW_TILES * BASE_TILE_KM * BASE_TILE_KM;
const NO_IDS: string[] = [];
const NO_SITES: ExistingSite[] = [];

type Point = [number, number];
type AreaNode = { id: string; point: Point; heightM?: number };

/**
 * Large plan shown as ONE area: the area is computed section by section in the
 * background (each with the original CNN/GNN, max. 1.5 km for 50 m cells), but
 * the interface shows the whole polygon, one node list, one coverage layer and
 * one simulation over the merged network.
 */
export function PlannerTiledDetail({
    plan,
    overview,
    prepared,
}: {
    plan: LocalPlannerPlan;
    overview: ReturnType<typeof planningTiles>;
    prepared: ReadonlySet<string>;
}) {
    const dispatch = useAppDispatch();
    // Sections are calculated without their own map: sample the visible DEM instead
    // of hitting the external terrain fallback once per section.
    const mapControls = useRef<MeshDrawingControls>(null);
    const sampleTerrain = (points: Point[]) =>
        mapControls.current?.sampleTerrain?.(points) ?? null;
    const plans = useAppSelector((s) => s.plannerPlans.items),
        meshRunning = useAppSelector((s) => s.networkMesh.status === "running"),
        saving = useAppSelector((s) => s.clientPersistence.saving);
    const [areaOpen, setAreaOpen] = useState(false),
        [fitRequest, setFitRequest] = useState(1),
        [camera, setCamera] = useState<{
            center: Point;
            zoom: number;
            id: number;
        }>(),
        [showCoverage, setShowCoverage] = useState(false),
        [activeNodeId, setActiveNodeId] = useState<string>(),
        [simulating, setSimulating] = useState(false),
        [failedIds, setFailedIds] = useState<string[]>(NO_IDS),
        [clickMode, setClickMode] = useState<SimulationClickMode>("node"),
        [outageRadius, setOutageRadius] = useState(300),
        [placing, setPlacing] = useState(false),
        [manualPlacing, setManualPlacing] = useState(false),
        [inserting, setInserting] = useState(false),
        [manualError, setManualError] = useState<string | null>(null);
    const input = plan.input,
        polygon = input.polygon!,
        run = plan.tileRun,
        running = run?.status === "running",
        locked = running || meshRunning || saving;
    const children = childPlans(plans, plan.id);
    const ordered = useMemo(
        () => batchOrder(overview.tiles, prepared, polygon),
        [overview, prepared, polygon],
    );
    const sections = useMemo(() => {
        const byTile = new Map(children.map((c) => [c.tileId, c]));
        return ordered.map((tile) => {
            const child = byTile.get(tile.id);
            return {
                child,
                state: tileState(plans, child, prepared.has(tile.id)),
            };
        });
    }, [children, ordered, plans, prepared]);
    // Sections without buildings (forest, water) are checked; nothing to place there.
    const computed = sections.filter((s) => s.state === "computed").length,
        processed = sections.filter(
            (s) => s.state === "computed" || s.state === "error",
        ).length,
        total = sections.length,
        allDone = total > 0 && processed === total;
    const resultKey = sections
        .map(
            (s) =>
                `${s.child?.id}:${s.child?.version}:${s.child?.status}:${s.child?.manualIds?.length ?? 0}`,
        )
        .join("|");
    const area = useMemo(() => {
        const list: AreaSection[] = [];
        for (const { child } of sections) {
            const result = child && plannerPlanResources.result(child);
            if (!child || !result) continue;
            list.push({
                id: child.id,
                network: result.network,
                nodeCoverage: result.nodeCoverage,
                nodeCellLoss: result.nodeCellLoss,
                vertices: plannerPlanResources.get(
                    child.id,
                    child.owner,
                    child.input.polygon,
                )?.vertices,
            });
        }
        return list.length
            ? mergeAreaNetwork(list, sampleTerrain, input.radio)
            : undefined;
        // The result key covers every section's version; terrain is read from the map.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [resultKey, run?.status]);
    const manualKey = children
        .flatMap((c) => (c.manualIds ?? []).map((n) => `${c.id}:${n}`))
        .join("|");
    const manualKeys = useMemo(
        () => (manualKey ? manualKey.split("|") : []),
        [manualKey],
    );
    // Global clean-up: nodes that add neither coverage nor connectivity are dropped.
    const pruned = useMemo(
        () =>
            area
                ? redundantNodes(
                      area.base,
                      // The user's own nodes (existing or inserted) are never dropped.
                      new Set([...area.existingIds, ...manualKeys]),
                  )
                : [],
        [area, manualKeys],
    );
    const base = useMemo(
        () => (area ? withoutNodes(area.base, pruned) : undefined),
        [area, pruned],
    );
    const subnets = useMemo(
        () => (base ? simulateFailures(base, []).components.length : 0),
        [base],
    );
    const sites = input.existingSites ?? NO_SITES;
    const nodes = useMemo(() => {
        const list: AreaNode[] = (base?.nodes ?? []).map((n) => ({
            id: n.id,
            point: n.wgs84 as Point,
            heightM: n.roof_height_m,
        }));
        // Sections whose heavy result was evicted still contribute their points.
        const known = new Set(list.map((n) => n.point.join(",")));
        for (const point of descendantPoints(plans, plan.id))
            if (!known.has(point.join(",")))
                list.push({ id: `p:${point.join(",")}`, point });
        return list;
    }, [base, plans, plan.id]);
    const outcome =
        simulating && base ? simulateFailures(base, failedIds) : undefined;
    const activeId =
        !simulating && nodes.some((n) => n.id === activeNodeId)
            ? activeNodeId
            : undefined;
    const overlay: AreaOverlay = useMemo(() => {
        const cells: AreaOverlay["cells"] = [];
        // Heatmap: each cell coloured by the best CNN path loss of the shown nodes.
        const pushCells = (
            list: Iterable<number>,
            role: AreaOverlay["cells"][number]["role"],
            loss: Map<number, number>,
        ) => {
            for (const cell of list) {
                const ring = area?.cellRing(cell);
                if (ring) cells.push({ ring, role, lossDb: loss.get(cell) });
            }
        };
        const coverageOf = (ids: string[]) =>
            new Set(ids.flatMap((id) => base?.nodeCoverage?.[id] ?? []));
        const allIds = base?.nodes.map((n) => n.id) ?? [];
        if (area && outcome)
            pushCells(
                outcome.coveredCells,
                "covered",
                area.cellLoss(outcome.mainIds),
            );
        else if (area && activeId) {
            const own = new Set(base?.nodeCoverage?.[activeId] ?? []);
            pushCells(own, "node", area.cellLoss([activeId]));
            // The rest of the network stays faintly visible around it.
            if (showCoverage)
                pushCells(
                    [...coverageOf(allIds)].filter((c) => !own.has(c)),
                    "dim",
                    area.cellLoss(allIds),
                );
        } else if (area && showCoverage)
            pushCells(coverageOf(allIds), "covered", area.cellLoss(allIds));
        const at = new Map(nodes.map((n) => [n.id, n.point]));
        const down = new Set(failedIds),
            cross = new Set(
                (area?.crossLinks ?? []).map((l) => `${l.source}|${l.target}`),
            );
        const seen = new Set<string>(),
            links: AreaOverlay["links"] = [];
        for (const l of base?.links ?? []) {
            const k = [l.source, l.target].sort().join("|");
            if (seen.has(k) || !at.has(l.source) || !at.has(l.target)) continue;
            seen.add(k);
            links.push({
                from: at.get(l.source)!,
                to: at.get(l.target)!,
                state:
                    outcome && (down.has(l.source) || down.has(l.target))
                        ? "down"
                        : cross.has(`${l.source}|${l.target}`)
                          ? "estimated"
                          : "active",
            });
        }
        const isolated = new Set(outcome?.isolatedIds ?? []),
            placed = new Set(nodes.map((n) => n.point.join(",")));
        return {
            cells,
            links,
            nodes: [
                ...nodes.map((n, i) => ({
                    id: n.id,
                    point: n.point,
                    n: i + 1,
                    state: outcome
                        ? down.has(n.id)
                            ? ("failed" as const)
                            : isolated.has(n.id)
                              ? ("isolated" as const)
                              : ("active" as const)
                        : n.id === activeId
                          ? ("selected" as const)
                          : area?.existingIds.has(n.id)
                            ? ("existing" as const)
                            : ("active" as const),
                })),
                // Existing nodes not calculated yet are shown as pins.
                ...sites
                    .filter((site) => !placed.has(site.point.join(",")))
                    .map((site, i) => ({
                        id: site.id,
                        point: site.point,
                        n: `B${i + 1}`,
                        state: "existing" as const,
                    })),
            ],
        };
    }, [area, base, outcome, activeId, showCoverage, nodes, failedIds, sites]);
    const extent = polygonExtentKm(polygon);
    const progress = running && run.total ? (run.done / run.total) * 100 : null;
    const status = running
        ? { label: "Berechnet …", variant: "secondary" as const }
        : allDone
          ? { label: "Modellvorschlag", variant: "secondary" as const }
          : computed
            ? { label: "Teilweise berechnet", variant: "outline" as const }
            : { label: "Entwurf", variant: "outline" as const };
    const focus = (id: string) => {
        const node = nodes.find((n) => n.id === id);
        if (node)
            setCamera((c) => ({
                center: node.point,
                zoom: 14.2,
                id: (c?.id ?? 0) + 1,
            }));
    };
    const toggleFailure = (id: string) => {
        if (!base) return;
        const building =
            clickMode === "building"
                ? base.nodes.find((n) => n.id === id)?.building_id
                : undefined;
        const ids = building ? nodesOnBuilding(base.nodes, building) : [id];
        setFailedIds((current) =>
            ids.every((n) => current.includes(n))
                ? current.filter((n) => !ids.includes(n))
                : [...current, ...ids],
        );
    };
    const start = () => {
        setSimulating(false);
        setFailedIds(NO_IDS);
        // The whole area is calculated; the per-section cap is Max. Nodes.
        dispatch(
            tileBudgetChanged({
                id: plan.id,
                budget: {
                    maxTiles: overview.tiles.length,
                    totalNodes: overview.tiles.length * input.maxNodes,
                },
            }),
        );
        void dispatch(runTiledPlan(plan.id, sampleTerrain));
    };
    // Existing nodes live on the whole plan; changing one resets only its section.
    const setSites = (next: ExistingSite[], changed: [number, number]) => {
        dispatch(
            updateLocalPlannerPlan(plan.id, { ...input, existingSites: next }),
        );
        for (const child of children)
            if (
                child.input.polygon &&
                pointInPolygon(changed, child.input.polygon)
            )
                dispatch(
                    updateLocalPlannerPlan(child.id, {
                        ...child.input,
                        existingSites: (child.input.existingSites ?? []).filter(
                            (s) => next.some((n) => n.id === s.id),
                        ),
                    }),
                );
    };
    const addSite = (point: [number, number], label?: string) =>
        setSites(
            [
                ...sites,
                {
                    id: crypto.randomUUID(),
                    point,
                    ...(label ? { label } : {}),
                },
            ],
            point,
        );
    const existing = {
        sites,
        busy: locked,
        placing,
        onPlacing: setPlacing,
        onAdd: addSite,
        onRemove: (siteId: string) => {
            const site = sites.find((s) => s.id === siteId);
            if (site)
                setSites(
                    sites.filter((s) => s.id !== siteId),
                    site.point,
                );
        },
        onFocus: (center: [number, number]) =>
            setCamera((c) => ({ center, zoom: 16, id: (c?.id ?? 0) + 1 })),
    };
    // Manual nodes go into the section that contains the point; nothing else changes.
    const manualIds = new Set(manualKeys);
    const insertManual = async (point: [number, number]) => {
        setManualPlacing(false);
        const child = children.find(
            (c) =>
                c.status === "ready" &&
                c.input.polygon &&
                pointInPolygon(point, c.input.polygon),
        );
        if (!child) {
            setManualError(
                "An dieser Stelle ist das Gebiet noch nicht berechnet.",
            );
            return;
        }
        setInserting(true);
        setManualError(null);
        const message = await dispatch(
            addManualPlannerNode(child.id, point, sampleTerrain),
        );
        setInserting(false);
        setManualError(message);
    };
    const removeManual = (mergedId: string) => {
        const [childId, ...rest] = mergedId.split(":");
        dispatch(removeManualPlannerNode(childId, rest.join(":")));
    };
    const exportPoints = () => {
        const url = URL.createObjectURL(
            new Blob(
                [
                    JSON.stringify(
                        {
                            type: "FeatureCollection",
                            properties: {
                                source: "client_prediction",
                                field_validated: false,
                                plan: plan.name,
                            },
                            features: nodes.map((n) => ({
                                type: "Feature",
                                properties: {},
                                geometry: {
                                    type: "Point",
                                    coordinates: n.point,
                                },
                            })),
                        },
                        null,
                        2,
                    ),
                ],
                { type: "application/geo+json" },
            ),
        );
        const link = document.createElement("a");
        link.href = url;
        link.download = "meshnetwork-nodes.geojson";
        link.click();
        URL.revokeObjectURL(url);
    };
    return (
        <main className="planner-detail" data-tiled="true">
            <header className="planner-detail-header">
                <div className="planner-detail-title">
                    <Button variant="ghost" size="icon" asChild>
                        <Link to="/client-mesh" aria-label="Zu den Planungen">
                            <ArrowLeft />
                        </Link>
                    </Button>
                    <div className="planner-detail-heading">
                        <h1>{plan.name}</h1>
                        <span data-testid="tile-area">
                            {Math.round(extent.areaKm2).toLocaleString("de")}{" "}
                            km²
                        </span>
                    </div>
                    <Badge variant={status.variant}>{status.label}</Badge>
                </div>
                <div className="planner-detail-actions">
                    <Button
                        variant={showCoverage ? "secondary" : "ghost"}
                        aria-pressed={showCoverage}
                        disabled={!area || locked}
                        onClick={() => setShowCoverage(!showCoverage)}
                    >
                        <Radio />
                        <span className="planner-action-label">
                            Funkabdeckung
                        </span>
                    </Button>
                    <Button
                        variant={simulating ? "secondary" : "ghost"}
                        aria-pressed={simulating}
                        disabled={!area || locked}
                        onClick={() => {
                            setSimulating(!simulating);
                            setFailedIds(NO_IDS);
                            setActiveNodeId(undefined);
                            setClickMode("node");
                        }}
                    >
                        <Activity />
                        <span className="planner-action-label">Simulation</span>
                    </Button>
                    <PlannerParametersPopover
                        input={input}
                        busy={locked}
                        canRun={(next) => {
                            try {
                                validateNetworkInput(next);
                                return overview.computable;
                            } catch {
                                return false;
                            }
                        }}
                        onApply={(next, runAfter) => {
                            dispatch(updateLocalPlannerPlan(plan.id, next));
                            // Parameters apply to the whole area: reset every computed part.
                            for (const child of children)
                                dispatch(
                                    updateLocalPlannerPlan(child.id, {
                                        ...child.input,
                                        goals: next.goals,
                                        maxNodes: next.maxNodes,
                                        radio: next.radio,
                                    }),
                                );
                            if (runAfter) start();
                        }}
                    />
                    {running ? (
                        <Button
                            variant="outline"
                            onClick={() => dispatch(cancelTiledPlan(plan.id))}
                        >
                            <Loader2 className="animate-spin" />
                            Abbrechen
                        </Button>
                    ) : (
                        <Button
                            disabled={locked || !overview.computable || allDone}
                            onClick={start}
                        >
                            <Play />
                            {processed && !allDone
                                ? "Weiter berechnen"
                                : "Berechnen"}
                        </Button>
                    )}
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button
                                variant="ghost"
                                size="icon"
                                aria-label="Weitere Aktionen"
                            >
                                <MoreHorizontal />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            <DropdownMenuItem
                                disabled={locked || children.length > 0}
                                onSelect={() => setAreaOpen(true)}
                            >
                                <Pencil />
                                Gebiet ändern
                            </DropdownMenuItem>
                            <DropdownMenuItem
                                disabled={!nodes.length}
                                onSelect={exportPoints}
                            >
                                <Download />
                                Nodes exportieren
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            </header>
            <div className="planner-detail-body">
                {simulating && base ? (
                    <PlannerSimulationPanel
                        base={base}
                        failedIds={failedIds}
                        onFailures={setFailedIds}
                        clickMode={clickMode}
                        onClickMode={setClickMode}
                        radiusM={outageRadius}
                        onRadius={setOutageRadius}
                        onFocus={focus}
                    />
                ) : (
                    <Card
                        className="planner-nodes-card"
                        data-testid="area-panel"
                    >
                        <Tabs
                            defaultValue="nodes"
                            className="planner-nodes-tabs"
                        >
                            <div className="planner-nodes-head">
                                <div className="planner-card-title">
                                    <CardTitle>Nodes</CardTitle>
                                    <Badge variant="secondary">
                                        {nodes.length}
                                    </Badge>
                                </div>
                                <TabsList>
                                    <TabsTrigger value="nodes">
                                        Platziert
                                    </TabsTrigger>
                                    <TabsTrigger value="existing">
                                        Bestand
                                        {!!sites.length && (
                                            <Badge variant="secondary">
                                                {sites.length}
                                            </Badge>
                                        )}
                                    </TabsTrigger>
                                </TabsList>
                            </div>
                            <TabsContent
                                value="nodes"
                                className="planner-nodes-content"
                            >
                                <ScrollArea className="h-full">
                                    <div className="planner-nodes-scroll">
                                        {area && (
                                            <PlannerManualInsert
                                                disabled={locked || simulating}
                                                inserting={inserting}
                                                placing={manualPlacing}
                                                error={manualError}
                                                onPlacing={(on) => {
                                                    setManualPlacing(on);
                                                    if (on) setPlacing(false);
                                                }}
                                                onInsert={(point) =>
                                                    void insertManual(point)
                                                }
                                            />
                                        )}
                                        {!nodes.length && (
                                            <Empty className="planner-nodes-empty">
                                                <EmptyHeader>
                                                    <EmptyTitle>
                                                        Noch keine Nodes
                                                    </EmptyTitle>
                                                    <EmptyDescription>
                                                        {overview.computable
                                                            ? "Parameter wählen und das ganze Gebiet berechnen."
                                                            : `Gebiet zu groß für die Browserberechnung (max. ca. ${Math.round(
                                                                  MAX_AREA_KM2,
                                                              ).toLocaleString(
                                                                  "de",
                                                              )} km²).`}
                                                    </EmptyDescription>
                                                </EmptyHeader>
                                            </Empty>
                                        )}
                                        {nodes.map((node, index) => (
                                            <div
                                                key={node.id}
                                                className="planner-existing-row"
                                            >
                                                <Button
                                                    variant="ghost"
                                                    className="planner-node-item"
                                                    data-active={
                                                        node.id === activeId ||
                                                        undefined
                                                    }
                                                    aria-pressed={
                                                        node.id === activeId
                                                    }
                                                    onClick={() => {
                                                        setActiveNodeId(
                                                            node.id === activeId
                                                                ? undefined
                                                                : node.id,
                                                        );
                                                        focus(node.id);
                                                    }}
                                                >
                                                    <span className="planner-node-index">
                                                        {index + 1}
                                                    </span>
                                                    <span className="planner-node-text">
                                                        <span className="planner-node-name">
                                                            Node {index + 1}
                                                            {manualIds.has(
                                                                node.id,
                                                            ) && " · Manuell"}
                                                        </span>
                                                        <span className="planner-node-meta">
                                                            {node.point[1].toFixed(
                                                                5,
                                                            )}
                                                            ,{" "}
                                                            {node.point[0].toFixed(
                                                                5,
                                                            )}
                                                            {node.heightM !==
                                                                undefined &&
                                                                ` · ${node.heightM.toLocaleString(
                                                                    "de",
                                                                    {
                                                                        maximumFractionDigits: 1,
                                                                    },
                                                                )} m`}
                                                        </span>
                                                    </span>
                                                </Button>
                                                {manualIds.has(node.id) && (
                                                    <Button
                                                        variant="ghost"
                                                        size="icon-sm"
                                                        aria-label={`Node ${index + 1} entfernen`}
                                                        disabled={locked}
                                                        onClick={() =>
                                                            removeManual(
                                                                node.id,
                                                            )
                                                        }
                                                    >
                                                        <X />
                                                    </Button>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                </ScrollArea>
                            </TabsContent>
                            <TabsContent
                                value="existing"
                                className="planner-nodes-content"
                            >
                                <ScrollArea className="h-full">
                                    <div className="planner-nodes-scroll">
                                        <PlannerExistingSites {...existing} />
                                    </div>
                                </ScrollArea>
                            </TabsContent>
                        </Tabs>
                        <Separator />
                        <div className="planner-panel-status">
                            {progress !== null && (
                                <div className="planner-progress-row">
                                    <Progress
                                        value={progress}
                                        aria-label="Fortschritt"
                                    />
                                    <span
                                        className="planner-progress-text"
                                        data-testid="area-progress"
                                    >
                                        {Math.round(progress)} %
                                    </span>
                                </div>
                            )}
                            {run?.status === "error" && (
                                <Alert
                                    variant="destructive"
                                    className="planner-runtime-message"
                                >
                                    <AlertCircle />
                                    <AlertTitle>
                                        Berechnung abgebrochen
                                    </AlertTitle>
                                    <AlertDescription>
                                        {run.message}
                                    </AlertDescription>
                                </Alert>
                            )}
                            <div className="planner-status-line">
                                <Building2 size={14} aria-hidden />
                                <span data-testid="area-status">
                                    {total
                                        ? `Gebiet zu ${Math.round(
                                              (processed / total) * 100,
                                          )} % berechnet`
                                        : "Noch nicht berechnet"}
                                    {run?.status !== "error" && run?.message
                                        ? ` · ${run.message}`
                                        : ""}
                                </span>
                            </div>
                            {subnets > 1 && (
                                <div className="planner-status-line">
                                    <AlertCircle size={14} aria-hidden />
                                    <span data-testid="area-subnets">
                                        {subnets} Teilnetze – dazwischen keine
                                        Funkverbindung möglich
                                    </span>
                                </div>
                            )}
                            {!!pruned.length && (
                                <div className="planner-status-line">
                                    <Activity size={14} aria-hidden />
                                    <span data-testid="pruned-nodes">
                                        {pruned.length} überflüssige Nodes
                                        entfernt
                                    </span>
                                </div>
                            )}
                            {!!area?.crossLinks.length && (
                                <div className="planner-status-line">
                                    <Radio size={14} aria-hidden />
                                    <span title="Zwischen getrennt berechneten Teilen: Funkbudget mit Gelände, ohne Gebäudehindernisse">
                                        {area.crossLinks.length} Verbindungen
                                        geschätzt (gestrichelt)
                                    </span>
                                </div>
                            )}
                        </div>
                    </Card>
                )}
                <Card className="planner-detail-map">
                    <CardContent>
                        <IncrementalMeshMap
                            area={NO_AREA}
                            polygon={polygon}
                            selectedIds={[]}
                            drawing={false}
                            disabled={locked}
                            onArea={() => {}}
                            initialCamera={{
                                center: polygon.coordinates[0][0],
                                zoom: 11,
                            }}
                            fitRequest={fitRequest}
                            cameraRequest={camera}
                            drawingControls={mapControls}
                            areaOverlay={overlay}
                            onAreaNodeClick={
                                // While placing, every click places (also on top of a node).
                                manualPlacing || placing
                                    ? undefined
                                    : simulating
                                      ? clickMode === "area"
                                          ? undefined
                                          : toggleFailure
                                      : area
                                        ? (id) =>
                                              setActiveNodeId((prev) =>
                                                  prev === id ? undefined : id,
                                              )
                                        : undefined
                            }
                            onMapPoint={
                                manualPlacing && !simulating && !locked
                                    ? (point) => void insertManual(point)
                                    : placing && !simulating && !locked
                                      ? (point) => {
                                            addSite(point);
                                            setPlacing(false);
                                        }
                                      : simulating &&
                                          clickMode === "area" &&
                                          base
                                        ? (point) =>
                                              setFailedIds(
                                                  nodesInRadius(
                                                      base.nodes,
                                                      point,
                                                      outageRadius,
                                                  ),
                                              )
                                        : undefined
                            }
                            onClearActiveNode={() => setActiveNodeId(undefined)}
                        />
                        {outcome && (
                            <PlannerSimulationLegend clickMode={clickMode} />
                        )}
                    </CardContent>
                </Card>
            </div>
            {areaOpen && (
                <PlannerAreaPicker
                    name={plan.name}
                    center={polygon.coordinates[0][0]}
                    initialPolygon={polygon}
                    onCancel={() => setAreaOpen(false)}
                    onConfirm={(next, name) => {
                        dispatch(
                            updateLocalPlannerPlan(plan.id, {
                                ...input,
                                polygon: next,
                                name,
                            }),
                        );
                        setFitRequest((n) => n + 1);
                        setAreaOpen(false);
                    }}
                />
            )}
        </main>
    );
}
