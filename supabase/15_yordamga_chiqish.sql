-- DAVOMAT 2027 — 15: damdagi smenadan yordamga chiqqan xodimlar
--  Uchastka (masalan «UB · B smena») ustasi shu kuni DAM bo'lgan boshqa smena xodimini (o'sha bo'limdan)
--  yordamga chiqqan deb kiritadi. Xodimning o'z uchastkasi huquqlariga tegilmaydi: yozuv maxsus funksiyalar orqali o'tadi.
--  * attendance.is_help       — grafik bo'yicha DAM kuni ishga chiqqan (keldi/kechikdi) — baza o'zi belgilaydi (trigger)
--  * attendance.help_section_id — qaysi uchastkaga yordamga chiqqan
--  * help_candidates / day_helpers / set_help / remove_help
--  * period_report — "help" (yordamga chiqqan kunlar) ustuni qo'shildi
-- 14-fayldan keyin, SQL Editor'da bir marta ishga tushiring. Qayta ishga tushirish xavfsiz.
begin;

do $$ begin
  if to_regproc('public.period_report') is null then
    raise exception 'Avval 14_davr_hisobot_reyting.sql faylini ishga tushiring';
  end if;
end $$;

alter table public.attendance add column if not exists is_help boolean not null default false;
alter table public.attendance add column if not exists help_section_id bigint references public.sections(id) on delete set null;

create or replace function public._attendance_set_help() returns trigger
language plpgsql set search_path = public as $$
begin
  new.is_help := coalesce((select not r.is_absence from public.reasons r where r.code = new.status), false)
                 and coalesce(public.emp_duty(new.employee_id, new.date), '') = 'dam';
  if not new.is_help and new.help_section_id is not null and tg_op = 'UPDATE' and new.status is distinct from old.status then
    new.help_section_id := null;
  end if;
  return new;
end $$;

drop trigger if exists attendance_set_help on public.attendance;
create trigger attendance_set_help before insert or update of status, employee_id, date on public.attendance
  for each row execute function public._attendance_set_help();

-- Kim yordamga chiqqanni kirita oladi: admin yoki shu uchastkaga biriktirilgan usta / smena ustasi / bo'linma boshlig'i
create or replace function public._can_help(p_section bigint, p_date date) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(case
    when public.is_admin() then true
    when public.my_role() not in ('usta','smena_ustasi','bolinma_boshligi') then false
    else p_section in (select public.my_section_ids())
         and not exists (select 1 from public.day_reports r where r.section_id = p_section and r.date = p_date and r.status = 'approved')
         and p_date <= (now() at time zone 'Asia/Tashkent')::date
         and p_date >= (now() at time zone 'Asia/Tashkent')::date - 7
  end, false)
$$;

