import { useEffect, useRef, useState } from "react";
import type { GeoJSONSource, Map, TargetFeature } from "mapbox-gl";
import type { Site } from "@/lib/types";
import { publicMapboxToken } from "@/lib/mapbox-config";
import { NetworkSketch } from "./NetworkSketch";
import "./scenario-map.css";

type Props = {
    sites: Site[];
    selected: string | null;
    onSelect: (id: string) => void;
    variant?: number;
};

const BUILDINGS_TARGET = {
    featuresetId: "buildings",
    importId: "basemap",
} as const;
const BUILDING_RADII = [4, 10, 20, 36];
const CONNECTION_SOURCE = "mesh-building-connections";
const CONNECTION_LAYER = "mesh-building-connections-line";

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
    const style = getComputedStyle(document.documentElement);
    return {
        highlight: style.getPropertyValue("--ring").trim() || "#828fff",
        selected: style.getPropertyValue("--primary").trim() || "#5e6ad2",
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
    const container = useRef<HTMLDivElement>(null);
    const mapRef = useRef<Map | null>(null);
    const buildingNodes = useRef<BuildingNode[]>([]);
    const latest = useRef(props);
    const syncSites = useRef<(() => void) | null>(null);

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
            map?.removeInteraction("mesh-building-click");
            map?.off("load", onLoad);
            map?.off("error", onError);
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
                setStatus("ready");
            } catch {
                fail("Der 3D-Kartenstil konnte nicht eingerichtet werden.");
            }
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
                                theme: "monochrome",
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
                                if (!cancelled)
                                    setMappedBuildings(nodes.length);
                            });
                        }
                    };
                    map.once("style.load", () => {
                        if (!map || disposed) return;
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
                    });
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
