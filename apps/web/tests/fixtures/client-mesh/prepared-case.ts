import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { PreparedSourceFile } from "../../../src/lib/prepared-mesh-source";

/** One genuine original profile, with all other cells explicitly unknown. No altered model/geometry. */
export function preparedCaseFixture(): PreparedSourceFile {
    const root = "public/client-mesh/iterative-v1/";
    const packet = JSON.parse(readFileSync(root + "manifest.json", "utf8"));
    const node = packet.candidates[0];
    const profiles = readFileSync(root + node.id + "/profiles.f32").subarray(
        0,
        768 * 4,
    );
    const features = readFileSync(root + node.id + "/features.f32").subarray(
        0,
        16 * 4,
    );
    const indices = readFileSync(root + node.id + "/indices.i32").subarray(
        0,
        4,
    );
    const masks = Buffer.alloc(4800);
    for (let i = 0; i < 1600; i++) masks[i * 3] = 2;
    masks[indices.readInt32LE(0) * 3] = 0;
    const values = { profiles, features, indices, masks };
    const files = Object.fromEntries(
        Object.entries(values).map(([key, data]) => [
            (
                {
                    profiles: "profiles.f32",
                    features: "features.f32",
                    indices: "indices.i32",
                    masks: "masks.u8",
                } as const
            )[key as keyof typeof values],
            {
                bytes: data.byteLength,
                sha256: createHash("sha256").update(data).digest("hex"),
            },
        ]),
    );
    packet.candidates = [{ ...node, profile_count: 1, files }];
    packet.links = [];
    const raw = readFileSync(root + "vertices.f64");
    return {
        schema: "meshnetwork-prepared-mesh-case-v1",
        source: {
            label: "Echtes vorbereitetes Einzelprofil · Testfixture",
            crs: "EPSG:25833",
            origin_m: [380000, 5818000],
        },
        packet,
        vertices: Array.from(
            new Float64Array(
                raw.buffer.slice(
                    raw.byteOffset,
                    raw.byteOffset + raw.byteLength,
                ),
            ),
        ),
        inputs: {
            [node.id]: Object.fromEntries(
                Object.entries(values).map(([key, data]) => [
                    key,
                    data.toString("base64"),
                ]),
            ) as PreparedSourceFile["inputs"][string],
        },
    };
}
export function preparedCasePolygon(value = preparedCaseFixture()) {
    const point = (r: number, c: number) =>
        value.vertices.slice((r * 41 + c) * 2, (r * 41 + c) * 2 + 2);
    return {
        type: "Polygon",
        coordinates: [
            [
                // 1.7 km: stays a single plan (larger areas are split into sections).
                point(3, 3),
                point(3, 37),
                point(37, 37),
                point(37, 3),
                point(3, 3),
            ],
        ],
    };
}
