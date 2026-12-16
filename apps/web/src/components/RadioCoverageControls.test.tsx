import { render, cleanup, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { demoDetail } from "../lib/demo";
import { RadioCoverageControls } from "./RadioCoverageControls";

const mocks = vi.hoisted(() => ({
    dispatch: vi.fn(),
    load: vi.fn(),
    abort: vi.fn(),
    selectedSite: null as string | null,
    cacheAvailable: true,
}));
vi.mock("@/store", () => ({
    useAppDispatch: () => mocks.dispatch,
    useAppSelector: (select: (s: unknown) => unknown) =>
        select({
            workspace: { mode: "live", selectedSite: mocks.selectedSite },
            radio: {
                status: "idle",
                job: null,
                mode: "raw",
                computePending: false,
            },
        }),
}));
vi.mock("@/radio", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/radio")>()),
    loadRadio: mocks.load,
}));
vi.mock("@/lib/radio-client", async (importOriginal) => {
    const original =
        await importOriginal<typeof import("@/lib/radio-client")>();
    return {
        ...original,
        radioClient: {
            ...original.radioClient,
            get cacheAvailable() {
                return mocks.cacheAvailable;
            },
        },
    };
});
afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    mocks.selectedSite = null;
    mocks.cacheAvailable = true;
});

it("shows unpublished radio service and disables reads in frontend-only mode", async () => {
    mocks.cacheAvailable = false;
    const detail = demoDetail("demo-1");
    render(
        <RadioCoverageControls
            detail={detail}
            site={detail.sites[0]}
            resource={undefined}
            fallback
        />,
    );
    await Promise.resolve();
    expect(
        screen.getByText("CNN-Dienst noch nicht veröffentlicht"),
    ).toBeVisible();
    expect(
        screen.getByRole("button", { name: "Cache erneut lesen" }),
    ).toBeDisabled();
    expect(
        screen.getByRole("button", { name: "CNN berechnen" }),
    ).toBeDisabled();
    expect(mocks.load).not.toHaveBeenCalled();
});

it("restarts when explicitly selecting the already implicit first site", async () => {
    const detail = demoDetail("demo-1");
    mocks.load.mockImplementation((selection) => ({ selection }));
    mocks.dispatch.mockReturnValue({ abort: mocks.abort });
    const props = {
        detail,
        site: detail.sites[0],
        resource: undefined,
        fallback: true,
    };
    const { rerender } = render(<RadioCoverageControls {...props} />);
    await Promise.resolve();
    expect(mocks.load).toHaveBeenCalledTimes(1);
    mocks.selectedSite = detail.sites[0].id;
    rerender(<RadioCoverageControls {...props} />);
    await Promise.resolve();
    expect(mocks.abort).toHaveBeenCalledTimes(1);
    expect(mocks.load).toHaveBeenCalledTimes(2);
});

it("reads without a timer, aborts the previous selection and cancels on unmount", async () => {
    const detail = demoDetail("demo-1");
    mocks.load.mockImplementation((selection) => ({ selection }));
    mocks.dispatch.mockReturnValue({ abort: mocks.abort });
    const { rerender, unmount } = render(
        <RadioCoverageControls
            detail={detail}
            site={detail.sites[0]}
            resource={undefined}
            fallback
        />,
    );
    await Promise.resolve();
    expect(mocks.load).toHaveBeenCalledTimes(1);
    expect(mocks.load).toHaveBeenLastCalledWith({
        scenarioId: detail.scenario.id,
        projectId: detail.scenario.project_id,
        sourceSiteId: detail.sites[0].id,
    });
    rerender(
        <RadioCoverageControls
            detail={detail}
            site={detail.sites[1]}
            resource={undefined}
            fallback
        />,
    );
    await Promise.resolve();
    expect(mocks.abort).toHaveBeenCalledTimes(1);
    expect(mocks.load).toHaveBeenCalledTimes(2);
    unmount();
    expect(mocks.abort).toHaveBeenCalledTimes(2);
});

it("does not read a selection unmounted before its microtask", async () => {
    const detail = demoDetail("demo-1");
    const { unmount } = render(
        <RadioCoverageControls
            detail={detail}
            site={detail.sites[0]}
            resource={undefined}
            fallback
        />,
    );
    unmount();
    await Promise.resolve();
    expect(mocks.load).not.toHaveBeenCalled();
});
