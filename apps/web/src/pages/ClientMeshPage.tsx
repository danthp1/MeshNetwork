import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import {
    ArrowLeft,
    ChevronRight,
    Download,
    Loader2,
    Map as MapIcon,
    MapPinned,
    MoreHorizontal,
    Pencil,
    Play,
    Radio,
    Database,
    Activity,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription } from "@/components/ui/card";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
    Empty,
    EmptyDescription,
    EmptyHeader,
    EmptyMedia,
    EmptyTitle,
} from "@/components/ui/empty";
import { PlannerPlaceSearch } from "@/components/planner/PlannerPlaceSearch";
import { PlannerAreaPicker } from "@/components/planner/PlannerAreaPicker";
import { PlannerParametersPopover } from "@/components/planner/PlannerParametersPopover";
import { PlannerNodesList } from "@/components/planner/PlannerNodesList";
import { PlannerSourceDialog } from "@/components/planner/PlannerSourceDialog";
import {
    PlannerSimulationLegend,
    PlannerSimulationPanel,
} from "@/components/planner/PlannerSimulationPanel";
import type { SimulationClickMode } from "@/components/planner/PlannerSimulationPanel";
import {
    nodesInRadius,
    nodesOnBuilding,
    simulateFailures,
    simulationBase,
} from "@/lib/mesh-simulation";
import {
    formatPolygonArea,
    planStatus,
} from "@/components/planner/planner-status";
import { IncrementalMeshMap } from "@/components/IncrementalMeshMap";
import { PlannerTiledDetail } from "@/components/planner/PlannerTiledDetail";
import { needsTiling } from "@/lib/area-tiles";
import {
    descendantPoints,
    planOverview,
    preparedCoverage,
    preparedTileIds,
} from "@/planner-tiles";
import { usePolygonBuildings } from "@/components/planner/usePolygonBuildings";
import type { MeshDrawingControls } from "@/components/IncrementalMeshMap";
import {
    activateLocalPlannerPlan,
    attachLocalPlannerSource,
    addManualPlannerNode,
    cancelLocalPlannerPlan,
    removeManualPlannerNode,
    createLocalPlannerPlan,
    plannerPlanResources,
    runLocalPlannerPlan,
    setPlannerFailures,
    updateLocalPlannerPlan,
} from "@/planner-plans";
import { preparedSourceReason } from "@/lib/prepared-mesh-source";
import { validateNetworkInput } from "@/lib/network-mesh-core";
import type { ExistingSite } from "@/lib/network-mesh-core";
import { qualifyPlanningArea } from "@/lib/planning-area";
import type { MapboxBuildingInfo } from "@/lib/mapbox-buildings";
import { store, useAppDispatch, useAppSelector } from "@/store";
import "./planner-flow.css";
import "./client-radio.css";

const COORDINATES = /^-?\d+(\.\d+)?\s*[,;]\s*-?\d+(\.\d+)?$/;
const NO_FAILURES: string[] = [];

