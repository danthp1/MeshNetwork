-- Native, private Range Test recordings. No existing scenario/cache changes.
create table public.field_test_sessions (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects(id) on delete cascade,
    owner_id uuid not null references auth.users(id) on delete cascade,
    name text not null default 'Range Test',
    status text not null default 'running' check (status in ('running','completed')),
    sender_node_id bigint not null check (sender_node_id between 1 and 4294967295),
    latitude double precision not null check (latitude between -85 and 85),
    longitude double precision not null check (longitude between -180 and 180),
    recording_kind text not null check (recording_kind in ('live','import')),
    created_at timestamptz not null default now()
);
create table public.field_test_members (
    session_id uuid not null references public.field_test_sessions(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    role text not null check (role = 'walker'),
    primary key (session_id,user_id), unique (session_id,role)
);
create table private.field_test_invites (
    session_id uuid primary key references public.field_test_sessions(id) on delete cascade,
    token_hash bytea not null unique,
    expires_at timestamptz not null
);
create function private.can_read_field_test(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
    select auth.uid() is not null and exists (
        select 1 from public.field_test_sessions s where s.id=target and (
            s.owner_id=auth.uid() or exists (
                select 1 from public.field_test_members m where m.session_id=s.id and m.user_id=auth.uid()
            )
        )
    );
$$;
revoke all on function private.can_read_field_test(uuid) from public,anon;
grant execute on function private.can_read_field_test(uuid) to authenticated;
create table public.field_test_samples (
    id uuid primary key,
    session_id uuid not null references public.field_test_sessions(id) on delete cascade,
    user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
    segment_id uuid not null,
    sender_node_id bigint not null check (sender_node_id between 1 and 4294967295),
    packet_id bigint not null check (packet_id between 0 and 4294967295),
    sequence bigint not null check (sequence between 0 and 4294967295),
    observed_at timestamptz not null,
    radio_time timestamptz,
    latitude double precision check (latitude between -85 and 85),
    longitude double precision check (longitude between -180 and 180),
    accuracy_m double precision check (accuracy_m between 0 and 50),
    rssi_dbm integer check (rssi_dbm between -200 and -1),
    snr_db double precision check (snr_db between -100 and 100),
    source text not null check (source in ('ble','csv')),
    created_at timestamptz not null default now(),
    check ((latitude is null) = (longitude is null)),
    check (accuracy_m is null or latitude is not null)
);
create index field_test_samples_session on public.field_test_samples(session_id,observed_at,id);
create table public.field_test_track_points (
    id uuid primary key,
    session_id uuid not null references public.field_test_sessions(id) on delete cascade,
    user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
    latitude double precision not null check (latitude between -85 and 85),
    longitude double precision not null check (longitude between -180 and 180),
    accuracy_m double precision not null check (accuracy_m between 0 and 50),
    observed_at timestamptz not null,
    created_at timestamptz not null default now()
);
create index field_test_track_session on public.field_test_track_points(session_id,observed_at,id);
alter table public.field_test_sessions enable row level security;
alter table public.field_test_members enable row level security;
alter table public.field_test_samples enable row level security;
alter table public.field_test_track_points enable row level security;
revoke all on public.field_test_sessions,public.field_test_members,public.field_test_samples,public.field_test_track_points from public,anon,authenticated;
grant select on public.field_test_sessions,public.field_test_members,public.field_test_samples,public.field_test_track_points to authenticated;
grant update(status) on public.field_test_sessions to authenticated;
grant insert on public.field_test_samples,public.field_test_track_points to authenticated;
create policy field_session_read on public.field_test_sessions for select to authenticated using (private.can_read_field_test(id));
create policy field_session_finish on public.field_test_sessions for update to authenticated using (owner_id=auth.uid()) with check (owner_id=auth.uid());
create policy field_member_read on public.field_test_members for select to authenticated using (private.can_read_field_test(session_id));
create policy field_sample_read on public.field_test_samples for select to authenticated using (private.can_read_field_test(session_id));
create policy field_sample_insert on public.field_test_samples for insert to authenticated with check (
    user_id=auth.uid() and private.can_read_field_test(session_id) and exists (
        select 1 from public.field_test_sessions s where s.id=session_id and s.status='running' and
        s.sender_node_id=field_test_samples.sender_node_id and
        ((s.recording_kind='live' and source='ble') or (s.recording_kind='import' and source='csv'))
    )
);
create policy field_track_read on public.field_test_track_points for select to authenticated using (private.can_read_field_test(session_id));
create policy field_track_insert on public.field_test_track_points for insert to authenticated with check (
    user_id=auth.uid() and private.can_read_field_test(session_id) and exists (
        select 1 from public.field_test_sessions s where s.id=session_id and s.status='running' and s.recording_kind='live'
    )
);
create function public.create_field_test_session(p_project_id uuid,p_latitude double precision,p_longitude double precision,p_sender_node_id bigint,p_recording_kind text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s public.field_test_sessions;
begin
    if auth.uid() is null or not exists(select 1 from public.projects where id=p_project_id and owner_id=auth.uid()) then
        raise exception 'Not found' using errcode='42501';
    end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(auth.uid()::text,0));
    if (select count(*) from public.field_test_sessions where owner_id=auth.uid()) >= 100 then
        raise exception 'Field test limit reached' using errcode='54000';
    end if;
    insert into public.field_test_sessions(project_id,owner_id,latitude,longitude,sender_node_id,recording_kind)
    values(p_project_id,auth.uid(),p_latitude,p_longitude,p_sender_node_id,p_recording_kind) returning * into s;
    return to_jsonb(s);
end;
$$;
create function public.create_field_test_invite(p_session_id uuid) returns text
language plpgsql security definer set search_path='' as $$
declare code text;
begin
    if auth.uid() is null or not exists(select 1 from public.field_test_sessions where id=p_session_id and owner_id=auth.uid() and status='running') then
        raise exception 'Not found' using errcode='42501';
    end if;
    code=encode(extensions.gen_random_bytes(32),'hex');
    insert into private.field_test_invites(session_id,token_hash,expires_at)
    values(p_session_id,extensions.digest(code,'sha256'),now()+interval '24 hours')
    on conflict(session_id) do update set token_hash=excluded.token_hash,expires_at=excluded.expires_at;
    return code;
end;
$$;
create function public.join_field_test_session(p_code text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare s public.field_test_sessions;
begin
    if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
    if p_code is null or p_code !~ '^[0-9a-f]{64}$' then raise exception 'Invalid invitation' using errcode='42501'; end if;
    select sessions.* into s from private.field_test_invites i join public.field_test_sessions sessions on sessions.id=i.session_id
    where i.token_hash=extensions.digest(p_code,'sha256') and i.expires_at>now() and sessions.status='running' for update of sessions;
    if s.id is null then raise exception 'Invalid invitation' using errcode='42501'; end if;
    if s.owner_id<>auth.uid() then
        if exists(select 1 from public.field_test_members where session_id=s.id and user_id<>auth.uid()) then
            raise exception 'Walker already assigned' using errcode='42501';
        end if;
        insert into public.field_test_members(session_id,user_id,role) values(s.id,auth.uid(),'walker') on conflict do nothing;
    end if;
    return to_jsonb(s);
end;
$$;
revoke all on function public.create_field_test_session(uuid,double precision,double precision,bigint,text),public.create_field_test_invite(uuid),public.join_field_test_session(text) from public,anon;
grant execute on function public.create_field_test_session(uuid,double precision,double precision,bigint,text),public.create_field_test_invite(uuid),public.join_field_test_session(text) to authenticated;
comment on table public.field_test_samples is 'Client-reported field observations, not independently verified measurements or CNN training labels. BLE/GPS gaps are not confirmed RF losses.';
