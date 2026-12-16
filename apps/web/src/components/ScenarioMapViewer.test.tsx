import { StrictMode } from "react";
import {
    act,
    fireEvent,
    render,
    screen,
    waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { demoDetail } from "@/lib/demo";
import { ScenarioMapViewer } from "./ScenarioMapViewer";
import type { RadioResource } from "@/lib/radio-artifacts";
import type { RawGrid } from "@/lib/radio-display";

const mock = vi.hoisted(() => {
    type Callback = (...args: any[]) => void;
    const instances: any[] = [];
    const features: any[] = [];
    const supported = vi.fn(() => true);
    const Map = vi.fn(function (
        this: any,
        options: { container: HTMLElement },
    ) {
        this.container = options.container;
        this.canvas = document.createElement("canvas");
        this.container.appendChild(this.canvas);
        this.handlers = new globalThis.Map<string, Callback>();
        this.interactions = new globalThis.Map<string, any>();
        this.sources = new globalThis.Map<string, any>();
        this.layers = new globalThis.Map<string, any>();
        this.fitBounds = vi.fn();
        this.setConfigProperty = vi.fn();
        this.setPaintProperty = vi.fn();
        this.setLayoutProperty = vi.fn();
        this.setFeatureState = vi.fn();
        this.queryRenderedFeatures = vi.fn(
            (box: [[number, number], [number, number]]) => {
                const center = ((box[0][0] + box[1][0]) / 2).toFixed(3);
                const feature = {
                    id: `building-${center}`,
                    namespace: "test",
                    properties: { group: "building-3d" },
                };
                features.push(feature);
                return [feature];
            },
        );
        this.project = vi.fn(([lng, lat]: [number, number]) => ({
            x: lng * 1000,
            y: lat * 1000,
        }));
        this.resize = vi.fn();
        this.remove = vi.fn(() => {
            this.handlers.clear();
            this.container.replaceChildren();
        });
        instances.push(this);
        return Object.assign(this, {
            addControl: vi.fn(),
            addInteraction: vi.fn((id: string, interaction: any) =>
                this.interactions.set(id, interaction),
            ),
            removeInteraction: vi.fn((id: string) =>
                this.interactions.delete(id),
            ),
            addSource: vi.fn((id: string, source: any) =>
                this.sources.set(id, {
                    ...source,
                    setData: vi.fn(),
                    updateImage: vi.fn(),
                }),
            ),
            getSource: vi.fn((id: string) => this.sources.get(id)),
            removeSource: vi.fn((id: string) => this.sources.delete(id)),
            addLayer: vi.fn((layer: any) => this.layers.set(layer.id, layer)),
            getLayer: vi.fn((id: string) => this.layers.get(id)),
            removeLayer: vi.fn((id: string) => this.layers.delete(id)),
            on: (event: string, callback: Callback) =>
                this.handlers.set(event, callback),
            once: (event: string, callback: Callback) =>
                this.handlers.set(event, callback),
            off: (event: string) => this.handlers.delete(event),
            getCanvas: () => this.canvas,
        });
    });
    const bounds: unknown[] = [];
    const LngLatBounds = vi.fn(function () {
        return {
            extend: vi.fn((coordinates: unknown) => bounds.push(coordinates)),
        };
    });
    return { instances, Map, LngLatBounds, bounds, features, supported };
});
vi.mock("mapbox-gl", () => ({
    default: { ...mock, NavigationControl: class {} },
}));

const resizeDisconnect = vi.fn();
beforeEach(() => {
    vi.clearAllMocks();
    mock.instances.length = 0;
    mock.bounds.length = 0;
    mock.features.length = 0;
    mock.supported.mockReturnValue(true);
    vi.stubEnv("VITE_MAPBOX_PUBLIC_TOKEN", "pk.test.signature");
    vi.stubGlobal(
        "ResizeObserver",
        class {
            observe() {}
            disconnect() {
                resizeDisconnect();
            }
        },
    );
    document.documentElement.dataset.theme = "dark";
});
afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

const sites = demoDetail("demo-1").sites;
async function mapReady() {
    await waitFor(() => expect(mock.Map).toHaveBeenCalledTimes(1));
    const map = mock.instances[0];
    act(() => map.handlers.get("style.load")?.());
    act(() => map.handlers.get("load")?.());
    act(() => map.handlers.get("idle")?.());
    return map;
}

it("uses a reduced side-view map and marks 3D buildings instead of point markers", async () => {
    const first = vi.fn(),
        next = vi.fn();
    const view = render(
        <StrictMode>
            <ScenarioMapViewer sites={sites} selected={null} onSelect={first} />
        </StrictMode>,
    );
    const map = await mapReady();
    expect(mock.Map).toHaveBeenCalledWith(
        expect.objectContaining({
            style: "mapbox://styles/mapbox/standard",
            accessToken: "pk.test.signature",
            pitch: 70,
            bearing: -35,
            config: {
                basemap: expect.objectContaining({
                    theme: "default",
                    show3dObjects: true,
                    show3dBuildings: true,
                    show3dFacades: true,
                    showPointOfInterestLabels: false,
                }),
            },
        }),
    );
    expect(view.container.querySelector(".scenario-map-marker")).toBeNull();
    expect(
        screen.getByText(/5\/5 Gebäude als Mesh-Knoten markiert/),
    ).toBeVisible();
    expect(map.setFeatureState).toHaveBeenCalledTimes(5);

    view.rerender(
        <StrictMode>
            <ScenarioMapViewer
                sites={sites}
                selected={sites[0].id}
                onSelect={next}
            />
        </StrictMode>,
    );
    expect(map.setFeatureState).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ select: true }),
    );
    const coverage = map.sources.get("mesh-coverage-preview");
    await waitFor(() => expect(coverage.setData).toHaveBeenCalled());
    expect(coverage.setData.mock.calls.at(-1)[0].features).toHaveLength(4);
    expect(screen.getByText("Reichweitenvorschau")).toBeVisible();
    expect(screen.getByText("0–600 m · qualitativ")).toBeVisible();
    const interaction = map.interactions.get("mesh-building-click");
    act(() => interaction.handler({ feature: mock.features[0] }));
    expect(next).toHaveBeenCalledWith(sites[0].id);
    expect(first).not.toHaveBeenCalled();

    await act(async () => {
        document.documentElement.dataset.theme = "light";
    });
    expect(map.setConfigProperty).toHaveBeenCalledWith(
        "basemap",
        "lightPreset",
        "day",
    );
    expect(map.setPaintProperty).toHaveBeenCalledWith(
        "mesh-building-connections-line",
        "line-color",
        expect.any(String),
    );
    expect(mock.Map).toHaveBeenCalledTimes(1);
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(map.removeInteraction).toHaveBeenCalledWith("mesh-building-click");
    expect(map.remove).toHaveBeenCalledTimes(1);
    expect(resizeDisconnect).toHaveBeenCalledTimes(1);
    expect(map.handlers.size).toBe(0);
});

