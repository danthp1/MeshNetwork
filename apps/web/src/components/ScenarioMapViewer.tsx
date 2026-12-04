import { useEffect, useRef, useState } from "react";
import type { Map, Marker } from "mapbox-gl";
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

export function ScenarioMapViewer(props: Props) {
    const [config] = useState(configuration);
    const [status, setStatus] = useState<"loading" | "ready" | "failed">(
        "loading",
    );
    const [notice, setNotice] = useState<string | null>(config.error);
    const container = useRef<HTMLDivElement>(null);
    const mapRef = useRef<Map | null>(null);
    const markers = useRef<
        { id: string; marker: Marker; button: HTMLButtonElement }[]
    >([]);
    const latest = useRef(props);
    const syncSites = useRef<(() => void) | null>(null);

    useEffect(() => {
        latest.current = props;
        markers.current.forEach(({ id, button }) => {
            button.setAttribute("aria-pressed", String(id === props.selected));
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

        function dispose() {
            if (disposed) return;
            disposed = true;
            clearTimeout(timeout);
            resize?.disconnect();
            theme?.disconnect();
            canvas?.removeEventListener("webglcontextlost", contextLost);
            markers.current.forEach(({ marker }) => marker.remove());
            markers.current = [];
            syncSites.current = null;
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
                            },
                        },
                        center: [8.65, 50.12],
                        zoom: 15,
                        pitch: 55,
                        bearing: -15,
                        cooperativeGestures: true,
                    });
                    mapRef.current = map;
                    map.addControl(new sdk.NavigationControl(), "top-right");
                    map.on("load", onLoad);
                    map.on("error", onError);
                    canvas = map.getCanvas();
                    canvas.setAttribute(
                        "aria-label",
                        "3D-Karte. Mit Pfeiltasten verschieben; Plus und Minus zum Zoomen.",
                    );
                    canvas.addEventListener("webglcontextlost", contextLost);
                    syncSites.current = () => {
                        if (!map || disposed) return;
                        markers.current.forEach(({ marker }) =>
                            marker.remove(),
                        );
                        markers.current = [];
                        const sites =
                            latest.current.sites.filter(validCoordinates);
                        const bounds = new sdk.LngLatBounds();
                        sites.forEach((site) => {
                            const button = document.createElement("button");
                            button.type = "button";
                            button.className = `scenario-map-marker${site.is_required ? " required" : ""}`;
                            button.setAttribute(
                                "aria-label",
                                `Standort ${site.name} auswählen`,
                            );
                            button.setAttribute(
                                "aria-pressed",
                                String(site.id === latest.current.selected),
                            );
                            button.title = site.name;
                            const square = document.createElement("span");
                            square.className = "scenario-map-marker-square";
                            square.setAttribute("aria-hidden", "true");
                            button.appendChild(square);
                            button.addEventListener("click", () =>
                                latest.current.onSelect(site.id),
                            );
                            const marker = new sdk.Marker({ element: button })
                                .setLngLat(site.location.coordinates)
                                .addTo(map!);
                            markers.current.push({
                                id: site.id,
                                marker,
                                button,
                            });
                            bounds.extend(site.location.coordinates);
                        });
                        if (sites.length)
                            map.fitBounds(bounds, {
                                padding: 48,
                                maxZoom: 17.5,
                                duration: 0,
                            });
                    };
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
                </>
            )}
            <p className="scenario-map-disclaimer">
                Nur Kartenansicht. Gebäude und Höhen sind keine geprüfte
                Grundlage für die Funkberechnung.
            </p>
        </div>
    );
}
