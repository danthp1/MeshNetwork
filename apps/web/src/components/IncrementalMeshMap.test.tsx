import {
    act,
    fireEvent,
    render,
    screen,
    waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import type { MeshPacket } from "@/lib/client-mesh-core";
import type { PlanningPolygon } from "@/lib/planning-area";
import { areaPolygon } from "@/lib/incremental-map";
import { IncrementalMeshMap } from "./IncrementalMeshMap";
import { PlannerImportDialog } from "./planner/PlannerImportDialog";
import { networkMeshReducer } from "@/network-mesh";
import { MemoryRouter } from "react-router-dom";
import { ClientRunStorage } from "./ClientRunStorage";
import { currentPlannerSaveError } from "@/lib/planner-view";
import { useRef, useState } from "react";
import type { MeshDrawingControls } from "./IncrementalMeshMap";
import { PlannerAreaDialog } from "./planner/PlannerAreaDialog";
import { usePlannerMapPortal } from "./planner/usePlannerMapPortal";
import { normalizeOsmBuildings } from "@/lib/osm-buildings";

const storage = vi.hoisted(() => ({
    state: {
        workspace: { auth: { status: "authenticated", userId: "unit-owner" } },
        clientPersistence: {
            saving: false,
            loading: false,
            error: "Unrelated history failure",
            saved: null,
            history: [],
        },
    },
    dispatch: vi.fn(),
}));
vi.mock("@/store", () => ({
    useAppSelector: (select: (state: typeof storage.state) => unknown) =>
        select(storage.state),
    useAppDispatch: () => storage.dispatch,
}));
it("planner storage ignores unrelated global errors but keeps current failed-save retry and export", () => {
    const current = {
        resource: {},
        owner: "unit-owner",
        fingerprint: "input-1",
    };
    const failure = {
        ...current,
        operation: "save-attempt-1",
        error: "Nicht gespeichert. Ergebnis bleibt lokal.",
    };
    const onSave = vi.fn(),
        onExport = vi.fn();
    const props = {
        variant: "planner" as const,
        snapshot: {
            kind: "client_mesh" as const,
            name: "Unit proposal",
            input: {},
            result: {},
            resource: current.resource,
        },
        onSave,
        onExport,
    };
    const view = render(
        <MemoryRouter>
            <ClientRunStorage
                {...props}
                saveError={currentPlannerSaveError(undefined, current)}
            />
        </MemoryRouter>,
    );
    expect(storage.state.clientPersistence.error).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    view.rerender(
        <MemoryRouter>
            <ClientRunStorage
                {...props}
                saveError={currentPlannerSaveError(failure, current)}
            />
        </MemoryRouter>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
        "Nicht gespeichert. Ergebnis bleibt lokal.",
    );
    expect(
        screen.getByRole("button", { name: "Privat speichern" }),
    ).toBeEnabled();
    expect(
        screen.getByRole("button", { name: "Mesh-JSON exportieren" }),
    ).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Privat speichern" }));
    expect(onSave).toHaveBeenCalledTimes(1);
    fireEvent.click(
        screen.getByRole("button", { name: "Mesh-JSON exportieren" }),
    );
    expect(onExport).toHaveBeenCalledTimes(1);
    for (const next of [
        { ...current, resource: {} },
        { ...current, fingerprint: "input-2" },
        { ...current, owner: "other-owner" },
    ]) {
        view.rerender(
            <MemoryRouter>
                <ClientRunStorage
                    {...props}
                    snapshot={{ ...props.snapshot, resource: next.resource }}
                    saveError={currentPlannerSaveError(failure, next)}
                />
            </MemoryRouter>,
        );
        expect(screen.queryByRole("alert")).toBeNull();
    }
    view.rerender(
        <MemoryRouter>
            <ClientRunStorage
                {...props}
                saveError={currentPlannerSaveError(
                    { ...failure, operation: "retry-2", error: null },
                    current,
                )}
            />
        </MemoryRouter>,
    );
    expect(screen.queryByRole("alert")).toBeNull();
    view.rerender(
        <MemoryRouter>
            <ClientRunStorage
                {...props}
                saveError={currentPlannerSaveError(
                    { ...failure, operation: "retry-2" },
                    current,
                )}
            />
        </MemoryRouter>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Nicht gespeichert");
});

const mock = vi.hoisted(() => {
    const instances: any[] = [];
    const Map = vi.fn(function (
        this: any,
        options: { container: HTMLElement },
    ) {
        this.canvas = document.createElement("canvas");
        options.container.appendChild(this.canvas);
        this.handlers = new globalThis.Map();
        this.sources = new globalThis.Map();
        this.layers = new globalThis.Map();
        this.fitBounds = vi.fn();
        this.jumpTo = vi.fn();
        this.resize = vi.fn();
        this.remove = vi.fn();
        this.setConfigProperty = vi.fn();
        this.setPaintProperty = vi.fn();
        this.setLayoutProperty = vi.fn();
        this.doubleClickZoom = { enable: vi.fn(), disable: vi.fn() };
        this.addControl = vi.fn();
        this.addSource = (id: string, source: any) =>
            this.sources.set(id, { ...source, setData: vi.fn() });
        this.getSource = (id: string) => this.sources.get(id);
        this.getLayer = (id: string) => this.layers.get(id);
        this.removeLayer = (id: string) => this.layers.delete(id);
        this.removeSource = (id: string) => this.sources.delete(id);
        this.getZoom = vi.fn(() => 15);
        this.isSourceLoaded = vi.fn(() => true);
        this.querySourceFeatures = vi.fn(() => []);
        this.getCenter = vi.fn(() => ({ lng: 11.57, lat: 48.13 }));
        this.addLayer = (layer: any) => this.layers.set(layer.id, layer);
        this.on = (event: string, cb: any) => this.handlers.set(event, cb);
        this.getCanvas = () => this.canvas;
        this.getCanvasContainer = () => this.canvas.parentElement!;
        this.queryRenderedFeatures = vi.fn(() => []);
        instances.push(this);
    });
    return { Map, instances };
});
it("import preview is atomic and rejects late owner/fingerprint changes and cancelled parsing", async () => {
    const input = networkMeshReducer(undefined, { type: "init" }).input;
    let current = { owner: null as string | null, input };
    const onApply = vi.fn(),
        onOpenChange = vi.fn();
    const props = {
        open: true,
        onOpenChange,
        input,
        owner: null,
        assets: { packet, vertices },
        getCurrent: () => current,
        onApply,
    };
    const view = render(<PlannerImportDialog {...props} />);
    const file = new File(["{}"], "settings.json", {
        type: "application/json",
    });
    Object.defineProperty(file, "text", {
        value: async () => JSON.stringify({ maxNodes: 12 }),
    });
    fireEvent.change(screen.getByLabelText("Planungsdaten importieren"), {
        target: { files: [file] },
    });
    await screen.findByTestId("planning-import-preview");
    expect(onApply).not.toHaveBeenCalled();
    current = { owner: "different-owner", input };
    fireEvent.click(screen.getByRole("button", { name: "Übernehmen" }));
    expect(onApply).not.toHaveBeenCalled();
    current = { owner: null, input };
    fireEvent.change(screen.getByLabelText("Planungsdaten importieren"), {
        target: { files: [file] },
    });
    await screen.findByTestId("planning-import-preview");
    current = { owner: null, input: { ...input, maxNodes: 10 } };
    fireEvent.click(screen.getByRole("button", { name: "Übernehmen" }));
    expect(onApply).not.toHaveBeenCalled();
    current = { owner: null, input };
    let finish!: (text: string) => void;
    const late = new File(["{}"], "late.json");
    Object.defineProperty(late, "text", {
        value: () =>
            new Promise<string>((resolve) => {
                finish = resolve;
            }),
    });
    fireEvent.change(screen.getByLabelText("Planungsdaten importieren"), {
        target: { files: [late] },
    });
    view.rerender(<PlannerImportDialog {...props} open={false} />);
    await act(async () => finish(JSON.stringify({ maxNodes: 16 })));
    view.rerender(<PlannerImportDialog {...props} />);
    expect(screen.queryByTestId("planning-import-preview")).toBeNull();
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Planungsdaten importieren"), {
        target: { files: [file] },
    });
    await screen.findByTestId("planning-import-preview");
    fireEvent.click(screen.getByRole("button", { name: "Übernehmen" }));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply.mock.calls[0][0].maxNodes).toBe(12);
});
vi.mock("mapbox-gl", () => ({
    default: { Map: mock.Map, NavigationControl: class {} },
}));
vi.mock("@/lib/mapbox-config", () => ({
    publicMapboxToken: () => "public-test-placeholder",
}));
let resized: () => void;
let themed: () => void;
beforeEach(() => {
    vi.clearAllMocks();
    mock.instances.length = 0;
    vi.stubGlobal(
        "ResizeObserver",
        class {
            constructor(cb: () => void) {
                resized = cb;
            }
            observe() {}
            disconnect() {}
        },
    );
    vi.stubGlobal(
        "MutationObserver",
        class {
            constructor(cb: () => void) {
                themed = cb;
            }
            observe() {}
            disconnect() {}
        },
    );
});
afterEach(() => vi.unstubAllGlobals());
const raw = readFileSync("public/client-mesh/iterative-v1/vertices.f64");
const vertices = new Float64Array(
    raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength),
);
const packet = JSON.parse(
    readFileSync("public/client-mesh/iterative-v1/manifest.json", "utf8"),
) as MeshPacket;
const area = { row0: 0, column0: 0, row1: 40, column1: 40 };
const base = {
    area,
    selectedIds: [],
    drawing: false,
    disabled: false,
    onArea: vi.fn(),
};
async function ready() {
    await waitFor(() => expect(mock.Map).toHaveBeenCalledTimes(1));
    const map = mock.instances[0];
    act(() => map.handlers.get("load")());
    return map;
}
it("loads native Mapbox building tiles only after confirmation, reports zoom/loading/error honestly and retries without a new map", async () => {
    const onMapboxBuildings = vi.fn();
    const view = render(
            <IncrementalMeshMap
                {...base}
                onMapboxBuildings={onMapboxBuildings}
            />,
        ),
        map = await ready();
    expect(map.getSource("planner-mapbox-buildings")).toBeUndefined();
    const polygon: PlanningPolygon = {
        type: "Polygon",
        coordinates: [
            [
                [11.57, 48.13],
                [11.58, 48.13],
                [11.58, 48.14],
                [11.57, 48.14],
                [11.57, 48.13],
            ],
        ],
    };
    map.querySourceFeatures.mockReturnValue([
        {
            toJSON: () => ({
                id: 42,
                geometry: {
                    type: "Polygon",
                    coordinates: [
                        [
                            [11.574, 48.134],
                            [11.575, 48.134],
                            [11.575, 48.135],
                            [11.574, 48.134],
                        ],
                    ],
                },
            }),
        },
    ]);
    view.rerender(
        <IncrementalMeshMap
            {...base}
            onMapboxBuildings={onMapboxBuildings}
            polygon={polygon}
        />,
    );
    expect(map.getSource("planner-mapbox-buildings").url).toBe(
        "mapbox://mapbox.mapbox-streets-v8",
    );
    expect(
        map.getLayer("mapbox-building-tile-driver").paint["fill-opacity"],
    ).toBeGreaterThan(0);
    expect(onMapboxBuildings.mock.calls.at(-1)![0]).toMatchObject({
        status: "ready",
        featureCount: 1,
        renderedCount: 1,
        polygonKey: JSON.stringify(polygon),
    });
    expect(
        map
            .getSource("planner-mapbox-visible-buildings")
            .setData.mock.calls.at(-1)![0].features,
    ).toHaveLength(1);
    expect(screen.getByTestId("mesh-map")).toHaveAttribute(
        "data-mapbox-buildings",
        "1",
    );
    map.getZoom.mockReturnValue(12);
    act(() => map.handlers.get("zoomend")());
    expect(onMapboxBuildings.mock.calls.at(-1)![0].status).toBe("zoom_needed");
    map.getZoom.mockReturnValue(15);
    map.isSourceLoaded.mockReturnValue(false);
    act(() =>
        map.handlers.get("sourcedata")({
            sourceId: "planner-mapbox-buildings",
        }),
    );
    expect(onMapboxBuildings.mock.calls.at(-1)![0].status).toBe("loading");
    act(() =>
        map.handlers.get("error")({ sourceId: "planner-mapbox-buildings" }),
    );
    expect(onMapboxBuildings.mock.calls.at(-1)![0].status).toBe("error");
    map.isSourceLoaded.mockReturnValue(true);
    view.rerender(
        <IncrementalMeshMap
            {...base}
            onMapboxBuildings={onMapboxBuildings}
            polygon={polygon}
            buildingRequest={1}
        />,
    );
    expect(onMapboxBuildings.mock.calls.at(-1)![0].status).toBe("ready");
    expect(mock.Map).toHaveBeenCalledTimes(1);
    view.rerender(
        <IncrementalMeshMap
            {...base}
            onMapboxBuildings={onMapboxBuildings}
            drawing
        />,
    );
    expect(onMapboxBuildings.mock.calls.at(-1)![0].status).toBe("idle");
    view.unmount();
    expect(map.remove).toHaveBeenCalledTimes(1);
});
it("shows the first drawing point immediately and closes via the first point without an initial area", async () => {
    const onPolygon = vi.fn();
    render(
        <IncrementalMeshMap
            {...base}
            drawing
            onPolygon={onPolygon}
            initialCamera={{ center: [10, 25], zoom: 2 }}
        />,
    );
    const map = await ready();
    expect(
        map.sources.get("mesh-confirmed-area").setData.mock.calls.at(-1)[0]
            .features,
    ).toEqual([]);
    const click = (lng: number, lat: number) =>
        act(() => map.handlers.get("click")({ lngLat: { lng, lat } }));
    click(11.57, 48.13);
    expect(
        map.sources.get("mesh-draft-area").setData.mock.calls.at(-1)[0]
            .features,
    ).toMatchObject([
        { geometry: { type: "Point", coordinates: [11.57, 48.13] } },
    ]);
    expect(map.layers.get("mesh-draft-points").type).toBe("circle");
    click(11.58, 48.13);
    click(11.58, 48.14);
    expect(
        map.sources
            .get("mesh-draft-area")
            .setData.mock.calls.at(-1)[0]
            .features.some(
                (f: { geometry: { type: string } }) =>
                    f.geometry.type === "Polygon",
            ),
    ).toBe(true);
    click(11.57, 48.13);
    expect(onPolygon).toHaveBeenCalledTimes(1);
    expect(onPolygon).toHaveBeenCalledWith({
        type: "Polygon",
        coordinates: [
            [
                [11.57, 48.13],
                [11.58, 48.13],
                [11.58, 48.14],
                [11.57, 48.13],
            ],
        ],
    });
});
it("keeps one map and full polygon through modal confirmation, reopening, cancellation and dynamic geometry", async () => {
    const outside: PlanningPolygon = {
        type: "Polygon",
        coordinates: [
            [
                [11.57, 48.13],
                [11.58, 48.13],
                [11.58, 48.14],
                [11.57, 48.13],
            ],
        ],
    };
    const onPolygon = vi.fn();
    function Harness() {
        const controls = useRef<MeshDrawingControls | null>(null),
            [count, setCount] = useState(0);
        const [open, setOpen] = useState(true),
            [polygon, setPolygon] = useState<PlanningPolygon>(),
            [session, setSession] = useState(0);
        const data = normalizeOsmBuildings(
            {
                elements: [
                    {
                        type: "way",
                        id: 99,
                        tags: { building: "yes" },
                        geometry: [
                            { lon: 11.574, lat: 48.132 },
                            { lon: 11.575, lat: 48.132 },
                            { lon: 11.575, lat: 48.133 },
                            { lon: 11.574, lat: 48.132 },
                        ],
                    },
                ],
            },
            outside,
        );
        const accept = (p: PlanningPolygon) => {
            onPolygon(p);
            setPolygon(p);
            setOpen(false);
        };
        const slots = usePlannerMapPortal(
            <IncrementalMeshMap
                {...base}
                polygon={polygon}
                drawing={open}
                drawSession={session}
                onPolygon={accept}
                osmBuildings={polygon ? data : undefined}
                primaryAreaAction={open}
                showDrawingControls={false}
                drawingControls={controls}
                onDraftChange={setCount}
            />,
        );
        return (
            <>
                {slots.portal}
                <div ref={slots.workspaceRef} data-testid="workspace-slot" />
                <button
                    onClick={() => {
                        setSession((n) => n + 1);
                        setOpen(true);
                    }}
                >
                    Open area
                </button>
                <PlannerAreaDialog
                    open={open}
                    mapRef={slots.dialogRef}
                    onPolygon={accept}
                    onCancel={() => setOpen(false)}
                    onCamera={() => {}}
                    draftCount={count}
                    onUndo={() => controls.current?.undo()}
                    onFinish={() => controls.current?.finish()}
                />
            </>
        );
    }
    const view = render(<Harness />),
        map = await ready();
    const element = screen.getByTestId("mesh-map");
    expect(screen.getByRole("dialog")).toContainElement(element);
    act(() => {
        for (const [lng, lat] of outside.coordinates[0].slice(0, -1))
            map.handlers.get("click")({ lngLat: { lng, lat } });
    });
    fireEvent.click(screen.getByRole("button", { name: "Gebiet übernehmen" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(onPolygon).toHaveBeenCalledWith(outside);
    expect(screen.getByTestId("workspace-slot")).toContainElement(element);
    expect(
        map.sources.get("osm-buildings").setData.mock.calls.at(-1)[0].features,
    ).toHaveLength(1);
    expect(
        map.sources.get("osm-buildings").setData.mock.calls.at(-1)[0]
            .features[0].properties.radio_qualified,
    ).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Open area" }));
    await waitFor(() =>
        expect(screen.getByRole("dialog")).toContainElement(element),
    );
    fireEvent.click(screen.getByRole("button", { name: "Abbrechen" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(onPolygon).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("mesh-map")).toBe(element);
    expect(mock.Map).toHaveBeenCalledTimes(1);
    expect(map.remove).not.toHaveBeenCalled();
    view.unmount();
    expect(map.remove).toHaveBeenCalledTimes(1);
});
it("constructs once with optional assets and retains map identity across source, result, tools, theme and resize", async () => {
    const view = render(<IncrementalMeshMap {...base} />);
    const map = await ready();
    const element = screen.getByTestId("mesh-map");
    expect(
        map.sources.get("incremental-mesh").setData.mock.calls.at(-1)[0]
            .features,
    ).toEqual([]);
    const polygon = areaPolygon(vertices, area) as PlanningPolygon;
    view.rerender(
        <IncrementalMeshMap
            {...base}
            packet={packet}
            vertices={vertices}
            polygon={polygon}
        />,
    );
    expect(map.fitBounds).not.toHaveBeenCalled();
    view.rerender(
        <IncrementalMeshMap
            {...base}
            packet={packet}
            vertices={vertices}
            polygon={polygon}
            selectedIds={[packet.candidates[0].id]}
            step={{ covered_cells: [0], selected_links: [] }}
            drawing
            drawSession={1}
            fitRequest={1}
        />,
    );
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    view.rerender(
        <IncrementalMeshMap
            {...base}
            packet={packet}
            vertices={vertices}
            polygon={
                areaPolygon(vertices, { ...area, row0: 2 }) as PlanningPolygon
            }
            selectingExisting
            fitRequest={1}
        />,
    );
    act(() => {
        resized();
        document.documentElement.dataset.theme = "light";
        themed();
    });
    expect(map.resize).toHaveBeenCalledTimes(1);
    expect(map.setConfigProperty).toHaveBeenCalled();
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("mesh-map")).toBe(element);
    expect(mock.Map).toHaveBeenCalledTimes(1);
    expect(map.remove).not.toHaveBeenCalled();
    expect(
        map.layers.get("confirmed-area-outline").paint["line-dasharray"],
    ).toBeUndefined();
    expect(map.layers.get("area-outline").paint["line-dasharray"]).toEqual([
        3, 2,
    ]);
    expect(
        map.layers.get("assessment-negative-outlines").paint["line-dasharray"],
    ).toEqual([4, 2]);
    expect(
        map.layers.get("assessment-covered-outlines").paint["line-dasharray"],
    ).toBeUndefined();
    for (const id of [
        "confirmed-area-outline",
        "assessment-outlines",
        "assessment-negative-outlines",
        "assessment-covered-outlines",
    ])
        expect(map.layers.get(id).paint["line-emissive-strength"]).toBe(1);
    view.unmount();
    expect(map.remove).toHaveBeenCalledTimes(1);
});
it("keeps invalid drafts editable, supports undo and abort without replacing the confirmed polygon", async () => {
    const onPolygon = vi.fn(),
        onDraftChange = vi.fn();
    const polygon = areaPolygon(vertices, area) as PlanningPolygon;
    const props = {
        ...base,
        polygon,
        onPolygon,
        onDraftChange,
        drawing: true,
        drawSession: 1,
    };
    const view = render(<IncrementalMeshMap {...props} />);
    const map = await ready();
    for (const [lng, lat] of [
        [12, 51],
        [15, 54],
        [15, 51],
        [12, 54],
    ])
        act(() => map.handlers.get("click")({ lngLat: { lng, lat } }));
    fireEvent.click(screen.getByRole("button", { name: "Gebiet übernehmen" }));
    expect(onPolygon).not.toHaveBeenCalled();
    expect(screen.getByText(/Polygon ungültig/)).toBeVisible();
    fireEvent.click(
        screen.getByRole("button", { name: "Letzten Punkt entfernen" }),
    );
    expect(onDraftChange).toHaveBeenLastCalledWith(3);
    view.rerender(<IncrementalMeshMap {...props} drawing={false} />);
    expect(onDraftChange).toHaveBeenLastCalledWith(0);
    expect(
        map.sources.get("mesh-confirmed-area").setData.mock.calls.at(-1)[0]
            .features[0].geometry,
    ).toEqual(polygon);
    expect(map.remove).not.toHaveBeenCalled();
});
