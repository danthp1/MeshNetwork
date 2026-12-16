-- Append-only tightening after the first isolated schema verification.
create function public.finish_field_test_session(p_session_id uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare result jsonb;
begin
    update public.field_test_sessions s set status='completed'
    where s.id=p_session_id and s.owner_id=auth.uid() returning to_jsonb(s) into result;
    if result is null then raise exception 'Not found' using errcode='42501'; end if;
    return result;
end;
$$;
revoke all on function public.finish_field_test_session(uuid) from public,anon;
grant execute on function public.finish_field_test_session(uuid) to authenticated;
create function private.field_test_terminal_guard() returns trigger
language plpgsql set search_path='' as $$
begin
    if old.status='completed' and new.status<>old.status then
        raise exception 'Completed test is immutable' using errcode='23514';
    end if;
    return new;
end;
$$;
create trigger field_test_terminal before update on public.field_test_sessions
for each row execute function private.field_test_terminal_guard();
create function private.field_test_capacity_guard() returns trigger
language plpgsql security definer set search_path='' as $$
declare total integer;
begin
    if auth.uid() is null or new.user_id<>auth.uid() or not private.can_read_field_test(new.session_id) then
        raise exception 'Not found' using errcode='42501';
    end if;
    perform 1 from public.field_test_sessions where id=new.session_id for update;
    if tg_table_name='field_test_samples' then
        if exists(select 1 from public.field_test_samples where id=new.id) then return new; end if;
        select count(*) into total from public.field_test_samples where session_id=new.session_id;
    else
        if exists(select 1 from public.field_test_track_points where id=new.id) then return new; end if;
        select count(*) into total from public.field_test_track_points where session_id=new.session_id;
    end if;
    if total>=4096 then raise exception 'Recording capacity reached' using errcode='54000'; end if;
    return new;
end;
$$;
create trigger field_sample_capacity before insert on public.field_test_samples
for each row execute function private.field_test_capacity_guard();
create trigger field_track_capacity before insert on public.field_test_track_points
for each row execute function private.field_test_capacity_guard();
revoke all on function private.field_test_terminal_guard(),private.field_test_capacity_guard() from public,anon,authenticated;
