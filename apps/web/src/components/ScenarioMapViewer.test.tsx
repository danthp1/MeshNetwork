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
    const instances: {
        container: HTMLElement;
        canvas: HTMLCanvasElement;
        handlers: globalThis.Map<string, () => void>;
        fitBounds: ReturnType<typeof vi.fn>;
        setConfigProperty: ReturnType<typeof vi.fn>;
        resize: ReturnType<typeof vi.fn>;
        remove: ReturnType<typeof vi.fn>;
    }[] = [];
    const supported = vi.fn(() => true);
    const Map = vi.fn(function (
        this: (typeof instances)[number],
        options: { container: HTMLElement },
    ) {
        this.container = options.container;
        this.canvas = document.createElement("canvas");
        this.container.appendChild(this.canvas);
        this.handlers = new globalThis.Map();
        this.fitBounds = vi.fn();
        this.setConfigProperty = vi.fn();
        this.resize = vi.fn();
        this.remove = vi.fn(() => this.container.replaceChildren());
        instances.push(this);
        return Object.assign(this, {
            addControl: vi.fn(),
            on: (event: string, callback: () => void) =>
                this.handlers.set(event, callback),
            off: (event: string) => this.handlers.delete(event),
            getCanvas: () => this.canvas,
        });
    });
    const Marker = vi.fn(function (options: { element: HTMLElement }) {
        const marker = {
            setLngLat: vi.fn().mockReturnThis(),
            addTo: vi.fn((map: (typeof instances)[number]) => {
                map.container.appendChild(options.element);
                return marker;
            }),
            remove: vi.fn(() => options.element.remove()),
        };
        return marker;
    });
    const bounds: unknown[] = [];
    const LngLatBounds = vi.fn(function () {
        return {
            extend: vi.fn((coordinates: unknown) => bounds.push(coordinates)),
        };
    });
    return { instances, Map, Marker, LngLatBounds, bounds, supported };
});
vi.mock("mapbox-gl", () => ({
    default: { ...mock, NavigationControl: class {} },
}));
const resizeDisconnect = vi.fn();
beforeEach(() => {
    vi.clearAllMocks();
    mock.instances.length = 0;
    mock.bounds.length = 0;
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
    act(() => mock.instances[0].handlers.get("load")?.());
    return mock.instances[0];
}

it("creates one Standard map in StrictMode and reuses it for selection, theme and callback updates", async () => {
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
            pitch: 55,
        }),
    );
    expect(mock.Marker).toHaveBeenCalledTimes(5);
    view.rerender(
        <StrictMode>
            <ScenarioMapViewer
                sites={sites}
                selected={sites[0].id}
                onSelect={next}
            />
        </StrictMode>,
    );
    const marker = screen.getByRole("button", {
        name: "Standort Hauptgebäude auswählen",
    });
    expect(marker).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(marker);
    expect(next).toHaveBeenCalledWith(sites[0].id);
    expect(first).not.toHaveBeenCalled();
    await act(async () => {
        document.documentElement.dataset.theme = "light";
    });
    expect(map.setConfigProperty).toHaveBeenLastCalledWith(
        "basemap",
        "lightPreset",
        "day",
    );
    expect(mock.Map).toHaveBeenCalledTimes(1);
    expect(mock.Marker).toHaveBeenCalledTimes(5);
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(map.remove).toHaveBeenCalledTimes(1);
    expect(resizeDisconnect).toHaveBeenCalledTimes(1);
    expect(map.handlers.size).toBe(0);
});
it("updates sites and bounds without rebuilding the map and treats names as text", async () => {
    const view = render(
        <ScenarioMapViewer sites={sites} selected={null} onSelect={vi.fn()} />,
    );
    const map = await mapReady();
    const name = '<img src=x onerror="alert(1)">';
    view.rerender(
        <ScenarioMapViewer
            sites={[{ ...sites[0], name }]}
            selected={null}
            onSelect={vi.fn()}
        />,
    );
    expect(
        screen.getByRole("button", { name: `Standort ${name} auswählen` }),
    ).toHaveAttribute("title", name);
    expect(view.container.querySelector("img")).toBeNull();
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
it("skips invalid coordinates instead of sending them to Mapbox", async () => {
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
    expect(mock.Marker).not.toHaveBeenCalled();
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
