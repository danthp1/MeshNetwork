import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
    deriveClient,
    eligible,
    setBaseBatch,
    validateInputs,
    validatePilot,
} from "./client-radio-core";
import { EVALUATION_BUDGET_DB, FEATURE_BOUNDS } from "./radio-contract";

const data = () =>
    JSON.parse(readFileSync("public/client-radio/v1/manifest.json", "utf8"));
it("accepts only the frozen fixed-transmitter pilot contract", () => {
    expect(validatePilot(data()).profile_count).toBe(93);
    for (const change of [
        { field_validated: true },
        { frequency_hz: 868100000 },
        { model_sha256: "0".repeat(64) },
        { profile_count: 1601 },
    ]) {
        expect(() => validatePilot({ ...data(), ...change })).toThrow();
    }
});
it("aligns the actual public profile pack with geometry masks", () => {
    const m = validatePilot(data());
    const read = (name: string) =>
        new Uint8Array(readFileSync(`public/client-radio/v1/${name}`)).buffer;
    const inputs = {
        profiles: new Float32Array(read("profiles.f32")),
        features: new Float32Array(read("features.f32")),
        indices: new Int32Array(read("indices.i32")),
        masks: new Uint8Array(read("masks.u8")),
    };
    expect(() => validateInputs(m, inputs)).not.toThrow();
    inputs.indices[0] = 1599;
    expect(() => validateInputs(m, inputs)).toThrow();
});
it("preserves unknown, OOD and unresolved cells instead of inventing coverage", () => {
    const coefficients = new Float32Array(4800).fill(NaN),
        masks = new Uint8Array(4800);
    for (let i = 0; i < 1600; i++) masks[i * 3] = 1;
    for (let i = 0; i < 4; i++) {
        coefficients.set([80, 0.9, 4], i * 3);
        masks[i * 3] = 0;
    }
    masks[4] = 1;
    masks[8] = 2;
    masks[11] = 3;
    const derived = deriveClient(coefficients, masks, EVALUATION_BUDGET_DB);
    expect(derived[2]).toBe(2);
    expect(derived[5]).toBe(1);
    expect(derived[8]).toBe(1);
    expect(derived[11]).toBe(1);
    expect(Number.isNaN(derived[12])).toBe(true);
    expect(derived[14]).toBe(0);
    expect(eligible(masks, 1)).toBe(false);
    expect(deriveClient(coefficients, masks, 140)[2]).toBe(3);
});
it("computes stable float32 base coefficients and retains domain masks", () => {
    const features = new Float32Array(
        Object.values(FEATURE_BOUNDS).map(([a, b]) => (a + b) / 2),
    );
    const inputs = {
        profiles: new Float32Array(768),
        features,
        indices: new Int32Array([0]),
        masks: new Uint8Array(4800),
    };
    const base = new Float32Array(4800).fill(NaN);
    setBaseBatch(
        base,
        inputs,
        0,
        new Float32Array([90]),
        new Float32Array([0]),
        new Float32Array([4]),
    );
    expect(Array.from(base.slice(0, 3))).toEqual([90, 0.5, 4]);
    features[0] = 10;
    setBaseBatch(
        base,
        inputs,
        0,
        new Float32Array([90]),
        new Float32Array([-1000]),
        new Float32Array([4]),
    );
    expect(inputs.masks[1]).toBe(1);
    expect(() =>
        setBaseBatch(
            base,
            inputs,
            0,
            new Float32Array([90]),
            new Float32Array([0]),
            new Float32Array([0]),
        ),
    ).toThrow();
    expect(() => deriveClient(base, inputs.masks, 99)).toThrow();
});
