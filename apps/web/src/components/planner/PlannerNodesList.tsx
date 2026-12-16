import { AlertCircle, Building2, Cpu, RotateCw, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { ComponentProps } from "react";
import { PlannerExistingSites } from "./PlannerExistingSites";
import { PlannerManualInsert } from "./PlannerManualInsert";
import { Separator } from "@/components/ui/separator";
import { Progress } from "@/components/ui/progress";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
    Empty,
    EmptyDescription,
    EmptyHeader,
    EmptyTitle,
} from "@/components/ui/empty";
import type { Candidate } from "@/lib/client-mesh-core";
import type { NetworkResult } from "@/network-mesh";
import type { NetworkInput } from "@/lib/network-mesh-core";
import type { MapboxBuildingInfo } from "@/lib/mapbox-buildings";
import { stopReasonText } from "./planner-status";

export type PlannerPanelStatus = {
    buildingState: MapboxBuildingInfo["status"];
    buildingText: string;
    modelText: string;
    progress: number | null;
    working: boolean;
    error: string | null;
    hasSource: boolean;
    onCancel: () => void;
    onRetryBuildings: () => void;
    onChooseSource: () => void;
};

export function PlannerNodesList({
    result,
    input,
    candidates,
    busy,
    activeNodeId,
    onSelectNode,
    onFocus,
    onFixed,
    status,
    existing,
    manual,
}: {
    result: NetworkResult | undefined;
    input: NetworkInput;
    candidates: Candidate[];
    busy: boolean;
    activeNodeId?: string;
    onSelectNode?: (id: string | undefined) => void;
    onFocus: (id: string) => void;
    onFixed: (id: string) => void;
    status: PlannerPanelStatus;
    /** Existing nodes by address/map; shown in the "Bestand" tab. */
    existing?: ComponentProps<typeof PlannerExistingSites>;
    /** Manual insertion into the calculated result. */
    manual?: {
        ids: string[];
        onRemove: (id: string) => void;
        insert: ComponentProps<typeof PlannerManualInsert>;
    };
}) {
    const manualIds = new Set(manual?.ids ?? []);
    const siteIds = new Set(existing?.sites.map((s) => s.id) ?? []);
    const nodes =
        result?.network.selected_nodes ??
        candidates.filter((n) => input.selectedIds.includes(n.id));
    const directNeighbors = new Set<string>();
    const directLinkCounts = new Map<string, number>();
    if (result) {
        for (const link of result.network.selected_links) {
            directLinkCounts.set(
                link.source,
                (directLinkCounts.get(link.source) ?? 0) + 1,
            );
            directLinkCounts.set(
                link.target,
                (directLinkCounts.get(link.target) ?? 0) + 1,
            );
            if (activeNodeId && link.source === activeNodeId)
                directNeighbors.add(link.target);
            else if (activeNodeId && link.target === activeNodeId)
                directNeighbors.add(link.source);
        }
    }
    return (
        <Card className="planner-nodes-card">
            <Tabs defaultValue="placed" className="planner-nodes-tabs">
                <div className="planner-nodes-head">
                    <div className="planner-card-title">
                        <CardTitle>Nodes</CardTitle>
                        <Badge variant="secondary">{nodes.length}</Badge>
                        {activeNodeId && onSelectNode && (
                            <Button
                                variant="ghost"
                                size="xs"
                                onClick={() => onSelectNode(undefined)}
                            >
                                Alle
                            </Button>
                        )}
                    </div>
                    <TabsList>
                        <TabsTrigger value="placed">Platziert</TabsTrigger>
                        <TabsTrigger
                            value="fixed"
                            disabled={!candidates.length && !existing}
                        >
                            Bestand
                            {!!existing?.sites.length && (
                                <Badge variant="secondary">
                                    {existing.sites.length}
                                </Badge>
                            )}
                        </TabsTrigger>
                    </TabsList>
                </div>
                {result && (
                    <div className="planner-result-summary">
                        <Badge variant="outline">
                            {result.network.selected_links.length} Links
                        </Badge>
                        <Badge
                            variant={
                                result.network.all_goals_met
                                    ? "secondary"
                                    : "outline"
                            }
                        >
                            {result.network.all_goals_met
                                ? "Ziele erreicht"
                                : "Ziele offen"}
                        </Badge>
                        <Badge variant="outline">
                            {Math.round(
                                result.network.area_coverage_ratio * 100,
                            )}{" "}
                            % Fläche
                        </Badge>
                        <CardDescription
                            className="planner-stop-reason"
                            data-testid="stop-reason"
                        >
                            {stopReasonText(result.network.stop_reason)} ·
                            Modell, unverifiziert
                        </CardDescription>
                    </div>
                )}
                <TabsContent value="placed" className="planner-nodes-content">
                    <ScrollArea className="h-full">
                        <div className="planner-nodes-scroll">
                            {result && manual && (
                                <PlannerManualInsert {...manual.insert} />
                            )}
                            {!nodes.length && (
                                <Empty className="planner-nodes-empty">
                                    <EmptyHeader>
                                        <EmptyTitle>
                                            Noch keine Nodes
                                        </EmptyTitle>
                                        <EmptyDescription>
                                            Parameter wählen und berechnen.
                                        </EmptyDescription>
                                    </EmptyHeader>
                                </Empty>
                            )}
                            {nodes.map((node, index) => {
                                const isSelected = node.id === activeNodeId;
                                const isNeighbor = directNeighbors.has(node.id);
                                const isDimmed =
                                    Boolean(activeNodeId) &&
                                    !isSelected &&
                                    !isNeighbor;
                                const linkCount =
                                    directLinkCounts.get(node.id) ?? 0;
                                const nodeCells =
                                    result?.nodeCoverage?.[node.id]?.length;
                                const isManual = manualIds.has(node.id);
                                return (
                                    <div
                                        key={node.id}
                                        className="planner-existing-row"
                                    >
                                        <Button
                                            variant="ghost"
                                            aria-pressed={isSelected}
                                            data-selected={
                                                isSelected || undefined
                                            }
                                            data-neighbor={
                                                isNeighbor || undefined
                                            }
                                            data-dimmed={isDimmed || undefined}
                                            className="planner-node-item"
                                            onClick={() => {
                                                if (onSelectNode) {
                                                    const next = isSelected
                                                        ? undefined
                                                        : node.id;
                                                    onSelectNode(next);
                                                    if (next) onFocus(next);
                                                } else {
                                                    onFocus(node.id);
                                                }
                                            }}
                                        >
                                            <span className="planner-node-index">
                                                {index + 1}
                                            </span>
                                            <span className="planner-node-text">
                                                <span className="planner-node-name">
                                                    {node.building_id}
                                                </span>
                                                <span className="planner-node-meta">
                                                    {isManual
                                                        ? "Manuell"
                                                        : input.selectedIds.includes(
                                                                node.id,
                                                            )
                                                          ? "Bestand"
                                                          : "Vorschlag"}{" "}
                                                    ·{" "}
                                                    {node.roof_height_m.toLocaleString(
                                                        "de",
                                                        {
                                                            maximumFractionDigits: 1,
                                                        },
                                                    )}{" "}
                                                    m
                                                    {result
                                                        ? ` · ${linkCount} ${linkCount === 1 ? "Link" : "Links"}`
                                                        : ""}
                                                    {isSelected &&
                                                    nodeCells !== undefined
                                                        ? ` · ${nodeCells} Funkzellen`
                                                        : ""}
                                                </span>
                                            </span>
                                            {isNeighbor && (
                                                <Badge
                                                    variant="outline"
                                                    className="planner-node-link-badge"
                                                >
                                                    Direkt
                                                </Badge>
                                            )}
                                        </Button>
                                        {isManual && manual && (
                                            <Button
                                                variant="ghost"
                                                size="icon-sm"
                                                aria-label={`${node.building_id} entfernen`}
                                                disabled={busy}
                                                onClick={() =>
                                                    manual.onRemove(node.id)
                                                }
                                            >
                                                <X />
                                            </Button>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </ScrollArea>
                </TabsContent>
                <TabsContent value="fixed" className="planner-nodes-content">
                    <ScrollArea className="h-full">
                        <div className="planner-nodes-scroll">
                            {existing && <PlannerExistingSites {...existing} />}
                            {!!candidates.length && (
                                <CardDescription className="planner-fixed-heading">
                                    Kandidaten festsetzen
                                </CardDescription>
                            )}
                            {[
                                ...new Set([
                                    ...candidates.map((n) => n.id),
                                    ...input.selectedIds,
                                ]),
                            ]
                                .filter((id) => !siteIds.has(id))
                                .map((id) => (
                                    <div className="planner-fixed-row" key={id}>
                                        <Checkbox
                                            id={`fixed-${id}`}
                                            checked={input.selectedIds.includes(
                                                id,
                                            )}
                                            disabled={busy}
                                            onCheckedChange={() => onFixed(id)}
                                        />
                                        <Label htmlFor={`fixed-${id}`}>
                                            {candidates.find((n) => n.id === id)
                                                ?.building_id ??
                                                "Standort fehlt im Paket"}
                                        </Label>
                                    </div>
                                ))}
                        </div>
                    </ScrollArea>
                </TabsContent>
            </Tabs>
            <Separator />
            <div className="planner-panel-status">
                {status.progress !== null && (
                    <div className="planner-progress-row">
                        <Progress
                            value={status.progress}
                            aria-label="Fortschritt"
                        />
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={status.onCancel}
                        >
                            Abbrechen
                        </Button>
                    </div>
                )}
                {status.error && (
                    <Alert
                        variant="destructive"
                        className="planner-runtime-message"
                    >
                        <AlertCircle />
                        <AlertTitle>Berechnung nicht möglich</AlertTitle>
                        <AlertDescription>
                            {status.error}
                            {!status.hasSource && (
                                <Button
                                    variant="link"
                                    size="sm"
                                    className="planner-inline-link"
                                    onClick={status.onChooseSource}
                                >
                                    Rechendaten wählen
                                </Button>
                            )}
                        </AlertDescription>
                    </Alert>
                )}
                <div className="planner-status-line">
                    <Building2 size={14} aria-hidden />
                    <span
                        data-testid="building-status"
                        data-source="mapbox"
                        data-state={status.buildingState}
                    >
                        {status.buildingText}
                    </span>
                    {status.buildingState === "error" && (
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Gebäude laden"
                            onClick={status.onRetryBuildings}
                        >
                            <RotateCw />
                        </Button>
                    )}
                </div>
                <div className="planner-status-line">
                    <Cpu size={14} aria-hidden />
                    <span
                        data-testid="model-data-status"
                        title={status.modelText}
                    >
                        {status.modelText}
                    </span>
                </div>
            </div>
        </Card>
    );
}
