import { useEffect, useState } from "react";
import { publicMapboxToken } from "@/lib/mapbox-config";
import { loadPolygonBuildings } from "@/lib/mapbox-building-tiles";
import { dynamicSourceExtent } from "@/lib/dynamic-mesh-source";
import type { PlanningPolygon } from "@/lib/planning-area";
import { plannerPlanResources } from "@/planner-plans";

export type PolygonBuildingsState = {
    key: string;
    status: "idle" | "loading" | "ready" | "error";
    count: number;
    loaded: number;
    total: number;
};

function mapboxToken() {
    try {
        return publicMapboxToken(import.meta.env.VITE_MAPBOX_PUBLIC_TOKEN);
    } catch {
        return null;
    }
}

/**
 * Loads all building footprints of a computable plan polygon from z16 tiles and
 * hands them to the plan's resources, so the dynamic CNN/GNN source never has to
 * rely on the buildings that happen to be visible at the current map zoom.
 */
export function usePolygonBuildings(
    id: string,
    owner: string | null,
    polygon: PlanningPolygon | undefined,
): PolygonBuildingsState {
    const token = mapboxToken();
    const eligible =
        !!polygon && !!token && dynamicSourceExtent(polygon).supported;
    const key = polygon ? `${id}:${JSON.stringify(polygon)}` : "";
    const [state, setState] = useState<PolygonBuildingsState>({
        key: "",
        status: "idle",
        count: 0,
        loaded: 0,
        total: 0,
    });
    useEffect(() => {
        if (!eligible || !polygon || !token) return;
        const controller = new AbortController();
        loadPolygonBuildings(
            polygon,
            token,
            controller.signal,
            (loaded, total) =>
                setState({ key, status: "loading", count: 0, loaded, total }),
        )
            .then((result) => {
                if (controller.signal.aborted) return;
                plannerPlanResources.setBuildings(
                    id,
                    owner,
                    polygon,
                    result.buildings,
                );
                setState({
                    key,
                    status: "ready",
                    count: result.buildings.length,
                    loaded: result.tilesLoaded,
                    total: result.tilesTotal,
                });
            })
            .catch(() => {
                if (!controller.signal.aborted)
                    setState({
                        key,
                        status: "error",
                        count: 0,
                        loaded: 0,
                        total: 0,
                    });
            });
        return () => controller.abort();
        // The key encodes id and polygon; owner changes remount the detail view.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, eligible]);
    return state.key === key
        ? state
        : {
              key,
              status: eligible ? "loading" : "idle",
              count: 0,
              loaded: 0,
              total: 0,
          };
}
