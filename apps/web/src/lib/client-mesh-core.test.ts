import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
    areaCandidates,
    planMesh,
    validateGnn,
    validateMeshInput,
    validateMeshPacket,
} from "./client-mesh-core";
import type {
    CandidateOutputs,
    GnnModel,
    MeshPacket,
} from "./client-mesh-core";
const packet = JSON.parse(
    readFileSync("public/client-mesh/v1/manifest.json", "utf8"),
) as MeshPacket;
const model = JSON.parse(
    readFileSync("public/client-mesh/v1/gnn.json", "utf8"),
) as GnnModel;
const fixture = JSON.parse(
    readFileSync("tests/fixtures/client-mesh/python-reference.json", "utf8"),
) as {
    outputs: Record<string, { covered: number[]; known: number[] }>;
    expected: {
        selected_ids: string[];
        selected_edges: string[][];
        area_ratio: number;
        candidate_logits: Record<string, number>;
    };
};
function outputs() {
    const out = new Map<string, CandidateOutputs>();
    for (const [id, record] of Object.entries(fixture.outputs)) {
        const masks = new Uint8Array(4800),
            derived = new Float32Array(4800),
            coefficients = new Float32Array(4800).fill(NaN);
        for (let i = 0; i < 1600; i++) masks[i * 3] = 2;
        for (const i of record.known) {
            masks[i * 3] = 0;
            derived[i * 3 + 2] = 1;
        }
        for (const i of record.covered) {
            masks[i * 3] = 0;
            derived[i * 3 + 2] = 2;
        }
        out.set(id, { masks, derived, coefficients });
    }
    return out;
}
it("matches Python GNN logits, selected network and coverage union", () => {
    const result = planMesh(
        packet,
        { area: { row0: 0, column0: 0, row1: 40, column1: 40 }, maxNodes: 4 },
        outputs(),
        model,
    );
    expect(result.selected_nodes.map((n) => n.id)).toEqual(
        fixture.expected.selected_ids,
    );
    expect(result.selected_links.map((e) => [e.source, e.target])).toEqual(
        fixture.expected.selected_edges,
    );
    expect(result.area_coverage_ratio).toBeCloseTo(
        fixture.expected.area_ratio,
        12,
    );
    for (const [id, score] of Object.entries(result.candidate_logits))
        expect(
            Math.abs(score - fixture.expected.candidate_logits[id]),
        ).toBeLessThan(0.0002);
    expect(result.structurally_valid).toBe(true);
    expect(result.deployment_ready).toBe(false);
    expect(result.reported_population_coverage_ratio).toBeNull();
});
it("respects input area and refuses missing candidates or incompatible provenance", () => {
    validateMeshPacket(packet);
    validateGnn(model, packet);
    const input = {
        area: { row0: 20, column0: 20, row1: 40, column1: 40 },
        maxNodes: 4,
    };
    const nodes = areaCandidates(packet, input);
    expect(nodes.every((n) => n.x >= 381000 && n.y >= 5819000)).toBe(true);
    expect(() =>
        validateMeshInput({ ...input, area: { ...input.area, row1: 41 } }),
    ).toThrow();
    expect(() =>
        planMesh(
            packet,
            { area: { row0: 0, column0: 0, row1: 1, column1: 1 }, maxNodes: 4 },
            outputs(),
            model,
        ),
    ).toThrow();
    expect(() =>
        validateGnn(
            {
                ...model,
                radio_signatures: [
                    ["analytical_provisional", "old", "profile"],
                ],
            },
            packet,
        ),
    ).toThrow();
    expect(() =>
        validateMeshPacket({ ...packet, coverage_origin: "cnn_roof_links" }),
    ).toThrow();
});
