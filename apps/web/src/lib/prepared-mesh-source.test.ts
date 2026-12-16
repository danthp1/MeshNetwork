import { webcrypto } from "node:crypto";
import { expect, it, vi, afterEach } from "vitest";
import {
    preparedCaseFixture,
    preparedCasePolygon,
} from "../../tests/fixtures/client-mesh/prepared-case";
import {
    parsePreparedMeshSource,
    PreparedSourceResource,
    preparedSourceReason,
} from "./prepared-mesh-source";
import type { PlanningPolygon } from "./planning-area";
afterEach(() => vi.unstubAllGlobals());
it("binds genuine profiles to unchanged model hashes, real WGS84 and the legacy translation-only numerical frame", async () => {
    vi.stubGlobal("crypto", webcrypto);
    const file = preparedCaseFixture(),
        x = file.packet.candidates[0].x,
        y = file.packet.candidates[0].y;
    file.source.origin_m = [1000, 2000];
    file.source.crs = "local-metric-v1";
    file.packet.candidates[0].x += 1000 - 380000;
    file.packet.candidates[0].y += 2000 - 5818000;
    const value = await parsePreparedMeshSource(
        JSON.stringify(file),
        new AbortController().signal,
    );
    expect(value.packet.candidates[0]).toMatchObject({
        x,
        y,
        profile_count: 1,
    });
    expect(value.inputs[value.packet.candidates[0].id].profiles).toHaveLength(
        768,
    );
    expect(
        preparedSourceReason(
            value,
            preparedCasePolygon(file) as PlanningPolygon,
            null,
        ),
    ).toBeNull();
    expect(
        preparedSourceReason(
            value,
            {
                type: "Polygon",
                coordinates: [
                    [
                        [11, 48],
                        [12, 48],
                        [12, 49],
                        [11, 49],
                        [11, 48],
                    ],
                ],
            },
            null,
        ),
    ).toContain("nicht ab");
    expect(
        preparedSourceReason(
            value,
            preparedCasePolygon(file) as PlanningPolygon,
            0.8,
        ),
    ).toContain("Gebäude-Proxy");
});
it("rejects wrong model hashes, altered binary data, forged field qualification and inconsistent geographic positions", async () => {
    vi.stubGlobal("crypto", webcrypto);
    for (const mutate of [
        (file: ReturnType<typeof preparedCaseFixture>) => {
            file.packet.model_sha256 = "0".repeat(64);
        },
        (file: ReturnType<typeof preparedCaseFixture>) => {
            file.inputs[file.packet.candidates[0].id].profiles = "A".repeat(
                4096,
            );
        },
        (file: ReturnType<typeof preparedCaseFixture>) => {
            file.packet.field_validated = true;
        },
        (file: ReturnType<typeof preparedCaseFixture>) => {
            file.packet.candidates[0].wgs84 = [11.57, 48.13];
        },
    ]) {
        const file = preparedCaseFixture();
        mutate(file);
        await expect(
            parsePreparedMeshSource(
                JSON.stringify(file),
                new AbortController().signal,
            ),
        ).rejects.toThrow();
    }
});
it("never returns another owner's or area's prepared resource, and cancellation rejects parsing", async () => {
    vi.stubGlobal("crypto", webcrypto);
    const file = preparedCaseFixture(),
        polygon = preparedCasePolygon(file) as PlanningPolygon;
    const value = await parsePreparedMeshSource(
            JSON.stringify(file),
            new AbortController().signal,
        ),
        resource = new PreparedSourceResource();
    resource.set(value, "owner-a", polygon);
    expect(resource.get("owner-a", polygon)).toBe(value);
    expect(resource.get("owner-b", polygon)).toBeUndefined();
    expect(resource.get("owner-a", undefined)).toBeUndefined();
    resource.clear();
    expect(resource.get("owner-a", polygon)).toBeUndefined();
    const controller = new AbortController();
    controller.abort();
    await expect(
        parsePreparedMeshSource(JSON.stringify(file), controller.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
});