export function ClientMeshIndexPage() {
    const dispatch = useAppDispatch(),
        navigate = useNavigate();
    const owner = useAppSelector((s) => s.workspace.auth.userId);
    const allPlans = useAppSelector((s) => s.plannerPlans.items);
    const plans = allPlans.filter((p) => p.owner === owner && !p.parentId);
    const [query, setQuery] = useState(""),
        [center, setCenter] = useState<[number, number]>(),
        [error, setError] = useState("");
    const previousOwner = useRef(owner);
    useEffect(() => {
        if (previousOwner.current !== owner) {
            previousOwner.current = owner;
            setCenter(undefined);
            setQuery("");
        }
    }, [owner]);
    const suggestedName = COORDINATES.test(query.trim())
        ? "Neue Planung"
        : query.trim().slice(0, 80) || "Neue Planung";
    return (
        <main className="planner-overview">
            <section className="planner-hero">
                <h1 className="planner-hero-title">Wo möchtest du planen?</h1>
                <p className="planner-hero-lead">
                    Ort suchen, Gebiet festlegen, Netz berechnen.
                </p>
                <PlannerPlaceSearch
                    onQueryChange={setQuery}
                    onLocate={(value) => {
                        setCenter(value);
                        setError("");
                    }}
                />
                <Button
                    variant="ghost"
                    size="sm"
                    className="planner-hero-alt"
                    onClick={() => setCenter([10.45, 51.16])}
                >
                    <MapIcon />
                    Auf der Karte wählen
                </Button>
                {error && (
                    <CardDescription role="alert">{error}</CardDescription>
                )}
            </section>
            <section className="planner-plans" aria-label="Planungen">
                <div className="planner-section-head">
                    <h2>Planungen</h2>
                    {!!plans.length && (
                        <Badge variant="secondary">{plans.length}</Badge>
                    )}
                    <span className="planner-section-note">
                        Lokal · beim Neuladen verworfen
                    </span>
                </div>
                {!plans.length ? (
                    <Empty className="planner-empty">
                        <EmptyHeader>
                            <EmptyMedia>
                                <MapPinned />
                            </EmptyMedia>
                            <EmptyTitle>Noch keine Planung</EmptyTitle>
                            <EmptyDescription>
                                Suche oben einen Ort, um zu starten.
                            </EmptyDescription>
                        </EmptyHeader>
                    </Empty>
                ) : (
                    <div className="planner-table-frame">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Name</TableHead>
                                    <TableHead>Status</TableHead>
                                    <TableHead className="text-right">
                                        Nodes
                                    </TableHead>
                                    <TableHead className="hidden sm:table-cell text-right">
                                        Fläche
                                    </TableHead>
                                    <TableHead className="hidden md:table-cell">
                                        Erstellt
                                    </TableHead>
                                    <TableHead className="w-10">
                                        <span className="sr-only">Öffnen</span>
                                    </TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {plans.map((plan) => {
                                    // Large plans keep their results in invisible sections.
                                    const s = planStatus(
                                        plan.tileRun?.status === "running"
                                            ? "running"
                                            : plan.status === "draft" &&
                                                plan.nodes
                                              ? "ready"
                                              : plan.status,
                                    );
                                    return (
                                        <TableRow
                                            key={plan.id}
                                            data-testid="planning-row"
                                            className="planner-row"
                                            onClick={() =>
                                                navigate(
                                                    `/client-mesh/${plan.id}`,
                                                )
                                            }
                                        >
                                            <TableCell className="font-medium">
                                                <Link
                                                    className="planner-plan-link"
                                                    to={`/client-mesh/${plan.id}`}
                                                    onClick={(event) =>
                                                        event.stopPropagation()
                                                    }
                                                >
                                                    {plan.name}
                                                </Link>
                                            </TableCell>
                                            <TableCell>
                                                <Badge variant={s.variant}>
                                                    {s.label}
                                                </Badge>
                                            </TableCell>
                                            <TableCell className="text-right tabular-nums">
                                                {plan.nodes ||
                                                    descendantPoints(
                                                        allPlans,
                                                        plan.id,
                                                    ).length ||
                                                    "—"}
                                            </TableCell>
                                            <TableCell className="hidden sm:table-cell text-right tabular-nums text-muted-foreground">
                                                {formatPolygonArea(
                                                    plan.input.polygon,
                                                )}
                                            </TableCell>
                                            <TableCell className="hidden md:table-cell text-muted-foreground">
                                                {new Date(
                                                    plan.createdAt,
                                                ).toLocaleDateString("de")}
                                            </TableCell>
                                            <TableCell>
                                                <ChevronRight
                                                    size={16}
                                                    className="text-muted-foreground"
                                                    aria-hidden
                                                />
                                            </TableCell>
                                        </TableRow>
                                    );
                                })}
                            </TableBody>
                        </Table>
                    </div>
                )}
            </section>
            {center && (
                <PlannerAreaPicker
                    key={owner ?? "anonymous"}
                    center={center}
                    name={suggestedName}
                    onCancel={() => setCenter(undefined)}
                    onConfirm={(polygon, name) => {
                        try {
                            const id = dispatch(
                                createLocalPlannerPlan(polygon, name, owner),
                            );
                            if (id) {
                                setCenter(undefined);
                                navigate(`/client-mesh/${id}`);
                            }
                        } catch {
                            setError("Gebiet prüfen.");
                        }
                    }}
                />
            )}
        </main>
    );
}
export function ClientMeshNewPage() {
    return <Navigate to="/client-mesh" replace />;
}
export function ClientMeshPage() {
    const { id } = useParams();
    return <PlannerDetail key={id} id={id ?? ""} />;
}