it("draws a connected illustrative network and updates it without rebuilding the map", async () => {
    const view = render(
        <ScenarioMapViewer sites={sites} selected={null} onSelect={vi.fn()} />,
    );
    const map = await mapReady();
    expect(map.addLayer).toHaveBeenCalledWith(
        expect.objectContaining({
            id: "mesh-building-connections-line",
            type: "line",
            slot: "top",
        }),
    );
    expect(map.addLayer).toHaveBeenCalledWith(
        expect.objectContaining({
            id: "mesh-coverage-preview-fill",
            type: "fill",
            slot: "middle",
        }),
    );
    const source = map.sources.get("mesh-building-connections");
    expect(source.data.features).toHaveLength(4);
    view.rerender(
        <ScenarioMapViewer
            sites={sites.slice(0, 3)}
            selected={null}
            onSelect={vi.fn()}
        />,
    );
    expect(source.setData).toHaveBeenCalledWith(
        expect.objectContaining({ features: expect.any(Array) }),
    );
    const update = source.setData.mock.calls.at(-1)[0];
    expect(update.features).toHaveLength(2);
    expect(map.fitBounds).toHaveBeenCalledTimes(2);
    expect(mock.Map).toHaveBeenCalledTimes(1);
});

it("does not load the SDK or create map requests without a token", () => {
    vi.stubEnv("VITE_MAPBOX_PUBLIC_TOKEN", "");
    render(
        <ScenarioMapViewer sites={sites} selected={null} onSelect={vi.fn()} />,
    );
    expect(screen.getByRole("status")).toHaveTextContent(
        "noch nicht konfiguriert",
    );
    expect(mock.Map).not.toHaveBeenCalled();
    expect(mock.supported).not.toHaveBeenCalled();
    expect(
        screen.getByRole("button", { name: "Standort Hauptgebäude auswählen" }),
    ).toBeVisible();
});

