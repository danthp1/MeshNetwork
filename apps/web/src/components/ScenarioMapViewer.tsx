import { useEffect, useRef, useState } from "react";
import type {
    GeoJSONSource,
    ImageSource,
    Map,
    MapMouseEvent,
    TargetFeature,
} from "mapbox-gl";
import type { RadioResource } from "@/lib/radio-artifacts";
import { findRawCell, type RadioMode, type RawCell } from "@/lib/radio-display";
import {
    RadioCellInfo,
    RadioGeoreferencedPreview,
} from "./RadioCoverageControls";
import type { Site } from "@/lib/types";
import { publicMapboxToken } from "@/lib/mapbox-config";
import { NetworkSketch } from "./NetworkSketch";
import "./scenario-map.css";

type Props = {
    sites: Site[];
    selected: string | null;
    onSelect: (id: string) => void;
    variant?: number;
    radio?: RadioResource;
    radioMode?: RadioMode;
    rawGrid?: boolean;
};

const BUILDINGS_TARGET = {
    featuresetId: "buildings",
    importId: "basemap",
} as const;
const BUILDING_RADII = [4, 10, 20, 36];
const CONNECTION_SOURCE = "mesh-building-connections";
const CONNECTION_LAYER = "mesh-building-connections-line";
const COVERAGE_SOURCE = "mesh-coverage-preview";
const COVERAGE_FILL_LAYER = "mesh-coverage-preview-fill";
const COVERAGE_LINE_LAYER = "mesh-coverage-preview-line";
const COVERAGE_RADIUS_M = 600;

type BuildingNode = {
    siteId: string;
    feature: TargetFeature;
    key: string;
    coordinate: [number, number];
};

function configuration() {
    try {
        return {
            token: publicMapboxToken(import.meta.env.VITE_MAPBOX_PUBLIC_TOKEN),
            error: null,
        };
    } catch {
        return {
            token: null,
            error: "Ungültige Kartenkonfiguration. Es wird kein Token verwendet.",
        };
    }
}
function validCoordinates(site: Site) {
    const [lng, lat] = site.location.coordinates;
    return (
        Number.isFinite(lng) &&
        Number.isFinite(lat) &&
        Math.abs(lng) <= 180 &&
        Math.abs(lat) <= 85.051129
    );
}
function featureKey(feature: TargetFeature) {
    if (feature.id === undefined || feature.id === null) return null;
    return `${feature.namespace ?? "building"}:${String(feature.id)}`;
}
function mapColors() {
    const root = document.documentElement;
    const style = getComputedStyle(root);
    const dark = root.dataset.theme !== "light";
    return {
        highlight: style.getPropertyValue("--ring").trim() || "#828fff",
        selected: style.getPropertyValue("--primary").trim() || "#5e6ad2",
        land: dark ? "#18191f" : "#e9e9ec",
        water: dark ? "#111820" : "#dce8ed",
        roads: dark ? "#363842" : "#c4c6cc",
        buildings: dark ? "#292b33" : "#c9cbd1",
    };
}
type CoverageData = {
    type: "FeatureCollection";
    features: {
        type: "Feature";
        properties: { strength: number; label: string };
        geometry: { type: "Polygon"; coordinates: [number, number][][] };
    }[];
};
function coverageData(
    center: [number, number] | null,
    radiusM = COVERAGE_RADIUS_M,
): CoverageData {
    if (!center) return { type: "FeatureCollection", features: [] };
    const bands = [
        { fraction: 1, strength: 1, label: "Randbereich" },
        { fraction: 0.75, strength: 2, label: "Schwach" },
        { fraction: 0.5, strength: 3, label: "Mittel" },
        { fraction: 0.25, strength: 4, label: "Stark" },
    ];
    const [lng, lat] = center;
    const latitudeRadians = (lat * Math.PI) / 180;
    return {
        type: "FeatureCollection",
        features: bands.map(({ fraction, strength, label }) => {
            const radius = radiusM * fraction;
            const latitudeRadius = radius / 111_320;
            const longitudeRadius =
                radius / (111_320 * Math.max(0.01, Math.cos(latitudeRadians)));
            const coordinates: [number, number][] = [];
            for (let index = 0; index <= 64; index += 1) {
                const angle = (index / 64) * Math.PI * 2;
                coordinates.push([
                    lng + Math.cos(angle) * longitudeRadius,
                    lat + Math.sin(angle) * latitudeRadius,
                ]);
            }
            return {
                type: "Feature",
                properties: { strength, label },
                geometry: { type: "Polygon", coordinates: [coordinates] },
            };
        }),
    };
}
type ConnectionData = {
    type: "FeatureCollection";
    features: {
        type: "Feature";
        properties: { status: "illustrative" };
        geometry: {
            type: "LineString";
            coordinates: [number, number][];
        };
    }[];
};
function connectionDataFromCoordinates(
    coordinates: [number, number][],
): ConnectionData {
    if (coordinates.length < 2)
        return { type: "FeatureCollection", features: [] };
    const connected = new Set([0]);
    const features: ConnectionData["features"] = [];
    while (connected.size < coordinates.length) {
        let nearest: { from: number; to: number; distance: number } | null =
            null;
        connected.forEach((from) => {
            coordinates.forEach((destination, to) => {
                if (connected.has(to)) return;
                const source = coordinates[from];
                const distance =
                    (source[0] - destination[0]) ** 2 +
                    (source[1] - destination[1]) ** 2;
                if (!nearest || distance < nearest.distance)
                    nearest = { from, to, distance };
            });
        });
        if (!nearest) break;
        const edge = nearest as { from: number; to: number; distance: number };
        connected.add(edge.to);
        features.push({
            type: "Feature",
            properties: { status: "illustrative" },
            geometry: {
                type: "LineString",
                coordinates: [coordinates[edge.from], coordinates[edge.to]],
            },
        });
    }
    return { type: "FeatureCollection", features };
}
function connectionData(sites: Site[]) {
    return connectionDataFromCoordinates(
        sites.filter(validCoordinates).map((site) => site.location.coordinates),
    );
}
function featureCenter(
    feature: TargetFeature,
    fallback: [number, number],
): [number, number] {
    const points: [number, number][] = [];
    function collect(value: unknown) {
        if (!Array.isArray(value)) return;
        if (
            value.length >= 2 &&
            typeof value[0] === "number" &&
            typeof value[1] === "number"
        ) {
            points.push([value[0], value[1]]);
            return;
        }
        value.forEach(collect);
    }
    collect(feature.geometry?.coordinates);
    if (!points.length) return fallback;
    const lng = points.map((point) => point[0]);
    const lat = points.map((point) => point[1]);
    return [
        (Math.min(...lng) + Math.max(...lng)) / 2,
        (Math.min(...lat) + Math.max(...lat)) / 2,
    ];
}

