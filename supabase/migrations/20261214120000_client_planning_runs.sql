-- Browser-computed model/mesh snapshots are private and explicitly unverified.
-- They never become trusted planning_runs, radio cache entries or measurements.
create table public.client_planning_runs (
    id uuid primary key,
    owner_id uuid not null references auth.users(id) on delete cascade,
    project_id uuid not null references public.projects(id) on delete cascade,
    name text not null check (length(trim(name)) between 1 and 80),
    kind text not null check (kind in ('client_radio','client_mesh')),
    verification_status text not null default 'client_unverified' check (verification_status='client_unverified'),
    input_snapshot jsonb not null check (jsonb_typeof(input_snapshot)='object' and octet_length(input_snapshot::text)<=262144),
    result_snapshot jsonb not null check (jsonb_typeof(result_snapshot)='object' and octet_length(result_snapshot::text)<=262144),
    input_sha256 text not null check (input_sha256 ~ '^[a-f0-9]{64}$'),
    result_sha256 text not null check (result_sha256 ~ '^[a-f0-9]{64}$'),
    created_at timestamptz not null default now()
);
create index client_planning_runs_owner_time on public.client_planning_runs(owner_id,created_at desc);
alter table public.client_planning_runs enable row level security;
revoke all on public.client_planning_runs from public,anon,authenticated;
grant select,delete on public.client_planning_runs to authenticated;
create policy client_run_read on public.client_planning_runs for select to authenticated using (owner_id=auth.uid() and private.owns_project(project_id));
create policy client_run_delete on public.client_planning_runs for delete to authenticated using (owner_id=auth.uid() and private.owns_project(project_id));

create function public.save_client_planning_run(p_id uuid,p_expected_owner uuid,p_project_id uuid,p_name text,p_input jsonb,p_result jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare project uuid=p_project_id; existing public.client_planning_runs; row public.client_planning_runs; kind text;
begin
    if auth.uid() is null or p_expected_owner is distinct from auth.uid() then raise exception 'Not found' using errcode='42501'; end if;
    if p_id is null or p_name is null or length(trim(p_name)) not between 1 and 80 or
       p_input is null or p_result is null or jsonb_typeof(p_input)<>'object' or jsonb_typeof(p_result)<>'object' or
       octet_length(p_input::text)>262144 or octet_length(p_result::text)>262144 then
        raise exception 'Invalid snapshot' using errcode='22023';
    end if;
    kind=p_input->>'kind';
    if kind is null or kind not in ('client_radio','client_mesh') or
       p_input->>'model_sha256' is distinct from '0358ecab9d37ab75fb66acec6efddcf016364950100971483c3a7f7923437189' or
       p_result->>'source' is distinct from 'client_prediction' or
       p_result->'field_validated' is distinct from 'false'::jsonb then
        raise exception 'Invalid model provenance' using errcode='22023';
    end if;
    if jsonb_typeof(p_input->'budget_db') is distinct from 'number' or
       not ((p_input->>'budget_db')::numeric between 100 and 145) then
        raise exception 'Invalid budget' using errcode='22023';
    end if;
    if kind='client_mesh' then
        if p_input->>'link_origin' is distinct from 'analytical_provisional' or
           p_input->>'coverage_origin' is distinct from 'frozen_cnn_outdoor_rx1.5' or
           coalesce(p_input->>'gnn_model_sha256','') !~ '^[a-f0-9]{64}$' or
           jsonb_typeof(p_result->'selected_nodes') is distinct from 'array' or
           jsonb_typeof(p_result->'selected_links') is distinct from 'array' or
           jsonb_array_length(p_result->'selected_nodes') not between 1 and 32 or
           jsonb_array_length(p_result->'selected_links')>496 then
            raise exception 'Invalid mesh snapshot' using errcode='22023';
        end if;
    elsif jsonb_typeof(p_result->'coefficients') is distinct from 'array' or
          jsonb_typeof(p_result->'masks') is distinct from 'array' or
          jsonb_typeof(p_result->'derived') is distinct from 'array' or
          jsonb_array_length(p_result->'coefficients')<>4800 or
          jsonb_array_length(p_result->'masks')<>4800 or
          jsonb_array_length(p_result->'derived')<>4800 then
        raise exception 'Invalid radio snapshot' using errcode='22023';
    end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('client-plan-'||auth.uid()::text,0));
    select * into existing from public.client_planning_runs where id=p_id;
    if existing.id is not null then
        if existing.owner_id<>auth.uid() then raise exception 'Not found' using errcode='42501'; end if;
        if (project is not null and existing.project_id<>project) or
           existing.name<>trim(p_name) or existing.input_snapshot<>p_input or existing.result_snapshot<>p_result then
            raise exception 'Operation conflict' using errcode='23505';
        end if;
        return jsonb_build_object('id',existing.id,'project_id',existing.project_id,'created_at',existing.created_at,'verification_status',existing.verification_status);
    end if;
    if project is null then
        insert into public.projects(owner_id,name,region_code,template_key)
        values(auth.uid(),'Client Mesh-Planung','UNSPECIFIED','client-planning-v1') on conflict(owner_id,template_key) do nothing returning id into project;
        if project is null then select id into project from public.projects where owner_id=auth.uid() and template_key='client-planning-v1'; end if;
    end if;
    if not exists(select 1 from public.projects where id=project and owner_id=auth.uid()) then raise exception 'Not found' using errcode='42501'; end if;
    if (select count(*) from public.client_planning_runs where owner_id=auth.uid())>=20 then raise exception 'Client run limit reached' using errcode='54000'; end if;
    if (select count(*) from public.client_planning_runs where owner_id=auth.uid() and created_at>now()-interval '1 minute')>=10 then raise exception 'Client run rate limit reached' using errcode='54000'; end if;
    insert into public.client_planning_runs(id,owner_id,project_id,name,kind,input_snapshot,result_snapshot,input_sha256,result_sha256)
    values(p_id,auth.uid(),project,trim(p_name),kind,p_input,p_result,
        encode(extensions.digest(convert_to(p_input::text,'UTF8'),'sha256'),'hex'),
        encode(extensions.digest(convert_to(p_result::text,'UTF8'),'sha256'),'hex')) returning * into row;
    return jsonb_build_object('id',row.id,'project_id',row.project_id,'created_at',row.created_at,'verification_status',row.verification_status);
end;
$$;
revoke all on function public.save_client_planning_run(uuid,uuid,uuid,text,jsonb,jsonb) from public,anon;
grant execute on function public.save_client_planning_run(uuid,uuid,uuid,text,jsonb,jsonb) to authenticated;
comment on table public.client_planning_runs is 'Private immutable browser model snapshots. Server hashes prove stored-byte consistency, NOT scientific/model/field verification. Never trusted RF labels.';
