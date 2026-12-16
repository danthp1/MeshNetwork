/**
 * Transmitter types and link settings for node-to-node (roof-to-roof) links.
 * They change the analytic link budget only. Area coverage stays at the CNN's
 * validated operating point, which these settings do not move.
 */
export type RadioPreset = "long" | "medium" | "short";
export const RADIO_PRESETS: Record<
    RadioPreset,
    {
        label: string;
        detail: string;
        spreadingFactor: number;
        bandwidthKHz: number;
        /** Demodulation SNR limit of the spreading factor. */
        snrDb: number;
    }
> = {
    long: {
        label: "Long Range",
        detail: "SF11 · 250 kHz",
        spreadingFactor: 11,
        bandwidthKHz: 250,
        snrDb: -17.5,
    },
    medium: {
        label: "Medium Range",
        detail: "SF9 · 250 kHz",
        spreadingFactor: 9,
        bandwidthKHz: 250,
        snrDb: -12.5,
    },
    short: {
        label: "Short Range",
        detail: "SF7 · 250 kHz",
        spreadingFactor: 7,
        bandwidthKHz: 250,
        snrDb: -7.5,
    },
};
export type RadioSettings = {
    preset: RadioPreset;
    txPowerDbm: number;
    /** Required margin above sensitivity (an extra 10 dB uncertainty is always added). */
    linkMarginDb: number;
    maxLinkKm: number;
};
export const DEFAULT_RADIO: RadioSettings = {
    preset: "medium",
    txPowerDbm: 14,
    linkMarginDb: 10,
    maxLinkKm: 2.5,
};
export const RADIO_LIMITS = {
    txPowerDbm: [0, 30],
    linkMarginDb: [0, 30],
    maxLinkKm: [0.3, 10],
} as const;
const NOISE_FIGURE_DB = 6;
export function sensitivityDbm(preset: RadioPreset) {
    const p = RADIO_PRESETS[preset];
    return (
        -174 +
        10 * Math.log10(p.bandwidthKHz * 1000) +
        NOISE_FIGURE_DB +
        p.snrDb
    );
}
export function validRadio(r: RadioSettings | undefined) {
    if (r === undefined) return true;
    const within = (v: number, [lo, hi]: readonly [number, number]) =>
        Number.isFinite(v) && v >= lo && v <= hi;
    return (
        !!r &&
        r.preset in RADIO_PRESETS &&
        within(r.txPowerDbm, RADIO_LIMITS.txPowerDbm) &&
        within(r.linkMarginDb, RADIO_LIMITS.linkMarginDb) &&
        within(r.maxLinkKm, RADIO_LIMITS.maxLinkKm)
    );
}
export const isDefaultRadio = (r: RadioSettings | undefined) =>
    !r || JSON.stringify(r) === JSON.stringify(DEFAULT_RADIO);
