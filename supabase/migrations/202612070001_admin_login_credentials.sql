create or replace function public.get_buildwise_login_credentials(p_offset integer default 0)
returns table (
  display_name text,
  username text,
  email text,
  birth_date date,
  mobile_last4 text,
  created_at timestamptz,
  last_sign_in_at timestamptz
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
    p.mobile_last4, p.created_at, u.last_sign_in_at
  from public.profiles p
  join auth.users u on u.id = p.user_id
  where p.registration_complete
  order by p.created_at desc, p.user_id desc
  limit 51 offset greatest(p_offset, 0);
end;
$$;

revoke all on function public.get_buildwise_login_credentials(integer) from public, anon, authenticated;
grant execute on function public.get_buildwise_login_credentials(integer) to authenticated;
