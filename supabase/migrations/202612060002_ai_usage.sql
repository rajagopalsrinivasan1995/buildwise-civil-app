create or replace function public.consume_ai_usage(
  p_user_id uuid,
  p_action text,
  p_daily_limit integer default 5
)
returns table(allowed boolean, used integer, reset_at timestamptz)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  day_start timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  used_count integer;
begin
  if p_user_id is null then
    raise exception 'user identity required';
  end if;
  if p_action not in ('ai_assistant','drawing_analysis') then
    raise exception 'unsupported AI action';
  end if;
  if p_daily_limit is null or p_daily_limit < 1 then
    raise exception 'daily limit must be positive';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(p_user_id::text, extract(epoch from day_start)::bigint)
  );
  select count(*)::integer into used_count
    from public.usage_events u
   where u.user_id = p_user_id
     and u.action in ('ai_assistant','drawing_analysis')
     and u.occurred_at >= day_start;

  if used_count >= p_daily_limit then
    return query select false, used_count, day_start + interval '1 day';
    return;
  end if;

  insert into public.usage_events(user_id, action, outcome)
  values (p_user_id, p_action, 'allowed');
  return query select true, used_count + 1, day_start + interval '1 day';
end
$$;

revoke all on function public.consume_ai_usage(uuid,text,integer) from public, anon, authenticated;
grant execute on function public.consume_ai_usage(uuid,text,integer) to service_role;
