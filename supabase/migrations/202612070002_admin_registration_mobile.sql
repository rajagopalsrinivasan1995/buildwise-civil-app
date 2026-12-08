create table if not exists public.registration_mobile_numbers (
  user_id uuid primary key references public.profiles(user_id) on delete cascade,
  mobile_number text not null check (mobile_number ~ '^\+[1-9][0-9]{7,14}$')
);
alter table public.registration_mobile_numbers enable row level security;
revoke all on public.registration_mobile_numbers from public, anon, authenticated;

-- Recover a full number only when Auth verified it and it matches the saved suffix.
insert into public.registration_mobile_numbers (user_id, mobile_number)
select p.user_id, '+' || ltrim(u.phone, '+')
from public.profiles p
join auth.users u on u.id = p.user_id
where p.registration_complete
  and u.phone_confirmed_at is not null
  and u.phone ~ '^\+?[1-9][0-9]{7,14}$'
  and right(u.phone, 4) = p.mobile_last4
on conflict (user_id) do nothing;

create or replace function public.save_buildwise_mobile_number(p_mobile_number text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_mobile_number is null or p_mobile_number !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'Enter a valid mobile number with country code.';
  end if;

  update public.profiles
  set mobile_last4 = right(p_mobile_number, 4), updated_at = now()
  where user_id = auth.uid() and registration_complete;

  if not found then
    raise exception 'Complete registration before saving your mobile number.' using errcode = '42501';
  end if;

  insert into public.registration_mobile_numbers (user_id, mobile_number)
  values (auth.uid(), p_mobile_number)
  on conflict (user_id) do update set mobile_number = excluded.mobile_number;
end;
$$;

revoke all on function public.save_buildwise_mobile_number(text) from public, anon, authenticated;
grant execute on function public.save_buildwise_mobile_number(text) to authenticated;

create or replace function public.complete_buildwise_registration_with_mobile(
  p_display_name text,
  p_username text,
  p_birth_date date,
  p_mobile_number text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.complete_buildwise_registration(p_display_name, p_username, p_birth_date, right(p_mobile_number, 4));
  perform public.save_buildwise_mobile_number(p_mobile_number);
end;
$$;

revoke all on function public.complete_buildwise_registration_with_mobile(text, text, date, text) from public, anon, authenticated;
grant execute on function public.complete_buildwise_registration_with_mobile(text, text, date, text) to authenticated;

drop function if exists public.get_buildwise_login_credentials(integer);
create function public.get_buildwise_login_credentials(p_offset integer default 0)
returns table (
  display_name text,
  username text,
  email text,
  birth_date date,
  mobile_last4 text,
  created_at timestamptz,
  last_sign_in_at timestamptz,
  mobile_number text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_buildwise_admin() then
    raise exception 'Admin access is required.' using errcode = '42501';
  end if;

  return query
  select p.display_name, p.username, u.email::text, p.birth_date,
    p.mobile_last4, p.created_at, u.last_sign_in_at, m.mobile_number
  from public.profiles p
  join auth.users u on u.id = p.user_id
  left join public.registration_mobile_numbers m on m.user_id = p.user_id
  where p.registration_complete
  order by p.created_at desc, p.user_id desc
  limit 51 offset greatest(p_offset, 0);
end;
$$;

revoke all on function public.get_buildwise_login_credentials(integer) from public, anon, authenticated;
grant execute on function public.get_buildwise_login_credentials(integer) to authenticated;