it("refuses secret tokens without exposing them in the UI", () => {
    vi.stubEnv("VITE_MAPBOX_PUBLIC_TOKEN", "sk.do-not-expose.signature");
    render(
        <ScenarioMapViewer sites={sites} selected={null} onSelect={vi.fn()} />,
    );
    expect(screen.getByRole("status")).toHaveTextContent(
        "Ungültige Kartenkonfiguration",
    );
    expect(document.body).not.toHaveTextContent("do-not-expose");
    expect(mock.Map).not.toHaveBeenCalled();
});

it("uses an interactive fallback when WebGL is unsupported", async () => {
    mock.supported.mockReturnValue(false);
    render(
        <ScenarioMapViewer sites={sites} selected={null} onSelect={vi.fn()} />,
    );
    await waitFor(() =>
        expect(screen.getByRole("status")).toHaveTextContent("3D-Grafik nicht"),
    );
    expect(mock.Map).not.toHaveBeenCalled();
});

it("disposes failed initialization and never renders request errors with credentials", async () => {
    render(
        <ScenarioMapViewer sites={sites} selected={null} onSelect={vi.fn()} />,
    );
    await waitFor(() => expect(mock.Map).toHaveBeenCalledTimes(1));
    const map = mock.instances[0];
    act(() => map.handlers.get("error")?.());
    expect(screen.getByRole("status")).toHaveTextContent(
        "Karte konnte nicht geladen",
    );
    expect(map.remove).toHaveBeenCalledTimes(1);
    expect(
        screen.getByRole("button", { name: "Standort Hauptgebäude auswählen" }),
    ).toBeVisible();
});

it("keeps the map for later tile errors but falls back on lost WebGL", async () => {
    render(
        <ScenarioMapViewer sites={sites} selected={null} onSelect={vi.fn()} />,
    );
    const map = await mapReady();
    act(() => map.handlers.get("error")?.());
    expect(map.remove).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("Einige Kartendaten");
    fireEvent(map.canvas, new Event("webglcontextlost"));
    expect(map.remove).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status")).toHaveTextContent(
        "3D-Grafik ist nicht mehr verfügbar",
    );
});

it("skips invalid coordinates instead of querying Mapbox buildings", async () => {
    render(
        <ScenarioMapViewer
            sites={[
                {
                    ...sites[0],
                    location: { type: "Point", coordinates: [NaN, 90] },
                },
            ]}
            selected={null}
            onSelect={vi.fn()}
        />,
    );
    const map = await mapReady();
    expect(map.queryRenderedFeatures).not.toHaveBeenCalled();
    expect(map.fitBounds).not.toHaveBeenCalled();
});

it("cancels an unmounted viewer before the lazy import initializes a map", async () => {
    const view = render(
        <ScenarioMapViewer sites={sites} selected={null} onSelect={vi.fn()} />,
    );
    view.unmount();
    await act(async () => {});
    expect(mock.Map).not.toHaveBeenCalled();
});

