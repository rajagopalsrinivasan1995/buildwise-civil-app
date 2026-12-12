begin;

alter policy "projects premium owner all" on public.projects
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
alter policy "projects premium owner all" on public.projects rename to "projects owner all";

alter policy "calculations premium owner read" on public.calculations
  using (user_id = auth.uid());
alter policy "calculations premium owner read" on public.calculations rename to "calculations owner read";
alter policy "calculations owner insert" on public.calculations
  with check (
    user_id = auth.uid()
    and (project_id is null or exists (
      select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid()
    ))
  );
alter policy "calculations premium owner delete" on public.calculations
  using (user_id = auth.uid());
alter policy "calculations premium owner delete" on public.calculations rename to "calculations owner delete";

alter policy "bbs schedule premium owner all" on public.bbs_schedules
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and (project_id is null or exists (
      select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid()
    ))
  );
alter policy "bbs schedule premium owner all" on public.bbs_schedules rename to "bbs schedule owner all";

alter policy "bbs item premium owner select" on public.bbs_items
  using (exists (
    select 1 from public.bbs_schedules s where s.id = schedule_id and s.user_id = auth.uid()
  ));
alter policy "bbs item premium owner select" on public.bbs_items rename to "bbs item owner select";
alter policy "bbs item premium owner insert" on public.bbs_items
  with check (exists (
    select 1 from public.bbs_schedules s where s.id = schedule_id and s.user_id = auth.uid()
  ));
alter policy "bbs item premium owner insert" on public.bbs_items rename to "bbs item owner insert";
alter policy "bbs item premium owner update" on public.bbs_items
  using (exists (
    select 1 from public.bbs_schedules s where s.id = schedule_id and s.user_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.bbs_schedules s where s.id = schedule_id and s.user_id = auth.uid()
  ));
alter policy "bbs item premium owner update" on public.bbs_items rename to "bbs item owner update";
alter policy "bbs item premium owner delete" on public.bbs_items
  using (exists (
    select 1 from public.bbs_schedules s where s.id = schedule_id and s.user_id = auth.uid()
  ));
alter policy "bbs item premium owner delete" on public.bbs_items rename to "bbs item owner delete";

update public.plans
set feature_limits = feature_limits - 'calculations_per_day'
where plan_key = 'free';

commit;
