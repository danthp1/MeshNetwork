import { expect, it } from "vitest";
import type { Candidate, MeshLink } from "./client-mesh-core";
import {
    criticalNodes,
    nodesInRadius,
    nodesOnBuilding,
    randomFailures,
    robustness,
    resilienceGrade,
    seededRandom,
    simulateFailures,
} from "./mesh-simulation";
import type { SimulationBase } from "./mesh-simulation";

const node = (id: string, lon: number, building = id) =>
    ({ id, building_id: building, wgs84: [lon, 52.5] }) as Candidate;
const link = (source: string, target: string) =>
    ({ source, target }) as MeshLink;
// Chain a-b-c-d plus d-e: b, c and d are cut vertices.
const base: SimulationBase = {
    nodes: [
        node("a", 13.4),
        node("b", 13.401),
        node("c", 13.402, "house"),
        node("d", 13.403, "house"),
        node("e", 13.404),
    ],
    links: [link("a", "b"), link("b", "c"), link("c", "d"), link("d", "e")],
    nodeCoverage: { a: [0, 1], b: [2], c: [3], d: [4], e: [5, 6, 7] },
    targetCount: 10,
    buildingCells: [
        [0, 2],
        [5, 1],
        [9, 7],
    ],
    buildingTargetCount: 10,
};

it("without failures the whole proposal is one subnet with its original coverage", () => {
    const o = simulateFailures(base, []);
    expect(o.components).toHaveLength(1);
    expect(o.reachableRatio).toBe(1);
    expect(o.areaRatio).toBeCloseTo(0.8);
    expect(o.buildingRatio).toBeCloseTo(0.3);
    expect(o.links).toHaveLength(4);
});
it("a cut-vertex failure splits the network and only the main subnet counts as served", () => {
    const o = simulateFailures(base, ["c"]);
    expect(o.components).toEqual([
        ["a", "b"],
        ["d", "e"],
    ]);
    expect(o.mainIds).toEqual(["a", "b"]);
    expect(o.isolatedIds).toEqual(["d", "e"]);
    expect(o.reachableRatio).toBeCloseTo(0.4);
    expect(o.areaRatio).toBeCloseTo(0.3);
    expect(o.links.map((l) => l.source + l.target)).toEqual(["ab", "de"]);
});
it("an unknown per-node coverage reports null instead of a guessed ratio", () => {
    const o = simulateFailures({ ...base, nodeCoverage: undefined }, ["a"]);
    expect(o.areaRatio).toBeNull();
    expect(o.buildingRatio).toBeNull();
});
it("ranks the most damaging single failure first", () => {
    const ranked = criticalNodes(base);
    expect(ranked[0].id).toBe("c");
    expect(ranked[0].splits).toBe(true);
    expect(ranked.at(-1)!.splits).toBe(false);
});
it("k-failure robustness is exhaustive for small graphs and deterministic when sampled", () => {
    const exact = robustness(base, 3);
    expect(exact.map((r) => [r.failures, r.exact, r.samples])).toEqual([
        [1, true, 5],
        [2, true, 10],
        [3, true, 10],
    ]);
    expect(exact[0].worstReachable).toBeCloseTo(0.4);
    const sampled = robustness(base, 2, 1, 50, 7);
    expect(sampled.every((r) => !r.exact && r.samples === 50)).toBe(true);
    expect(robustness(base, 2, 1, 50, 7)).toEqual(sampled);
});
it("random, building and area outages select the expected nodes", () => {
    const ids = base.nodes.map((n) => n.id),
        picked = randomFailures(ids, 2, seededRandom(3));
    expect(new Set(picked).size).toBe(2);
    expect(randomFailures(ids, 2, seededRandom(3))).toEqual(picked);
    expect(nodesOnBuilding(base.nodes, "house")).toEqual(["c", "d"]);
    // 0.001° lon ≈ 68 m at 52.5° N.
    expect(nodesInRadius(base.nodes, [13.402, 52.5], 100)).toEqual([
        "b",
        "c",
        "d",
    ]);
});
it("grades a chain as fragile and a ring without cut vertices as robust", () => {
    expect(resilienceGrade(base)).toMatchObject({
        label: "Anfällig",
        splits: 3,
    });
    const ring = {
        ...base,
        links: [...base.links, link("a", "e")],
    };
    expect(resilienceGrade(ring)).toMatchObject({
        label: "Robust",
        splits: 0,
    });
});
