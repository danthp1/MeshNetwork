-- Atomic creation and short, authenticated, rate-limited field invitations.
create table private.field_test_share_codes (
    session_id uuid primary key references public.field_test_sessions(id) on delete cascade,
    token_hash bytea not null unique,
    expires_at timestamptz not null
);
create table private.field_test_join_limits (
    user_id uuid primary key references auth.users(id) on delete cascade,
    window_start timestamptz not null,
    attempts integer not null
);
create function public.create_field_test_share_code(p_session_id uuid) returns text
language plpgsql security definer set search_path='' as $$
declare code text=''; alphabet text='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; random bytea;
begin
    if auth.uid() is null or not exists(select 1 from public.field_test_sessions where id=p_session_id and owner_id=auth.uid() and status='running') then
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
create function public.create_field_test_with_invite(p_project_id uuid,p_latitude double precision,p_longitude double precision,p_sender_node_id bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare project uuid=p_project_id; session jsonb; code text;
begin
    if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
    if project is null then
        insert into public.projects(owner_id,name,region_code,template_key)
        values(auth.uid(),'Feldtests','UNSPECIFIED','native-field-tests-v1') on conflict(owner_id,template_key) do nothing returning id into project;
        if project is null then select id into project from public.projects where owner_id=auth.uid() and template_key='native-field-tests-v1'; end if;
    end if;
    session=public.create_field_test_session(project,p_latitude,p_longitude,p_sender_node_id,'live');
    code=public.create_field_test_share_code((session->>'id')::uuid);
    return jsonb_build_object('session',session,'code',code);
end;
$$;
create function public.join_field_test_by_code(p_code text) returns jsonb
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
    -- Return an error envelope rather than raise: failed attempts must commit.
    if total>20 then return jsonb_build_object('error','rate_limited'); end if;
    normalized=upper(regexp_replace(coalesce(p_code,''),'[-[:space:]]','','g'));
    if normalized !~ '^[A-HJ-NP-Z2-9]{8}$' then return jsonb_build_object('error','invalid_code'); end if;
    select sessions.* into s from private.field_test_share_codes c join public.field_test_sessions sessions on sessions.id=c.session_id
    where c.token_hash=extensions.digest(normalized,'sha256') and c.expires_at>now() and sessions.status='running' for update of sessions;
    if s.id is null then return jsonb_build_object('error','invalid_code'); end if;
    if s.owner_id<>auth.uid() then
        if exists(select 1 from public.field_test_members where session_id=s.id and user_id<>auth.uid()) then
            return jsonb_build_object('error','walker_assigned');
        end if;
        insert into public.field_test_members(session_id,user_id,role) values(s.id,auth.uid(),'walker') on conflict do nothing;
    end if;
    return jsonb_build_object('session',to_jsonb(s));
end;
$$;
revoke all on function public.create_field_test_share_code(uuid),public.create_field_test_with_invite(uuid,double precision,double precision,bigint),public.join_field_test_by_code(text) from public,anon;
grant execute on function public.create_field_test_share_code(uuid),public.create_field_test_with_invite(uuid,double precision,double precision,bigint),public.join_field_test_by_code(text) to authenticated;
