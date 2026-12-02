-- Browser-safe scenario reads and explicitly synthetic, per-user example inputs.
alter table public.projects add column template_key text;
alter table public.projects add constraint projects_owner_template_unique unique(owner_id, template_key);

create function public.create_example_scenarios()
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
    project_uuid uuid;
    radio_uuid uuid;
    scenario_uuid uuid;
    site_uuid uuid;
    scenario_index integer;
    site_index integer;
    names text[] := array['Campus West', 'Quartier am Fluss', 'Industriepark Nord'];
    descriptions text[] := array[
        'Fünf fiktive Dachstandorte für einen kleinen Campus. Ein übersichtlicher Einstieg in die LoRaMesh-Planung.',
        'Ein fiktives Quartier mit zwei Pflichtstandorten und möglichen Relais entlang eines Flusses.',
        'Ein fiktives Gewerbegebiet zum Vergleich von Funkprofil und Hop-Limit.'
    ];
begin
    if auth.uid() is null then
        raise exception 'Authentication required' using errcode = '42501';
    end if;
    insert into public.projects(owner_id, name, description, region_code, template_key)
    values (auth.uid(), 'LoRaMesh · Beispielplanung',
        'Synthetische Beispieldaten. Keine importierten OSM-Gebäude und keine berechneten Funkverbindungen.',
        'UNSPECIFIED', 'frontend-examples-v1')
    on conflict (owner_id, template_key) do nothing returning id into project_uuid;
    if project_uuid is null then
        select id into project_uuid from public.projects
        where owner_id = auth.uid() and template_key = 'frontend-examples-v1';
        return project_uuid;
    end if;

    for scenario_index in 1..3 loop
        insert into public.radio_profiles(project_id, name, protocol_identifier,
            frequency_hz, bandwidth_hz, spreading_factor, coding_rate_denominator,
            tx_power_dbm, receiver_sensitivity_dbm, metadata)
        values (project_uuid, names[scenario_index] || ' · Beispielprofil', 'loramesh-unconfirmed',
            868100000, 125000, 6 + scenario_index, 5, 14, -123,
            '{"example":true,"regulatory_verified":false,"hardware_verified":false}')
        returning id into radio_uuid;
        insert into public.scenarios(project_id, radio_profile_id, name, max_hops, settings)
        values (project_uuid, radio_uuid, names[scenario_index], 2 + scenario_index,
            jsonb_build_object('example', true, 'description', descriptions[scenario_index],
                'area_label', 'Fiktives Untersuchungsgebiet', 'illustration', scenario_index))
        returning id into scenario_uuid;
        for site_index in 1..5 loop
            insert into public.sites(project_id, name, kind, location, mounting_height_m,
                antenna_gain_dbi, notes)
            values (project_uuid,
                (array['Hauptgebäude', 'Werkstatt', 'Bibliothek', 'Technikgebäude', 'Dachstandort Ost'])[site_index],
                case when site_index in (1,5) then 'existing' else 'candidate' end,
                extensions.st_setsrid(extensions.st_makepoint(
                    8.64 + scenario_index * 0.01 + site_index * 0.0008,
                    50.12 + (array[0.0004, 0.0020, 0.0012, 0.0031, 0.0010])[site_index]), 4326),
                10 + site_index * 2, 2,
                'Fiktiver Standort. Geländehöhe und Eignung sind nicht bestätigt.')
            returning id into site_uuid;
            insert into public.scenario_sites(project_id, scenario_id, site_id, is_required)
            values (project_uuid, scenario_uuid, site_uuid, site_index in (1,5));
        end loop;
    end loop;
    return project_uuid;
end;
$$;
revoke all on function public.create_example_scenarios() from public, anon;
grant execute on function public.create_example_scenarios() to authenticated;

create function public.get_scenario_detail(target_scenario_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
    select jsonb_build_object(
        'scenario', to_jsonb(s), 'project', to_jsonb(p), 'radio_profile', to_jsonb(r),
        'sites', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', t.id, 'name', t.name, 'kind', t.kind,
                'location', extensions.st_asgeojson(t.location)::jsonb,
                'mounting_height_m', t.mounting_height_m,
                'ground_elevation_m', t.ground_elevation_m,
                'antenna_gain_dbi', t.antenna_gain_dbi,
                'is_required', ss.is_required, 'notes', t.notes
            ) order by t.name)
            from public.scenario_sites ss join public.sites t
              on t.id = ss.site_id and t.project_id = ss.project_id
            where ss.scenario_id = s.id and ss.project_id = s.project_id
        ), '[]'::jsonb),
        'runs', coalesce((
            select jsonb_agg(to_jsonb(recent)) from (
                select id, status, created_at, algorithm_version, metrics, warnings
                from public.planning_runs where scenario_id = s.id and project_id = s.project_id
                order by created_at desc limit 5
            ) recent
        ), '[]'::jsonb)
    )
    from public.scenarios s
    join public.projects p on p.id = s.project_id
    join public.radio_profiles r on r.id = s.radio_profile_id and r.project_id = s.project_id
    where s.id = target_scenario_id;
$$;
revoke all on function public.get_scenario_detail(uuid) from public, anon;
grant execute on function public.get_scenario_detail(uuid) to authenticated;
