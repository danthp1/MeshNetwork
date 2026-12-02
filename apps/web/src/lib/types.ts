export type Scenario = {
    id: string;
    project_id: string;
    name: string;
    objective: string;
    max_hops: number;
    minimum_link_margin_db: number;
    created_at: string;
    settings: {
        example?: boolean;
        description?: string;
        area_label?: string;
        illustration?: number;
    };
    projects: { name: string };
    radio_profiles: {
        spreading_factor: number;
        frequency_hz: number;
        bandwidth_hz: number;
    };
    scenario_sites: { is_required: boolean }[];
};

export type Site = {
    id: string;
    name: string;
    kind: string;
    location: { type: "Point"; coordinates: [number, number] };
    mounting_height_m: number | null;
    ground_elevation_m: number | null;
    antenna_gain_dbi: number;
    is_required: boolean;
    notes: string;
};

export type ScenarioDetail = {
    scenario: Scenario & {
        packet_size_bytes: number;
        messages_per_hour: number;
        algorithm_identifier: string;
    };
    project: { name: string; region_code: string; description: string };
    radio_profile: Scenario["radio_profiles"] & {
        name: string;
        protocol_identifier: string;
        protocol_version: string | null;
        coding_rate_denominator: number;
        tx_power_dbm: number;
        receiver_sensitivity_dbm: number;
        max_duty_cycle: number | null;
    };
    sites: Site[];
    runs: {
        id: string;
        status: string;
        created_at: string;
        algorithm_version: string;
    }[];
};
