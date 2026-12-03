-- Canonical, account-scoped appearance preferences (not browser-only state).
create table public.user_preferences (
    user_id uuid primary key references auth.users(id) on delete cascade,
    theme_mode text not null default 'dark' check (theme_mode in ('dark', 'light', 'system')),
    accent_color text not null default 'lavender' check (accent_color in ('lavender', 'blue', 'green', 'amber', 'rose', 'neutral')),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
alter table public.user_preferences enable row level security;
revoke all on public.user_preferences from anon, authenticated;
grant select, insert on public.user_preferences to authenticated;
grant update (theme_mode, accent_color) on public.user_preferences to authenticated;
grant all on public.user_preferences to service_role;
create policy preferences_select on public.user_preferences for select to authenticated
using (user_id = (select auth.uid()));
create policy preferences_insert on public.user_preferences for insert to authenticated
with check (user_id = (select auth.uid()));
create policy preferences_update on public.user_preferences for update to authenticated
using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create trigger preferences_updated_at before update on public.user_preferences
for each row execute function private.set_updated_at();

create function private.create_user_preferences()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
    insert into public.user_preferences(user_id) values (new.id);
    return new;
end;
$$;
revoke all on function private.create_user_preferences() from public, anon, authenticated;
create trigger meshnetwork_preferences_created after insert on auth.users
for each row execute function private.create_user_preferences();
insert into public.user_preferences(user_id) select id from auth.users
on conflict (user_id) do nothing;
