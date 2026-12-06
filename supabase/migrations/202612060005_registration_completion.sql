alter table public.profiles
  add column if not exists registration_complete boolean not null default false;

update public.profiles p
set registration_complete = true
from auth.users u
where u.id = p.user_id
  and u.raw_user_meta_data->>'buildwise_registration_status' = 'complete';

create or replace function public.complete_buildwise_registration(
  p_display_name text,
  p_username text,
  p_birth_date date,
  p_mobile_last4 text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to complete registration.';
  end if;
  if not exists (
    select 1 from auth.users
    where id = auth.uid() and email_confirmed_at is not null
  ) then
    raise exception 'Confirm your email before completing registration.';
  end if;
  if p_display_name is null
      or length(trim(p_display_name)) not between 1 and 120
      or p_username is null
      or p_username !~ '^[A-Za-z0-9_]{3,30}$'
      or p_birth_date is null
      or p_mobile_last4 is null
      or p_mobile_last4 !~ '^[0-9]{4}$' then
    raise exception 'Registration details are invalid.';
  end if;

  update public.profiles
  set display_name = trim(p_display_name),
      username = trim(p_username),
      birth_date = p_birth_date,
      mobile_last4 = p_mobile_last4,
      registration_complete = true,
      updated_at = now()
  where user_id = auth.uid();

  if not found then
    raise exception 'Registration profile was not found.';
  end if;
end;
$$;

revoke all on function public.complete_buildwise_registration(text, text, date, text) from public, anon;
grant execute on function public.complete_buildwise_registration(text, text, date, text) to authenticated;