export function ScenarioMapViewer(props: Props) {
    const [config] = useState(configuration);
    const [status, setStatus] = useState<"loading" | "ready" | "failed">(
        "loading",
    );
    const [notice, setNotice] = useState<string | null>(config.error);
    const [mappedBuildings, setMappedBuildings] = useState(0);
    const [coverageSiteId, setCoverageSiteId] = useState<string | null>(null);
    const [radioCell, setRadioCell] = useState<RawCell | null>(null);
    const container = useRef<HTMLDivElement>(null);
    const mapRef = useRef<Map | null>(null);
    const buildingNodes = useRef<BuildingNode[]>([]);
    const latest = useRef(props);
    const syncSites = useRef<(() => void) | null>(null);
    const syncCoverage = useRef<((siteId: string | null) => void) | null>(null);
    const syncRadio = useRef<(() => void) | null>(null);

    useEffect(() => {
        latest.current = props;
        const map = mapRef.current;
        if (!map) return;
        buildingNodes.current.forEach(({ siteId, feature }) => {
            try {
                map.setFeatureState(feature, {
                    highlight: true,
                    select: siteId === props.selected,
                });
            } catch {
                // A tile can leave the viewport between selection and repaint.
            }
        });
        syncCoverage.current?.(props.selected);
        syncRadio.current?.();
    }, [props]);
    useEffect(() => {
        syncSites.current?.();
    }, [props.sites]);

    useEffect(() => {
        if (!config.token || !container.current) return;
        const element = container.current;
        let cancelled = false;
        let disposed = false;
        let loaded = false;
        let map: Map | null = null;
        let resize: ResizeObserver | null = null;
        let theme: MutationObserver | null = null;
        let timeout: ReturnType<typeof setTimeout> | undefined;
        let canvas: HTMLCanvasElement | undefined;
        let onStyleLoad: (() => void) | undefined;
        let rasterBinding:
            { entryId: string; url: string; source: ImageSource } | undefined;

        function clearRaster() {
            if (
                map &&
                rasterBinding &&
                map.getSource("mesh-radio-raster") === rasterBinding.source
            ) {
                if (map.getLayer("mesh-radio-raster-fill"))
                    map.removeLayer("mesh-radio-raster-fill");
                map.removeSource("mesh-radio-raster");
            }
            rasterBinding = undefined;
        }

        function clearBuildingNodes() {
            if (map) {
                buildingNodes.current.forEach(({ feature }) => {
                    try {
                        map?.setFeatureState(feature, {
                            highlight: false,
                            select: false,
                        });
                    } catch {
                        // Removed/unloaded feature states need no further cleanup.
                    }
                });
            }
            buildingNodes.current = [];
            if (!cancelled) setMappedBuildings(0);
            syncCoverage.current?.(null);
        }

        function dispose() {
            if (disposed) return;
            disposed = true;
            clearTimeout(timeout);
            resize?.disconnect();
            theme?.disconnect();
            canvas?.removeEventListener("webglcontextlost", contextLost);
            clearBuildingNodes();
            syncSites.current = null;
            syncCoverage.current = null;
            syncRadio.current = null;
            clearRaster();
            map?.removeInteraction("mesh-building-click");
            map?.off("load", onLoad);
            map?.off("error", onError);
            map?.off("mousemove", inspectRadio);
            map?.off("click", inspectRadio);
            if (onStyleLoad) map?.off("style.load", onStyleLoad);
            map?.remove();
            mapRef.current = null;
        }
        function fail(message: string) {
            if (cancelled || disposed) return;
            // Mapbox errors may contain request URLs/tokens: expose only our own message.
            setNotice(message);
            setStatus("failed");
            dispose();
        }
        function contextLost() {
            fail(
                "Die 3D-Grafik ist nicht mehr verfügbar. Die Standortskizze bleibt nutzbar.",
            );
        }
        function onError() {
            if (!loaded)
                fail(
                    "Karte konnte nicht geladen werden. Netzwerk, Token-Berechtigungen und URL-Freigabe prüfen.",
                );
            else if (!cancelled && !disposed)
                setNotice(
                    "Einige Kartendaten konnten nicht geladen werden. Die Standortauswahl bleibt nutzbar.",
                );
        }
        function applyTheme() {
            if (!loaded || disposed || !map) return;
            map.setConfigProperty(
                "basemap",
                "lightPreset",
                document.documentElement.dataset.theme === "light"
                    ? "day"
                    : "night",
            );
            const colors = mapColors();
            map.setConfigProperty(
                "basemap",
                "colorBuildingHighlight",
                colors.highlight,
            );
            map.setConfigProperty(
                "basemap",
                "colorBuildingSelect",
                colors.selected,
            );
            map.setConfigProperty("basemap", "colorLand", colors.land);
            map.setConfigProperty("basemap", "colorWater", colors.water);
            map.setConfigProperty("basemap", "colorRoads", colors.roads);
            map.setConfigProperty("basemap", "colorMotorways", colors.roads);
            map.setConfigProperty("basemap", "colorTrunks", colors.roads);
            map.setConfigProperty(
                "basemap",
                "colorBuildings",
                colors.buildings,
            );
            for (const property of [
                "colorCommercial",
                "colorEducation",
                "colorMedical",
                "colorIndustrial",
                "colorGreenspace",
            ])
                map.setConfigProperty("basemap", property, colors.land);
            map.setPaintProperty(
                CONNECTION_LAYER,
                "line-color",
                colors.highlight,
            );
        }
        function onLoad() {
            if (cancelled || disposed) return;
            loaded = true;
            clearTimeout(timeout);
            try {
                applyTheme();
                syncRadio.current?.();
                setStatus("ready");
            } catch {
                fail("Der 3D-Kartenstil konnte nicht eingerichtet werden.");
            }
        }
        function inspectRadio(event: MapMouseEvent) {
            const radio = latest.current.radio;
            if (!radio || !event.lngLat || cancelled || disposed) return;
            setRadioCell(
                findRawCell(radio.raw, event.lngLat.lng, event.lngLat.lat)
                    ?.properties ?? null,
            );
        }

        // Awaiting the SDK also cancels StrictMode's first effect before a billable Map is built.
        void import("mapbox-gl")
            .then(({ default: sdk }) => {
                if (cancelled) return;
                if (!sdk.supported()) {
                    fail(
                        "Dieser Browser unterstützt die benötigte 3D-Grafik nicht.",
                    );
                    return;
                }
                try {
                    const colors = mapColors();
                    map = new sdk.Map({
                        container: element,
                        accessToken: config.token!,
                        style: "mapbox://styles/mapbox/standard",
                        config: {
                            basemap: {
                                lightPreset:
                                    document.documentElement.dataset.theme ===
                                    "light"
                                        ? "day"
                                        : "night",
                                show3dObjects: true,
                                show3dBuildings: true,
                                show3dFacades: true,
                                show3dTrees: false,
                                show3dLandmarks: false,
                                showPlaceLabels: false,
                                showPointOfInterestLabels: false,
                                showRoadLabels: false,
                                showTransitLabels: false,
                                showAdminBoundaries: false,
                                showPedestrianRoads: false,
                                theme: "default",
                                colorLand: colors.land,
                                colorWater: colors.water,
                                colorRoads: colors.roads,
                                colorMotorways: colors.roads,
                                colorTrunks: colors.roads,
                                colorBuildings: colors.buildings,
                                colorCommercial: colors.land,
                                colorEducation: colors.land,
                                colorMedical: colors.land,
                                colorIndustrial: colors.land,
                                colorGreenspace: colors.land,
                                colorBuildingHighlight: colors.highlight,
                                colorBuildingSelect: colors.selected,
                            },
                        },
                        center: [8.65, 50.12],
                        zoom: 15,
                        pitch: 70,
                        bearing: -35,
                        cooperativeGestures: true,
                    });
                    mapRef.current = map;
                    map.addControl(new sdk.NavigationControl(), "top-right");
                    map.on("load", onLoad);
                    map.on("error", onError);
                    map.on("mousemove", inspectRadio);
                    map.on("click", inspectRadio);
                    map.addInteraction("mesh-building-click", {
                        type: "click",
                        target: BUILDINGS_TARGET,
                        handler: ({ feature }) => {
                            if (!feature) return;
                            const key = featureKey(feature);
                            const node = buildingNodes.current.find(
                                (item) => item.key === key,
                            );
                            if (!node) return;
                            latest.current.onSelect(node.siteId);
                        },
                    });
                    canvas = map.getCanvas();
                    canvas.setAttribute(
                        "aria-label",
                        "3D-Karte. Mit Pfeiltasten verschieben; Plus und Minus zum Zoomen.",
                    );
                    canvas.addEventListener("webglcontextlost", contextLost);
                    syncSites.current = () => {
                        if (!map || disposed) return;
                        clearBuildingNodes();
                        const sites =
                            latest.current.sites.filter(validCoordinates);
                        const connectionSource = map.getSource(
                            CONNECTION_SOURCE,
                        ) as GeoJSONSource | undefined;
                        connectionSource?.setData(connectionData(sites));
                        const bounds = new sdk.LngLatBounds();
                        sites.forEach((site) => {
                            bounds.extend(site.location.coordinates);
                        });
                        if (sites.length) {
                            map.fitBounds(bounds, {
                                padding: 48,
                                maxZoom: 17.8,
                                duration: 0,
                                pitch: 70,
                                bearing: -35,
                            });
                            map.once("idle", () => {
                                if (!map || disposed) return;
                                const used = new Set<string>();
                                const nodes: BuildingNode[] = [];
                                for (const site of sites) {
                                    const point = map.project(
                                        site.location.coordinates,
                                    );
                                    let match: TargetFeature | undefined;
                                    for (const radius of BUILDING_RADII) {
                                        const features =
                                            map.queryRenderedFeatures(
                                                [
                                                    [
                                                        point.x - radius,
                                                        point.y - radius,
                                                    ],
                                                    [
                                                        point.x + radius,
                                                        point.y + radius,
                                                    ],
                                                ],
                                                { target: BUILDINGS_TARGET },
                                            );
                                        match = features.find((feature) => {
                                            const key = featureKey(feature);
                                            return (
                                                key !== null && !used.has(key)
                                            );
                                        });
                                        if (match) break;
                                    }
                                    if (!match) continue;
                                    const key = featureKey(match);
                                    if (!key) continue;
                                    used.add(key);
                                    nodes.push({
                                        siteId: site.id,
                                        feature: match,
                                        key,
                                        coordinate: featureCenter(
                                            match,
                                            site.location.coordinates,
                                        ),
                                    });
                                    map.setFeatureState(match, {
                                        highlight: true,
                                        select:
                                            site.id === latest.current.selected,
                                    });
                                }
                                buildingNodes.current = nodes;
                                const source = map.getSource(
                                    CONNECTION_SOURCE,
                                ) as GeoJSONSource | undefined;
                                source?.setData(
                                    connectionDataFromCoordinates(
                                        nodes.map((node) => node.coordinate),
                                    ),
                                );
                                syncCoverage.current?.(latest.current.selected);
                                if (!cancelled)
                                    setMappedBuildings(nodes.length);
                            });
                        }
                    };
                    syncCoverage.current = (siteId) => {
                        if (!map || disposed) return;
                        const source = map.getSource(COVERAGE_SOURCE) as
                            GeoJSONSource | undefined;
                        const node = buildingNodes.current.find(
                            (item) => item.siteId === siteId,
                        );
                        source?.setData(
                            coverageData(
                                latest.current.radio
                                    ? null
                                    : (node?.coordinate ?? null),
                            ),
                        );
                        if (!cancelled)
                            setCoverageSiteId(
                                latest.current.radio
                                    ? null
                                    : (node?.siteId ?? null),
                            );
                    };
                    let lastRadio: RadioResource | undefined;
                    syncRadio.current = () => {
                        if (
                            !map ||
                            cancelled ||
                            disposed ||
                            mapRef.current !== map
                        )
                            return;
                        const radio = latest.current.radio,
                            empty = {
                                type: "FeatureCollection" as const,
                                features: [],
                            };
                        const entryId = radio?.manifest.entry_id;
                        const current = () =>
                            !cancelled &&
                            !disposed &&
                            mapRef.current === map &&
                            latest.current.radio === radio &&
                            latest.current.radio?.manifest.entry_id === entryId;
                        // Remove the old image even if a replacement style's vector sources are not ready yet.
                        if (
                            !radio?.rasterUrl ||
                            rasterBinding?.entryId !== entryId ||
                            rasterBinding?.url !== radio.rasterUrl ||
                            map.getSource("mesh-radio-raster") !==
                                rasterBinding?.source
                        )
                            clearRaster();
                        const rawSource = map.getSource("mesh-radio-raw") as
                            GeoJSONSource | undefined;
                        if (!rawSource) return;
                        if (lastRadio !== radio) {
                            rawSource.setData(radio?.visible ?? empty);
                            (
                                map.getSource(
                                    "mesh-radio-classes",
                                ) as GeoJSONSource
                            ).setData(radio?.classes ?? empty);
                            (
                                map.getSource(
                                    "mesh-radio-contours",
                                ) as GeoJSONSource
                            ).setData(radio?.contours ?? empty);
                            (
                                map.getSource(
                                    "mesh-radio-mask",
                                ) as GeoJSONSource
                            ).setData(radio?.masked ?? empty);
                            setRadioCell(null);
                            lastRadio = radio;
                        }
                        if (radio?.rasterUrl && !rasterBinding && current()) {
                            const coordinates = radio.manifest.grid
                                .corners_wgs84 as [
                                [number, number],
                                [number, number],
                                [number, number],
                                [number, number],
                            ];
                            // PNG scanlines are north-first already: never flip them again.
                            // Replacing the source detaches old async image loads; the Map instance is preserved.
                            map.addSource("mesh-radio-raster", {
                                type: "image",
                                url: radio.rasterUrl,
                                coordinates,
                            });
                            rasterBinding = {
                                entryId: radio.manifest.entry_id,
                                url: radio.rasterUrl,
                                source: map.getSource(
                                    "mesh-radio-raster",
                                ) as ImageSource,
                            };
                            if (!current()) {
                                clearRaster();
                                return;
                            }
                            map.addLayer({
                                id: "mesh-radio-raster-fill",
                                type: "raster",
                                source: "mesh-radio-raster",
                                slot: "middle",
                                layout: { visibility: "none" },
                                paint: {
                                    "raster-opacity": 0.72,
                                    "raster-resampling": "nearest",
                                    "raster-fade-duration": 0,
                                },
                            });
                        }
                        if (!current()) return;
                        const mode = latest.current.radioMode ?? "raw";
                        const visible = (id: string, on: boolean) =>
                            map?.setLayoutProperty(
                                id,
                                "visibility",
                                radio && on ? "visible" : "none",
                            );
                        visible("mesh-radio-loss", mode === "raw");
                        visible(
                            "mesh-radio-grid",
                            mode === "raw" || Boolean(latest.current.rawGrid),
                        );
                        visible("mesh-radio-criterion", mode === "criterion");
                        visible("mesh-radio-contour-line", mode === "contours");
                        visible("mesh-radio-mask-fill", true);
                        if (map.getLayer("mesh-radio-raster-fill"))
                            visible(
                                "mesh-radio-raster-fill",
                                mode === "smooth" &&
                                    Boolean(radio?.rasterUrl) &&
                                    rasterBinding?.entryId === entryId &&
                                    rasterBinding?.url === radio?.rasterUrl &&
                                    map.getSource("mesh-radio-raster") ===
                                        rasterBinding?.source,
                            );
                    };
                    onStyleLoad = () => {
                        if (
                            !map ||
                            cancelled ||
                            disposed ||
                            mapRef.current !== map
                        )
                            return;
                        // Repeated/late style events always bind current props, never the previous entry.
                        if (
                            map.getSource("mesh-radio-raw") &&
                            map.getSource(CONNECTION_SOURCE)
                        ) {
                            syncRadio.current?.();
                            return;
                        }
                        clearRaster();
                        lastRadio = undefined;
                        map.addSource(COVERAGE_SOURCE, {
                            type: "geojson",
                            data: coverageData(null),
                        });
                        map.addLayer({
                            id: COVERAGE_FILL_LAYER,
                            type: "fill",
                            source: COVERAGE_SOURCE,
                            slot: "middle",
                            layout: {
                                "fill-sort-key": ["get", "strength"],
                            },
                            paint: {
                                "fill-color": [
                                    "match",
                                    ["get", "strength"],
                                    4,
                                    "#22c55e",
                                    3,
                                    "#eab308",
                                    2,
                                    "#f97316",
                                    "#ef4444",
                                ],
                                "fill-opacity": 0.22,
                                "fill-emissive-strength": 0.55,
                            },
                        });
                        map.addLayer({
                            id: COVERAGE_LINE_LAYER,
                            type: "line",
                            source: COVERAGE_SOURCE,
                            slot: "middle",
                            paint: {
                                "line-color": [
                                    "match",
                                    ["get", "strength"],
                                    4,
                                    "#22c55e",
                                    3,
                                    "#eab308",
                                    2,
                                    "#f97316",
                                    "#ef4444",
                                ],
                                "line-width": 1,
                                "line-opacity": 0.65,
                                "line-emissive-strength": 0.7,
                            },
                        });
                        map.addSource(CONNECTION_SOURCE, {
                            type: "geojson",
                            data: connectionData(latest.current.sites),
                        });
                        map.addLayer({
                            id: CONNECTION_LAYER,
                            type: "line",
                            source: CONNECTION_SOURCE,
                            slot: "top",
                            layout: {
                                "line-cap": "round",
                                "line-join": "round",
                            },
                            paint: {
                                "line-color": mapColors().highlight,
                                "line-width": 2.5,
                                "line-opacity": 0.8,
                                "line-emissive-strength": 0.8,
                            },
                        });
                        for (const source of [
                            "raw",
                            "classes",
                            "contours",
                            "mask",
                        ])
                            map.addSource(`mesh-radio-${source}`, {
                                type: "geojson",
                                data: {
                                    type: "FeatureCollection",
                                    features: [],
                                },
                            });
                        map.addLayer({
                            id: "mesh-radio-loss",
                            type: "fill",
                            source: "mesh-radio-raw",
                            slot: "middle",
                            paint: {
                                "fill-color": [
                                    "interpolate",
                                    ["linear"],
                                    ["get", "estimated_path_loss_db"],
                                    65,
                                    "rgb(0,190,220)",
                                    160,
                                    "rgb(255,0,0)",
                                ],
                                "fill-opacity": 0.55,
                            },
                        });
                        map.addLayer({
                            id: "mesh-radio-grid",
                            type: "line",
                            source: "mesh-radio-raw",
                            slot: "middle",
                            paint: {
                                "line-color": "#64748b",
                                "line-width": 0.5,
                                "line-opacity": 0.65,
                            },
                        });
                        map.addLayer({
                            id: "mesh-radio-criterion",
                            type: "fill",
                            source: "mesh-radio-classes",
                            slot: "middle",
                            paint: {
                                "fill-color": [
                                    "match",
                                    ["get", "model_criterion"],
                                    2,
                                    "#22a17a",
                                    3,
                                    "#b78c39",
                                    "#64748b",
                                ],
                                "fill-opacity": 0.5,
                            },
                        });
                        map.addLayer({
                            id: "mesh-radio-contour-line",
                            type: "line",
                            source: "mesh-radio-contours",
                            slot: "middle",
                            paint: {
                                "line-color": "#64748b",
                                "line-width": 1.2,
                            },
                        });
                        map.addLayer({
                            id: "mesh-radio-mask-fill",
                            type: "fill",
                            source: "mesh-radio-mask",
                            slot: "middle",
                            paint: {
                                "fill-color": "#64748b",
                                "fill-opacity": 0.32,
                            },
                        });
                        syncRadio.current?.();
                    };
                    map.on("style.load", onStyleLoad);
                    syncSites.current();
                    resize = new ResizeObserver(() => {
                        if (!disposed) map?.resize();
                    });
                    resize.observe(element);
                    theme = new MutationObserver(() => {
                        try {
                            applyTheme();
                        } catch {
                            onError();
                        }
                    });
                    theme.observe(document.documentElement, {
                        attributes: true,
                        attributeFilter: ["data-theme"],
                    });
                    timeout = setTimeout(
                        () =>
                            fail(
                                "Die Karte antwortet nicht. Die Standortskizze bleibt nutzbar.",
                            ),
                        30_000,
                    );
                } catch {
                    fail(
                        "Die 3D-Karte konnte nicht gestartet werden. Die Standortskizze bleibt nutzbar.",
                    );
                }
            })
            .catch(() =>
                fail("Die Kartenbibliothek konnte nicht geladen werden."),
            );
        return () => {
            cancelled = true;
            dispose();
        };
    }, [config.token]);

    const fallback = !config.token || status === "failed";
    return (
        <div className="scenario-map-viewer">
            {fallback ? (
                <>
                    <p className="scenario-map-notice" role="status">
                        {notice ??
                            "3D-Karte noch nicht konfiguriert. Standortskizze ohne Mapbox-Anfragen."}
                    </p>
                    <NetworkSketch {...props} />
                    {props.radio && config.token && (
                        <RadioGeoreferencedPreview resource={props.radio} />
                    )}
                </>
            ) : (
                <>
                    <div
                        ref={container}
                        className="scenario-map-canvas"
                        aria-label="Mapbox 3D-Standortkarte"
                    />
                    {status === "loading" && (
                        <p className="scenario-map-loading" role="status">
                            3D-Karte wird geladen …
                        </p>
                    )}
                    {notice && (
                        <p className="scenario-map-notice" role="status">
                            {notice}
                        </p>
                    )}
                    {status === "ready" && (
                        <p
                            className="scenario-building-count"
                            aria-live="polite"
                        >
                            {mappedBuildings}/{props.sites.length} Gebäude als
                            Mesh-Knoten markiert
                        </p>
                    )}
                    {coverageSiteId && (
                        <div
                            className="scenario-coverage-status"
                            aria-live="polite"
                        >
                            <strong>Reichweitenvorschau</strong>
                            <span>0–{COVERAGE_RADIUS_M} m · qualitativ</span>
                            <i aria-hidden="true" />
                        </div>
                    )}
                    {props.radio && (
                        <div className="scenario-coverage-status">
                            <strong>Experimentelle CNN-Modellschätzung</strong>
                            <span>
                                RX 1,5 m · 50-m-Zielraster · nicht feldvalidiert
                            </span>
                        </div>
                    )}
                    {props.radio && <RadioCellInfo cell={radioCell} />}
                </>
            )}
            <p className="scenario-map-disclaimer">
                Gebäudeknoten sind eine visuelle Zuordnung zum nächsten
                sichtbaren Baukörper. Noch keine geprüfte Grundlage für die
                Funkberechnung.
            </p>
        </div>
    );
}
