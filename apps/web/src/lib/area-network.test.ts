import { expect, it } from "vitest";
import { mergeAreaNetwork, redundantNodes, withoutNodes } from "./area-network";
import { estimateRoofLink } from "./dynamic-mesh-source";
import { simulateFailures } from "./mesh-simulation";
import type { NetworkPlan } from "./network-mesh-core";

const node = (id: string, lng: number, lat: number) => ({
    id,
    building_id: `b-${id}`,
    x: 0,
    y: 0,
    wgs84: [lng, lat],
    absolute_elevation_m: 140,
    roof_height_m: 20,
    building_height_m: 18,
    footprint_m2: 300,
    eligible: true,
    profile_count: 1,
    files: {},
});
const section = (ids: [string, number][], cells: number[]) =>
    ({
        selected_nodes: ids.map(([id, lng]) => node(id, lng, 49.75)),
        selected_links:
            ids.length > 1
                ? [
                      {
                          source: ids[0][0],
                          target: ids[1][0],
                          distance_m: 400,
                          path_loss_db: 100,
                          margin_db: 30,
                          feasibility: "provisional_feasible",
                          reasons: [],
                      },
                  ]
                : [],
        node_coverage: Object.fromEntries(ids.map(([id]) => [id, cells])),
        building_cells: cells.map((c) => [c, 1]),
        target_count: 100,
        building_target_count: cells.length,
    }) as unknown as NetworkPlan;

it("merges sections into one network with unique ids, global cells and links across the border", () => {
    const a = section(
            [
                ["n1", 6.63],
                ["n2", 6.635],
            ],
            [1, 2],
        ),
        b = section([["m1", 6.645]], [1, 3]);
    const area = mergeAreaNetwork([
        { id: "A", network: a },
        { id: "B", network: b },
    ]);
    expect(area.base.nodes.map((n) => n.id)).toEqual(["A:n1", "A:n2", "B:m1"]);
    expect(area.base.nodeCoverage!["B:m1"]).toEqual([1601, 1603]);
    expect(area.base.targetCount).toBe(200);
    expect(area.crossLinks.length).toBeGreaterThan(0);
    expect(
        area.crossLinks.every(
            (l) => l.source.split(":")[0] !== l.target.split(":")[0],
        ),
    ).toBe(true);
    // Without the estimated border link the two sections would be separate subnets.
    expect(simulateFailures(area.base, []).components).toHaveLength(1);
    expect(simulateFailures(area.base, ["A:n2"]).reachableRatio).toBeLessThan(
        1,
    );
});

it("estimates border links with the section link budget and blocks them behind terrain", () => {
    const a = node("a", 6.63, 49.75),
        b = node("b", 6.645, 49.75);
    expect(estimateRoofLink(a, b).feasibility).toBe("provisional_feasible");
    const hill = () => new Float32Array(31).fill(400);
    expect(estimateRoofLink(a, b, hill).feasibility).not.toBe(
        "provisional_feasible",
    );
    expect(estimateRoofLink(a, node("c", 6.7, 49.75)).feasibility).toBe(
        "unsupported",
    );
});

it("keeps the CNN path loss per cell so the area keeps the single-plan heatmap", () => {
    const a = section([["n1", 6.63]], [1, 2]),
        b = section([["m1", 6.632]], [1]);
    const area = mergeAreaNetwork([
        {
            id: "A",
            network: a,
            nodeCoverage: { n1: [1, 2] },
            nodeCellLoss: { n1: [95, 120] },
        },
        {
            id: "B",
            network: b,
            nodeCoverage: { m1: [1] },
            nodeCellLoss: { m1: [80] },
        },
    ]);
    expect([...area.cellLoss(["A:n1"])]).toEqual([
        [1, 95],
        [2, 120],
    ]);
    // Cells of different sections never mix; the best loss wins within a cell.
    expect(area.cellLoss(["A:n1", "B:m1"]).get(1601)).toBe(80);
    expect(area.cellLoss(["A:n1", "B:m1"]).get(1)).toBe(95);
});

it("merges a border node fixed in the neighbouring section once, with both coverages", () => {
    const a = section([["n1", 6.63]], [5]),
        b = {
            ...section(
                [
                    ["n1", 6.63],
                    ["m1", 6.64],
                ],
                [7],
            ),
            existing_ids: ["n1"],
        } as unknown as NetworkPlan;
    const area = mergeAreaNetwork([
        { id: "A", network: { ...a, existing_ids: [] } as NetworkPlan },
        { id: "B", network: b },
    ]);
    expect(area.base.nodes.map((n) => n.id)).toEqual(["A:n1", "B:m1"]);
    expect(area.base.nodeCoverage!["A:n1"]).toEqual([5, 1607]);
    // The link B planned to the border node is a real section link, not an estimate.
    expect(
        area.base.links.some((l) => l.source === "A:n1" && l.target === "B:m1"),
    ).toBe(true);
    expect(area.crossLinks).toHaveLength(0);
    expect(area.existingIds.size).toBe(0);
});

it("removes nodes that add nothing without splitting the network, keeps fixed nodes", () => {
    const a = section(
        [
            ["n1", 6.63],
            ["n2", 6.631],
        ],
        [1, 2],
    );
    // n3 duplicates n1/n2 coverage and is linked to n1 only.
    const extra = {
        ...a,
        selected_nodes: [...a.selected_nodes, node("n3", 6.6305, 49.75)],
        selected_links: [
            ...a.selected_links,
            { ...a.selected_links[0], source: "n1", target: "n3" },
        ],
        node_coverage: { n1: [1, 2], n2: [1, 2, 3], n3: [1] },
    } as unknown as NetworkPlan;
    const area = mergeAreaNetwork([{ id: "A", network: extra }]);
    const removed = redundantNodes(area.base, new Set());
    expect(removed).toEqual(["A:n3"]);
    expect(redundantNodes(area.base, new Set(["A:n3"]))).not.toContain("A:n3");
    const pruned = withoutNodes(area.base, removed);
    expect(pruned.nodes).toHaveLength(2);
    expect(pruned.links.every((l) => l.target !== "A:n3")).toBe(true);
});

it("bridges subnets that the per-pair cap would leave apart", () => {
    // Three unlinked nodes in A, one node in B: the cap keeps 2 border links,
    // the bridge rule adds the third so nothing stays cut off.
    const a = {
        ...section(
            [
                ["a1", 6.63],
                ["a2", 6.6303],
                ["a3", 6.6306],
            ],
            [1],
        ),
        selected_links: [],
    } as unknown as NetworkPlan;
    const area = mergeAreaNetwork([
        { id: "A", network: a },
        { id: "B", network: section([["b1", 6.632]], [1]) },
    ]);
    expect(area.crossLinks).toHaveLength(3);
    expect(simulateFailures(area.base, []).components).toHaveLength(1);
});
