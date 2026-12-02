import type { Scenario, ScenarioDetail } from "./types";

const names = ["Campus West", "Quartier am Fluss", "Industriepark Nord"];
const descriptions = [
    "Ein kleiner Campus. Fünf Dachstandorte, zwei Pflichtknoten und Raum für eine durchdachte Verbindung.",
    "Ein Quartier entlang eines Flusses. Vergleiche mögliche Relais und die Reichweite deines Funkprofils.",
    "Ein Gewerbegebiet mit verteilten Standorten. Untersuche, wie das Hop-Limit die Planung verändert.",
];

export const demoScenarios: Scenario[] = names.map((name, index) => ({
    id: `demo-${index + 1}`,
    project_id: "demo-project",
    name,
    objective: "connect_required",
    max_hops: index + 3,
    minimum_link_margin_db: 10,
    created_at: "2026-12-02T12:00:00Z",
    settings: {
        example: true,
        description: descriptions[index],
        area_label: "Fiktives Untersuchungsgebiet",
        illustration: index + 1,
    },
    projects: { name: "LoRaMesh · Beispielplanung" },
    radio_profiles: {
        spreading_factor: index + 7,
        frequency_hz: 868100000,
        bandwidth_hz: 125000,
    },
    scenario_sites: [true, false, false, false, true].map((is_required) => ({
        is_required,
    })),
}));

export function demoDetail(id: string): ScenarioDetail {
    const scenario = demoScenarios.find((item) => item.id === id);
    if (!scenario) throw new Error("Dieses Szenario wurde nicht gefunden.");
    return {
        scenario: {
            ...scenario,
            packet_size_bytes: 32,
            messages_per_hour: 12,
            algorithm_identifier: "lora_graph_v1",
        },
        project: {
            name: scenario.projects.name,
            region_code: "UNSPECIFIED",
            description:
                "Synthetische Beispieldaten. Keine OSM-Gebäude oder berechneten Funkverbindungen.",
        },
        radio_profile: {
            ...scenario.radio_profiles,
            name: "Illustratives LoRa-Profil",
            protocol_identifier: "loramesh-unconfirmed",
            protocol_version: null,
            coding_rate_denominator: 5,
            tx_power_dbm: 14,
            receiver_sensitivity_dbm: -123,
            max_duty_cycle: null,
        },
        sites: [
            "Hauptgebäude",
            "Werkstatt",
            "Bibliothek",
            "Technikgebäude",
            "Dachstandort Ost",
        ].map((name, i) => ({
            id: `${id}-site-${i}`,
            name,
            kind: i === 0 || i === 4 ? "existing" : "candidate",
            location: {
                type: "Point",
                coordinates: [
                    8.65 + i * 0.0008,
                    50.12 + [0.0004, 0.002, 0.0012, 0.0031, 0.001][i],
                ],
            },
            mounting_height_m: 12 + i * 2,
            ground_elevation_m: null,
            antenna_gain_dbi: 2,
            is_required: i === 0 || i === 4,
            notes: "Fiktiver Standort. Gelände und Funkeignung sind nicht bestätigt.",
        })),
        runs: [],
    };
}
