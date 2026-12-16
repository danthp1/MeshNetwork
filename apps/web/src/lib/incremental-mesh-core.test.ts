import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
    recommendNode,
    validateIncrementalInput,
    validateIncrementalModel,
} from "./incremental-mesh-core";
import type {
    IncrementalInput,
    IncrementalModel,
} from "./incremental-mesh-core";
import { topology } from "./client-mesh-core";
import type { CandidateOutputs, MeshPacket } from "./client-mesh-core";
import { incrementalSnapshot } from "../incremental-mesh";
const packet = JSON.parse(
    readFileSync("public/client-mesh/iterative-v1/manifest.json", "utf8"),
) as MeshPacket;
const model = JSON.parse(
    readFileSync(
        "public/client-mesh/iterative-v1/incremental-gnn.json",
        "utf8",
    ),
) as IncrementalModel;
const fixture = JSON.parse(
    readFileSync(
        "tests/fixtures/client-mesh/incremental-python-reference.json",
        "utf8",
    ),
) as {
    outputs: Record<string, { covered: number[]; known: number[] }>;
    states: {
        input: IncrementalInput;
        logits: Record<string, number>;
        proposal: string | null;
        blocked_reason: string | null;
        covered_count: number;
        gain: number;
    }[];
};
function outputs() {
    return new Map(
        Object.entries(fixture.outputs).map(([id, row]) => {
            const masks = new Uint8Array(4800),
                derived = new Float32Array(4800);
            for (let i = 0; i < 1600; i++) masks[i * 3] = 2;
            for (const i of row.known) {
                masks[i * 3] = 0;
                derived[i * 3 + 2] = 1;
            }
            for (const i of row.covered) derived[i * 3 + 2] = 2;
            return [
                id,
                { masks, derived, coefficients: new Float32Array(4800) },
            ] as [string, CandidateOutputs];
        }),
    );
}
it("matches 18 independent Python selected-state logits and next proposals", () => {
    for (const row of fixture.states) {
        const step = recommendNode(packet, row.input, outputs(), model);
        for (const [id, score] of Object.entries(step.candidate_logits))
            expect(Math.abs(score - row.logits[id])).toBeLessThan(0.0002);
        expect(step.proposal?.id ?? null).toBe(row.proposal);
        expect(step.blocked_reason).toBe(row.blocked_reason);
        expect(step.covered_cells.length).toBe(row.covered_count);
        expect(step.proposal_gain_cells).toBe(row.gain);
        expect(step.selected_nodes.map((n) => n.id)).toEqual(
            row.input.selectedIds,
        );
        expect(step.selected_links.length).toBe(
            Math.max(0, row.input.selectedIds.length - 1),
        );
    }
});
it("starts empty, updates scores after acceptance, extends reciprocal connectivity, and undo reproduces a proposal", () => {
    const input = fixture.states[0].input,
        out = outputs();
    const empty = recommendNode(packet, input, out, model);
    expect(empty.selected_nodes).toEqual([]);
    expect(empty.covered_cells).toEqual([]);
    expect(empty.known_cells).toEqual([]);
    const next = recommendNode(
        packet,
        { ...input, selectedIds: [empty.proposal!.id] },
        out,
        model,
    );
    expect(next.candidate_logits).not.toEqual(empty.candidate_logits);
    expect(next.proposal?.id).not.toBe(empty.proposal!.id);
    expect(
        topology(packet.candidates, packet.links).adjacency.get(
            next.proposal!.id,
        ),
    ).toContain(empty.proposal!.id);
    expect(recommendNode(packet, input, out, model).proposal?.id).toBe(
        empty.proposal!.id,
    );
});
it("rejects mismatched models, missing/foreign nodes, duplicate IDs and disconnected accepted meshes", () => {
    const input = fixture.states[0].input;
    expect(() =>
        validateIncrementalInput({ ...input, selectedIds: ["bad"] }),
    ).toThrow();
    expect(() =>
        validateIncrementalInput({
            ...input,
            selectedIds: [packet.candidates[0].id, packet.candidates[0].id],
        }),
    ).toThrow();
    expect(() =>
        validateIncrementalModel(
            {
                ...model,
                radio_signature: {
                    ...model.radio_signature,
                    link_origin: "cnn_roof",
                },
            },
            packet,
        ),
    ).toThrow();
    expect(() =>
        recommendNode(
            packet,
            { ...input, selectedIds: ["00000000-0000-0000-0000-000000000000"] },
            outputs(),
            model,
        ),
    ).toThrow();
    expect(() =>
        recommendNode(
            { ...packet, links: [] },
            {
                ...input,
                selectedIds: packet.candidates.slice(0, 2).map((n) => n.id),
            },
            outputs(),
            model,
        ),
    ).toThrow();
    expect(() => recommendNode(packet, input, new Map(), model)).toThrow();
});
it("does not invent links or turn unknown cells into coverage and respects the node budget", () => {
    const input = fixture.states[0].input,
        empty = recommendNode(packet, input, outputs(), model);
    const stopped = recommendNode(
        { ...packet, links: [] },
        { ...input, selectedIds: [empty.proposal!.id] },
        outputs(),
        model,
    );
    expect(stopped.proposal).toBeNull();
    expect(stopped.blocked_reason).toBe("no_qualified_next_link");
    const budget = recommendNode(
        packet,
        { ...input, maxNodes: 1, selectedIds: [empty.proposal!.id] },
        outputs(),
        model,
    );
    expect(budget.proposal).toBeNull();
    expect(budget.blocked_reason).toBe("node_budget_reached");
    const unknown = outputs();
    unknown.forEach((o) => {
        o.masks.fill(2);
        o.derived.fill(0);
    });
    const noData = recommendNode(packet, input, unknown, model);
    expect(noData.covered_cells).toEqual([]);
    expect(noData.known_cells).toEqual([]);
    expect(noData.proposal).toBeNull();
});
it("private snapshots require accepted nodes and retain sequence, model hashes and honest provenance", () => {
    const step = recommendNode(
        packet,
        fixture.states[0].input,
        outputs(),
        model,
    );
    const result = {
        packet,
        step,
        area: { type: "Polygon" as const, coordinates: [] },
        manifestSha: "a".repeat(64),
        timings: {
            inferenceMs: 1,
            planningMs: 1,
            totalMs: 2,
            newInference: 1,
            cached: 0,
        },
    };
    expect(incrementalSnapshot(result)).toBeUndefined();
    const accepted = recommendNode(
        packet,
        fixture.states[1].input,
        outputs(),
        model,
    );
    const snapshot = incrementalSnapshot({ ...result, step: accepted })!;
    expect(snapshot.input.selected_sequence).toEqual(
        fixture.states[1].input.selectedIds,
    );
    expect(snapshot.input.gnn_model_sha256).toBe(packet.gnn_model.sha256);
    expect(snapshot.result.field_validated).toBe(false);
    expect(JSON.stringify(snapshot.result).length).toBeLessThan(262144);
});
