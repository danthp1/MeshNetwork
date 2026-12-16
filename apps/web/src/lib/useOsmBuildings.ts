import { useEffect, useMemo, useRef, useState } from "react";
import { OsmBuildingResource, OsmError } from "./osm-buildings";
import type { OsmBuildings } from "./osm-buildings";
import type { PlanningPolygon } from "./planning-area";

export type OsmState = {
    status: "idle" | "loading" | "ready" | "partial" | "error" | "cancelled";
    data?: OsmBuildings;
    error?: string;
};
export function useOsmBuildings(
    polygon: PlanningPolygon | undefined,
    owner: string | null,
) {
    const resource = useMemo(() => new OsmBuildingResource(), []);
    const [attempt, setAttempt] = useState(0);
    const key = JSON.stringify(polygon);
    const [value, setValue] = useState<{
        key: string | undefined;
        owner: string | null;
        state: OsmState;
    }>();
    const controller = useRef<AbortController | null>(null);
    useEffect(() => {
        resource.clear();
        return () => resource.clear();
    }, [owner, resource]);
    useEffect(() => {
        if (!key) return;
        const request = new AbortController();
        controller.current = request;
        const commit = (state: OsmState) => {
            if (!request.signal.aborted) setValue({ key, owner, state });
        };
        void resource
            .load(JSON.parse(key) as PlanningPolygon, request.signal)
            .then((data) => commit({ status: data.status, data }))
            .catch((error: unknown) =>
                commit({
                    status: "error",
                    error:
                        error instanceof OsmError ? error.code : "unavailable",
                }),
            );
        return () => {
            request.abort();
            if (controller.current === request) controller.current = null;
        };
    }, [key, owner, resource, attempt]);
    const state: OsmState = !key
        ? { status: "idle" }
        : value?.key === key && value.owner === owner
          ? value.state
          : { status: "loading" };
    return {
        state,
        retry: () => {
            setValue(undefined);
            setAttempt((n) => n + 1);
        },
        cancel: () => {
            controller.current?.abort();
            resource.cancel();
            setValue({ key, owner, state: { status: "cancelled" } });
        },
    };
}
