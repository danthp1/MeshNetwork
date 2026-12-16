import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PlannerPlaceSearch } from "./PlannerPlaceSearch";
vi.mock("@/lib/mapbox-config", () => ({
    publicMapboxToken: () => "pk.test.test",
}));
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});
it("supports coordinates locally and opens debounced autocomplete suggestions in a floating popover", async () => {
    vi.useFakeTimers();
    const request = vi.fn(
        async (_input: RequestInfo | URL, _init?: RequestInit) =>
            new Response(
                JSON.stringify({
                    features: [
                        {
                            geometry: {
                                type: "Point",
                                coordinates: [11.576, 48.137],
                            },
                            properties: {
                                name: "München",
                                place_formatted: "Bayern, Deutschland",
                            },
                        },
                        {
                            geometry: {
                                type: "Point",
                                coordinates: [11.6, 48.15],
                            },
                            properties: {
                                name: "München-Ost",
                                place_formatted: "Bayern, Deutschland",
                            },
                        },
                    ],
                }),
            ),
    );
    vi.stubGlobal("fetch", request);
    const onLocate = vi.fn(),
        onQueryChange = vi.fn();
    render(
        <PlannerPlaceSearch
            onLocate={onLocate}
            onQueryChange={onQueryChange}
        />,
    );
    fireEvent.change(screen.getByLabelText("Ort oder Koordinaten"), {
        target: { value: "48.137, 11.576" },
    });
    await act(async () => {
        vi.advanceTimersByTime(400);
    });
    expect(request).not.toHaveBeenCalled();
    fireEvent.submit(
        screen.getByRole("button", { name: "Suchen" }).closest("form")!,
    );
    expect(onLocate).toHaveBeenCalledWith([11.576, 48.137], 15);
    expect(request).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Ort oder Koordinaten"), {
        target: { value: "Mün" },
    });
    expect(request).not.toHaveBeenCalled();
    await act(async () => {
        vi.advanceTimersByTime(350);
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(String(request.mock.calls[0][0])).toContain("autocomplete=true");
    expect(String(request.mock.calls[0][0])).toContain("permanent=false");
    const popover = document.querySelector('[data-slot="popover-content"]');
    expect(popover).not.toBeNull();
    expect(
        document
            .querySelector(".mesh-planner-place-search")!
            .contains(popover!),
    ).toBe(false);
    const firstOption = screen.getByRole("option", {
        name: /München\s*Bayern/,
    });
    expect(firstOption).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(screen.getByLabelText("Ort oder Koordinaten"), {
        key: "ArrowDown",
    });
    expect(screen.getByRole("option", { name: /München-Ost/ })).toHaveAttribute(
        "aria-selected",
        "true",
    );
    fireEvent.click(firstOption);
    expect(onLocate).toHaveBeenCalledWith([11.576, 48.137], 15);
    expect(onQueryChange).toHaveBeenLastCalledWith("München");
    expect(document.querySelector('[data-slot="popover-content"]')).toBeNull();
});
it("does not apply late searches after an edited query or unmount", async () => {
    let finish!: (response: Response) => void;
    vi.stubGlobal(
        "fetch",
        vi.fn(
            () =>
                new Promise<Response>((resolve) => {
                    finish = resolve;
                }),
        ),
    );
    const onLocate = vi.fn(),
        view = render(<PlannerPlaceSearch onLocate={onLocate} />);
    fireEvent.change(screen.getByLabelText("Ort oder Koordinaten"), {
        target: { value: "München" },
    });
    fireEvent.submit(
        screen.getByRole("button", { name: "Suchen" }).closest("form")!,
    );
    fireEvent.change(screen.getByLabelText("Ort oder Koordinaten"), {
        target: { value: "Pa" },
    });
    await act(async () =>
        finish(
            new Response(
                JSON.stringify({
                    features: [
                        {
                            geometry: { type: "Point", coordinates: [11, 48] },
                            properties: { name: "München" },
                        },
                    ],
                }),
            ),
        ),
    );
    expect(screen.queryByRole("option")).toBeNull();
    expect(onLocate).not.toHaveBeenCalled();
    view.unmount();
});
