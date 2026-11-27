-- DAVOMAT 2027 — 14: istalgan davr bo'yicha hisobot va xodimlar reytingi
--  * period_report(dan, gacha)  — har bir xodim bo'yicha davr jamlanmasi (kelgan, kechikkan, kelmagan,
--                                 rejasiz yo'qlik, erta ketish, ishlagan soat, sabab kodlari)
--  * period_daily(dan, gacha)   — kunma-kun jamlanma (trend uchun), uchastka/smena filtri bilan
--  Ko'rish huquqi: admin, bo'lim boshlig'i, tabelchi — hammasi; bo'linma boshlig'i, smena ustasi,
--  muhandis — faqat o'zlariga biriktirilgan uchastkalar.
-- 13-fayldan keyin, SQL Editor'da bir marta ishga tushiring. Qayta ishga tushirish xavfsiz.
begin;

do $$ begin
  if to_regproc('public._abs_pct') is null then
    raise exception 'Avval 13_soat_absentizm_grafik.sql faylini ishga tushiring';
  end if;
end $$;

create or replace function public._can_report() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('admin','bolim_boshligi','tabelchi','bolinma_boshligi','smena_ustasi','muhandis'), false)
$$;

create or replace function public._period_check(p_from date, p_to date) returns void
language plpgsql stable as $$
begin
  if not public._can_report() then raise exception 'Ruxsat yo''q'; end if;
  if p_from is null or p_to is null or p_from > p_to then raise exception 'Davr noto''g''ri: boshlanish sanasi tugash sanasidan oldin bo''lsin'; end if;
  if p_to - p_from > 400 then raise exception 'Davr 400 kundan oshmasin'; end if;
end $$;

drop function if exists public.period_report(date, date);
create function public.period_report(p_from date, p_to date)
returns table(employee_id bigint, section_id bigint, marked int, present int, late int, late_hours numeric,
              absent int, unplanned int, night int, early int, early_hours numeric, hours numeric, codes jsonb)
language plpgsql stable security definer set search_path = public as $$
declare v_w numeric := coalesce(nullif((select value from public.settings where key = 'work_hours'), '')::numeric, 11);
begin
  perform public._period_check(p_from, p_to);
  return query
  with vis as (
    select s.id from public.sections s
    where public.is_staff() or s.id in (select public.my_section_ids())
  ), att as (
    select a.employee_id, a.date, a.status, a.shift_time, coalesce(a.late_hours, 0) lh,
           r.is_absence, r.is_late, r.is_unplanned, coalesce(el.hours, 0) eh, el.id is not null has_early
    from public.attendance a
    join public.employees e on e.id = a.employee_id and e.section_id in (select id from vis)
    join public.reasons r on r.code = a.status
    left join public.early_leaves el on el.employee_id = a.employee_id and el.date = a.date
    where a.date between p_from and p_to
  ), agg as (
    select x.employee_id,
           count(*)::int marked,
           count(*) filter (where not x.is_absence)::int present,
           count(*) filter (where x.is_late)::int late,
           sum(x.lh) filter (where x.is_late) late_hours,
           count(*) filter (where x.is_absence)::int absent,
           count(*) filter (where x.is_unplanned)::int unplanned,
           count(*) filter (where not x.is_absence and x.shift_time = 'tungi')::int night,
           count(*) filter (where x.has_early)::int early,
           sum(x.eh) filter (where x.has_early) early_hours,
           sum(greatest(0, v_w - case when x.is_late then x.lh else 0 end - x.eh)) filter (where not x.is_absence) hours
    from att x group by x.employee_id
  ), cds as (
    select x.employee_id, jsonb_object_agg(x.status, x.c) codes
    from (select a2.employee_id, a2.status, count(*)::int c from att a2 group by 1, 2) x group by x.employee_id
  )
  select e.id, e.section_id, coalesce(g.marked, 0), coalesce(g.present, 0), coalesce(g.late, 0), coalesce(g.late_hours, 0),
         coalesce(g.absent, 0), coalesce(g.unplanned, 0), coalesce(g.night, 0), coalesce(g.early, 0), coalesce(g.early_hours, 0),
         round(coalesce(g.hours, 0), 1), coalesce(c.codes, '{}'::jsonb)
  from public.employees e
  left join agg g on g.employee_id = e.id
  left join cds c on c.employee_id = e.id
  where e.section_id in (select id from vis) and (e.active or g.employee_id is not null);
end $$;

drop function if exists public.period_daily(date, date, bigint[], text);
create function public.period_daily(p_from date, p_to date, p_sections bigint[] default null, p_shift text default null)
returns table(date date, marked int, present int, late int, absent int, unplanned int)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._period_check(p_from, p_to);
  return query
  select a.date, count(*)::int,
         count(*) filter (where not r.is_absence)::int,
         count(*) filter (where r.is_late)::int,
         count(*) filter (where r.is_absence)::int,
         count(*) filter (where r.is_unplanned)::int
  from public.attendance a
  join public.reasons r on r.code = a.status
  join public.employees e on e.id = a.employee_id
  where a.date between p_from and p_to
    and (public.is_staff() or e.section_id in (select public.my_section_ids()))
    and (p_sections is null or e.section_id = any(p_sections))
    and (p_shift is null or (case when e.shift = 'K' then 'C' else e.shift end) = p_shift)
  group by a.date order by a.date;
end $$;

revoke execute on function public._can_report(), public._period_check(date, date), public.period_report(date, date),
  public.period_daily(date, date, bigint[], text) from anon, public;
grant execute on function public._can_report(), public.period_report(date, date), public.period_daily(date, date, bigint[], text) to authenticated;

commit;

-- Migratsiya belgisi
do $$ begin if to_regclass('public.schema_migrations') is not null then insert into public.schema_migrations(version) values ('14') on conflict do nothing; end if; end $$;
