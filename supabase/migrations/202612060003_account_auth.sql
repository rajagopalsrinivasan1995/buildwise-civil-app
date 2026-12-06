-- Extended account details, two-factor verification workflows, and admin activity views.
alter table public.profiles
  add column if not exists email text,
  add column if not exists username text,
  add column if not exists birth_date date,
  add column if not exists mobile_last4 text;

create unique index if not exists profiles_username_lower_idx
  on public.profiles (lower(username))
  where username is not null;

create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admin_users enable row level security;
revoke all on public.admin_users from anon, authenticated;
grant select on public.admin_users to authenticated;
create policy "admin users can read own admin status"
  on public.admin_users for select to authenticated using (user_id = auth.uid());

create or replace function public.is_buildwise_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.admin_users where user_id = auth.uid());
$$;
revoke all on function public.is_buildwise_admin() from public, anon;
grant execute on function public.is_buildwise_admin() to authenticated;

create policy "admins can read all profiles"
  on public.profiles for select to authenticated
  using (public.is_buildwise_admin());

create or replace function public.sync_auth_profile()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  phone_digits text;
begin
  phone_digits := regexp_replace(coalesce(new.phone, ''), '\D', '', 'g');
  insert into public.profiles(user_id, email, display_name, mobile_last4)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'name', ''),
    case when length(phone_digits) >= 4 then right(phone_digits, 4) else null end
  )
  on conflict (user_id) do update
    set email = excluded.email,
        mobile_last4 = excluded.mobile_last4,
        updated_at = now();
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
drop trigger if exists on_auth_user_updated on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.sync_auth_profile();
create trigger on_auth_user_updated
  after update of email, phone on auth.users
  for each row execute procedure public.sync_auth_profile();

insert into public.profiles(user_id, email, display_name, mobile_last4)
select
  u.id,
  u.email,
  coalesce(u.raw_user_meta_data->>'name', ''),
  case
    when length(regexp_replace(coalesce(u.phone, ''), '\D', '', 'g')) >= 4
      then right(regexp_replace(coalesce(u.phone, ''), '\D', '', 'g'), 4)
    else null
  end
from auth.users u
on conflict (user_id) do update
  set email = excluded.email,
      mobile_last4 = excluded.mobile_last4,
      updated_at = now();

revoke update on public.profiles from authenticated;
grant update (display_name, username, birth_date, locale, unit_preference)
  on public.profiles to authenticated;

create or replace function public.is_username_available(p_username text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_username ~ '^[A-Za-z0-9_]{3,30}$'
    and not exists (
      select 1 from public.profiles
      where lower(username) = lower(trim(p_username))
    );
$$;
revoke all on function public.is_username_available(text) from public;
grant execute on function public.is_username_available(text) to anon, authenticated;

create table if not exists public.activity_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null check (length(event_type) between 1 and 40),
  context jsonb not null default '{}'::jsonb check (jsonb_typeof(context) = 'object'),
  created_at timestamptz not null default now()
);
create index if not exists activity_events_created_at_idx
  on public.activity_events (created_at desc);
create index if not exists activity_events_user_created_idx
  on public.activity_events (user_id, created_at desc);
alter table public.activity_events enable row level security;
grant select on public.activity_events to authenticated;
create policy "admins can read activity events"
  on public.activity_events for select to authenticated
  using (public.is_buildwise_admin());

create or replace function public.log_user_activity(p_event_type text, p_context jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  safe_context jsonb := coalesce(p_context, '{}'::jsonb);
begin
  if auth.uid() is null then
    raise exception 'Sign in to record activity.';
  end if;
  if p_event_type !~ '^[a-z][a-z0-9_]{0,39}$'
      or jsonb_typeof(safe_context) <> 'object'
      or octet_length(safe_context::text) > 1000 then
    raise exception 'Invalid activity event.';
  end if;
  insert into public.activity_events(user_id, event_type, context)
  values (auth.uid(), p_event_type, safe_context);
end;
$$;
revoke all on function public.log_user_activity(text, jsonb) from public, anon;
grant execute on function public.log_user_activity(text, jsonb) to authenticated;
