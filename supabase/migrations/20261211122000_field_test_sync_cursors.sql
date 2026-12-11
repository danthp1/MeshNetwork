-- Commit-ordered per-session cursors, assigned only after the capacity guard's
-- session row lock. Clients cannot forge them, and readers need not refetch logs.
alter table public.field_test_samples add column server_order bigint;
alter table public.field_test_track_points add column server_order bigint;
with numbered as (select id,row_number() over(partition by session_id order by created_at,id) n from public.field_test_samples)
update public.field_test_samples s set server_order=n.n from numbered n where s.id=n.id;
with numbered as (select id,row_number() over(partition by session_id order by created_at,id) n from public.field_test_track_points)
update public.field_test_track_points s set server_order=n.n from numbered n where s.id=n.id;
alter table public.field_test_samples alter column server_order set not null;
alter table public.field_test_track_points alter column server_order set not null;
alter table public.field_test_samples add unique(session_id,server_order);
alter table public.field_test_track_points add unique(session_id,server_order);
create table private.field_test_counters (
    session_id uuid primary key references public.field_test_sessions(id) on delete cascade,
    sample_order bigint not null default 0,
    track_order bigint not null default 0
);
insert into private.field_test_counters(session_id,sample_order,track_order)
select s.id,coalesce((select max(server_order) from public.field_test_samples where session_id=s.id),0),
coalesce((select max(server_order) from public.field_test_track_points where session_id=s.id),0)
from public.field_test_sessions s;
create function private.field_test_server_order() returns trigger
language plpgsql security definer set search_path='' as $$
begin
    insert into private.field_test_counters(session_id) values(new.session_id) on conflict do nothing;
    if tg_table_name='field_test_samples' then
        update private.field_test_counters set sample_order=sample_order+1 where session_id=new.session_id returning sample_order into new.server_order;
    else
        update private.field_test_counters set track_order=track_order+1 where session_id=new.session_id returning track_order into new.server_order;
    end if;
    return new;
end;
$$;
create trigger field_sample_server_order before insert on public.field_test_samples for each row execute function private.field_test_server_order();
create trigger field_track_server_order before insert on public.field_test_track_points for each row execute function private.field_test_server_order();
revoke all on function private.field_test_server_order() from public,anon,authenticated;
