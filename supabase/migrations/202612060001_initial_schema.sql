-- Buildwise initial schema. Apply with `supabase db push` to the intended project.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  locale text not null default 'en-IN',
  unit_preference text not null default 'metric' check (unit_preference in ('metric','imperial')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.plans (
  plan_key text primary key check (plan_key in ('free','monthly','yearly','lifetime')),
  price_paise integer not null check (price_paise >= 0),
  billing_interval text not null check (billing_interval in ('none','month','year','lifetime')),
  active boolean not null default true,
  sandbox_only boolean not null default true,
  feature_limits jsonb not null default '{}'::jsonb
);
insert into public.plans(plan_key,price_paise,billing_interval,feature_limits) values
 ('free',0,'none','{"calculations_per_day":10}'::jsonb),
 ('monthly',9900,'month','{"premium":true}'::jsonb),
 ('yearly',79900,'year','{"premium":true}'::jsonb),
 ('lifetime',149900,'lifetime','{"premium":true}'::jsonb)
on conflict (plan_key) do update set price_paise=excluded.price_paise,billing_interval=excluded.billing_interval,feature_limits=excluded.feature_limits;

create table if not exists public.payment_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null default 'razorpay' check(provider='razorpay'),
  provider_order_id text not null unique,
  provider_payment_id text unique,
  plan_key text not null references public.plans(plan_key),
  amount_paise integer not null check(amount_paise > 0),
  currency text not null default 'INR' check(currency='INR'),
  environment text not null default 'test' check(environment in ('test','live')),
  status text not null default 'created' check(status in ('created','pending','paid','failed','refunded','cancelled')),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.payment_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'razorpay',
  provider_event_id text not null unique,
  event_type text not null,
  provider_order_id text,
  provider_payment_id text,
  verified boolean not null default false,
  processed_at timestamptz,
  received_at timestamptz not null default now()
);

create table if not exists public.entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_key text not null references public.plans(plan_key),
  status text not null default 'active' check(status in ('active','expired','revoked')),
  starts_at timestamptz not null default now(),
  expires_at timestamptz,
  source_order_id text unique,
  source_payment_id text unique,
  created_at timestamptz not null default now()
);
create index if not exists entitlements_user_status_idx on public.entitlements(user_id,status,expires_at);

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check(length(trim(name)) between 1 and 120),
  location text,
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists projects_owner_created_idx on public.projects(user_id,created_at desc);
create index if not exists payment_orders_owner_created_idx on public.payment_orders(user_id,created_at desc);

create table if not exists public.calculations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  calculator_type text not null,
  version integer not null default 1,
  inputs jsonb not null,
  result jsonb not null,
  assumptions text not null default '',
  units text not null default 'metric',
  created_at timestamptz not null default now()
);
create index if not exists calculations_owner_created_idx on public.calculations(user_id,created_at desc);
create index if not exists calculations_project_idx on public.calculations(project_id,created_at desc);

create table if not exists public.bbs_schedules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  title text not null check(length(trim(title)) between 1 and 120),
  ruleset_key text not null default 'editable-basic-v1',
  units text not null default 'metric',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.bbs_items (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid not null references public.bbs_schedules(id) on delete cascade,
  bar_mark text not null,
  member_shape text not null,
  quantity integer not null check(quantity > 0),
  diameter_mm numeric not null check(diameter_mm > 0),
  dimensions jsonb not null default '{}'::jsonb,
  cutting_length_m numeric not null check(cutting_length_m > 0),
  unit_weight_kg numeric not null check(unit_weight_kg > 0),
  total_weight_kg numeric not null check(total_weight_kg > 0),
  assumptions jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists bbs_owner_created_idx on public.bbs_schedules(user_id,created_at desc);

-- Usage writes are service-only. The RPC serializes per identity/day to avoid a simple
-- concurrent-request quota bypass. Anonymous identity is a server-side salted hash.
create table if not exists public.usage_events (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users(id) on delete cascade,
  session_hash text,
  action text not null,
  outcome text not null default 'allowed' check(outcome in ('allowed','blocked')),
  occurred_at timestamptz not null default now(),
  constraint usage_identity_required check (user_id is not null or session_hash is not null)
);
create index if not exists usage_user_day_idx on public.usage_events(user_id,occurred_at);
create index if not exists usage_session_day_idx on public.usage_events(session_hash,occurred_at);

create table if not exists public.saved_files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  object_key text not null,
  file_type text not null,
  size_bytes bigint not null check(size_bytes > 0),
  checksum text,
  created_at timestamptz not null default now(),
  expires_at timestamptz
);
create table if not exists public.drawing_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  drawing_name text,
  page_number integer not null default 1 check(page_number > 0),
  calibration jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create or replace function public.consume_calculation(p_user_id uuid, p_session_hash text, p_action text, p_daily_limit integer default 10)
returns table(allowed boolean, used integer, reset_at timestamptz)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  day_start timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  used_count integer;
  lock_key bigint;
