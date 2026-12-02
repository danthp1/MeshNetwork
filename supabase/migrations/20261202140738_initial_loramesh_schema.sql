-- LoRaMesh planning: owner-isolated projects, spatial inputs, reproducible runs.
create schema if not exists extensions;
create extension if not exists postgis with schema extensions;
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

create table public.profiles (
    id uuid primary key references auth.users(id) on delete cascade,
    display_name text not null default '' check (length(display_name) <= 120),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create table public.projects (
    id uuid primary key default gen_random_uuid(),
    owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
    name text not null check (length(trim(name)) between 1 and 160),
    description text not null default '',
    region_code text not null default 'UNSPECIFIED' check (length(region_code) <= 32),
    area_of_interest extensions.geometry(MultiPolygon, 4326),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check (area_of_interest is null or (
        extensions.st_isvalid(area_of_interest) and not extensions.st_isempty(area_of_interest)
    ))
);
create index projects_owner_idx on public.projects(owner_id);
create index projects_area_idx on public.projects using gist(area_of_interest);

create table public.datasets (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects(id) on delete cascade,
    name text not null,
    source_type text not null check (source_type in ('osm', 'cityjson', 'citygml', 'dem', 'manual', 'other')),
    source_url text,
    license text not null,
    attribution text not null,
    fetched_at timestamptz not null default now(),
    content_sha256 text check (content_sha256 ~ '^[a-f0-9]{64}$'),
    metadata jsonb not null default '{}' check (jsonb_typeof(metadata) = 'object'),
    created_at timestamptz not null default now(),
    unique (project_id, id)
);

create table public.buildings (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects(id) on delete cascade,
    dataset_id uuid not null,
    osm_type text check (osm_type in ('way', 'relation')),
    osm_id bigint check (osm_id > 0),
    osm_version integer check (osm_version > 0),
    external_id text,
    feature_kind text not null default 'building' check (feature_kind in ('building', 'building_part')),
    footprint extensions.geometry(MultiPolygon, 4326) not null,
    height_m double precision check (height_m between 0 and 1500),
    min_height_m double precision check (min_height_m between 0 and 1500),
    ground_elevation_m double precision check (ground_elevation_m between -500 and 9000),
    height_source text not null default 'unknown' check (height_source in ('osm_height', 'osm_levels', 'inferred', 'official_3d', 'manual', 'unknown')),
    tags jsonb not null default '{}' check (jsonb_typeof(tags) = 'object'),
    created_at timestamptz not null default now(),
    unique (project_id, id),
    unique (dataset_id, osm_type, osm_id),
    foreign key (project_id, dataset_id) references public.datasets(project_id, id) on delete cascade,
    check ((osm_type is null) = (osm_id is null)),
    check (min_height_m is null or height_m is null or min_height_m <= height_m),
    check (extensions.st_isvalid(footprint) and not extensions.st_isempty(footprint))
);
create index buildings_dataset_idx on public.buildings(project_id, dataset_id);
create index buildings_footprint_idx on public.buildings using gist(footprint);

create table public.model_assets (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects(id) on delete cascade,
    dataset_id uuid,
    building_id uuid,
    kind text not null check (kind in ('cityjson', 'citygml', 'gltf', 'glb', 'dem', 'geojson', 'other')),
    bucket_id text not null default 'project-assets' check (bucket_id = 'project-assets'),
    object_path text not null,
    content_sha256 text not null check (content_sha256 ~ '^[a-f0-9]{64}$'),
    size_bytes bigint not null check (size_bytes > 0),
    metadata jsonb not null default '{}' check (jsonb_typeof(metadata) = 'object'),
    created_at timestamptz not null default now(),
    unique (project_id, id),
    unique (bucket_id, object_path),
    foreign key (project_id, dataset_id) references public.datasets(project_id, id),
    foreign key (project_id, building_id) references public.buildings(project_id, id),
    check (split_part(object_path, '/', 1) = project_id::text and position('/' in object_path) > 0)
);
create index model_assets_dataset_idx on public.model_assets(project_id, dataset_id);
create index model_assets_building_idx on public.model_assets(project_id, building_id);

create table public.radio_profiles (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects(id) on delete cascade,
    name text not null,
    protocol_identifier text not null default 'loramesh',
    protocol_version text,
    protocol_reference_url text,
    frequency_hz bigint not null check (frequency_hz between 100000000 and 3000000000),
    bandwidth_hz integer not null check (bandwidth_hz between 7800 and 1600000),
    spreading_factor smallint not null check (spreading_factor between 5 and 12),
    coding_rate_denominator smallint not null check (coding_rate_denominator between 5 and 8),
    tx_power_dbm double precision not null check (tx_power_dbm between -20 and 30),
    receiver_sensitivity_dbm double precision not null check (receiver_sensitivity_dbm between -160 and -50),
    preamble_symbols smallint not null default 8 check (preamble_symbols between 6 and 6553),
    explicit_header boolean not null default true,
    crc_enabled boolean not null default true,
    low_data_rate_optimize boolean,
    max_duty_cycle double precision check (max_duty_cycle > 0 and max_duty_cycle <= 1),
    regulatory_reference_url text,
    metadata jsonb not null default '{}' check (jsonb_typeof(metadata) = 'object'),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (project_id, id)
);

create table public.sites (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects(id) on delete cascade,
    building_id uuid,
    name text not null,
    kind text not null default 'candidate' check (kind in ('candidate', 'existing')),
    location extensions.geometry(Point, 4326) not null,
    mounting_height_m double precision check (mounting_height_m between 0 and 1500),
    ground_elevation_m double precision check (ground_elevation_m between -500 and 9000),
    antenna_gain_dbi double precision not null default 0 check (antenna_gain_dbi between -20 and 40),
    cable_loss_db double precision not null default 0 check (cable_loss_db between 0 and 50),
    installation_cost numeric(12, 2) not null default 0 check (installation_cost >= 0),
    is_enabled boolean not null default true,
    notes text not null default '',
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (project_id, id),
    foreign key (project_id, building_id) references public.buildings(project_id, id) on delete set null (building_id),
    check (not extensions.st_isempty(location)),
    check (extensions.st_x(location) between -180 and 180 and extensions.st_y(location) between -90 and 90)
);
create index sites_building_idx on public.sites(project_id, building_id);
create index sites_location_idx on public.sites using gist(location);

create table public.scenarios (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects(id) on delete cascade,
    radio_profile_id uuid not null,
    name text not null,
    algorithm_identifier text not null default 'lora_graph_v1',
    objective text not null default 'connect_required' check (objective in ('connect_required', 'minimize_relays', 'redundant_mesh')),
    max_hops smallint not null default 3 check (max_hops between 1 and 32),
    minimum_link_margin_db double precision not null default 10 check (minimum_link_margin_db between 0 and 60),
    required_redundancy smallint not null default 1 check (required_redundancy between 1 and 3),
    packet_size_bytes smallint not null default 32 check (packet_size_bytes between 1 and 255),
    messages_per_hour double precision not null default 12 check (messages_per_hour between 0 and 100000),
    settings jsonb not null default '{}' check (jsonb_typeof(settings) = 'object'),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (project_id, id),
    foreign key (project_id, radio_profile_id) references public.radio_profiles(project_id, id)
);
create index scenarios_radio_profile_idx on public.scenarios(project_id, radio_profile_id);

create table public.scenario_sites (
    project_id uuid not null references public.projects(id) on delete cascade,
    scenario_id uuid not null,
    site_id uuid not null,
    is_required boolean not null default false,
    primary key (scenario_id, site_id),
    foreign key (project_id, scenario_id) references public.scenarios(project_id, id) on delete cascade,
    foreign key (project_id, site_id) references public.sites(project_id, id) on delete cascade
);
create index scenario_sites_site_idx on public.scenario_sites(project_id, site_id);
create index scenario_sites_scenario_idx on public.scenario_sites(project_id, scenario_id);

create table public.planning_runs (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects(id) on delete cascade,
    scenario_id uuid,
    requested_by uuid references auth.users(id) on delete set null,
    status text not null default 'queued' check (status in ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
    algorithm_identifier text not null,
    algorithm_version text not null,
    input_snapshot jsonb not null check (jsonb_typeof(input_snapshot) = 'object'),
    input_sha256 text not null check (input_sha256 ~ '^[a-f0-9]{64}$'),
    metrics jsonb not null default '{}' check (jsonb_typeof(metrics) = 'object'),
    warnings jsonb not null default '[]' check (jsonb_typeof(warnings) = 'array'),
    error_message text,
    created_at timestamptz not null default now(),
    started_at timestamptz,
    finished_at timestamptz,
    unique (project_id, id),
    foreign key (project_id, scenario_id) references public.scenarios(project_id, id) on delete set null (scenario_id),
    check (status <> 'running' or started_at is not null),
    check (status not in ('succeeded', 'failed', 'cancelled') or finished_at is not null),
    check (finished_at is null or started_at is null or finished_at >= started_at)
);
create index planning_runs_project_time_idx on public.planning_runs(project_id, created_at desc);
create index planning_runs_scenario_idx on public.planning_runs(project_id, scenario_id);
create index planning_runs_requested_by_idx on public.planning_runs(requested_by);

-- Historical result nodes retain the originating site UUID without a live FK.
-- Deleting/editing a site must not rewrite a completed planning result.
create table public.run_nodes (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects(id) on delete cascade,
    run_id uuid not null,
    source_site_id uuid not null,
    name text not null,
    location extensions.geometry(Point, 4326) not null,
    antenna_elevation_m double precision check (antenna_elevation_m between -500 and 10500),
    is_selected boolean not null default false,
    is_required boolean not null default false,
    metadata jsonb not null default '{}' check (jsonb_typeof(metadata) = 'object'),
    unique (project_id, run_id, id),
    unique (run_id, source_site_id),
    foreign key (project_id, run_id) references public.planning_runs(project_id, id) on delete cascade
);

create table public.run_links (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects(id) on delete cascade,
    run_id uuid not null,
    source_node_id uuid not null,
    target_node_id uuid not null,
    path extensions.geometry(LineString, 4326) not null,
    distance_m double precision not null check (distance_m > 0 and distance_m < 50000000),
    path_loss_db double precision check (path_loss_db between 0 and 500),
    predicted_rssi_dbm double precision check (predicted_rssi_dbm between -250 and 100),
    link_margin_db double precision check (link_margin_db between -250 and 250),
    fresnel_clearance_ratio double precision check (fresnel_clearance_ratio between 0 and 1),
    los_state text not null default 'unknown' check (los_state in ('clear', 'blocked', 'unknown')),
    assessment text not null check (assessment in ('feasible', 'infeasible', 'uncertain')),
    is_selected boolean not null default false,
    metrics jsonb not null default '{}' check (jsonb_typeof(metrics) = 'object'),
    unique (run_id, source_node_id, target_node_id),
    foreign key (project_id, run_id) references public.planning_runs(project_id, id) on delete cascade,
    foreign key (project_id, run_id, source_node_id) references public.run_nodes(project_id, run_id, id),
    foreign key (project_id, run_id, target_node_id) references public.run_nodes(project_id, run_id, id),
    check (source_node_id <> target_node_id),
    check (not is_selected or assessment = 'feasible')
);
create index run_links_source_idx on public.run_links(project_id, run_id, source_node_id);
create index run_links_target_idx on public.run_links(project_id, run_id, target_node_id);

create table public.link_measurements (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects(id) on delete cascade,
    source_site_id uuid not null,
    target_site_id uuid not null,
    measured_at timestamptz not null default now(),
    frequency_hz bigint not null check (frequency_hz between 100000000 and 3000000000),
    rssi_dbm double precision check (rssi_dbm between -250 and 100),
    snr_db double precision check (snr_db between -100 and 100),
    packet_delivery_ratio double precision check (packet_delivery_ratio between 0 and 1),
    sample_count integer not null default 1 check (sample_count > 0),
    metadata jsonb not null default '{}' check (jsonb_typeof(metadata) = 'object'),
    foreign key (project_id, source_site_id) references public.sites(project_id, id) on delete cascade,
    foreign key (project_id, target_site_id) references public.sites(project_id, id) on delete cascade,
    check (source_site_id <> target_site_id),
    check (rssi_dbm is not null or snr_db is not null or packet_delivery_ratio is not null)
);
create index link_measurements_source_idx on public.link_measurements(project_id, source_site_id);
create index link_measurements_target_idx on public.link_measurements(project_id, target_site_id);

create function private.owns_project(target_project_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
    select exists (
        select 1 from public.projects
        where id = target_project_id and owner_id = (select auth.uid())
    );
$$;
revoke all on function private.owns_project(uuid) from public, anon;
grant execute on function private.owns_project(uuid) to authenticated, service_role;

create function private.owns_storage_path(object_name text)
returns boolean language sql stable security definer set search_path = '' as $$
    select exists (
        select 1 from public.projects
        where id::text = split_part(object_name, '/', 1) and owner_id = (select auth.uid())
    );
$$;
revoke all on function private.owns_storage_path(text) from public, anon;
grant execute on function private.owns_storage_path(text) to authenticated, service_role;

create function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
    insert into public.profiles(id, display_name)
    values (new.id, left(coalesce(new.raw_user_meta_data ->> 'display_name', ''), 120));
    return new;
end;
$$;
revoke all on function private.handle_new_user() from public, anon, authenticated;
create trigger meshnetwork_auth_user_created after insert on auth.users
for each row execute function private.handle_new_user();

create function private.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
    new.updated_at := now();
    return new;
end;
$$;
revoke all on function private.set_updated_at() from public, anon, authenticated;

alter table public.profiles enable row level security;
alter table public.projects enable row level security;
revoke all on public.profiles, public.projects from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;
grant select, insert on public.projects to authenticated;
grant update (name, description, region_code, area_of_interest) on public.projects to authenticated;
grant all on public.profiles, public.projects to service_role;
create policy profile_select on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy profile_update on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy project_select on public.projects for select to authenticated using (owner_id = (select auth.uid()));
create policy project_insert on public.projects for insert to authenticated with check (owner_id = (select auth.uid()));
create policy project_update on public.projects for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
-- Project deletion is backend-only so Storage assets can be cleaned up first.

-- Inputs editable by their owner. Imported data and computed results are
-- readable by the owner, but writable only by a trusted backend/worker.
do $$
declare
    table_name text;
begin
    foreach table_name in array array[
        'datasets', 'buildings', 'model_assets', 'radio_profiles', 'sites',
        'scenarios', 'scenario_sites', 'planning_runs', 'run_nodes', 'run_links', 'link_measurements'
    ] loop
        execute format('alter table public.%I enable row level security', table_name);
        execute format('revoke all on public.%I from anon, authenticated', table_name);
        execute format('grant select on public.%I to authenticated', table_name);
        execute format('grant all on public.%I to service_role', table_name);
        execute format('create policy owner_select on public.%I for select to authenticated using (private.owns_project(project_id))', table_name);
    end loop;
    foreach table_name in array array['radio_profiles', 'sites', 'scenarios', 'scenario_sites', 'link_measurements'] loop
        execute format('grant insert, update, delete on public.%I to authenticated', table_name);
        execute format('create policy owner_insert on public.%I for insert to authenticated with check (private.owns_project(project_id))', table_name);
        execute format('create policy owner_update on public.%I for update to authenticated using (private.owns_project(project_id)) with check (private.owns_project(project_id))', table_name);
        execute format('create policy owner_delete on public.%I for delete to authenticated using (private.owns_project(project_id))', table_name);
    end loop;
    foreach table_name in array array['profiles', 'projects', 'radio_profiles', 'sites', 'scenarios'] loop
        execute format('create trigger set_updated_at before update on public.%I for each row execute function private.set_updated_at()', table_name);
    end loop;
end;
$$;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('project-assets', 'project-assets', false, 20971520, array[
    'application/json', 'application/geo+json', 'model/gltf+json',
    'model/gltf-binary', 'application/octet-stream', 'application/xml', 'text/xml', 'image/tiff'
]);
create policy project_asset_read on storage.objects for select to authenticated
using (bucket_id = 'project-assets' and private.owns_storage_path(name));
-- No browser upload/update/delete policy: the backend owns asset lifecycle.