function syntheticResource(): RadioResource {
    const raw: RawGrid = {
        type: "FeatureCollection",
        features: [
            {
                type: "Feature",
                geometry: {
                    type: "Polygon",
                    coordinates: [
                        [
                            [13.4, 52.5],
                            [13.401, 52.5],
                            [13.401, 52.501],
                            [13.4, 52.501],
                            [13.4, 52.5],
                        ],
                    ],
                },
                properties: {
                    cell_id: "a".repeat(64),
                    row: 0,
                    column: 0,
                    geometry: 0,
                    domain: 0,
                    reference: 0,
                    estimated_path_loss_db: 90.123,
                    path_found_score: 0.8,
                    scale_db: 10,
                    score: 0.7,
                    margin_db: 40,
                    model_criterion: 2,
                    sampling: "cell_center",
                },
            },
        ],
    };
    return {
        raw,
        visible: raw,
        masked: { type: "FeatureCollection", features: [] },
        classes: { type: "FeatureCollection", features: [] },
        contours: { type: "FeatureCollection", features: [] },
        rasterUrl: "blob:synthetic-north-top",
        bytes: 1000,
        loadMs: 1,
        manifest: {
            entry_id: "11111111-1111-4111-8111-111111111111",
            grid: {
                corners_wgs84: [
                    [13.39, 52.52],
                    [13.42, 52.52],
                    [13.42, 52.49],
                    [13.39, 52.49],
                ],
            },
        },
    } as unknown as RadioResource;
}
it("updates CNN sources/visibility on the existing map, hides qualitative rings and keeps image orientation", async () => {
    const view = render(
        <ScenarioMapViewer
            sites={sites}
            selected={sites[0].id}
            onSelect={vi.fn()}
        />,
    );
    const map = await mapReady(),
        radio = syntheticResource();
    const props = { sites, selected: sites[0].id, onSelect: vi.fn(), radio };
    view.rerender(<ScenarioMapViewer {...props} radioMode="raw" />);
    expect(
        map.sources.get("mesh-coverage-preview").setData.mock.calls.at(-1)[0]
            .features,
    ).toHaveLength(0);
    expect(screen.queryByText("Reichweitenvorschau")).toBeNull();
    expect(map.sources.get("mesh-radio-raw").setData).toHaveBeenCalledWith(
        radio.visible,
    );
    expect(map.addSource).toHaveBeenCalledWith(
        "mesh-radio-raster",
        expect.objectContaining({
            url: radio.rasterUrl,
            coordinates: radio.manifest.grid.corners_wgs84,
        }),
    );
    const updates = map.sources.get("mesh-radio-raw").setData.mock.calls.length;
    view.rerender(<ScenarioMapViewer {...props} radioMode="smooth" rawGrid />);
    expect(map.setLayoutProperty).toHaveBeenCalledWith(
        "mesh-radio-raster-fill",
        "visibility",
        "visible",
    );
    expect(
        map.sources.get("mesh-radio-raster").updateImage,
    ).not.toHaveBeenCalled();
    expect(map.sources.get("mesh-radio-raw").setData.mock.calls).toHaveLength(
        updates,
    );
    act(() =>
        map.handlers.get("mousemove")({
            lngLat: { lng: 13.4005, lat: 52.5005 },
        }),
    );
    expect(
        screen.getByText("Rohzelle 1/1 · 90,12 dB", { exact: true }),
    ).toBeVisible();
    await act(async () => {
        document.documentElement.dataset.theme = "light";
    });
    expect(mock.Map).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(map.remove).toHaveBeenCalledTimes(1);
});
it("keeps static square sketch markers and a separate geographic numeric fallback", () => {
    vi.stubEnv("VITE_MAPBOX_PUBLIC_TOKEN", "");
    const view = render(
        <ScenarioMapViewer
            sites={sites}
            selected={sites[0].id}
            onSelect={vi.fn()}
            radio={syntheticResource()}
        />,
    );
    expect(view.container.querySelector(".mesh-glyph-art")).toBeNull();
    expect(
        screen.getByRole("button", { name: "Standort Hauptgebäude auswählen" }),
    ).toBeVisible();
    expect(
        view.container.querySelector(".network-sketch .radio-geo-preview"),
    ).toBeNull();
    expect(mock.Map).not.toHaveBeenCalled();
});

