import { useEffect, useImperativeHandle, useRef, useState } from "react";
import type { Ref } from "react";
import type { Map, GeoJSONSource } from "mapbox-gl";
import { publicMapboxToken } from "@/lib/mapbox-config";
import {
    buildingAt,
    meshMapData,
    nearestVertex,
    vertex,
} from "@/lib/incremental-map";
import { areaCandidates } from "@/lib/client-mesh-core";
import type { MeshArea, MeshPacket } from "@/lib/client-mesh-core";
import type { IncrementalStep } from "@/lib/incremental-mesh-core";
import {
    pointInPolygon,
    pointInRing,
    validatePlanningPolygon,
} from "@/lib/planning-area";
import type { PlanningPolygon } from "@/lib/planning-area";
import type { OsmBuildings } from "@/lib/osm-buildings";
import {
    mapboxBuildingsInPolygon,
    radiusPolygon,
} from "@/lib/mapbox-buildings";
import type { MapboxBuildingInfo } from "@/lib/mapbox-buildings";
import { Button } from "./ui/button";
import { CardDescription } from "./ui/card";
import "mapbox-gl/dist/mapbox-gl.css";

export type MeshDrawingControls = {
    undo: () => void;
    finish: () => void;
    center: () => [number, number] | undefined;
    sampleTerrain?: (points: [number, number][]) => Float32Array | null;
};
type Props = {
    packet?: MeshPacket;
    vertices?: Float64Array;
    area: MeshArea;
    selectedIds: string[];
    step?: Pick<IncrementalStep, "covered_cells" | "selected_links">;
    existingIds?: string[];
    selectingExisting?: boolean;
    onExisting?: (id: string) => void;
    drawing: boolean;
    disabled: boolean;
    onArea: (a: MeshArea) => void;
    polygon?: PlanningPolygon;
    onPolygon?: (p: PlanningPolygon) => void;
    drawSession?: number;
    onDraftChange?: (count: number) => void;
    showAssessment?: boolean;
    assessment?: { targetCells: number[]; knownCells: number[] };
    fitRequest?: number;
    focusId?: string;
    osmBuildings?: OsmBuildings;
    cameraRequest?: { center: [number, number]; zoom: number; id: number };
    primaryAreaAction?: boolean;
    drawingControls?: Ref<MeshDrawingControls>;
    showDrawingControls?: boolean;
    initialCamera?: { center: [number, number]; zoom: number };
    onMapboxBuildings?: (info: MapboxBuildingInfo) => void;
    onMapboxBuildingFeatures?: (features: CachedMapboxBuilding[]) => void;
    buildingRequest?: number;
    /** Failure simulation: outage/cut-off nodes, node toggling and area-outage clicks. */
    failedIds?: string[];
    isolatedIds?: string[];
    onNodeClick?: (id: string) => void;
    onMapPoint?: (point: [number, number]) => void;
    outage?: { center: [number, number]; radiusM: number };
    /** Tile overview of large plans; `state` drives the semantic fill. */
    tiles?: { id: string; ring: [number, number][]; state: string }[];
    tilePoints?: [number, number][];
    onTileSelect?: (id: string) => void;
    /** Large plans: the whole area as one merged network (cells, links, nodes). */
    areaOverlay?: AreaOverlay;
    onAreaNodeClick?: (id: string) => void;
    /** Single-node inspection: highlights its radio coverage and direct links. */
    activeNodeId?: string;
    activeNodeCoveredCells?: number[];
    activeNodeCellLoss?: number[];
    cellLoss?: Record<number, number>;
    onClearActiveNode?: () => void;
};
type CachedMapboxBuilding = ReturnType<typeof mapboxBuildingsInPolygon>[number];
export type AreaOverlay = {
    cells: {
        ring: [number, number][];
        role: "covered" | "node" | "dim";
        /** CNN path loss in dB; drives the same heatmap ramp as a single plan. */
        lossDb?: number;
    }[];
    links: {
        from: [number, number];
        to: [number, number];
        state: "active" | "estimated" | "down";
    }[];
    nodes: {
        id: string;
        point: [number, number];
        /** Map label: node number, or e.g. "B1" for an existing node. */
        n: number | string;
        state: "active" | "failed" | "isolated" | "selected" | "existing";
    }[];
};
export function IncrementalMeshMap(props: Props) {
    const { drawing, drawSession, onDraftChange } = props;
    const onBuildings = props.onMapboxBuildings,
        inputPolygon = props.polygon;
    const container = useRef<HTMLDivElement>(null),
        mapRef = useRef<Map | null>(null),
        latest = useRef(props);
    const sync = useRef<(() => void) | null>(null),
        anchor = useRef<[number, number] | null>(null);
    const fit = useRef<(() => void) | null>(null),
        fittedRequest = useRef(0);
    const buildingReload = useRef<(() => void) | null>(null),
        buildingReport = useRef(""),
        accumulatedBuildings = useRef(
            new globalThis.Map<string, CachedMapboxBuilding>(),
        ),
        accumulatedPolygon = useRef("");
    const [mapboxBuildingCount, setMapboxBuildingCount] = useState(0),
        [mapboxRenderedCount, setMapboxRenderedCount] = useState(0);
    const [mapboxSourceFeatureCount, setMapboxSourceFeatureCount] = useState(0),
        [mapboxSourceFeatureTypes, setMapboxSourceFeatureTypes] = useState("");
    const camera = useRef<(() => void) | null>(null),
        cameraId = useRef(0);
    const [status, setStatus] = useState("Karte lädt …");
    const draft = useRef<[number, number][]>([]),
        [draftState, setDraftState] = useState({ count: 0, session: -1 });
    const draftCount =
        props.drawing && draftState.session === (props.drawSession ?? 0)
            ? draftState.count
            : 0;
    const [token] = useState(() => {
        try {
            return publicMapboxToken(import.meta.env.VITE_MAPBOX_PUBLIC_TOKEN);
        } catch {
            return null;
        }
    });
    function undo() {
        const p = latest.current;
        if (p.disabled || !p.drawing) return;
        draft.current.pop();
        setDraftState({
            count: draft.current.length,
            session: p.drawSession ?? 0,
        });
        p.onDraftChange?.(draft.current.length);
        sync.current?.();
    }
    function finish() {
        const p = latest.current;
        if (
            p.disabled ||
            !p.drawing ||
            !p.onPolygon ||
            draft.current.length < 3
        )
            return;
        const polygon: PlanningPolygon = {
            type: "Polygon",
            coordinates: [[...draft.current, draft.current[0]]],
        };
        try {
            validatePlanningPolygon(polygon);
            p.onPolygon(polygon);
            setStatus("Gebiet übernommen.");
        } catch {
            setStatus(
                "Umriss ungültig: Kreuzungen oder doppelte Punkte entfernen.",
            );
        }
    }
    useImperativeHandle(
        props.drawingControls,
        () => ({
            undo,
            finish,
            center: () => {
                const point = mapRef.current?.getCenter();
                return point ? [point.lng, point.lat] : undefined;
            },
            sampleTerrain: (points: [number, number][]) => {
                const m = mapRef.current;
                if (!m || typeof m.queryTerrainElevation !== "function")
                    return null;
                const out = new Float32Array(points.length);
                let valid = 0;
                for (let i = 0; i < points.length; i++) {
                    const h = m.queryTerrainElevation(points[i], {
                        exaggerated: false,
                    });
                    if (typeof h === "number" && Number.isFinite(h)) {
                        out[i] = h;
                        valid++;
                    } else {
                        out[i] = NaN;
                    }
                }
                return valid >= points.length * 0.9 ? out : null;
            },
        }),
        [],
    );
    useEffect(() => {
        latest.current = props;
        sync.current?.();
    }, [props]);
    useEffect(() => {
        anchor.current = null;
        draft.current = [];
        onDraftChange?.(0);
        sync.current?.();
    }, [drawing, drawSession, onDraftChange]);
    useEffect(() => {
        fit.current?.();
    }, [props.fitRequest]);
    useEffect(() => {
        camera.current?.();
    }, [props.cameraRequest]);
    useEffect(() => {
        if (props.buildingRequest) buildingReload.current?.();
    }, [props.buildingRequest]);
    useEffect(() => {
        if (!token && onBuildings)
            onBuildings({
                status: inputPolygon ? "error" : "idle",
                featureCount: 0,
                polygonKey: JSON.stringify(inputPolygon),
            });
    }, [token, inputPolygon, onBuildings]);
    useEffect(() => {
        const n = props.packet?.candidates.find((n) => n.id === props.focusId);
        if (n && mapRef.current)
            mapRef.current.jumpTo({
                center: n.wgs84 as [number, number],
                zoom: Math.max(mapRef.current.getZoom?.() ?? 15, 15),
            });
    }, [props.focusId, props.packet]);
    useEffect(() => {
        if (!token || !container.current) return;
        let disposed = false,
            map: Map | undefined,
            resize: ResizeObserver | undefined;
        let timeout: ReturnType<typeof setTimeout> | undefined;
        let buildingTimeout: ReturnType<typeof setTimeout> | undefined;
        let theme: MutationObserver | undefined;
        void import("mapbox-gl")
            .then(({ default: mb }) => {
                if (disposed) return;
                map = new mb.Map({
                    container: container.current!,
                    accessToken: token,
                    style: "mapbox://styles/mapbox/standard",
                    center:
                        latest.current.initialCamera?.center ??
                        (latest.current.vertices
                            ? vertex(latest.current.vertices, 20, 20)
                            : [13.242, 52.516]),
                    zoom: latest.current.initialCamera?.zoom ?? 14,
                    pitch: 0,
                    bearing: 0,
                    config: {
                        basemap: {
                            lightPreset:
                                document.documentElement.dataset.theme ===
                                "light"
                                    ? "day"
                                    : "night",
                        },
                    },
                });
                mapRef.current = map;
                camera.current = () => {
                    const request = latest.current.cameraRequest;
                    if (map && request && cameraId.current !== request.id) {
                        map.jumpTo({
                            center: request.center,
                            zoom: request.zoom,
                        });
                        cameraId.current = request.id;
                    }
                };
                fit.current = () => {
                    const p = latest.current;
                    if (
                        !map ||
                        !p.fitRequest ||
                        p.fitRequest === fittedRequest.current ||
                        !p.polygon
                    )
                        return;
                    const points = p.polygon.coordinates[0];
                    map.fitBounds(
                        [
                            [
                                Math.min(...points.map((n) => n[0])),
                                Math.min(...points.map((n) => n[1])),
                            ],
                            [
                                Math.max(...points.map((n) => n[0])),
                                Math.max(...points.map((n) => n[1])),
                            ],
                        ],
                        { padding: 35, duration: 0 },
                    );
                    fittedRequest.current = p.fitRequest;
                };
                map.addControl(
                    new mb.NavigationControl({ showCompass: false }),
                    "top-right",
                );
                const colors = () => {
                    const css = getComputedStyle(document.documentElement);
                    return {
                        primary: css.getPropertyValue("--primary").trim(),
                        border: css.getPropertyValue("--border").trim(),
                        foreground: css.getPropertyValue("--foreground").trim(),
                        background: css.getPropertyValue("--background").trim(),
                        destructive:
                            css.getPropertyValue("--destructive").trim() ||
                            "#dc2626",
                    };
                };
                // Existing (user) nodes: inverted, so they read apart from planned ones.
                const areaNodeColor = (c: ReturnType<typeof colors>) => [
                    "match",
                    ["get", "state"],
                    "failed",
                    c.destructive,
                    "isolated",
                    c.foreground,
                    "existing",
                    c.foreground,
                    c.primary,
                ];
                const nodeFill = (c: ReturnType<typeof colors>) => [
                    "match",
                    ["get", "role"],
                    "failed",
                    c.destructive,
                    "isolated",
                    c.foreground,
                    c.primary,
                ];
                const tileFill = (c: ReturnType<typeof colors>) => [
                    "match",
                    ["get", "state"],
                    "error",
                    c.destructive,
                    "open",
                    c.foreground,
                    c.primary,
                ];
                const tileOpacity = [
                    "match",
                    ["get", "state"],
                    "computed",
                    0.34,
                    "running",
                    0.26,
                    "partial",
                    0.2,
                    "prepared",
                    0.12,
                    "error",
                    0.24,
                    0.02,
                ];
                // Context buildings stay neutral; only model nodes carry the accent.
                const outlineColor = (c: ReturnType<typeof colors>) => [
                    "match",
                    ["get", "role"],
                    "available",
                    c.foreground,
                    "failed",
                    c.destructive,
                    c.primary,
                ];
                const buildingSource = "planner-mapbox-buildings";
                const reportBuildings = (
                    status: MapboxBuildingInfo["status"],
                    featureCount = 0,
                    renderedCount = 0,
                ) => {
                    const p = latest.current;
                    if (disposed || !p.onMapboxBuildings) return;
                    const info = {
                            status,
                            featureCount,
                            renderedCount,
                            polygonKey: JSON.stringify(p.polygon),
                        },
                        key = JSON.stringify(info);
                    if (key === buildingReport.current) return;
                    clearTimeout(buildingTimeout);
                    if (status === "loading")
                        buildingTimeout = setTimeout(
                            () => reportBuildings("error"),
                            20000,
                        );
                    buildingReport.current = key;
                    setMapboxBuildingCount(featureCount);
                    setMapboxRenderedCount(renderedCount);
                    p.onMapboxBuildings(info);
                };
                const readBuildings = () => {
                    const p = latest.current;
                    if (
                        !map ||
                        !p.onMapboxBuildings ||
                        !p.polygon ||
                        !map.getSource(buildingSource)
                    )
                        return;
                    if (map.getZoom() < 13) {
                        reportBuildings("zoom_needed");
                        return;
                    }
                    const polygonKey = JSON.stringify(p.polygon);
                    if (accumulatedPolygon.current !== polygonKey) {
                        accumulatedPolygon.current = polygonKey;
                        accumulatedBuildings.current.clear();
                    }
                    if (!map.isSourceLoaded(buildingSource)) {
                        reportBuildings("loading");
                        return;
                    }
                    try {
                        const rawFeatures = map
                            .querySourceFeatures(buildingSource, {
                                sourceLayer: "building",
                            })
                            .map(
                                (feature) =>
                                    feature.toJSON() as unknown as {
                                        id?: string | number;
                                        properties?: Record<string, unknown>;
                                        geometry: {
                                            type: string;
                                            coordinates: unknown;
                                        };
                                    },
                            );
                        setMapboxSourceFeatureCount(rawFeatures.length);
                        setMapboxSourceFeatureTypes(
                            [
                                ...new Set(
                                    rawFeatures.map(
                                        (feature) =>
                                            feature.geometry?.type ?? "missing",
                                    ),
                                ),
                            ].join(","),
                        );
                        const features = mapboxBuildingsInPolygon(
                            rawFeatures,
                            p.polygon,
                        );
                        const beforeCount = accumulatedBuildings.current.size;
                        for (const feature of features) {
                            const key =
                                feature.id !== undefined
                                    ? String(feature.id)
                                    : JSON.stringify(feature.geometry);
                            accumulatedBuildings.current.set(key, feature);
                        }
                        const allFeatures = [
                            ...accumulatedBuildings.current.values(),
                        ];
                        if (allFeatures.length > beforeCount)
                            p.onMapboxBuildingFeatures?.(allFeatures);
                        (
                            map.getSource(
                                "planner-mapbox-visible-buildings",
                            ) as GeoJSONSource | undefined
                        )?.setData({
                            type: "FeatureCollection",
                            features: allFeatures,
                        });
                        reportBuildings(
                            allFeatures.length ? "ready" : "empty",
                            allFeatures.length,
                            features.length,
                        );
                    } catch {
                        reportBuildings("error");
                    }
                };
                const syncBuildings = () => {
                    const p = latest.current;
                    if (!map || !p.onMapboxBuildings) return;
                    if (!p.polygon) {
                        accumulatedPolygon.current = "";
                        accumulatedBuildings.current.clear();
                        for (const id of [
                            "mapbox-building-tile-driver",
                            "mapbox-area-building-fill",
                            "mapbox-area-building-outline",
                        ])
                            if (map.getLayer(id))
                                map.setLayoutProperty(id, "visibility", "none");
                        reportBuildings("idle");
                        return;
                    }
                    if (!map.getSource(buildingSource)) {
                        map.addSource(buildingSource, {
                            type: "vector",
                            url: "mapbox://mapbox.mapbox-streets-v8",
                        });
                        // This near-transparent layer activates viewport tile loading.
                        map.addLayer({
                            id: "mapbox-building-tile-driver",
                            type: "fill",
                            source: buildingSource,
                            "source-layer": "building",
                            minzoom: 0,
                            paint: {
                                "fill-color": colors().foreground,
                                "fill-opacity": 0.001,
                            },
                        });
                        map.addSource("planner-mapbox-visible-buildings", {
                            type: "geojson",
                            data: { type: "FeatureCollection", features: [] },
                        });
                        map.addLayer({
                            id: "mapbox-area-building-fill",
                            type: "fill",
                            source: "planner-mapbox-visible-buildings",
                            paint: {
                                "fill-color": colors().foreground,
                                "fill-opacity": 0.06,
                                "fill-emissive-strength": 1,
                            },
                        });
                        map.addLayer({
                            id: "mapbox-area-building-outline",
                            type: "line",
                            source: "planner-mapbox-visible-buildings",
                            paint: {
                                "line-color": colors().foreground,
                                "line-width": 0.6,
                                "line-opacity": 0.28,
                                "line-emissive-strength": 1,
                            },
                        });
                    }
                    for (const id of [
                        "mapbox-building-tile-driver",
                        "mapbox-area-building-fill",
                        "mapbox-area-building-outline",
                    ])
                        map.setLayoutProperty(id, "visibility", "visible");
                    map.setPaintProperty(
                        "mapbox-area-building-fill",
                        "fill-color",
                        colors().foreground,
                    );
                    map.setPaintProperty(
                        "mapbox-area-building-outline",
                        "line-color",
                        colors().foreground,
                    );
                    readBuildings();
                };
                buildingReload.current = () => {
                    if (!map) return;
                    for (const id of [
                        "mapbox-building-tile-driver",
                        "mapbox-area-building-fill",
                        "mapbox-area-building-outline",
                    ])
                        if (map.getLayer(id)) map.removeLayer(id);
                    if (map.getSource(buildingSource))
                        map.removeSource(buildingSource);
                    if (map.getSource("planner-mapbox-visible-buildings"))
                        map.removeSource("planner-mapbox-visible-buildings");
                    buildingReport.current = "";
                    accumulatedPolygon.current = "";
                    accumulatedBuildings.current.clear();
                    syncBuildings();
                };
                map.on("sourcedata", (event) => {
                    if (event.sourceId === buildingSource) readBuildings();
                });
                map.on("idle", readBuildings);
                map.on("zoomend", readBuildings);
                sync.current = () => {
                    if (!map?.getSource("incremental-mesh")) return;
                    const p = latest.current,
                        color = colors();
                    syncBuildings();
                    (
                        map.getSource("incremental-mesh") as GeoJSONSource
                    ).setData(
                        p.packet && p.vertices
                            ? meshMapData(
                                  p.packet,
                                  p.vertices,
                                  p.area,
                                  p.step,
                                  p.existingIds,
                                  p.selectedIds,
                                  p.polygon,
                                  {
                                      showArea: false,
                                      assessment: p.showAssessment
                                          ? p.assessment
                                          : undefined,
                                      failedIds: p.failedIds,
                                      isolatedIds: p.isolatedIds,
                                      activeNodeId: p.activeNodeId,
                                      activeNodeCoveredCells:
                                          p.activeNodeCoveredCells,
                                      activeNodeCellLoss: p.activeNodeCellLoss,
                                      cellLoss: p.cellLoss,
                                      showNetworkCoverage: p.showAssessment,
                                      outage: p.outage
                                          ? radiusPolygon(
                                                p.outage.center,
                                                Math.max(
                                                    0.1,
                                                    p.outage.radiusM / 1000,
                                                ),
                                            )
                                          : undefined,
                                  },
                              )
                            : { type: "FeatureCollection", features: [] },
                    );
                    (
                        map.getSource("planner-tiles") as
                            GeoJSONSource | undefined
                    )?.setData({
                        type: "FeatureCollection",
                        features: (p.tiles ?? []).map((tile) => ({
                            type: "Feature" as const,
                            properties: { id: tile.id, state: tile.state },
                            geometry: {
                                type: "Polygon" as const,
                                coordinates: [tile.ring],
                            },
                        })),
                    });
                    (
                        map.getSource("planner-tile-points") as
                            GeoJSONSource | undefined
                    )?.setData({
                        type: "FeatureCollection",
                        features: (p.tilePoints ?? []).map((point) => ({
                            type: "Feature" as const,
                            properties: {},
                            geometry: {
                                type: "Point" as const,
                                coordinates: point,
                            },
                        })),
                    });
                    const overlay = p.areaOverlay;
                    (
                        map.getSource("planner-area-cells") as
                            GeoJSONSource | undefined
                    )?.setData({
                        type: "FeatureCollection",
                        features: (overlay?.cells ?? []).map((cell) => ({
                            type: "Feature" as const,
                            properties: {
                                role: cell.role,
                                ...(cell.lossDb !== undefined &&
                                Number.isFinite(cell.lossDb)
                                    ? {
                                          loss_db:
                                              Math.round(cell.lossDb * 10) / 10,
                                      }
                                    : {}),
                            },
                            geometry: {
                                type: "Polygon" as const,
                                coordinates: [cell.ring],
                            },
                        })),
                    });
                    (
                        map.getSource("planner-area-links") as
                            GeoJSONSource | undefined
                    )?.setData({
                        type: "FeatureCollection",
                        features: (overlay?.links ?? []).map((link) => ({
                            type: "Feature" as const,
                            properties: { state: link.state },
                            geometry: {
                                type: "LineString" as const,
                                coordinates: [link.from, link.to],
                            },
                        })),
                    });
                    (
                        map.getSource("planner-area-nodes") as
                            GeoJSONSource | undefined
                    )?.setData({
                        type: "FeatureCollection",
                        features: (overlay?.nodes ?? []).map((node) => ({
                            type: "Feature" as const,
                            properties: {
                                id: node.id,
                                n: String(node.n),
                                state: node.state,
                            },
                            geometry: {
                                type: "Point" as const,
                                coordinates: node.point,
                            },
                        })),
                    });
                    if (map.getLayer("planner-area-nodes")) {
                        map.setPaintProperty(
                            "planner-area-links",
                            "line-color",
                            color.primary,
                        );
                        map.setPaintProperty(
                            "planner-area-links-estimated",
                            "line-color",
                            [
                                "match",
                                ["get", "state"],
                                "down",
                                color.destructive,
                                color.primary,
                            ] as never,
                        );
                        map.setPaintProperty(
                            "planner-area-nodes",
                            "circle-color",
                            areaNodeColor(color) as never,
                        );
                        map.setPaintProperty(
                            "planner-area-nodes",
                            "circle-stroke-color",
                            color.background,
                        );
                        map.setPaintProperty(
                            "planner-area-labels",
                            "text-color",
                            color.background,
                        );
                    }
                    if (map.getLayer("planner-tile-fill")) {
                        map.setPaintProperty(
                            "planner-tile-fill",
                            "fill-color",
                            tileFill(color) as never,
                        );
                        map.setPaintProperty(
                            "planner-tile-outline",
                            "line-color",
                            color.foreground,
                        );
                        map.setPaintProperty(
                            "planner-tile-points",
                            "circle-color",
                            color.primary,
                        );
                        map.setPaintProperty(
                            "planner-tile-points",
                            "circle-stroke-color",
                            color.background,
                        );
                    }
                    (
                        map.getSource("osm-buildings") as
                            GeoJSONSource | undefined
                    )?.setData(
                        p.osmBuildings ?? {
                            type: "FeatureCollection",
                            features: [],
                        },
                    );
                    (
                        map.getSource("mesh-confirmed-area") as
                            GeoJSONSource | undefined
                    )?.setData({
                        type: "FeatureCollection",
                        features: p.polygon
                            ? [
                                  {
                                      type: "Feature",
                                      properties: {},
                                      geometry: p.polygon,
                                  },
                              ]
                            : [],
                    });
                    const coverageVisible = Boolean(
                        p.showAssessment ||
                        (p.activeNodeId && p.activeNodeCoveredCells?.length),
                    );
                    map.setLayoutProperty(
                        "model-coverage",
                        "visibility",
                        coverageVisible ? "visible" : "none",
                    );
                    for (const id of [
                        "assessment-outlines",
                        "assessment-negative-outlines",
                        "assessment-covered-outlines",
                    ])
                        map.setLayoutProperty(
                            id,
                            "visibility",
                            p.showAssessment ? "visible" : "none",
                        );
                    if (map.getLayer("active-node-coverage-outline"))
                        map.setLayoutProperty(
                            "active-node-coverage-outline",
                            "visibility",
                            p.activeNodeId ? "visible" : "none",
                        );
                    if (map.getLayer("direct-links"))
                        map.setLayoutProperty(
                            "direct-links",
                            "visibility",
                            p.activeNodeId ? "visible" : "none",
                        );
                    const draftSource = map.getSource("mesh-draft-area") as
                        GeoJSONSource | undefined;
                    draftSource?.setData({
                        type: "FeatureCollection",
                        features: [
                            ...draft.current.map((point, index) => ({
                                type: "Feature" as const,
                                properties: { kind: "vertex", index },
                                geometry: {
                                    type: "Point" as const,
                                    coordinates: point,
                                },
                            })),
                            ...(draft.current.length >= 2
                                ? [
                                      {
                                          type: "Feature" as const,
                                          properties: { kind: "edge" },
                                          geometry: {
                                              type: "LineString" as const,
                                              coordinates: draft.current,
                                          },
                                      },
                                  ]
                                : []),
                            ...(draft.current.length >= 3
                                ? [
                                      {
                                          type: "Feature" as const,
                                          properties: { kind: "area" },
                                          geometry: {
                                              type: "Polygon" as const,
                                              coordinates: [
                                                  [
                                                      ...draft.current,
                                                      draft.current[0],
                                                  ],
                                              ],
                                          },
                                      },
                                  ]
                                : []),
                        ],
                    });
                    if (p.drawing) map.doubleClickZoom.disable();
                    else map.doubleClickZoom.enable();
                    map.setPaintProperty(
                        "building-outlines",
                        "line-color",
                        outlineColor(color) as never,
                    );
                    for (const id of [
                        "confirmed-area-outline",
                        "mesh-draft-line",
                        "area-outline",
                        "analytical-links",
                    ])
                        map.setPaintProperty(id, "line-color", color.primary);
                    map.setPaintProperty(
                        "source-buildings",
                        "fill-color",
                        color.foreground,
                    );
                    map.setPaintProperty(
                        "building-nodes",
                        "fill-color",
                        nodeFill(color) as never,
                    );
                    map.setPaintProperty(
                        "simulation-outage",
                        "line-color",
                        color.destructive,
                    );
                    map.setPaintProperty(
                        "mesh-draft-fill",
                        "fill-color",
                        color.primary,
                    );
                    map.setPaintProperty(
                        "mesh-draft-points",
                        "circle-color",
                        color.background,
                    );
                    map.setPaintProperty(
                        "mesh-draft-points",
                        "circle-stroke-color",
                        color.primary,
                    );
                    map.setPaintProperty(
                        "osm-building-fill",
                        "fill-color",
                        color.foreground,
                    );
                    map.setPaintProperty(
                        "osm-building-outline",
                        "line-color",
                        color.foreground,
                    );
                    const lossRamp = [
                        "case",
                        ["has", "loss_db"],
                        [
                            "interpolate",
                            ["linear"],
                            ["get", "loss_db"],
                            68,
                            "#06b6d4",
                            88,
                            "#10b981",
                            102,
                            "#84cc16",
                            114,
                            "#eab308",
                            124,
                            "#f97316",
                            132,
                            "#ef4444",
                        ],
                        color.primary,
                    ];
                    if (map.getLayer("planner-area-cells"))
                        map.setPaintProperty(
                            "planner-area-cells",
                            "fill-color",
                            lossRamp as never,
                        );
                    map.setPaintProperty("model-coverage", "fill-color", [
                        "match",
                        ["get", "role"],
                        "node_covered",
                        lossRamp,
                        "covered",
                        lossRamp,
                        "covered_dim",
                        lossRamp,
                        "negative",
                        color.foreground,
                        color.background,
                    ]);
                    map.setPaintProperty("model-coverage", "fill-opacity", [
                        "match",
                        ["get", "role"],
                        "node_covered",
                        0.52,
                        "covered",
                        0.42,
                        "covered_dim",
                        0.1,
                        "negative",
                        0.04,
                        0,
                    ]);
                    if (map.getLayer("active-node-coverage-outline"))
                        map.setPaintProperty(
                            "active-node-coverage-outline",
                            "line-color",
                            color.primary,
                        );
                    if (map.getLayer("direct-links"))
                        map.setPaintProperty(
                            "direct-links",
                            "line-color",
                            color.primary,
                        );
                    map.setPaintProperty(
                        "analytical-links",
                        "line-opacity",
                        p.activeNodeId ? 0.2 : 0.9,
                    );
                    map.setPaintProperty(
                        "assessment-outlines",
                        "line-color",
                        color.foreground,
                    );
                    map.setPaintProperty(
                        "assessment-negative-outlines",
                        "line-color",
                        color.foreground,
                    );
                    map.setPaintProperty(
                        "assessment-covered-outlines",
                        "line-color",
                        color.primary,
                    );
                    map.setPaintProperty(
                        "building-labels",
                        "text-color",
                        color.foreground,
                    );
                    map.setPaintProperty(
                        "building-labels",
                        "text-halo-color",
                        color.background,
                    );
                    map.getCanvas().style.cursor = p.drawing
                        ? "crosshair"
                        : p.onMapPoint
                          ? "crosshair"
                          : p.selectingExisting ||
                              p.onNodeClick ||
                              p.onTileSelect
                            ? "pointer"
                            : "";
                };
                map.on("load", () => {
                    if (disposed || !map) return;
                    clearTimeout(timeout);
                    if (!map.getSource("planner-mapbox-dem")) {
                        try {
                            map.addSource("planner-mapbox-dem", {
                                type: "raster-dem",
                                url: "mapbox://mapbox.mapbox-terrain-dem-v1",
                                tileSize: 512,
                                maxzoom: 14,
                            });
                            map.setTerrain?.({
                                source: "planner-mapbox-dem",
                                exaggeration: 0.01,
                            });
                        } catch {
                            // Fall back to Copernicus DEM when terrain source is unavailable.
                        }
                    }
                    map.addSource("incremental-mesh", {
                        type: "geojson",
                        data: { type: "FeatureCollection", features: [] },
                    });
                    map.addSource("mesh-confirmed-area", {
                        type: "geojson",
                        data: { type: "FeatureCollection", features: [] },
                    });
                    map.addSource("osm-buildings", {
                        type: "geojson",
                        data: { type: "FeatureCollection", features: [] },
                    });
                    map.addLayer({
                        id: "osm-building-fill",
                        type: "fill",
                        source: "osm-buildings",
                        paint: {
                            "fill-color": colors().foreground,
                            "fill-opacity": 0.12,
                            "fill-emissive-strength": 1,
                        },
                    });
                    map.addLayer({
                        id: "osm-building-outline",
                        type: "line",
                        source: "osm-buildings",
                        paint: {
                            "line-color": colors().foreground,
                            "line-width": 1,
                            "line-emissive-strength": 1,
                        },
                    });
                    map.addLayer({
                        id: "confirmed-area-outline",
                        type: "line",
                        source: "mesh-confirmed-area",
                        paint: {
                            "line-color": colors().primary,
                            "line-width": 3,
                            "line-emissive-strength": 1,
                        },
                    });
                    map.addSource("mesh-draft-area", {
                        type: "geojson",
                        data: { type: "FeatureCollection", features: [] },
                    });
                    map.addLayer({
                        id: "mesh-draft-line",
                        type: "line",
                        source: "mesh-draft-area",
                        filter: ["==", ["get", "kind"], "edge"],
                        paint: {
                            "line-color": colors().primary,
                            "line-width": 3,
                            "line-emissive-strength": 1,
                        },
                    });
                    map.addLayer({
                        id: "mesh-draft-fill",
                        type: "fill",
                        source: "mesh-draft-area",
                        filter: ["==", ["get", "kind"], "area"],
                        paint: {
                            "fill-color": colors().primary,
                            "fill-opacity": 0.12,
                            "fill-emissive-strength": 1,
                        },
                    });
                    map.addLayer({
                        id: "mesh-draft-points",
                        type: "circle",
                        source: "mesh-draft-area",
                        filter: ["==", ["get", "kind"], "vertex"],
                        paint: {
                            "circle-color": colors().background,
                            "circle-radius": [
                                "case",
                                ["==", ["get", "index"], 0],
                                8,
                                5,
                            ],
                            "circle-stroke-color": colors().primary,
                            "circle-stroke-width": 3,
                            "circle-emissive-strength": 1,
                        },
                    });
                    for (const [id, kind, opacity] of [
                        ["source-buildings", "building", 0.04],
                        ["model-coverage", "coverage", 0.18],
                    ] as const)
                        map.addLayer({
                            id,
                            type: "fill",
                            source: "incremental-mesh",
                            filter: ["==", ["get", "kind"], kind],
                            paint: {
                                "fill-color":
                                    kind === "coverage"
                                        ? [
                                              "match",
                                              ["get", "role"],
                                              "covered",
                                              colors().primary,
                                              "negative",
                                              colors().foreground,
                                              colors().background,
                                          ]
                                        : colors().primary,
                                "fill-opacity": opacity,
                                "fill-emissive-strength": 1,
                            },
                        });
                    map.addLayer({
                        id: "assessment-outlines",
                        type: "line",
                        source: "incremental-mesh",
                        filter: [
                            "all",
                            ["==", ["get", "kind"], "coverage"],
                            ["==", ["get", "role"], "unknown"],
                        ],
                        paint: {
                            "line-color": colors().foreground,
                            "line-width": 0.75,
                            "line-opacity": 0.14,
                            "line-dasharray": [1, 2],
                            "line-emissive-strength": 1,
                        },
                    });
                    map.addLayer({
                        id: "assessment-negative-outlines",
                        type: "line",
                        source: "incremental-mesh",
                        filter: [
                            "all",
                            ["==", ["get", "kind"], "coverage"],
                            ["==", ["get", "role"], "negative"],
                        ],
                        paint: {
                            "line-color": colors().foreground,
                            "line-width": 0.75,
                            "line-opacity": 0.18,
                            "line-dasharray": [4, 2],
                            "line-emissive-strength": 1,
                        },
                    });
                    map.addLayer({
                        id: "assessment-covered-outlines",
                        type: "line",
                        source: "incremental-mesh",
                        filter: [
                            "all",
                            ["==", ["get", "kind"], "coverage"],
                            ["==", ["get", "role"], "covered"],
                        ],
                        paint: {
                            "line-color": colors().primary,
                            "line-width": 0.5,
                            "line-opacity": 0.08,
                            "line-emissive-strength": 1,
                        },
                    });
                    map.addLayer({
                        id: "active-node-coverage-outline",
                        type: "line",
                        source: "incremental-mesh",
                        filter: [
                            "all",
                            ["==", ["get", "kind"], "coverage"],
                            ["==", ["get", "role"], "node_covered"],
                        ],
                        paint: {
                            "line-color": colors().primary,
                            "line-width": 0.75,
                            "line-opacity": 0.24,
                            "line-emissive-strength": 1,
                        },
                    });
                    map.addLayer({
                        id: "building-nodes",
                        type: "fill",
                        source: "incremental-mesh",
                        filter: [
                            "all",
                            ["==", ["get", "kind"], "building"],
                            ["!=", ["get", "role"], "available"],
                        ],
                        paint: {
                            "fill-color": nodeFill(colors()) as never,
                            "fill-opacity": [
                                "match",
                                ["get", "role"],
                                "isolated",
                                0.35,
                                [
                                    "match",
                                    ["get", "highlight"],
                                    "selected",
                                    0.96,
                                    "neighbor",
                                    0.85,
                                    "dimmed",
                                    0.25,
                                    0.8,
                                ],
                            ],
                            "fill-emissive-strength": 1,
                        },
                    });
                    map.addLayer({
                        id: "simulation-outage",
                        type: "line",
                        source: "incremental-mesh",
                        filter: ["==", ["get", "kind"], "outage"],
                        paint: {
                            "line-color": colors().destructive,
                            "line-width": 2,
                            "line-dasharray": [3, 2],
                            "line-emissive-strength": 1,
                        },
                    });
                    map.addLayer({
                        id: "building-outlines",
                        type: "line",
                        source: "incremental-mesh",
                        filter: ["==", ["get", "kind"], "building"],
                        paint: {
                            "line-color": outlineColor(colors()) as never,
                            "line-opacity": [
                                "match",
                                ["get", "role"],
                                "available",
                                0.3,
                                1,
                            ],
                            "line-width": [
                                "match",
                                ["get", "highlight"],
                                "selected",
                                5,
                                "neighbor",
                                3.5,
                                [
                                    "match",
                                    ["get", "role"],
                                    "existing",
                                    3.5,
                                    "planned",
                                    2.5,
                                    "available",
                                    0.6,
                                    1.5,
                                ],
                            ],
                            "line-emissive-strength": 1,
                        },
                    });
                    map.addLayer({
                        id: "building-labels",
                        type: "symbol",
                        source: "incremental-mesh",
                        filter: ["==", ["get", "kind"], "building"],
                        layout: {
                            "text-field": ["get", "node_number"],
                            "text-size": 12,
                            "text-allow-overlap": true,
                        },
                        paint: {
                            "text-color": colors().foreground,
                            "text-halo-color": colors().background,
                            "text-halo-width": 2,
                        },
                    });
                    map.addLayer({
                        id: "area-outline",
                        type: "line",
                        source: "incremental-mesh",
                        filter: ["==", ["get", "kind"], "pilot"],
                        paint: {
                            "line-color": colors().primary,
                            "line-width": 1,
                            "line-dasharray": [3, 2],
                            "line-emissive-strength": 1,
                        },
                    });
                    map.addLayer({
                        id: "analytical-links",
                        type: "line",
                        source: "incremental-mesh",
                        filter: ["==", ["get", "kind"], "link"],
                        paint: {
                            "line-color": colors().primary,
                            "line-width": 2,
                            "line-dasharray": [2, 2],
                            "line-emissive-strength": 1,
                        },
                    });
                    map.addLayer({
                        id: "direct-links",
                        type: "line",
                        source: "incremental-mesh",
                        filter: [
                            "all",
                            ["==", ["get", "kind"], "link"],
                            ["==", ["get", "direct"], true],
                        ],
                        paint: {
                            "line-color": colors().primary,
                            "line-width": 3.5,
                            "line-emissive-strength": 1,
                        },
                    });
                    setStatus("Mapbox-Karte bereit");
                    map.addSource("planner-tiles", {
                        type: "geojson",
                        data: { type: "FeatureCollection", features: [] },
                    });
                    map.addSource("planner-tile-points", {
                        type: "geojson",
                        data: { type: "FeatureCollection", features: [] },
                    });
                    map.addLayer({
                        id: "planner-tile-fill",
                        type: "fill",
                        source: "planner-tiles",
                        paint: {
                            "fill-color": tileFill(colors()) as never,
                            "fill-opacity": tileOpacity as never,
                            "fill-emissive-strength": 1,
                        },
                    });
                    map.addLayer({
                        id: "planner-tile-outline",
                        type: "line",
                        source: "planner-tiles",
                        paint: {
                            "line-color": colors().foreground,
                            "line-opacity": 0.28,
                            "line-width": 0.75,
                            "line-emissive-strength": 1,
                        },
                    });
                    map.addLayer({
                        id: "planner-tile-points",
                        type: "circle",
                        source: "planner-tile-points",
                        paint: {
                            "circle-color": colors().primary,
                            "circle-radius": 6,
                            "circle-stroke-color": colors().background,
                            "circle-stroke-width": 2,
                            "circle-emissive-strength": 1,
                        },
                    });
                    for (const id of [
                        "planner-area-cells",
                        "planner-area-links",
                        "planner-area-nodes",
                    ])
                        map.addSource(id, {
                            type: "geojson",
                            data: { type: "FeatureCollection", features: [] },
                        });
                    map.addLayer({
                        id: "planner-area-cells",
                        type: "fill",
                        source: "planner-area-cells",
                        paint: {
                            "fill-color": colors().primary,
                            // No edge antialiasing: adjacent cells read as one heatmap.
                            "fill-antialias": false,
                            // Same weights as a single plan's heatmap.
                            "fill-opacity": [
                                "match",
                                ["get", "role"],
                                "node",
                                0.52,
                                "covered",
                                0.42,
                                0.1,
                            ],
                            "fill-emissive-strength": 1,
                        },
                    });
                    // Solid: model links inside a section. Dashed: estimated links
                    // across sections and links lost in a simulation.
                    for (const [id, dashed] of [
                        ["planner-area-links", false],
                        ["planner-area-links-estimated", true],
                    ] as const)
                        map.addLayer({
                            id,
                            type: "line",
                            source: "planner-area-links",
                            filter: dashed
                                ? ["!=", ["get", "state"], "active"]
                                : ["==", ["get", "state"], "active"],
                            paint: {
                                "line-color": colors().primary,
                                "line-width": 1.5,
                                "line-opacity": 0.85,
                                ...(dashed ? { "line-dasharray": [2, 2] } : {}),
                                "line-emissive-strength": 1,
                            },
                        });
                    map.addLayer({
                        id: "planner-area-nodes",
                        type: "circle",
                        source: "planner-area-nodes",
                        paint: {
                            "circle-color": areaNodeColor(colors()) as never,
                            "circle-radius": [
                                "match",
                                ["get", "state"],
                                "selected",
                                11,
                                9,
                            ],
                            "circle-stroke-color": colors().background,
                            "circle-stroke-width": 2,
                            "circle-emissive-strength": 1,
                        },
                    });
                    map.addLayer({
                        id: "planner-area-labels",
                        type: "symbol",
                        source: "planner-area-nodes",
                        layout: {
                            "text-field": ["get", "n"],
                            "text-size": 10,
                            "text-allow-overlap": true,
                            "text-ignore-placement": true,
                        },
                        paint: {
                            "text-color": colors().background,
                            "text-emissive-strength": 1,
                        },
                    });
                    sync.current?.();
                    fit.current?.();
                    camera.current?.();
                    theme = new MutationObserver(() => {
                        if (!map || disposed) return;
                        map.setConfigProperty(
                            "basemap",
                            "lightPreset",
                            document.documentElement.dataset.theme === "light"
                                ? "day"
                                : "night",
                        );
                        sync.current?.();
                    });
                    theme.observe(document.documentElement, {
                        attributes: true,
                        attributeFilter: ["data-theme"],
                    });
                });
                map.on("click", (event) => {
                    const p = latest.current;
                    if (p.disabled) return;
                    if (p.onTileSelect && p.tiles?.length) {
                        const point: [number, number] = [
                            event.lngLat.lng,
                            event.lngLat.lat,
                        ];
                        const tile = p.tiles.find((t) =>
                            pointInRing(point, t.ring),
                        );
                        if (tile) p.onTileSelect(tile.id);
                        return;
                    }
                    if (p.onAreaNodeClick && p.areaOverlay?.nodes.length) {
                        const hit = map!.queryRenderedFeatures(
                            [
                                [event.point.x - 8, event.point.y - 8],
                                [event.point.x + 8, event.point.y + 8],
                            ],
                            { layers: ["planner-area-nodes"] },
                        )[0];
                        const id = (
                            hit?.toJSON() as
                                { properties?: { id?: unknown } } | undefined
                        )?.properties?.id;
                        if (typeof id === "string") {
                            p.onAreaNodeClick(id);
                            return;
                        }
                    }
                    if (p.onMapPoint) {
                        p.onMapPoint([event.lngLat.lng, event.lngLat.lat]);
                        return;
                    }
                    if (p.areaOverlay && p.onClearActiveNode) {
                        p.onClearActiveNode();
                        return;
                    }
                    if (p.onNodeClick && p.packet) {
                        const id = buildingAt(
                            p.packet.candidates.filter((n) =>
                                p.selectedIds.includes(n.id),
                            ),
                            event.lngLat.lng,
                            event.lngLat.lat,
                        );
                        if (id) p.onNodeClick(id);
                        else if (p.activeNodeId) p.onClearActiveNode?.();
                        return;
                    }
                    if (p.selectingExisting && p.packet) {
                        const nodes = areaCandidates(p.packet, {
                            area: p.polygon
                                ? { row0: 0, column0: 0, row1: 40, column1: 40 }
                                : p.area,
                            maxNodes: 32,
                        }).filter(
                            (n) =>
                                !p.polygon ||
                                pointInPolygon(
                                    n.wgs84 as [number, number],
                                    p.polygon,
                                ),
                        );
                        const id = buildingAt(
                            nodes,
                            event.lngLat.lng,
                            event.lngLat.lat,
                        );
                        if (id) {
                            p.onExisting?.(id);
                            setStatus("Bestehende Gebäude-Node geändert.");
                        } else
                            setStatus(
                                "Kein geeignetes quellengeprüftes Kandidatengebäude an dieser Stelle.",
                            );
                        return;
                    }
                    if (!p.drawing) return;
                    if (p.onPolygon) {
                        const first = draft.current[0];
                        if (first && draft.current.length >= 3) {
                            const projected = map?.project?.(first);
                            if (
                                (projected &&
                                    event.point &&
                                    Math.hypot(
                                        projected.x - event.point.x,
                                        projected.y - event.point.y,
                                    ) <= 14) ||
                                (first[0] === event.lngLat.lng &&
                                    first[1] === event.lngLat.lat)
                            ) {
                                finish();
                                return;
                            }
                        }
                        const last = draft.current.at(-1);
                        if (
                            last &&
                            last[0] === event.lngLat.lng &&
                            last[1] === event.lngLat.lat
                        )
                            return;
                        if (draft.current.length >= 500) {
                            setStatus(
                                "Maximal 500 Polygonpunkte; zum Abschluss schließen.",
                            );
                            return;
                        }
                        draft.current.push([
                            event.lngLat.lng,
                            event.lngLat.lat,
                        ]);
                        setDraftState({
                            count: draft.current.length,
                            session: p.drawSession ?? 0,
                        });
                        p.onDraftChange?.(draft.current.length);
                        sync.current?.();
                        setStatus(
                            draft.current.length >= 3
                                ? "Umriss bereit. Gebiet übernehmen oder ersten Punkt anklicken."
                                : "Weitere Eckpunkte setzen. Ziehen verschiebt die Karte.",
                        );
                        return;
                    }
                    if (!p.vertices) return;
                    const point = nearestVertex(
                        p.vertices,
                        event.lngLat.lng,
                        event.lngLat.lat,
                    );
                    if (!point) {
                        setStatus(
                            "Außerhalb des Pilotgebiets fehlen geprüfte Quelldaten.",
                        );
                        return;
                    }
                    if (!anchor.current) {
                        anchor.current = point;
                        setStatus("Zweiten Eckpunkt wählen.");
                        return;
                    }
                    const [r, c] = anchor.current;
                    anchor.current = null;
                    if (r === point[0] || c === point[1]) {
                        setStatus(
                            "Gebiet braucht Breite und Höhe; erneut zwei Eckpunkte wählen.",
                        );
                        return;
                    }
                    p.onArea({
                        row0: Math.min(r, point[0]),
                        column0: Math.min(c, point[1]),
                        row1: Math.max(r, point[0]),
                        column1: Math.max(c, point[1]),
                    });
                    setStatus("Gebiet auf 50-m-Raster eingegrenzt.");
                });
                map.on("error", (event) => {
                    if (
                        "sourceId" in event &&
                        event.sourceId === buildingSource
                    ) {
                        reportBuildings("error");
                        return;
                    }
                    if (!disposed)
                        setStatus(
                            "Karte nicht verfügbar. Gebiet per GeoJSON laden.",
                        );
                });
                timeout = setTimeout(() => {
                    if (!disposed) {
                        reportBuildings("error");
                        setStatus(
                            "Karte nicht verfügbar. Gebiet per GeoJSON laden.",
                        );
                    }
                }, 30000);
                resize = new ResizeObserver(() => map?.resize());
                resize.observe(container.current!);
            })
            .catch(() => {
                if (!disposed)
                    setStatus(
                        "Karte nicht verfügbar. Gebiet per GeoJSON laden.",
                    );
            });
        return () => {
            disposed = true;
            clearTimeout(timeout);
            clearTimeout(buildingTimeout);
            resize?.disconnect();
            theme?.disconnect();
            map?.remove();
            mapRef.current = null;
            sync.current = null;
            fit.current = null;
            camera.current = null;
            buildingReload.current = null;
        };
    }, [token]);
    return (
        <div className="mesh-planner-map-content">
            <div
                ref={container}
                className="incremental-mesh-map"
                data-testid="mesh-map"
                data-node-geometry="building"
                data-building-nodes={props.selectedIds.length}
                data-osm-buildings={props.osmBuildings?.features.length ?? 0}
                data-mapbox-buildings={mapboxBuildingCount}
                data-mapbox-rendered-buildings={mapboxRenderedCount}
                data-mapbox-source-features={mapboxSourceFeatureCount}
                data-mapbox-source-types={mapboxSourceFeatureTypes}
                data-drawing={props.drawing}
                data-draft-points={draftCount}
                data-has-polygon={!!props.polygon}
                data-tiles={props.tiles?.length ?? 0}
                data-tile-points={props.tilePoints?.length ?? 0}
                data-area-nodes={props.areaOverlay?.nodes.length ?? 0}
                data-area-links={props.areaOverlay?.links.length ?? 0}
                data-area-cells={props.areaOverlay?.cells.length ?? 0}
                data-area-heat-cells={
                    props.areaOverlay?.cells.filter(
                        (c) => c.lossDb !== undefined,
                    ).length ?? 0
                }
                aria-label="Karte für den Mesh-Netzvorschlag"
            />
            <CardDescription role="status" className="planner-map-status">
                {token
                    ? status
                    : "Karte nicht verfügbar. Gebiet per GeoJSON laden."}
            </CardDescription>
            {props.drawing &&
                props.onPolygon &&
                props.showDrawingControls !== false && (
                    <div className="client-radio-actions">
                        <span>{draftCount} Polygonpunkte</span>
                        <Button
                            variant="outline"
                            disabled={!draftCount}
                            onClick={() => {
                                draft.current.pop();
                                setDraftState({
                                    count: draft.current.length,
                                    session: props.drawSession ?? 0,
                                });
                                props.onDraftChange?.(draft.current.length);
                                sync.current?.();
                            }}
                        >
                            Letzten Punkt entfernen
                        </Button>
                        <Button
                            disabled={props.disabled || draftCount < 3}
                            variant={
                                props.primaryAreaAction ? "default" : "outline"
                            }
                            data-primary-action={
                                props.primaryAreaAction || undefined
                            }
                            onClick={() => {
                                const polygon: PlanningPolygon = {
                                    type: "Polygon",
                                    coordinates: [
                                        [...draft.current, draft.current[0]],
                                    ],
                                };
                                try {
                                    validatePlanningPolygon(polygon);
                                    props.onPolygon?.(polygon);
                                    setStatus("Polygon übernommen.");
                                } catch {
                                    setStatus(
                                        "Polygon ungültig: Kreuzungen oder doppelte Punkte entfernen.",
                                    );
                                }
                            }}
                        >
                            Gebiet übernehmen
                        </Button>
                    </div>
                )}
        </div>
    );
}