begin
  if p_user_id is null and coalesce(trim(p_session_hash),'') = '' then
    raise exception 'user or anonymous session identity required';
  end if;
  if p_action not in ('steel','concrete','brick','plaster','paint','cost') then
    raise exception 'unsupported calculator';
  end if;
  lock_key := hashtextextended(coalesce(p_user_id::text,p_session_hash), extract(epoch from day_start)::bigint);
  perform pg_advisory_xact_lock(lock_key);
  select count(*)::integer into used_count from public.usage_events u
   where u.occurred_at >= day_start
     and ((p_user_id is not null and u.user_id=p_user_id) or (p_user_id is null and u.session_hash=p_session_hash));
  if used_count >= p_daily_limit then
    return query select false, used_count, day_start + interval '1 day';
    return;
  end if;
  insert into public.usage_events(user_id,session_hash,action,outcome) values (p_user_id,p_session_hash,p_action,'allowed');
  return query select true, used_count + 1, day_start + interval '1 day';
end $$;
revoke all on function public.consume_calculation(uuid,text,text,integer) from public, anon, authenticated;
grant execute on function public.consume_calculation(uuid,text,text,integer) to service_role;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.profiles(user_id,display_name) values(new.id,coalesce(new.raw_user_meta_data->>'name',''))
  on conflict(user_id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute procedure public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.plans enable row level security;
alter table public.payment_orders enable row level security;
alter table public.payment_events enable row level security;
alter table public.entitlements enable row level security;
alter table public.projects enable row level security;
alter table public.calculations enable row level security;
alter table public.bbs_schedules enable row level security;
alter table public.bbs_items enable row level security;
alter table public.usage_events enable row level security;
alter table public.saved_files enable row level security;
alter table public.drawing_sessions enable row level security;

create policy "profiles owner read" on public.profiles for select to authenticated using (user_id=auth.uid());
create policy "profiles owner update" on public.profiles for update to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid());
create policy "plans public read" on public.plans for select to anon,authenticated using (active=true);
create policy "orders owner read" on public.payment_orders for select to authenticated using (user_id=auth.uid());
create policy "entitlements owner read" on public.entitlements for select to authenticated using (user_id=auth.uid());
create or replace function public.has_active_premium()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.entitlements e
    where e.user_id=auth.uid() and e.status='active'
      and e.plan_key <> 'free' and (e.expires_at is null or e.expires_at > now())
  )
$$;
revoke all on function public.has_active_premium() from public, anon;
grant execute on function public.has_active_premium() to authenticated;

create policy "projects premium owner all" on public.projects for all to authenticated
 using (user_id=auth.uid() and public.has_active_premium())
 with check (user_id=auth.uid() and public.has_active_premium());
create policy "calculations premium owner read" on public.calculations for select to authenticated using (user_id=auth.uid() and public.has_active_premium());
create policy "calculations owner insert" on public.calculations for insert to authenticated with check (
 user_id=auth.uid() and public.has_active_premium() and (project_id is null or exists(select 1 from public.projects p where p.id=project_id and p.user_id=auth.uid()))
);
create policy "calculations premium owner delete" on public.calculations for delete to authenticated using (user_id=auth.uid() and public.has_active_premium());
create policy "bbs schedule premium owner all" on public.bbs_schedules for all to authenticated using (
 user_id=auth.uid() and public.has_active_premium()
) with check (
 user_id=auth.uid() and public.has_active_premium() and (project_id is null or exists(select 1 from public.projects p where p.id=project_id and p.user_id=auth.uid()))
);
create policy "bbs item premium owner select" on public.bbs_items for select to authenticated using (
 public.has_active_premium() and exists(select 1 from public.bbs_schedules s where s.id=schedule_id and s.user_id=auth.uid())
);
create policy "bbs item premium owner insert" on public.bbs_items for insert to authenticated with check (
 public.has_active_premium() and exists(select 1 from public.bbs_schedules s where s.id=schedule_id and s.user_id=auth.uid())
);
create policy "bbs item premium owner update" on public.bbs_items for update to authenticated using (
 public.has_active_premium() and exists(select 1 from public.bbs_schedules s where s.id=schedule_id and s.user_id=auth.uid())
) with check (
 public.has_active_premium() and exists(select 1 from public.bbs_schedules s where s.id=schedule_id and s.user_id=auth.uid())
);
create policy "bbs item premium owner delete" on public.bbs_items for delete to authenticated using (
 public.has_active_premium() and exists(select 1 from public.bbs_schedules s where s.id=schedule_id and s.user_id=auth.uid())
);
create policy "saved file premium owner all" on public.saved_files for all to authenticated using (user_id=auth.uid() and public.has_active_premium()) with check (user_id=auth.uid() and public.has_active_premium());
create policy "drawing session premium owner all" on public.drawing_sessions for all to authenticated using (user_id=auth.uid() and public.has_active_premium()) with check (user_id=auth.uid() and public.has_active_premium());
-- No client-facing policies for payment events or usage events; Edge Functions use the service role.

grant select on public.plans to anon, authenticated;
grant select,update on public.profiles to authenticated;
grant select on public.payment_orders,public.entitlements to authenticated;
grant select,insert,update,delete on public.projects to authenticated;
grant select,insert,delete on public.calculations to authenticated;
grant select,insert,update,delete on public.bbs_schedules,public.bbs_items to authenticated;
grant select,insert,update,delete on public.saved_files,public.drawing_sessions to authenticated;
grant all on public.payment_orders,public.payment_events,public.entitlements,public.usage_events to service_role;
grant usage,select on sequence public.usage_events_id_seq to service_role;