it("removes A's raster across A→empty→B without PNG, including theme and late style callbacks", async () => {
    const a = syntheticResource(),
        b = {
            ...syntheticResource(),
            rasterUrl: undefined,
            manifest: {
                ...a.manifest,
                entry_id: "22222222-2222-4222-8222-222222222222",
            },
        };
    const props = {
        sites,
        selected: sites[0].id,
        onSelect: vi.fn(),
        radioMode: "smooth" as const,
    };
    const view = render(<ScenarioMapViewer {...props} radio={a} />);
    const map = await mapReady(),
        lateStyle = map.handlers.get("style.load"),
        lateLoad = map.handlers.get("load");
    expect(map.sources.get("mesh-radio-raster").url).toBe(a.rasterUrl);
    view.rerender(<ScenarioMapViewer {...props} />);
    expect(map.getSource("mesh-radio-raster")).toBeUndefined();
    expect(map.getLayer("mesh-radio-raster-fill")).toBeUndefined();
    expect(map.removeLayer.mock.invocationCallOrder[0]).toBeLessThan(
        map.removeSource.mock.invocationCallOrder[0],
    );
    view.rerender(<ScenarioMapViewer {...props} radio={b} />);
    await act(async () => {
        document.documentElement.dataset.theme = "light";
    });
    act(() => {
        lateStyle();
        lateLoad();
    });
    expect(map.getSource("mesh-radio-raster")).toBeUndefined();
    expect(map.getLayer("mesh-radio-raster-fill")).toBeUndefined();
    expect(map.sources.get("mesh-radio-raw").setData).toHaveBeenLastCalledWith(
        b.visible,
    );
    expect(
        map.addSource.mock.calls.filter(
            ([id]: [string]) => id === "mesh-radio-raster",
        ),
    ).toHaveLength(1);
    expect(mock.Map).toHaveBeenCalledTimes(1);
    view.unmount();
    const additions = map.addSource.mock.calls.length;
    act(() => lateStyle());
    expect(map.addSource).toHaveBeenCalledTimes(additions);
    expect(map.remove).toHaveBeenCalledTimes(1);
});

it("style arrival/reload uses the current entry and replaces raster ownership without a new map", async () => {
    const a = syntheticResource(),
        b = {
            ...syntheticResource(),
            rasterUrl: "blob:synthetic-entry-b",
            manifest: {
                ...a.manifest,
                entry_id: "22222222-2222-4222-8222-222222222222",
            },
        };
    const props = {
        sites,
        selected: sites[0].id,
        onSelect: vi.fn(),
        radioMode: "smooth" as const,
    };
    const view = render(<ScenarioMapViewer {...props} radio={a} />);
    await waitFor(() => expect(mock.Map).toHaveBeenCalledTimes(1));
    const map = mock.instances[0],
        style = map.handlers.get("style.load");
    view.rerender(<ScenarioMapViewer {...props} radio={b} />);
    act(() => {
        style();
        map.handlers.get("load")();
    });
    expect(map.sources.get("mesh-radio-raster").url).toBe(b.rasterUrl);
    expect(
        map.addSource.mock.calls.some(
            ([, source]: [string, any]) => source.url === a.rasterUrl,
        ),
    ).toBe(false);
    const oldSource = map.getSource("mesh-radio-raster");
    // Simulate a style replacement removing SDK-owned sources/layers, then a late/repeated event.
    map.sources.clear();
    map.layers.clear();
    act(() => style());
    expect(map.getSource("mesh-radio-raster")).not.toBe(oldSource);
    expect(map.getSource("mesh-radio-raster").url).toBe(b.rasterUrl);
    view.rerender(<ScenarioMapViewer {...props} radio={a} />);
    expect(map.getSource("mesh-radio-raster").url).toBe(a.rasterUrl);
    expect(map.removeSource).toHaveBeenCalledWith("mesh-radio-raster");
    act(() => style());
    expect(map.getSource("mesh-radio-raster").url).toBe(a.rasterUrl);
    expect(mock.Map).toHaveBeenCalledTimes(1);
});
