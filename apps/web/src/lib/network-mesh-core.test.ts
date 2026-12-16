import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
    DEFAULT_NETWORK_GOALS,
    proposeNetwork,
    validateNetworkInput,
} from "./network-mesh-core";
import type { NetworkInput } from "./network-mesh-core";
import type { IncrementalModel } from "./incremental-mesh-core";
import type { CandidateOutputs, MeshPacket } from "./client-mesh-core";
import { networkSnapshot } from "../network-mesh";
const source = JSON.parse(
    readFileSync("public/client-mesh/iterative-v1/manifest.json", "utf8"),
) as MeshPacket;
const actualModel = JSON.parse(
    readFileSync(
        "public/client-mesh/iterative-v1/incremental-gnn.json",
        "utf8",
    ),
) as IncrementalModel;
const model = {
    ...actualModel,
    weights: Object.fromEntries(
        Object.entries(actualModel.weights).map(([k, v]) => [
            k,
            { ...v, data: v.data.map(() => 0) },
        ]),
    ),
};
const input: NetworkInput = {
    area: { row0: 0, column0: 0, row1: 40, column1: 40 },
    maxNodes: 4,
    selectedIds: [],
    goals: {
        ...DEFAULT_NETWORK_GOALS,
        areaCoverage: 0,
        buildingCoverage: null,
    },
};
/** Synthetic topology only for deterministic decoder tests; NOT RF evidence. */
function fixture(pairs: number[][], count = 4, sameCoverage = false) {
    const nodes = source.candidates.slice(0, count),
        packet: MeshPacket = {
            ...source,
            candidates: nodes,
            links: pairs.flatMap(([a, b]) =>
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
        };
    const outputs = new Map(
        nodes.map((n, i) => {
            const masks = new Uint8Array(4800),
                derived = new Float32Array(4800);
            derived[(sameCoverage ? 0 : i) * 3 + 2] = 2;
            return [
                n.id,
                { masks, derived, coefficients: new Float32Array(4800) },
            ] as [string, CandidateOutputs];
        }),
    );
    return { packet, outputs, ids: nodes.map((n) => n.id) };
}
it("one invocation builds a connected building network and meets an achievable area target", () => {
    const f = fixture([
        [0, 1],
        [1, 2],
        [2, 3],
    ]);
    const plan = proposeNetwork(
        f.packet,
        { ...input, goals: { ...input.goals, areaCoverage: 2 / 1600 } },
        f.outputs,
        model,
    );
    expect(plan.all_goals_met).toBe(true);
    expect(plan.selected_nodes).toHaveLength(2);
    expect(plan.selected_nodes.every((n) => !!n.footprint_wgs84)).toBe(true);
    expect(plan.proposed_ids).toHaveLength(2);
    expect(plan.existing_ids).toEqual([]);
    expect(plan.stop_reason).toBe("targets_met");
});
it("automatically connects fixed disjoint existing nodes through a corridor without moving them", () => {
    const f = fixture([
            [0, 1],
            [1, 2],
            [2, 3],
        ]),
        existing = [f.ids[0], f.ids[3]];
    const plan = proposeNetwork(
        f.packet,
        { ...input, selectedIds: existing },
        f.outputs,
        model,
    );
    expect(plan.existing_ids).toEqual(existing);
    expect(plan.selected_nodes.slice(0, 2)).toEqual([
        f.packet.candidates[0],
        f.packet.candidates[3],
    ]);
    expect(plan.selected_nodes).toHaveLength(4);
    expect(plan.goals_met.connectivity).toBe(true);
    expect(plan.strategy_trace[0].objective).toBe("connect_existing");
});
it("retains all reciprocal redundancy edges and verifies every single-node removal", () => {
    const f = fixture(
        [
            [0, 1],
            [1, 2],
            [0, 2],
        ],
        3,
    );
    const plan = proposeNetwork(
        f.packet,
        {
            ...input,
            selectedIds: f.ids.slice(0, 2),
            goals: { ...input.goals, nodeFailures: 1 },
        },
        f.outputs,
        model,
    );
    expect(plan.selected_nodes).toHaveLength(3);
    expect(plan.selected_links).toHaveLength(3);
    expect(plan.metrics.survivesSingleNodeFailure).toBe(true);
    expect(plan.metrics.articulationIds).toEqual([]);
    expect(plan.strategy_trace[0].objective).toBe("resilience");
    expect(plan.all_goals_met).toBe(true);
});
it("still strengthens resilience when an unreachable area objective has no remaining gain", () => {
    const f = fixture(
        [
            [0, 1],
            [1, 2],
            [0, 2],
        ],
        3,
        true,
    );
    const plan = proposeNetwork(
        f.packet,
        {
            ...input,
            selectedIds: f.ids.slice(0, 2),
            goals: { ...input.goals, areaCoverage: 0.8, nodeFailures: 1 },
        },
        f.outputs,
        model,
    );
    expect(plan.goals_met.area).toBe(false);
    expect(plan.goals_met.resilience).toBe(true);
    expect(plan.all_goals_met).toBe(false);
});
it("does not certify a chain, a vacuous two-node mesh, or an impossible hop constraint", () => {
    const f = fixture(
        [
            [0, 1],
            [1, 2],
        ],
        3,
    );
    const plan = proposeNetwork(
        f.packet,
        {
            ...input,
            maxNodes: 3,
            selectedIds: f.ids,
            goals: { ...input.goals, nodeFailures: 1, maxHops: 1 },
        },
        f.outputs,
        model,
    );
    expect(plan.metrics.articulationIds).toEqual([f.ids[1]]);
    expect(plan.goals_met.resilience).toBe(false);
    expect(plan.goals_met.hops).toBe(false);
    expect(plan.all_goals_met).toBe(false);
    const small = fixture([[0, 1]], 2);
    expect(
        proposeNetwork(
            small.packet,
            {
                ...input,
                maxNodes: 2,
                selectedIds: small.ids,
                goals: { ...input.goals, nodeFailures: 1 },
            },
            small.outputs,
            model,
        ).metrics.survivesSingleNodeFailure,
    ).toBe(false);
});
it("does not break a satisfied hop constraint merely to gain extra coverage", () => {
    const f = fixture([
        [0, 1],
        [1, 2],
        [2, 3],
    ]);
    const plan = proposeNetwork(
        f.packet,
        {
            ...input,
            selectedIds: f.ids.slice(0, 2),
            goals: { ...input.goals, areaCoverage: 0.8, maxHops: 1 },
        },
        f.outputs,
        model,
    );
    expect(plan.goals_met.hops).toBe(true);
    expect(plan.selected_nodes).toHaveLength(2);
    expect(plan.goals_met.area).toBe(false);
});
it("preserves disconnected existing nodes, states unsatisfied goals and never invents a path", () => {
    const f = fixture([[0, 1]], 3);
    const plan = proposeNetwork(
        f.packet,
        { ...input, selectedIds: [f.ids[0], f.ids[2]] },
        f.outputs,
        model,
    );
    expect(plan.selected_nodes.map((n) => n.id)).toEqual([f.ids[0], f.ids[2]]);
    expect(plan.selected_links).toEqual([]);
    expect(plan.metrics.connected).toBe(false);
    expect(plan.stop_reason).toBe("no_connecting_path");
    expect(plan.structurally_valid).toBe(false);
});
it("can plan connectivity-only with known roof links even when outdoor coverage is unknown", () => {
    const f = fixture([[0, 1]], 2);
    f.outputs.forEach((out) => {
        out.masks.fill(2);
        out.derived.fill(0);
    });
    const plan = proposeNetwork(f.packet, input, f.outputs, model);
    expect(plan.selected_nodes).toHaveLength(2);
    expect(plan.goals_met.connectivity).toBe(true);
    expect(plan.covered_cells).toEqual([]);
    expect(plan.known_cells).toEqual([]);
});
it("rejects unavailable population goals, bad constraints and nodes outside the source building set", () => {
    const legacy = {
        ...input,
        goals: { ...input.goals, populationCoverage: 0.8 },
    };
    expect(() => validateNetworkInput(legacy)).toThrow(
        "unsupported_population_goal",
    );
    expect(() =>
        validateNetworkInput({
            ...input,
            goals: { ...input.goals, areaCoverage: 1.1 },
        }),
    ).toThrow();
    expect(() =>
        validateNetworkInput({
            ...input,
            goals: { ...input.goals, maxHops: 0 },
        }),
    ).toThrow();
    const f = fixture([[0, 1]], 2);
    expect(() =>
        proposeNetwork(
            f.packet,
            { ...input, selectedIds: [source.candidates[4].id] },
            f.outputs,
            model,
        ),
    ).toThrow();
});
it("stores the whole unverified proposal, existing IDs, targets and open goals", () => {
    const f = fixture([[0, 1]], 2),
        plan = proposeNetwork(
            f.packet,
            { ...input, selectedIds: [f.ids[0]] },
            f.outputs,
            model,
        );
    const snapshot = networkSnapshot({
        packet: f.packet,
        network: plan,
        area: { type: "Polygon", coordinates: [] },
        manifestSha: "a".repeat(64),
        timings: {
            inferenceMs: 1,
            planningMs: 1,
            totalMs: 2,
            cached: 0,
            newInference: 2,
        },
    })!;
    expect(snapshot.input.goals).toEqual(input.goals);
    expect(snapshot.input.existing_ids).toEqual([f.ids[0]]);
    expect(snapshot.result.field_validated).toBe(false);
    expect(snapshot.result.proposed_ids).toEqual([f.ids[1]]);
    expect(JSON.stringify(snapshot.result).length).toBeLessThan(262144);
});
