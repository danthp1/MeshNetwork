import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { validateBuildingProxy, proxyTargets } from "./building-proxy";
import type { BuildingProxy } from "./building-proxy";
import { DEFAULT_NETWORK_GOALS, proposeNetwork } from "./network-mesh-core";
import type { MeshPacket, CandidateOutputs } from "./client-mesh-core";
import type { IncrementalModel } from "./incremental-mesh-core";
const packet = JSON.parse(
    readFileSync("public/client-mesh/iterative-v1/manifest.json", "utf8"),
) as MeshPacket;
const proxy = JSON.parse(
    readFileSync(
        "public/client-mesh/iterative-v1/building-proxy-v1.json",
        "utf8",
    ),
) as BuildingProxy;
const actual = JSON.parse(
    readFileSync(
        "public/client-mesh/iterative-v1/incremental-gnn.json",
        "utf8",
    ),
) as IncrementalModel;
const model = {
    ...actual,
    weights: Object.fromEntries(
        Object.entries(actual.weights).map(([k, v]) => [
            k,
            { ...v, data: v.data.map(() => 0) },
        ]),
    ),
};
it("includes all 1402 source main buildings, not only 26 eligible roofs, with equal proxy units", () => {
    validateBuildingProxy(proxy, packet);
    expect(proxy.targets).toHaveLength(1402);
    expect(proxy.targets.filter((t) => t.cell === null)).toHaveLength(2);
    expect(new Set(proxy.targets.map((t) => t.id)).size).toBe(
        proxy.targets.length,
    );
    expect(
        proxyTargets(proxy, {
            row0: 20,
            column0: 0,
            row1: 40,
            column1: 40,
        }).every((t) => t.y >= 5819000),
    ).toBe(true);
});
it("rejects wrong sources, duplicates and invalid outdoor references", () => {
    expect(() =>
        validateBuildingProxy(
            { ...proxy, source_sha256: "a".repeat(64) },
            packet,
        ),
    ).toThrow();
    expect(() =>
        validateBuildingProxy(
            { ...proxy, targets: [proxy.targets[0], proxy.targets[0]] },
            packet,
        ),
    ).toThrow();
    expect(() =>
        validateBuildingProxy(
            { ...proxy, targets: [{ ...proxy.targets[0], cell: 1600 }] },
            packet,
        ),
    ).toThrow();
});
it("counts each building once, keeps unmapped targets unknown and distinguishes footprint weighting", () => {
    const nodes = packet.candidates.slice(0, 3),
        custom: MeshPacket = {
            ...packet,
            candidates: nodes,
            links: [
                [0, 1],
                [1, 2],
                [0, 2],
            ].flatMap(([a, b]) =>
                [
                    [a, b],
                    [b, a],
                ].map(([x, y]) => ({
                    source: nodes[x].id,
                    target: nodes[y].id,
                    distance_m: 1,
                    path_loss_db: 100,
                    margin_db: 20,
                    feasibility: "provisional_feasible",
                    reasons: [],
                })),
            ),
            building_proxy: {
                ...proxy,
                targets: [
                    {
                        id: "a",
                        x: nodes[0].x,
                        y: nodes[0].y,
                        cell: 0,
                        area_m2: 100,
                    },
                    {
                        id: "b",
                        x: nodes[1].x,
                        y: nodes[1].y,
                        cell: 1,
                        area_m2: 10,
                    },
                    {
                        id: "c",
                        x: nodes[1].x,
                        y: nodes[1].y,
                        cell: 1,
                        area_m2: 10,
                    },
                    {
                        id: "d",
                        x: nodes[2].x,
                        y: nodes[2].y,
                        cell: 2,
                        area_m2: 1000,
                    },
                    {
                        id: "unknown",
                        x: nodes[2].x,
                        y: nodes[2].y,
                        cell: null,
                        area_m2: 1,
                    },
                ],
            },
        };
    const out = new Map(
        nodes.map((n, i) => {
            const derived = new Float32Array(4800);
            derived[i * 3 + 2] = 2;
            return [
                n.id,
                {
                    coefficients: new Float32Array(4800),
                    masks: new Uint8Array(4800),
                    derived,
                },
            ] as [string, CandidateOutputs];
        }),
    );
    const input = {
        area: { row0: 0, column0: 0, row1: 40, column1: 40 },
        maxNodes: 3,
        selectedIds: nodes.slice(0, 2).map((n) => n.id),
        goals: {
            ...DEFAULT_NETWORK_GOALS,
            areaCoverage: 0,
            buildingCoverage: 0.6,
        },
    };
    const count = proposeNetwork(custom, input, out, model);
    expect(count.selected_nodes).toHaveLength(2);
    expect(count.covered_building_count).toBe(3);
    expect(count.building_target_count).toBe(5);
    expect(count.building_coverage_ratio).toBe(0.6);
    expect(count.population_coverage_ratio).toBeNull();
    const weighted = proposeNetwork(
        custom,
        {
            ...input,
            goals: { ...input.goals, buildingWeighting: "footprint_area" },
        },
        out,
        model,
    );
    expect(weighted.selected_nodes).toHaveLength(3);
    expect(weighted.covered_building_count).toBe(4);
    expect(weighted.known_building_count).toBe(4);
    expect(weighted.built_area_proxy_coverage_ratio).toBeCloseTo(1120 / 1121);
});
