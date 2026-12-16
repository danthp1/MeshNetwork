import { createClient } from "@supabase/supabase-js";
import type { Scenario, ScenarioDetail } from "./types";
import { parsePreferences, type UserPreferences } from "./appearance";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

if (
    key &&
    (!key.startsWith("sb_publishable_") || key.startsWith("sb_secret_"))
) {
    throw new Error(
        "Nur ein Supabase Publishable Key darf im Frontend verwendet werden.",
    );
}

export const supabase =
    url && key
        ? createClient(url, key, {
              auth: {
                  flowType: "pkce",
                  detectSessionInUrl: true,
                  persistSession: true,
                  autoRefreshToken: true,
              },
          })
        : null;

export async function fetchScenarios(): Promise<Scenario[]> {
    if (!supabase)
        throw new Error("Die Supabase-Verbindung ist noch nicht konfiguriert.");
    const { data, error } = await supabase
        .from("scenarios")
        .select(
            "id,project_id,name,objective,max_hops,minimum_link_margin_db,created_at,settings,projects!scenarios_project_id_fkey(name),radio_profiles!scenarios_project_id_radio_profile_id_fkey(spreading_factor,frequency_hz,bandwidth_hz),scenario_sites!scenario_sites_project_id_scenario_id_fkey(is_required)",
        )
        .order("created_at", { ascending: false })
        .limit(100);
    if (error)
        throw new Error(
            "Szenarien konnten nicht geladen werden. Bitte erneut versuchen.",
        );
    return data as unknown as Scenario[];
}

export async function fetchScenarioDetail(id: string): Promise<ScenarioDetail> {
    if (!supabase) throw new Error("Supabase ist nicht konfiguriert.");
    const { data, error } = await supabase.rpc("get_scenario_detail", {
        target_scenario_id: id,
    });
    if (error)
        throw new Error("Die Szenariodetails konnten nicht geladen werden.");
    if (!data)
        throw new Error(
            "Dieses Szenario existiert nicht oder ist nicht für dich freigegeben.",
        );
    return data as unknown as ScenarioDetail;
}

export async function createExamples(): Promise<void> {
    if (!supabase) throw new Error("Supabase ist nicht konfiguriert.");
    const { error } = await supabase.rpc("create_example_scenarios");
    if (error)
        throw new Error(
            "Das Beispielprojekt konnte nicht erstellt werden. Bitte erneut versuchen.",
        );
}

export async function fetchUserPreferences(
    userId: string,
): Promise<UserPreferences> {
    if (!supabase) throw new Error("Supabase ist nicht konfiguriert.");
    const { data, error } = await supabase
        .from("user_preferences")
        .select("theme_mode,accent_color")
        .eq("user_id", userId)
        .maybeSingle();
    if (error) throw new Error("Einstellungen konnten nicht geladen werden.");
    if (!data)
        throw new Error(
            "Deine gespeicherten Einstellungen sind nicht verfügbar.",
        );
    return parsePreferences(data);
}

export async function persistUserPreferences(
    userId: string,
    preferences: UserPreferences,
): Promise<UserPreferences> {
    if (!supabase) throw new Error("Supabase ist nicht konfiguriert.");
    const validated = parsePreferences(preferences);
    const { data, error } = await supabase
        .from("user_preferences")
        .update(validated)
        .eq("user_id", userId)
        .select("theme_mode,accent_color")
        .single();
    if (error)
        throw new Error(
            "Speichern fehlgeschlagen. Deine Änderungen sind noch nicht gespeichert.",
        );
    return parsePreferences(data);
}