function PlannerDetail({ id }: { id: string }) {
    const dispatch = useAppDispatch(),
        owner = useAppSelector((s) => s.workspace.auth.userId);
    const plan = useAppSelector((s) =>
        s.plannerPlans.items.find(
            (p) => p.id === id && p.owner === s.workspace.auth.userId,
        ),
    );
    const activeId = useAppSelector((s) => s.plannerPlans.activeId),
        runtime = useAppSelector((s) => s.networkMesh),
        saving = useAppSelector((s) => s.clientPersistence.saving);
    const mapControls = useRef<MeshDrawingControls>(null);
    const sampleTerrain = (points: [number, number][]) =>
        mapControls.current?.sampleTerrain?.(points) ?? null;
    const [sourceOpen, setSourceOpen] = useState(false),
        [areaOpen, setAreaOpen] = useState(false),
        [sourceRevision, setSourceRevision] = useState(0),
        [focusId, setFocusId] = useState<string>(),
        [fitRequest, setFitRequest] = useState(1),
        [buildingRequest, setBuildingRequest] = useState(0),
        [buildings, setBuildings] = useState<MapboxBuildingInfo>({
            status: "idle",
            featureCount: 0,
        });
    const [simulating, setSimulating] = useState(false),
        [showCoverage, setShowCoverage] = useState(false),
        [activeNodeId, setActiveNodeId] = useState<string>(),
        [clickMode, setClickMode] = useState<SimulationClickMode>("node"),
        [outageRadius, setOutageRadius] = useState(300),
        [placing, setPlacing] = useState(false),
        [manualPlacing, setManualPlacing] = useState(false),
        [inserting, setInserting] = useState(false),
        [manualError, setManualError] = useState<string | null>(null),
        [camera, setCamera] = useState<{
            center: [number, number];
            zoom: number;
            id: number;
        }>(),
        [outage, setOutage] = useState<{
            center: [number, number];
            radiusM: number;
        }>();
    useEffect(() => {
        dispatch(activateLocalPlannerPlan(id));
    }, [dispatch, id, owner]);
    const polygon = plan?.input.polygon;
    const [coverage, setCoverage] = useState<Float64Array | null>(null);
    const largePlan = !!polygon && needsTiling(polygon);
    useEffect(() => {
        if (!largePlan) return;
        let alive = true;
        void preparedCoverage().then((vertices) => {
            if (alive) setCoverage(vertices);
        });
        return () => {
            alive = false;
        };
    }, [largePlan]);
    const overview = useMemo(() => {
        if (!polygon) return undefined;
        const covered =
            !!coverage && qualifyPlanningArea(polygon, coverage).supported;
        if (!needsTiling(polygon, covered)) return undefined;
        try {
            return planOverview(polygon);
        } catch {
            return undefined;
        }
    }, [polygon, coverage]);
    const prepared = useMemo(
        () =>
            overview
                ? preparedTileIds(overview.tiles, coverage)
                : new Set<string>(),
        [overview, coverage],
    );
    const areaBuildings = usePolygonBuildings(id, owner, plan?.input.polygon);
    const failedIds = plan?.failedIds ?? NO_FAILURES;
    const setFailures = (ids: string[]) => {
        dispatch(setPlannerFailures({ id, failedIds: ids }));
        if (!ids.length) setOutage(undefined);
    };
    const network = plan
        ? plannerPlanResources.result(plan)?.network
        : undefined;
    const simBase = network ? simulationBase(network) : undefined,
        simOutcome =
            simulating && simBase
                ? simulateFailures(simBase, failedIds)
                : undefined;
    if (!plan)
        return (
            <main className="planner-not-found">
                <Empty>
                    <EmptyHeader>
                        <EmptyMedia>
                            <MapPinned />
                        </EmptyMedia>
                        <EmptyTitle>Planung nicht verfügbar</EmptyTitle>
                        <EmptyDescription>
                            Lokale Entwürfe werden nach Neuladen oder
                            Kontowechsel zurückgesetzt.
                        </EmptyDescription>
                    </EmptyHeader>
                    <Button asChild>
                        <Link to="/client-mesh">Zu den Planungen</Link>
                    </Button>
                </Empty>
            </main>
        );
    if (overview)
        return (
            <PlannerTiledDetail
                plan={plan}
                overview={overview}
                prepared={prepared}
            />
        );
    const input = plan.input,
        source = plannerPlanResources.get(id, owner, input.polygon)?.source,
        result = plannerPlanResources.result(plan);
    const sites = input.existingSites ?? [];
    const setSites = (next: ExistingSite[], removed?: string) =>
        dispatch(
            updateLocalPlannerPlan(id, {
                ...input,
                existingSites: next,
                selectedIds: removed
                    ? input.selectedIds.filter((s) => s !== removed)
                    : input.selectedIds,
            }),
        );
    const insertManual = async (point: [number, number]) => {
        setManualPlacing(false);
        setInserting(true);
        setManualError(null);
        const message = await dispatch(
            addManualPlannerNode(id, point, sampleTerrain),
        );
        setInserting(false);
        setManualError(message);
    };
    const addSite = (point: [number, number], label?: string) =>
        setSites([
            ...sites,
            { id: crypto.randomUUID(), point, ...(label ? { label } : {}) },
        ]);
    const preparing = plan.status === "preparing",
        busy = activeId === id && runtime.status === "running",
        working = preparing || busy,
        locked = working || saving;
    const sourceReason = source
        ? preparedSourceReason(
              source,
              input.polygon,
              input.goals.buildingCoverage,
              input.selectedIds,
          )
        : null;
    let inputReason: string | null = null;
    try {
        validateNetworkInput(input);
    } catch {
        inputReason = "Parameter prüfen.";
    }
    const buildingState =
        buildings.polygonKey === JSON.stringify(input.polygon)
            ? buildings.status
            : "loading";
    // Without a prepared source the profiles are built from the area's buildings.
    const buildingsPending =
        !source &&
        (areaBuildings.status === "loading" ||
            (areaBuildings.status === "idle" && buildingState === "loading"));
    const canRun =
        !!input.polygon &&
        !inputReason &&
        !buildingsPending &&
        (!source || !sourceReason);
    const buildingText =
        areaBuildings.status === "loading"
            ? `Gebäude laden … ${areaBuildings.loaded}/${areaBuildings.total || "…"}`
            : areaBuildings.status === "ready"
              ? `${areaBuildings.count.toLocaleString("de")} Gebäude im Gebiet`
              : buildingState === "ready"
                ? `${buildings.featureCount.toLocaleString("de")} Gebäude`
                : buildingState === "error"
                  ? "Gebäude nicht verfügbar"
                  : buildingState === "zoom_needed"
                    ? "Zoomen für Gebäude"
                    : buildingState === "empty"
                      ? "Keine Gebäude im Ausschnitt"
                      : "Gebäude laden …";
    const modelText = source
        ? `${source.packet.candidates.length} Standorte · ${source.source.label}`
        : preparing
          ? (plan.message ?? "Profile werden geladen …")
          : "CNN/GNN bereit";
    const progress = preparing
        ? plan.profileProgress && plan.profileProgress.total
            ? (plan.profileProgress.loaded / plan.profileProgress.total) * 100
            : 0
        : busy
          ? runtime.progress * 100
          : null;
    const status = planStatus(plan.status);
    const exportResult = () => {
        if (!result) return;
        const url = URL.createObjectURL(
            new Blob(
                [
                    JSON.stringify(
                        {
                            source: "client_prediction",
                            field_validated: false,
                            network: result.network,
                            area: result.area,
                            prepared_source: result.preparedSource,
                            timings: result.timings,
                            model_sha256: result.packet.model_sha256,
                            gnn_model_sha256: result.packet.gnn_model.sha256,
                        },
                        null,
                        2,
                    ),
                ],
                { type: "application/json" },
            ),
        );
        const link = document.createElement("a");
        link.href = url;
        link.download = "meshnetwork-network-proposal.json";
        link.click();
        URL.revokeObjectURL(url);
    };
    const validActiveNodeId =
        !simulating &&
        activeNodeId &&
        result?.network.selected_nodes.some((n) => n.id === activeNodeId)
            ? activeNodeId
            : undefined;
    const activeNodeCoveredCells = validActiveNodeId
        ? result?.nodeCoverage?.[validActiveNodeId]
        : undefined;
    const activeNodeCellLoss = validActiveNodeId
        ? result?.nodeCellLoss?.[validActiveNodeId]
        : undefined;
    const mapVertices = plannerPlanResources.get(
        id,
        owner,
        input.polygon,
    )?.vertices;
    const coverageAssessment =
        result && input.polygon && mapVertices
            ? {
                  targetCells: qualifyPlanningArea(input.polygon, mapVertices)
                      .cells,
                  knownCells: result.network.known_cells,
              }
            : undefined;
    return (
        <main className="planner-detail" data-source-revision={sourceRevision}>
            <header className="planner-detail-header">
                <div className="planner-detail-title">
                    <Button variant="ghost" size="icon" asChild>
                        <Link
                            to={
                                plan.parentId
                                    ? `/client-mesh/${plan.parentId}`
                                    : "/client-mesh"
                            }
                            aria-label={
                                plan.parentId
                                    ? "Zur übergeordneten Planung"
                                    : "Zu den Planungen"
                            }
                        >
                            <ArrowLeft />
                        </Link>
                    </Button>
                    <div className="planner-detail-heading">
                        <h1>{plan.name}</h1>
                        <span>{formatPolygonArea(input.polygon)}</span>
                    </div>
                    <Badge variant={result ? "secondary" : status.variant}>
                        {result ? "Modellvorschlag" : status.label}
                    </Badge>
                </div>
                <div className="planner-detail-actions">
                    <Button
                        variant={showCoverage ? "secondary" : "ghost"}
                        aria-pressed={showCoverage}
                        disabled={!result || locked}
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
                        disabled={!simBase || locked}
                        onClick={() => {
                            setSimulating(!simulating);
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
                                const compatible = plannerPlanResources.get(
                                    id,
                                    owner,
                                    next.polygon,
                                )?.source;
                                return (
                                    !!compatible &&
                                    !preparedSourceReason(
                                        compatible,
                                        next.polygon,
                                        next.goals.buildingCoverage,
                                        next.selectedIds,
                                    )
                                );
                            } catch {
                                return false;
                            }
                        }}
                        onApply={(next, run) => {
                            dispatch(updateLocalPlannerPlan(id, next));
                            if (run)
                                void dispatch(
                                    runLocalPlannerPlan(id, sampleTerrain),
                                );
                        }}
                    />
                    <Button
                        disabled={locked || !canRun}
                        onClick={() =>
                            void dispatch(
                                runLocalPlannerPlan(id, sampleTerrain),
                            )
                        }
                    >
                        {working ? (
                            <Loader2 className="animate-spin" />
                        ) : (
                            <Play />
                        )}
                        {preparing
                            ? "Profile laden …"
                            : busy
                              ? "Berechnet …"
                              : result
                                ? "Neu berechnen"
                                : "Berechnen"}
                    </Button>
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
                                disabled={locked}
                                onSelect={() => setAreaOpen(true)}
                            >
                                <Pencil />
                                Gebiet ändern
                            </DropdownMenuItem>
                            <DropdownMenuItem
                                disabled={locked}
                                onSelect={() => setSourceOpen(true)}
                            >
                                <Database />
                                Datenquelle
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                                disabled={!result}
                                onSelect={exportResult}
                            >
                                <Download />
                                Mesh-JSON exportieren
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            </header>
            <div className="planner-detail-body">
                {simulating && simBase ? (
                    <PlannerSimulationPanel
                        base={simBase}
                        failedIds={failedIds}
                        onFailures={setFailures}
                        clickMode={clickMode}
                        onClickMode={setClickMode}
                        radiusM={outageRadius}
                        onRadius={setOutageRadius}
                        onFocus={setFocusId}
                    />
                ) : (
                    <PlannerNodesList
                        result={result}
                        input={input}
                        candidates={source?.packet.candidates ?? []}
                        busy={locked}
                        activeNodeId={validActiveNodeId}
                        onSelectNode={setActiveNodeId}
                        onFocus={setFocusId}
                        onFixed={(nodeId) =>
                            dispatch(
                                updateLocalPlannerPlan(id, {
                                    ...input,
                                    selectedIds: input.selectedIds.includes(
                                        nodeId,
                                    )
                                        ? input.selectedIds.filter(
                                              (n) => n !== nodeId,
                                          )
                                        : [...input.selectedIds, nodeId],
                                }),
                            )
                        }
                        manual={{
                            ids: plan.manualIds ?? [],
                            onRemove: (nodeId) =>
                                dispatch(removeManualPlannerNode(id, nodeId)),
                            insert: {
                                disabled: locked || !result || simulating,
                                inserting,
                                placing: manualPlacing,
                                error: manualError,
                                onPlacing: (on) => {
                                    setManualPlacing(on);
                                    if (on) setPlacing(false);
                                },
                                onInsert: (point) => void insertManual(point),
                            },
                        }}
                        existing={{
                            sites,
                            busy: locked,
                            placing,
                            onPlacing: setPlacing,
                            onAdd: addSite,
                            onRemove: (siteId) =>
                                setSites(
                                    sites.filter((s) => s.id !== siteId),
                                    siteId,
                                ),
                            onFocus: (center) =>
                                setCamera((c) => ({
                                    center,
                                    zoom: 17,
                                    id: (c?.id ?? 0) + 1,
                                })),
                        }}
                        status={{
                            buildingState,
                            buildingText,
                            modelText,
                            progress,
                            working,
                            error:
                                plan.status === "error"
                                    ? (plan.message ?? null)
                                    : null,
                            hasSource: !!source,
                            onCancel: () =>
                                dispatch(cancelLocalPlannerPlan(id)),
                            onRetryBuildings: () =>
                                setBuildingRequest((n) => n + 1),
                            onChooseSource: () => setSourceOpen(true),
                        }}
                    />
                )}
                <Card className="planner-detail-map">
                    <CardContent>
                        <IncrementalMeshMap
                            drawingControls={mapControls}
                            area={input.area}
                            polygon={input.polygon}
                            packet={result?.packet ?? source?.packet}
                            vertices={mapVertices}
                            selectedIds={
                                result?.network.selected_nodes.map(
                                    (n) => n.id,
                                ) ?? input.selectedIds
                            }
                            existingIds={input.selectedIds}
                            step={
                                simOutcome && result
                                    ? {
                                          covered_cells: simBase?.nodeCoverage
                                              ? simOutcome.coveredCells
                                              : result.network.covered_cells,
                                          selected_links: simOutcome.links,
                                      }
                                    : result?.network
                            }
                            showAssessment={showCoverage || !!simOutcome}
                            assessment={
                                simOutcome && result
                                    ? {
                                          targetCells:
                                              result.network.covered_cells,
                                          knownCells:
                                              result.network.covered_cells,
                                      }
                                    : coverageAssessment
                            }
                            activeNodeId={validActiveNodeId}
                            activeNodeCoveredCells={activeNodeCoveredCells}
                            activeNodeCellLoss={activeNodeCellLoss}
                            cellLoss={result?.cellLoss}
                            onClearActiveNode={() => setActiveNodeId(undefined)}
                            drawing={false}
                            disabled={locked}
                            onArea={() => {}}
                            initialCamera={{
                                center: input.polygon!.coordinates[0][0],
                                zoom: 13,
                            }}
                            fitRequest={fitRequest}
                            focusId={focusId}
                            onMapboxBuildings={setBuildings}
                            onMapboxBuildingFeatures={(features) => {
                                // Viewport tiles are only a fallback for the full area load.
                                if (
                                    input.polygon &&
                                    areaBuildings.status !== "ready" &&
                                    areaBuildings.status !== "loading"
                                )
                                    plannerPlanResources.setBuildings(
                                        id,
                                        owner,
                                        input.polygon,
                                        features,
                                    );
                            }}
                            buildingRequest={buildingRequest}
                            failedIds={simulating ? failedIds : undefined}
                            isolatedIds={simOutcome?.isolatedIds}
                            outage={simulating ? outage : undefined}
                            onNodeClick={
                                simulating && simBase && clickMode !== "area"
                                    ? (nodeId) => {
                                          const building =
                                              clickMode === "building"
                                                  ? simBase.nodes.find(
                                                        (n) => n.id === nodeId,
                                                    )?.building_id
                                                  : undefined;
                                          const ids = building
                                              ? nodesOnBuilding(
                                                    simBase.nodes,
                                                    building,
                                                )
                                              : [nodeId];
                                          setFailures(
                                              ids.every((n) =>
                                                  failedIds.includes(n),
                                              )
                                                  ? failedIds.filter(
                                                        (n) => !ids.includes(n),
                                                    )
                                                  : [...failedIds, ...ids],
                                          );
                                      }
                                    : !simulating && result
                                      ? (nodeId) =>
                                            setActiveNodeId((prev) =>
                                                prev === nodeId
                                                    ? undefined
                                                    : nodeId,
                                            )
                                      : undefined
                            }
                            cameraRequest={camera}
                            areaOverlay={
                                sites.length
                                    ? {
                                          cells: [],
                                          links: [],
                                          nodes: sites.map((site, i) => ({
                                              id: site.id,
                                              point: site.point,
                                              n: `B${i + 1}`,
                                              state: "existing" as const,
                                          })),
                                      }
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
                                          simBase
                                        ? (point) => {
                                              setOutage({
                                                  center: point,
                                                  radiusM: outageRadius,
                                              });
                                              setFailures(
                                                  nodesInRadius(
                                                      simBase.nodes,
                                                      point,
                                                      outageRadius,
                                                  ),
                                              );
                                          }
                                        : undefined
                            }
                        />
                        {simOutcome && (
                            <PlannerSimulationLegend clickMode={clickMode} />
                        )}
                    </CardContent>
                </Card>
            </div>
            <PlannerSourceDialog
                open={sourceOpen}
                onOpenChange={setSourceOpen}
                input={input}
                owner={owner}
                getCurrent={() => {
                    const state = store.getState();
                    return {
                        owner: state.workspace.auth.userId,
                        input:
                            state.plannerPlans.items.find((p) => p.id === id)
                                ?.input ?? state.networkMesh.input,
                    };
                }}
                onApply={(value) => {
                    dispatch(attachLocalPlannerSource(id, value));
                    setSourceRevision((n) => n + 1);
                }}
                onBuiltIn={(value) => {
                    dispatch(attachLocalPlannerSource(id, value));
                    setSourceRevision((n) => n + 1);
                }}
            />
            {areaOpen && (
                <PlannerAreaPicker
                    name={plan.name}
                    center={input.polygon!.coordinates[0][0]}
                    initialPolygon={input.polygon}
                    onCancel={() => setAreaOpen(false)}
                    onConfirm={(polygon, name) => {
                        dispatch(
                            updateLocalPlannerPlan(id, {
                                ...input,
                                polygon,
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
