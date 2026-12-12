-- Two-account field-test lobby, assigned roles and durable independent controls.
-- Legacy recordings stay compatible; simulated observations have a separate kind.
alter table public.field_test_sessions add column workflow_version smallint not null default 1 check (workflow_version in (1,2));
alter table public.field_test_sessions alter column sender_node_id drop not null;
alter table public.field_test_sessions alter column latitude drop not null;
alter table public.field_test_sessions alter column longitude drop not null;
alter table public.field_test_sessions drop constraint field_test_sessions_status_check;
alter table public.field_test_sessions add constraint field_test_sessions_status_check check (status in ('draft','running','completed'));
alter table public.field_test_sessions drop constraint field_test_sessions_recording_kind_check;
alter table public.field_test_sessions add constraint field_test_sessions_recording_kind_check check (recording_kind in ('live','import','simulation'));
alter table public.field_test_sessions add constraint field_test_configuration_check check (
    (latitude is null)=(longitude is null) and
    (status in ('draft','completed') or (latitude is not null and longitude is not null and sender_node_id is not null))
);
alter table public.field_test_samples drop constraint field_test_samples_source_check;
alter table public.field_test_samples add constraint field_test_samples_source_check check (source in ('ble','csv','demo'));

create table public.field_test_participants (
    session_id uuid not null references public.field_test_sessions(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    role text not null check (role in ('tester','walker')),
    node_id bigint check (node_id between 1 and 4294967295),
    state text not null default 'paused' check (state in ('paused','recording')),
    revision bigint not null default 0,
    updated_at timestamptz not null default now(),
    primary key(session_id,user_id), unique(session_id,role), unique(session_id,node_id)
);
create table public.field_test_actions (
    id uuid primary key,
    session_id uuid not null,
    user_id uuid not null,
    actor_id uuid not null references auth.users(id) on delete cascade,
    state text not null check (state in ('paused','recording')),
    node_id bigint,
    revision bigint not null,
    requested_at timestamptz not null,
    created_at timestamptz not null default now(),
    reason text not null default 'user_request' check (reason in ('user_request','completed')),
    foreign key(session_id,user_id) references public.field_test_participants(session_id,user_id) on delete cascade
);
create index field_test_actions_session on public.field_test_actions(session_id,created_at desc,id);
alter table public.field_test_participants enable row level security;
alter table public.field_test_actions enable row level security;
revoke all on public.field_test_participants,public.field_test_actions from public,anon,authenticated;
grant select on public.field_test_participants,public.field_test_actions to authenticated;
create policy field_participant_read on public.field_test_participants for select to authenticated using (private.can_read_field_test(session_id));
create policy field_action_read on public.field_test_actions for select to authenticated using (private.can_read_field_test(session_id));

insert into public.field_test_participants(session_id,user_id,role)
select id,owner_id,'tester' from public.field_test_sessions;
insert into public.field_test_participants(session_id,user_id,role)
select session_id,user_id,'walker' from public.field_test_members;
create function private.seed_field_test_participant() returns trigger
language plpgsql security definer set search_path='' as $$
begin
    if tg_table_name='field_test_sessions' then
        insert into public.field_test_participants(session_id,user_id,role) values(new.id,new.owner_id,'tester');
    else
        insert into public.field_test_participants(session_id,user_id,role) values(new.session_id,new.user_id,'walker') on conflict do nothing;
    end if;
    return new;
end;
$$;
create trigger field_test_owner_participant after insert on public.field_test_sessions for each row execute function private.seed_field_test_participant();
create trigger field_test_walker_participant after insert on public.field_test_members for each row execute function private.seed_field_test_participant();
revoke all on function private.seed_field_test_participant() from public,anon,authenticated;

create or replace function public.create_field_test_share_code(p_session_id uuid) returns text
language plpgsql security definer set search_path='' as $$
declare code text=''; alphabet text='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; random bytea;
begin
    if auth.uid() is null or not exists(select 1 from public.field_test_sessions where id=p_session_id and owner_id=auth.uid() and status in ('draft','running')) then
        raise exception 'Not found' using errcode='42501';
    end if;
    random=extensions.gen_random_bytes(8);
    for i in 0..7 loop code=code||substr(alphabet,(get_byte(random,i)&31)+1,1); end loop;
    insert into private.field_test_share_codes(session_id,token_hash,expires_at)
    values(p_session_id,extensions.digest(code,'sha256'),now()+interval '1 hour')
    on conflict(session_id) do update set token_hash=excluded.token_hash,expires_at=excluded.expires_at;
    delete from private.field_test_invites where session_id=p_session_id;
    return substr(code,1,4)||'-'||substr(code,5,4);
end;
$$;
create function public.create_field_test_draft(p_project_id uuid,p_name text,p_recording_kind text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare project uuid=p_project_id; s public.field_test_sessions; code text;
begin
    if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
    if p_recording_kind is null or p_recording_kind not in ('live','simulation') or p_name is null or length(trim(p_name)) not between 1 and 80 then
        raise exception 'Invalid test' using errcode='22023';
    end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(auth.uid()::text,0));
    if (select count(*) from public.field_test_sessions where owner_id=auth.uid())>=100 then raise exception 'Field test limit reached' using errcode='54000'; end if;
    if project is null then
        insert into public.projects(owner_id,name,region_code,template_key)
        values(auth.uid(),'Feldtests','UNSPECIFIED','native-field-tests-v1') on conflict(owner_id,template_key) do nothing returning id into project;
        if project is null then select id into project from public.projects where owner_id=auth.uid() and template_key='native-field-tests-v1'; end if;
    end if;
    if not exists(select 1 from public.projects where id=project and owner_id=auth.uid()) then raise exception 'Not found' using errcode='42501'; end if;
    insert into public.field_test_sessions(project_id,owner_id,name,status,recording_kind,workflow_version)
    values(project,auth.uid(),trim(p_name),'draft',p_recording_kind,2) returning * into s;
    code=public.create_field_test_share_code(s.id);
    return jsonb_build_object('session',to_jsonb(s),'code',code);
end;
$$;
create or replace function public.join_field_test_by_code(p_code text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare normalized text; total integer; s public.field_test_sessions;
begin
    if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('field-join-'||auth.uid()::text,0));
    insert into private.field_test_join_limits(user_id,window_start,attempts) values(auth.uid(),now(),1)
    on conflict(user_id) do update set
        attempts=case when private.field_test_join_limits.window_start<now()-interval '5 minutes' then 1 else private.field_test_join_limits.attempts+1 end,
        window_start=case when private.field_test_join_limits.window_start<now()-interval '5 minutes' then now() else private.field_test_join_limits.window_start end
    returning attempts into total;
    if total>20 then return jsonb_build_object('error','rate_limited'); end if;
    normalized=upper(regexp_replace(coalesce(p_code,''),'[-[:space:]]','','g'));
    if normalized !~ '^[A-HJ-NP-Z2-9]{8}$' then return jsonb_build_object('error','invalid_code'); end if;
    select sessions.* into s from private.field_test_share_codes c join public.field_test_sessions sessions on sessions.id=c.session_id
    where c.token_hash=extensions.digest(normalized,'sha256') and c.expires_at>now() and sessions.status in ('draft','running') for update of sessions;
    if s.id is null then return jsonb_build_object('error','invalid_code'); end if;
    if s.owner_id<>auth.uid() then
        if exists(select 1 from public.field_test_members where session_id=s.id and user_id<>auth.uid()) then return jsonb_build_object('error','walker_assigned'); end if;
        insert into public.field_test_members(session_id,user_id,role) values(s.id,auth.uid(),'walker') on conflict do nothing;
    end if;
    return jsonb_build_object('session',to_jsonb(s));
end;
$$;
create function public.configure_field_test_sender(p_session_id uuid,p_node_id bigint,p_latitude double precision,p_longitude double precision) returns jsonb
language plpgsql security definer set search_path='' as $$
declare s public.field_test_sessions;
begin
    select * into s from public.field_test_sessions where id=p_session_id and owner_id=auth.uid() and workflow_version=2 for update;
    if s.id is null or s.status='completed' then raise exception 'Not found' using errcode='42501'; end if;
    if p_latitude is null or p_longitude is null or not (p_latitude between -85 and 85) or not (p_longitude between -180 and 180) then raise exception 'Invalid location' using errcode='22023'; end if;
    if s.recording_kind='live' and (p_node_id is null or p_node_id not between 1 and 4294967295) then raise exception 'Invalid node' using errcode='22023'; end if;
    if s.recording_kind='simulation' and p_node_id is not null then raise exception 'Simulation has no physical sender' using errcode='22023'; end if;
    if s.status='running' then
        if s.sender_node_id<>coalesce(p_node_id,123) or s.latitude<>p_latitude or s.longitude<>p_longitude then raise exception 'Sender is immutable' using errcode='23514'; end if;
        return to_jsonb(s);
    end if;
    update public.field_test_sessions set sender_node_id=coalesce(p_node_id,123),latitude=p_latitude,longitude=p_longitude,status='running' where id=s.id returning * into s;
    return to_jsonb(s);
end;
$$;
create function public.set_field_test_participant_state(p_session_id uuid,p_state text,p_node_id bigint,p_operation_id uuid,p_requested_at timestamptz) returns jsonb
language plpgsql security definer set search_path='' as $$
declare s public.field_test_sessions; participant public.field_test_participants; existing public.field_test_actions;
begin
    if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
    select * into s from public.field_test_sessions where id=p_session_id and workflow_version=2 and private.can_read_field_test(id) for update;
    if s.id is null then raise exception 'Not found' using errcode='42501'; end if;
    select * into participant from public.field_test_participants where session_id=s.id and user_id=auth.uid() for update;
    if participant.user_id is null then raise exception 'Not found' using errcode='42501'; end if;
    if p_operation_id is null or p_requested_at is null or p_state is null or p_state not in ('paused','recording') then raise exception 'Invalid control' using errcode='22023'; end if;
    select * into existing from public.field_test_actions where id=p_operation_id;
    if existing.id is not null then
        if existing.session_id<>s.id or existing.user_id<>auth.uid() or existing.state<>p_state or existing.node_id is distinct from p_node_id then raise exception 'Invalid operation' using errcode='42501'; end if;
        return to_jsonb(participant);
    end if;
    if s.status='completed' then
        if p_state='paused' then return to_jsonb(participant); end if;
        raise exception 'Test completed' using errcode='23514';
    end if;
    if p_state='recording' then
        if s.status<>'running' then raise exception 'Tester must set sender first' using errcode='23514'; end if;
        if s.recording_kind='live' then
            if p_node_id is null or p_node_id not between 1 and 4294967295 or
                (participant.role='tester' and p_node_id<>s.sender_node_id) or
                (participant.role='walker' and p_node_id=s.sender_node_id) then raise exception 'Node does not match role' using errcode='23514'; end if;
            if participant.node_id is not null and participant.node_id<>p_node_id then raise exception 'Participant device is immutable' using errcode='23514'; end if;
        elsif p_node_id is not null then raise exception 'Simulation has no physical device' using errcode='23514'; end if;
    elsif p_node_id is distinct from participant.node_id then raise exception 'Pause must keep device binding' using errcode='23514'; end if;
    if (select count(*) from public.field_test_actions where session_id=s.id)>=8192 then raise exception 'Control history full' using errcode='54000'; end if;
    update public.field_test_participants set state=p_state,node_id=coalesce(p_node_id,node_id),revision=revision+1,updated_at=now()
    where session_id=s.id and user_id=auth.uid() returning * into participant;
    insert into public.field_test_actions(id,session_id,user_id,actor_id,state,node_id,revision,requested_at)
    values(p_operation_id,s.id,auth.uid(),auth.uid(),p_state,p_node_id,participant.revision,p_requested_at);
    return to_jsonb(participant);
end;
$$;

-- v2 observations are role-bound. Paused users may still flush their offline outbox.
drop policy field_sample_insert on public.field_test_samples;
create policy field_sample_insert on public.field_test_samples for insert to authenticated with check (
    user_id=auth.uid() and private.can_read_field_test(session_id) and exists (
        select 1 from public.field_test_sessions s where s.id=session_id and s.status='running' and s.sender_node_id=field_test_samples.sender_node_id and
        ((s.recording_kind='live' and source='ble') or (s.recording_kind='import' and source='csv') or (s.recording_kind='simulation' and source='demo')) and
        (s.workflow_version=1 or exists(select 1 from public.field_test_participants p where p.session_id=s.id and p.user_id=auth.uid() and p.role='walker' and
            (s.recording_kind='simulation' or (p.node_id is not null and p.node_id<>s.sender_node_id))))
    )
);
drop policy field_track_insert on public.field_test_track_points;
create policy field_track_insert on public.field_test_track_points for insert to authenticated with check (
    user_id=auth.uid() and private.can_read_field_test(session_id) and exists (
        select 1 from public.field_test_sessions s where s.id=session_id and s.status='running' and s.recording_kind in ('live','simulation') and
        (s.workflow_version=1 or exists(select 1 from public.field_test_participants p where p.session_id=s.id and p.user_id=auth.uid() and p.role='walker' and
            (s.recording_kind='simulation' or p.node_id is not null)))
    )
);
create or replace function public.finish_field_test_session(p_session_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare s public.field_test_sessions; p public.field_test_participants;
begin
    select * into s from public.field_test_sessions where id=p_session_id and owner_id=auth.uid() for update;
    if s.id is null then raise exception 'Not found' using errcode='42501'; end if;
    if s.status='completed' then return to_jsonb(s); end if;
    update public.field_test_sessions set status='completed' where id=s.id returning * into s;
    for p in update public.field_test_participants set state='paused',revision=revision+1,updated_at=now() where session_id=s.id returning * loop
        insert into public.field_test_actions(id,session_id,user_id,actor_id,state,node_id,revision,requested_at,reason)
        values(gen_random_uuid(),s.id,p.user_id,auth.uid(),'paused',p.node_id,p.revision,now(),'completed');
    end loop;
    return to_jsonb(s);
end;
$$;
revoke all on function public.create_field_test_draft(uuid,text,text),public.configure_field_test_sender(uuid,bigint,double precision,double precision),public.set_field_test_participant_state(uuid,text,bigint,uuid,timestamptz) from public,anon;
grant execute on function public.create_field_test_draft(uuid,text,text),public.configure_field_test_sender(uuid,bigint,double precision,double precision),public.set_field_test_participant_state(uuid,text,bigint,uuid,timestamptz) to authenticated;
comment on table public.field_test_participants is 'Two assigned accounts, one tester and one walker. State is the last acknowledged client request, not hardware liveness.';
comment on table public.field_test_actions is 'Append-only authenticated Start/Pause requests and completion events. Simulation sessions are never genuine RF observations.';
