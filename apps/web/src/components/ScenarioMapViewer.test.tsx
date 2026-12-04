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
        this.fitBounds = vi.fn();
        this.setConfigProperty = vi.fn();
        this.setPaintProperty = vi.fn();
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
                this.sources.set(id, { ...source, setData: vi.fn() }),
            ),
            getSource: vi.fn((id: string) => this.sources.get(id)),
            addLayer: vi.fn(),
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
