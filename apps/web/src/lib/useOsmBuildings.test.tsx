import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useOsmBuildings } from "./useOsmBuildings";
import type { PlanningPolygon } from "./planning-area";

const area: PlanningPolygon = {
    type: "Polygon",
    coordinates: [
        [
            [11, 48],
            [11.01, 48],
            [11.01, 48.01],
            [11, 48.01],
            [11, 48],
        ],
    ],
};
afterEach(() => vi.unstubAllGlobals());
it("loads only confirmed polygons, rejects stale owner/area responses, supports cancel and does not fetch on ordinary rerenders", async () => {
    const requests: {
        resolve: (value: Response) => void;
        signal: AbortSignal;
    }[] = [];
    vi.stubGlobal(
        "fetch",
        vi.fn(
            (_url, options) =>
                new Promise<Response>((resolve) => {
                    requests.push({ resolve, signal: options.signal });
                }),
        ),
    );
    const view = renderHook(
        ({ polygon, owner }) => useOsmBuildings(polygon, owner),
        {
            initialProps: {
                polygon: undefined as PlanningPolygon | undefined,
                owner: null as string | null,
            },
        },
    );
    expect(fetch).not.toHaveBeenCalled();
    expect(view.result.current.state.status).toBe("idle");
    view.rerender({ polygon: area, owner: null });
    expect(requests).toHaveLength(1);
    expect(view.result.current.state.status).toBe("loading");
    view.rerender({ polygon: { ...area }, owner: null });
    expect(requests).toHaveLength(1);
    view.rerender({ polygon: area, owner: "changed-owner" });
    expect(requests[0].signal.aborted).toBe(true);
    // A new account cannot reuse the previous request or its cached geometry.
    await act(async () =>
        requests[0].resolve(new Response(JSON.stringify({ elements: [] }))),
    );
    expect(view.result.current.state.status).toBe("loading");
    act(() => view.result.current.cancel());
    expect(view.result.current.state.status).toBe("cancelled");
    view.unmount();
});
it("exposes successful empty queries and suppresses data immediately when the area is cleared", async () => {
    vi.stubGlobal(
        "fetch",
        vi.fn(async () => new Response(JSON.stringify({ elements: [] }))),
    );
    const view = renderHook(({ polygon }) => useOsmBuildings(polygon, null), {
        initialProps: { polygon: area as PlanningPolygon | undefined },
    });
    await waitFor(() => expect(view.result.current.state.status).toBe("ready"));
    view.rerender({ polygon: undefined });
    expect(view.result.current.state).toEqual({ status: "idle" });
    view.unmount();
});