-- Shu bo'limning boshqa uchastkalaridan, shu kuni dam olayotgan va hali belgilanmagan xodimlar
create or replace function public.help_candidates(p_section bigint, p_date date)
returns table(employee_id bigint, full_name text, tabel text, shift text, section_name text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public._can_help(p_section, p_date) then raise exception 'Ruxsat yo''q'; end if;
  return query
  select e.id, e.full_name, e.tabel, e.shift, public._sec_name(e.section_id)
  from public.employees e
  join public.sections s on s.id = e.section_id
  join public.sections me on me.id = p_section
  where e.active and e.section_id <> p_section and s.department_id = me.department_id
    and public.emp_duty(e.id, p_date) = 'dam'
    and not exists (select 1 from public.attendance a where a.employee_id = e.id and a.date = p_date)
    and not exists (select 1 from public.leaves l where l.employee_id = e.id and p_date between l.date_from and l.date_to)
  order by e.shift, e.full_name;
end $$;

-- Shu uchastkaga shu kuni yordamga chiqqanlar
create or replace function public.day_helpers(p_section bigint, p_date date)
returns table(employee_id bigint, full_name text, tabel text, shift text, section_name text, status text, late_hours numeric, note text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_admin() or p_section in (select public.my_section_ids()) or public.is_staff()) then raise exception 'Ruxsat yo''q'; end if;
  return query
  select e.id, e.full_name, e.tabel, e.shift, public._sec_name(e.section_id), a.status, a.late_hours, a.note
  from public.attendance a join public.employees e on e.id = a.employee_id
  where a.date = p_date and a.help_section_id = p_section
  order by e.shift, e.full_name;
end $$;

create or replace function public.set_help(p_section bigint, p_date date, p_employee bigint, p_shift_time text,
                                           p_late numeric default null, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_ex record; v_status text := case when coalesce(p_late, 0) > 0 then 'VAQT' else 'K' end;
begin
  if not public._can_help(p_section, p_date) then raise exception 'Ruxsat yo''q'; end if;
  if p_shift_time not in ('kunduzgi','tungi') then raise exception 'Smena vaqti noto''g''ri'; end if;
  if coalesce(p_late, 0) < 0 or coalesce(p_late, 0) > 24 then raise exception 'Kechikish 0 dan 24 gacha bo''lsin'; end if;
  select * into v_ex from public.attendance where employee_id = p_employee and date = p_date;
  if found and v_ex.help_section_id is distinct from p_section then raise exception 'Bu xodim shu kuni allaqachon belgilangan'; end if;
  if not found and not exists (select 1 from public.help_candidates(p_section, p_date) c where c.employee_id = p_employee) then
    raise exception 'Bu xodimni yordamga kiritib bo''lmaydi: shu kuni dam olmayapti yoki boshqa bo''limdan';
  end if;
  insert into public.attendance(date, employee_id, status, late_hours, note, shift_time, help_section_id)
  values (p_date, p_employee, v_status, case when v_status = 'VAQT' then p_late end, nullif(p_note, ''), p_shift_time, p_section)
  on conflict (employee_id, date) do update
    set status = excluded.status, late_hours = excluded.late_hours, note = excluded.note,
        shift_time = excluded.shift_time, help_section_id = excluded.help_section_id;
end $$;

create or replace function public.remove_help(p_section bigint, p_date date, p_employee bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public._can_help(p_section, p_date) then raise exception 'Ruxsat yo''q'; end if;
  delete from public.attendance where employee_id = p_employee and date = p_date and help_section_id = p_section;
end $$;

drop function if exists public.period_report(date, date);
create function public.period_report(p_from date, p_to date)
returns table(employee_id bigint, section_id bigint, marked int, present int, late int, late_hours numeric,
              absent int, unplanned int, night int, early int, early_hours numeric, hours numeric, codes jsonb, help int)
language plpgsql stable security definer set search_path = public as $$
declare v_w numeric := coalesce(nullif((select value from public.settings where key = 'work_hours'), '')::numeric, 11);
begin
  perform public._period_check(p_from, p_to);
  return query
  with vis as (
    select s.id from public.sections s
    where public.is_staff() or s.id in (select public.my_section_ids())
  ), att as (
    select a.employee_id, a.date, a.status, a.shift_time, coalesce(a.late_hours, 0) lh, a.is_help,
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
           sum(greatest(0, v_w - case when x.is_late then x.lh else 0 end - x.eh)) filter (where not x.is_absence) hours,
           count(*) filter (where x.is_help)::int help
    from att x group by x.employee_id
  ), cds as (
    select x.employee_id, jsonb_object_agg(x.status, x.c) codes
    from (select a2.employee_id, a2.status, count(*)::int c from att a2 group by 1, 2) x group by x.employee_id
  )
  select e.id, e.section_id, coalesce(g.marked, 0), coalesce(g.present, 0), coalesce(g.late, 0), coalesce(g.late_hours, 0),
         coalesce(g.absent, 0), coalesce(g.unplanned, 0), coalesce(g.night, 0), coalesce(g.early, 0), coalesce(g.early_hours, 0),
         round(coalesce(g.hours, 0), 1), coalesce(c.codes, '{}'::jsonb), coalesce(g.help, 0)
  from public.employees e
  left join agg g on g.employee_id = e.id
  left join cds c on c.employee_id = e.id
  where e.section_id in (select id from vis) and (e.active or g.employee_id is not null);
end $$;

revoke execute on function public._can_help(bigint, date), public.help_candidates(bigint, date), public.day_helpers(bigint, date),
  public.set_help(bigint, date, bigint, text, numeric, text), public.remove_help(bigint, date, bigint), public.period_report(date, date) from anon, public;
grant execute on function public.help_candidates(bigint, date), public.day_helpers(bigint, date),
  public.set_help(bigint, date, bigint, text, numeric, text), public.remove_help(bigint, date, bigint), public.period_report(date, date) to authenticated;

commit;

-- Migratsiya belgisi
do $$ begin if to_regclass('public.schema_migrations') is not null then insert into public.schema_migrations(version) values ('15') on conflict do nothing; end if; end $$;
