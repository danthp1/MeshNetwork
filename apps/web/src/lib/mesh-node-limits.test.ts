import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { validateMeshInput } from "./client-mesh-core";
import type { Candidate } from "./client-mesh-core";
import { stepLogits } from "./incremental-mesh-core";
import type { IncrementalModel } from "./incremental-mesh-core";
it("accepts a 128-node budget and rejects values outside the explicit runtime limit", () => {
    const input = {
        area: { row0: 0, column0: 0, row1: 40, column1: 40 },
        maxNodes: 128,
    };
    expect(() => validateMeshInput(input)).not.toThrow();
    expect(() => validateMeshInput({ ...input, maxNodes: 129 })).toThrow();
});
it("the unchanged GraphSAGE weights evaluate a larger graph without a fixed 32-node tensor dimension", () => {
    const model = JSON.parse(
        readFileSync(
            "public/client-mesh/iterative-v1/incremental-gnn.json",
            "utf8",
        ),
    ) as IncrementalModel;
    const nodes = Array.from(
        { length: 128 },
        (_, i) =>
            ({
                id: String(i),
                x: 380050 + (i % 16) * 100,
                y: 5818050 + Math.floor(i / 16) * 100,
                roof_height_m: 15,
                footprint_m2: 100,
            }) as Candidate,
    );
    const adjacency = new Map(
            nodes.map((n, i) => [
                n.id,
                [
                    nodes[(i + 1) % nodes.length].id,
                    nodes[(i + nodes.length - 1) % nodes.length].id,
                ],
            ]),
        ),
        coverage = new Map(nodes.map((n, i) => [n.id, new Set([i])]));
    const start = performance.now(),
        scores = stepLogits(
            nodes,
            adjacency,
            coverage,
            {
                area: { row0: 0, column0: 0, row1: 40, column1: 40 },
                maxNodes: 128,
                selectedIds: [],
            },
            1600,
            model,
        );
    expect(scores).toHaveLength(128);
    expect(scores.every(Number.isFinite)).toBe(true);
    expect(performance.now() - start).toBeLessThan(5000);
});
