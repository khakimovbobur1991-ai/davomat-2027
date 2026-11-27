-- DAVOMAT 2027 — 13: ishlagan soatlar, absentizm, 08:40 smena hisoboti, grafikni muhandislar kiritishi
--  * Tabel uchun ish kuni davomiyligi (standart 11 soat) — shift_end_times() orqali hamma o'qiydi
--  * Sabab kodlarida "rejasiz" belgisi (absentizm: P, BS, B, ?, A/ART, AP/APT, AS/AST)
--  * Absentizm = rejasiz yo'qliklar / (kelganlar + rejasiz yo'qliklar) — barcha hisobotlarda
--  * Har kuni 08:40 da: kechagi tungi + bugungi kunduzgi smena jamlangan hisoboti
--      admin, bo'lim boshlig'i — umumiy; bo'linma boshlig'i va smena ustasi — o'z uchastkalari
--  * Smena grafigini admin va muhandislar kiritadi; "Grafik tayyor" — hammaga Telegram xabari
-- 10, 11 va 12-fayllardan keyin, SQL Editor'da bir marta ishga tushiring. Qayta ishga tushirish xavfsiz.
begin;

do $$ begin
  if to_regproc('public.reschedule_telegram') is null or to_regclass('public.early_leaves') is null then
    raise exception 'Avval 10_telegram_bildirishnomalar.sql va 11_erta_ketish.sql fayllarini ishga tushiring';
  end if;
end $$;

-- 1) Sozlamalar
insert into public.settings(key, value) values ('work_hours', '11'), ('shift_report_time', '08:40')
on conflict (key) do nothing;

create or replace function public.shift_end_times() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'kunduzgi',   coalesce((select nullif(value, '') from public.settings where key = 'day_end_time'), '20:00'),
    'tungi',      coalesce((select nullif(value, '') from public.settings where key = 'night_end_time'), '08:00'),
    'work_hours', coalesce((select nullif(value, '') from public.settings where key = 'work_hours')::numeric, 11))
$$;
grant execute on function public.shift_end_times() to authenticated;

-- 2) Rejasiz yo'qliklar (absentizm)
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'reasons' and column_name = 'is_unplanned') then
    alter table public.reasons add column is_unplanned boolean not null default false;
    update public.reasons set is_unplanned = true where code in ('P','BS','B','?','A/ART','AP/APT','AS/AST');
  end if;
end $$;

-- "absentizm 3.2%" (maxraj: kelganlar + rejasiz yo'qliklar)
create or replace function public._abs_pct(p_unpl bigint, p_pres bigint) returns text
language sql immutable as $$
  select case when coalesce(p_unpl, 0) + coalesce(p_pres, 0) > 0
              then round(100.0 * coalesce(p_unpl, 0) / (coalesce(p_unpl, 0) + coalesce(p_pres, 0)), 1)::text || '%' else '—' end
$$;

-- 3) Bosh sahifa: uchastkalar kesimida rejasiz yo'qliklar ham
drop function if exists public.day_summary(date);
create function public.day_summary(p_date date)
returns table(section_id bigint, section_name text, department_id bigint, department_name text,
              usta_name text, slots int, employees int, marked int, present int, late int, absent int,
              report_status text, unplanned int)
language sql stable security definer set search_path = public as $$
  select s.id, s.name, d.id, d.name, coalesce(nullif(p.full_name,''), p.username),
         s.slots,
         count(e.id)::int,
         count(a.id)::int,
         count(a.id) filter (where r.is_absence = false)::int,
         count(a.id) filter (where r.is_late)::int,
         count(a.id) filter (where r.is_absence)::int,
         dr.status,
         count(a.id) filter (where r.is_unplanned)::int
  from public.sections s
  join public.departments d on d.id = s.department_id
  left join public.profiles p on p.id = s.usta_id
  left join public.employees e on e.section_id = s.id and e.active
  left join public.attendance a on a.employee_id = e.id and a.date = p_date
  left join public.reasons r on r.code = a.status
  left join public.day_reports dr on dr.section_id = s.id and dr.date = p_date
  where s.active
    and (public.is_staff() or s.id in (select public.my_section_ids()))
  group by s.id, s.name, d.id, d.name, p.full_name, p.username, s.slots, dr.status, d.sort
  order by d.sort, d.name, s.name
$$;
revoke execute on function public.day_summary(date) from anon, public;
grant execute on function public.day_summary(date) to authenticated;

-- 4) Uchastka qisqa natijasi (topshirildi/tasdiqlandi xabarlarida) — absentizm bilan
create or replace function public._section_line(p_section bigint, p_date date) returns text
language sql stable security definer set search_path = public as $$
  select 'keldi ' || count(a.id) filter (where not rs.is_absence) || '/' || count(distinct e.id)
         || case when count(a.id) filter (where rs.is_absence) > 0 then ' · kelmadi ' || count(a.id) filter (where rs.is_absence) else '' end
         || case when count(a.id) filter (where rs.is_late) > 0 then ' · kechikdi ' || count(a.id) filter (where rs.is_late) else '' end
         || case when count(distinct e.id) > count(a.id) then ' · belgilanmagan ' || (count(distinct e.id) - count(a.id)) else '' end
         || ' · absentizm ' || public._abs_pct(count(a.id) filter (where rs.is_unplanned), count(a.id) filter (where not rs.is_absence))
  from public.employees e
  left join public.attendance a on a.employee_id = e.id and a.date = p_date
  left join public.reasons rs on rs.code = a.status
  where e.section_id = p_section and e.active
$$;

-- 5) Kunlik hisobot — absentizm bilan (10-fayldagi funksiyaning yangilangan varianti)
create or replace function public._build_daily_report(p_date date, p_sections bigint[] default null) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  t text; r record; tot_emp int := 0; tot_mark int := 0; tot_pres int := 0; tot_late int := 0; tot_abs int := 0; tot_unpl int := 0;
  missing text; streaks text; reasons text; v_streak int;
begin
  v_streak := coalesce(nullif((select value from public.settings where key = 'streak_days'), '')::int, 3);
  t := '📋 <b>' || public._h(coalesce((select nullif(value, '') from public.settings where key = 'company_name'), 'Davomat'))
       || '</b> — ' || to_char(p_date, 'DD.MM.YYYY')
       || case when p_sections is not null then E'\n<i>Sizning uchastkalaringiz</i>' else '' end || E'\n\n';
  for r in
    select d.name dep, count(distinct e.id) emp, count(a.id) mark,
           count(a.id) filter (where not rs.is_absence) pres,
           count(a.id) filter (where rs.is_late) late,
           count(a.id) filter (where rs.is_absence) abs,
           count(a.id) filter (where rs.is_unplanned) unpl
    from public.departments d
    join public.sections s on s.department_id = d.id and s.active and (p_sections is null or s.id = any(p_sections))
    left join public.employees e on e.section_id = s.id and e.active
    left join public.attendance a on a.employee_id = e.id and a.date = p_date
    left join public.reasons rs on rs.code = a.status
    group by d.id, d.name, d.sort order by d.sort, d.name
  loop
    t := t || '▫️ <b>' || public._h(r.dep) || '</b>: ' || r.pres || '/' || r.mark
         || case when r.mark > 0 then ' (' || round(100.0 * r.pres / r.mark, 1) || '%)' else '' end
         || case when r.abs > 0 then ' · ❌ ' || r.abs else '' end
         || case when r.late > 0 then ' · ⏱ ' || r.late else '' end
         || case when r.mark > 0 then ' · abs. ' || public._abs_pct(r.unpl, r.pres) else '' end
         || case when r.mark < r.emp then ' · ⚠️ belgilanmagan ' || (r.emp - r.mark) else '' end
         || E'\n';
    tot_emp := tot_emp + r.emp; tot_mark := tot_mark + r.mark; tot_pres := tot_pres + r.pres;
    tot_late := tot_late + r.late; tot_abs := tot_abs + r.abs; tot_unpl := tot_unpl + r.unpl;
  end loop;
  if tot_emp = 0 then return null; end if;

  t := t || E'\n<b>Jami:</b> keldi ' || tot_pres || '/' || tot_mark
       || case when tot_mark > 0 then ' (' || round(100.0 * tot_pres / tot_mark, 1) || '%)' else '' end
       || ', kelmadi ' || tot_abs || ', kechikdi ' || tot_late || E'\n'
       || '📉 <b>Absentizm:</b> ' || public._abs_pct(tot_unpl, tot_pres) || ' (rejasiz yo''qliklar: ' || tot_unpl || E')\n';

  select string_agg('  • ' || public._h(rs.name_uz) || ': ' || c, E'\n' order by c desc) into reasons
  from (select a.status, count(*) c from public.attendance a
        join public.employees e on e.id = a.employee_id and e.active
        where a.date = p_date and a.status <> 'K' and (p_sections is null or e.section_id = any(p_sections))
        group by a.status) x
  join public.reasons rs on rs.code = x.status;
  if reasons is not null then t := t || E'\n<b>Sabablar:</b>\n' || reasons || E'\n'; end if;

  select string_agg('  • ' || public._sec_name(s.id) || coalesce(' (' || public._h(nullif(p.full_name, '')) || ')', ''), E'\n' order by public._sec_name(s.id)) into missing
  from public.sections s
  left join public.profiles p on p.id = s.usta_id
  where s.active and (p_sections is null or s.id = any(p_sections))
    and exists (select 1 from public.employees e where e.section_id = s.id and e.active)
    and not exists (select 1 from public.day_reports dr where dr.section_id = s.id and dr.date = p_date);
  if missing is not null then t := t || E'\n⚠️ <b>Topshirmagan uchastkalar:</b>\n' || missing || E'\n'; end if;

  select string_agg('  • ' || public._h(x.full_name) || ' (' || public._h(x.tabel) || ', ' || public._h(coalesce(x.section_name, '—')) || ') — ' || x.days || ' kun', E'\n')
  into streaks from public.absence_streaks(v_streak) x
  where p_sections is null or exists (select 1 from public.employees e where e.id = x.employee_id and e.section_id = any(p_sections));
  if streaks is not null then
    t := t || E'\n🚨 <b>Ketma-ket ' || v_streak || '+ kun sababsiz kelmaganlar:</b>' || E'\n' || streaks || E'\n';
  end if;
  return t;
end $$;

-- 6) Smena hisoboti: kechagi tungi + bugungi kunduzgi smena
--    Xodim shu kuni shu vaqtda ishlashi smena grafigidan olinadi (emp_duty)
create or replace function public._build_shift_report(p_date date, p_sections bigint[] default null) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  t text; blk record; r record; v_any boolean := false; v_body text; missing text;
  tot_emp int := 0; tot_mark int := 0; tot_pres int := 0; tot_late int := 0; tot_abs int := 0; tot_unpl int := 0;
  b_emp int; b_mark int; b_pres int; b_late int; b_abs int; b_unpl int;
begin
  t := '🔄 <b>Smena hisoboti</b> — ' || to_char(p_date, 'DD.MM.YYYY')
       || case when p_sections is not null then E'\n<i>Sizning uchastkalaringiz</i>' else '' end || E'\n';
  for blk in select * from (values (1, p_date - 1, 'tungi', '🌙 Tungi smena'), (2, p_date, 'kunduzgi', '☀️ Kunduzgi smena')) x(n, d, duty, title) order by n loop
    v_body := ''; b_emp := 0; b_mark := 0; b_pres := 0; b_late := 0; b_abs := 0; b_unpl := 0;
    for r in
      with em as (
        select e.id, e.section_id, e.shift from public.employees e
        join public.sections s on s.id = e.section_id and s.active
        where e.active and (p_sections is null or s.id = any(p_sections))
          and coalesce(public.emp_duty(e.id, blk.d),
                       (select a0.shift_time from public.attendance a0 where a0.employee_id = e.id and a0.date = blk.d)) = blk.duty)
      select d.name dep,
             string_agg(distinct em.shift, ', ') letters,
             count(distinct em.id) emp, count(a.id) mark,
             count(a.id) filter (where not rs.is_absence) pres,
             count(a.id) filter (where rs.is_late) late,
             count(a.id) filter (where rs.is_absence) abs,
             count(a.id) filter (where rs.is_unplanned) unpl
      from em join public.sections s on s.id = em.section_id
      join public.departments d on d.id = s.department_id
      left join public.attendance a on a.employee_id = em.id and a.date = blk.d
      left join public.reasons rs on rs.code = a.status
      group by d.id, d.name, d.sort order by d.sort, d.name
    loop
      v_body := v_body || '▫️ <b>' || public._h(r.dep) || '</b>' || coalesce(' (' || public._h(r.letters) || ')', '') || ': ' || r.pres || '/' || r.mark
           || case when r.mark > 0 then ' (' || round(100.0 * r.pres / r.mark, 1) || '%)' else '' end
           || case when r.abs > 0 then ' · ❌ ' || r.abs else '' end
           || case when r.late > 0 then ' · ⏱ ' || r.late else '' end
           || case when r.mark > 0 then ' · abs. ' || public._abs_pct(r.unpl, r.pres) else '' end
           || case when r.mark < r.emp then ' · ⚠️ belgilanmagan ' || (r.emp - r.mark) else '' end || E'\n';
      b_emp := b_emp + r.emp; b_mark := b_mark + r.mark; b_pres := b_pres + r.pres;
      b_late := b_late + r.late; b_abs := b_abs + r.abs; b_unpl := b_unpl + r.unpl;
    end loop;
    if b_emp = 0 then continue; end if;
    v_any := true;
    select string_agg('  • ' || public._sec_name(s.id), E'\n' order by public._sec_name(s.id)) into missing
    from public.sections s
    where s.active and (p_sections is null or s.id = any(p_sections))
      and exists (select 1 from public.employees e where e.section_id = s.id and e.active
                  and coalesce(public.emp_duty(e.id, blk.d),
                               (select a0.shift_time from public.attendance a0 where a0.employee_id = e.id and a0.date = blk.d)) = blk.duty)
      and not exists (select 1 from public.day_reports dr where dr.section_id = s.id and dr.date = blk.d);
    t := t || E'\n<b>' || blk.title || '</b> — ' || to_char(blk.d, 'DD.MM') || E'\n' || v_body
         || 'Jami: keldi ' || b_pres || '/' || b_mark
         || case when b_mark > 0 then ' (' || round(100.0 * b_pres / b_mark, 1) || '%)' else '' end
         || ', kelmadi ' || b_abs || ', kechikdi ' || b_late || ', absentizm ' || public._abs_pct(b_unpl, b_pres) || E'\n'
         || coalesce('⚠️ Topshirmagan:' || E'\n' || missing || E'\n', '');
    tot_emp := tot_emp + b_emp; tot_mark := tot_mark + b_mark; tot_pres := tot_pres + b_pres;
    tot_late := tot_late + b_late; tot_abs := tot_abs + b_abs; tot_unpl := tot_unpl + b_unpl;
  end loop;
  if not v_any then return null; end if;
  t := t || E'\n<b>Ikki smena jami:</b> keldi ' || tot_pres || '/' || tot_mark
       || case when tot_mark > 0 then ' (' || round(100.0 * tot_pres / tot_mark, 1) || '%)' else '' end
       || ', kelmadi ' || tot_abs || ', kechikdi ' || tot_late || E'\n'
       || '📉 <b>Absentizm:</b> ' || public._abs_pct(tot_unpl, tot_pres) || ' (rejasiz yo''qliklar: ' || tot_unpl || ')';
  return t;
end $$;

-- Ilovadan ko'rish uchun (admin / bo'lim boshlig'i — umumiy; qolganlar — o'z uchastkalari)
create or replace function public.build_shift_report(p_date date default null) returns text
language plpgsql stable security definer set search_path = public as $$
declare v_date date := coalesce(p_date, (now() at time zone 'Asia/Tashkent')::date);
begin
  if auth.uid() is null then raise exception 'Ruxsat yo''q'; end if;
  if public.my_role() in ('admin','bolim_boshligi') then return public._build_shift_report(v_date, null); end if;
  if public.my_role() in ('bolinma_boshligi','smena_ustasi') then
    return public._build_shift_report(v_date, array(select public._profile_section_ids(auth.uid())));
  end if;
  raise exception 'Ruxsat yo''q';
end $$;

-- Har kuni 08:40 (cron): bo'lim boshlig'i va admin — umumiy, bo'linma boshlig'i va smena ustasi — o'z uchastkalari
create or replace function public.send_shift_reports(p_date date default null) returns int
language plpgsql security definer set search_path = public as $$
declare v_date date := coalesce(p_date, (now() at time zone 'Asia/Tashkent')::date); r record; v_secs bigint[]; v_txt text; n int := 0;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Ruxsat yo''q'; end if;
  if public._tg_token() is null then return 0; end if;
  for r in select id, role, tg_chat_id from public.profiles
           where active and tg_notify and tg_chat_id is not null
             and role in ('admin','bolim_boshligi','bolinma_boshligi','smena_ustasi') loop
    v_secs := case when r.role in ('admin','bolim_boshligi') then null else array(select public._profile_section_ids(r.id)) end;
    if v_secs is not null and cardinality(v_secs) = 0 then continue; end if;
    v_txt := public._build_shift_report(v_date, v_secs);
    if v_txt is null then continue; end if;
    perform public._tg_send_to(r.tg_chat_id::text, v_txt, 'smena_hisobot', r.id);
    n := n + 1;
  end loop;
  return n;
end $$;

-- 7) Jadval: smena hisoboti ham (10-fayldagi funksiyaning yangilangan varianti)
create or replace function public.reschedule_telegram() returns text
language plpgsql security definer set search_path = public, cron as $$
declare v text; h int; m int; res text := ''; j record;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Ruxsat yo''q'; end if;
  perform cron.unschedule(jobid) from cron.job
    where jobname in ('davomat_report','davomat_reminder','davomat_remind_day','davomat_remind_night','davomat_shift_report');
  for j in select * from (values
      ('report_time',       'davomat_report',       'select public.send_daily_report()',                  'hisobot'),
      ('shift_report_time', 'davomat_shift_report', 'select public.send_shift_reports()',                 'smena hisoboti'),
      ('reminder_time',     'davomat_reminder',     'select public.send_reminder()',                      'guruhga eslatma'),
      ('remind_day_time',   'davomat_remind_day',   'select public.send_personal_reminders(''kunduzgi'')', 'kunduzgi eslatma'),
      ('remind_night_time', 'davomat_remind_night', 'select public.send_personal_reminders(''tungi'')',    'tungi eslatma')
    ) x(skey, job, cmd, label) loop
    v := (select value from public.settings where key = j.skey);
    if coalesce(v, '') ~ '^\d{1,2}:\d{2}$' then
      h := (split_part(v, ':', 1)::int - 5 + 24) % 24; m := split_part(v, ':', 2)::int;
      perform cron.schedule(j.job, format('%s %s * * *', m, h), j.cmd);
      res := res || j.label || ' ' || v || '; ';
    end if;
  end loop;
  return res;
end $$;

-- 8) Smena grafigi: admin va muhandislar
create or replace function public.can_edit_calendar() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('admin','muhandis'), false)
$$;
drop policy if exists cal_admin on public.shift_calendar;
drop policy if exists cal_edit on public.shift_calendar;
create policy cal_edit on public.shift_calendar for all to authenticated
  using (public.can_edit_calendar()) with check (public.can_edit_calendar());

create or replace function public.fill_shift_pattern(p_shift text, p_start date, p_pattern text, p_from date, p_to date, p_grafik text default '3')
returns int language plpgsql security definer set search_path = public as $$
declare d date; n int := 0; len int := length(p_pattern); idx int; ch text;
begin
  if not public.can_edit_calendar() then raise exception 'Ruxsat yo''q'; end if;
  if len = 0 or p_pattern !~ '^[KTDktd]+$' then raise exception 'Naqsh faqat K, T, D harflaridan iborat bo''lsin'; end if;
  if p_grafik not in ('3','2') then raise exception 'Grafik 3 yoki 2 bo''lsin'; end if;
  d := p_from;
  while d <= p_to loop
    idx := (((d - p_start) % len) + len) % len;
    ch := upper(substr(p_pattern, idx + 1, 1));
    insert into public.shift_calendar(grafik, date, shift, shift_time)
    values (p_grafik, d, p_shift, case ch when 'K' then 'kunduzgi' when 'T' then 'tungi' else 'dam' end)
    on conflict (grafik, date, shift) do update set shift_time = excluded.shift_time;
    n := n + 1; d := d + 1;
  end loop;
  return n;
end $$;

create or replace function public.continue_shift_calendar(p_month date, p_overwrite boolean default false)
returns int language plpgsql security definer set search_path = public as $$
declare
  m_start date := date_trunc('month', p_month)::date;
  m_end   date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  win_from date := m_start - 56;
  r record; p int; best int; ok boolean; cnt int; total int := 0; d date; v text;
begin
  if not public.can_edit_calendar() then raise exception 'Ruxsat yo''q'; end if;
  for r in select distinct grafik, shift from public.shift_calendar
           where date >= win_from and date < m_start order by 1, 2 loop
    best := null;
    for p in 1..28 loop
      select bool_and(a.shift_time = b.shift_time), count(*) into ok, cnt
      from public.shift_calendar a
      join public.shift_calendar b on b.grafik = a.grafik and b.shift = a.shift and b.date = a.date - p
      where a.grafik = r.grafik and a.shift = r.shift and a.date >= win_from and a.date < m_start;
      if ok and cnt >= p then best := p; exit; end if;
    end loop;
    if best is null then
      raise exception 'Smena % (% smenali): oldingi oy grafigida takrorlanuvchi naqsh topilmadi. Grafikni qo''lda to''ldiring.', r.shift, r.grafik;
    end if;
    d := m_start;
    while d <= m_end loop
      select shift_time into v from public.shift_calendar where grafik = r.grafik and shift = r.shift and date = d - best;
      if v is not null then
        if p_overwrite then
          insert into public.shift_calendar(grafik, date, shift, shift_time) values (r.grafik, d, r.shift, v)
          on conflict (grafik, date, shift) do update set shift_time = excluded.shift_time;
        else
          insert into public.shift_calendar(grafik, date, shift, shift_time) values (r.grafik, d, r.shift, v)
          on conflict (grafik, date, shift) do nothing;
        end if;
        total := total + 1;
      end if;
      d := d + 1;
    end loop;
  end loop;
  return total;
end $$;

-- Grafik qachon e'lon qilingan (hamma o'qiy oladi)
create or replace function public.calendar_published_at(p_month date) returns text
language sql stable security definer set search_path = public as $$
  select nullif(value, '') from public.settings where key = 'calendar_published_' || to_char(p_month, 'YYYY-MM')
$$;

-- "Grafik tayyor": to'liqligini tekshiradi va Telegram'ni ulagan hammaga xabar yuboradi
create or replace function public.publish_calendar(p_month date) returns int
language plpgsql security definer set search_path = public as $$
declare
  m_start date := date_trunc('month', p_month)::date;
  m_days int := extract(day from (date_trunc('month', p_month) + interval '1 month - 1 day'))::int;
  v_mon text := (array['Yanvar','Fevral','Mart','Aprel','May','Iyun','Iyul','Avgust','Sentabr','Oktabr','Noyabr','Dekabr'])[extract(month from p_month)::int]
                || ' ' || extract(year from p_month)::int;
  v_missing text; v_who text; v_base text; v_line text; r record; v_g text; v_sh text; n int := 0;
begin
  if not public.can_edit_calendar() then raise exception 'Ruxsat yo''q'; end if;
  select string_agg(x.sh || ' (' || x.g || ' smenali): ' || coalesce(c.days, 0) || '/' || m_days, ', ') into v_missing
  from (values ('3','A'),('3','B'),('3','D'),('2','A'),('2','B')) x(g, sh)
  left join (select grafik, shift, count(*)::int days from public.shift_calendar
             where date >= m_start and date < m_start + m_days group by 1, 2) c on c.grafik = x.g and c.shift = x.sh
  where coalesce(c.days, 0) < m_days;
  if v_missing is not null then raise exception 'Grafik to''liq emas: %', v_missing; end if;

  insert into public.settings(key, value) values ('calendar_published_' || to_char(m_start, 'YYYY-MM'), to_char(now() at time zone 'Asia/Tashkent', 'DD.MM.YYYY HH24:MI'))
  on conflict (key) do update set value = excluded.value;

  if public._tg_token() is null then return 0; end if;
  v_who := (select public._h(coalesce(nullif(full_name, ''), username)) from public.profiles where id = auth.uid());
  v_base := '📅 <b>' || v_mon || E'</b> smena grafigi tayyor' || coalesce(' (' || v_who || ')', '')
            || E'\nIlovadagi «Smena grafigi» bo''limida ko''ring.';
  for r in select p.id, p.role, p.shift, p.tg_chat_id from public.profiles p
           where p.active and p.tg_notify and p.tg_chat_id is not null and p.id is distinct from auth.uid() loop
    -- shaxsiy smena: muhandis / smena ustasi — profildagi smena; usta — uchastkasining smenasi
    v_g := null; v_sh := null; v_line := '';
    if r.role in ('muhandis','smena_ustasi') and r.shift is not null then
      v_sh := r.shift;
      select coalesce(s.grafik, '3') into v_g from public.profile_sections ps join public.sections s on s.id = ps.section_id
      where ps.profile_id = r.id and s.active and coalesce(s.grafik, '3') in ('3','2')
        and exists (select 1 from public.employees e where e.section_id = s.id and e.active and e.shift = r.shift)
      order by coalesce(s.grafik, '3') desc limit 1;
      v_g := coalesce(v_g, '3');
    elsif r.role = 'usta' then
      select coalesce(s.grafik, '3'), e.shift into v_g, v_sh
      from public.sections s join public.employees e on e.section_id = s.id and e.active and e.shift in ('A','B','D')
      where s.usta_id = r.id and s.active and coalesce(s.grafik, '3') in ('3','2')
      group by 1, 2 order by count(*) desc limit 1;
    end if;
    if v_sh is not null then
      select E'\n\nSizning smenangiz (' || v_sh || '): ☀️ kunduzgi ' || count(*) filter (where shift_time = 'kunduzgi')
             || ', 🌙 tungi ' || count(*) filter (where shift_time = 'tungi') || ', dam ' || count(*) filter (where shift_time = 'dam') || ' kun'
        into v_line
      from public.shift_calendar where grafik = v_g and shift = v_sh and date >= m_start and date < m_start + m_days;
    end if;
    perform public._tg_send_to(r.tg_chat_id::text, v_base || coalesce(v_line, ''), 'grafik', r.id);
    n := n + 1;
  end loop;
  return n;
end $$;

-- 9) Huquqlar
revoke execute on function public._abs_pct(bigint, bigint), public._build_shift_report(date, bigint[]), public.build_shift_report(date),
  public.send_shift_reports(date), public.can_edit_calendar(), public.calendar_published_at(date), public.publish_calendar(date),
  public.fill_shift_pattern(text, date, text, date, date, text), public.continue_shift_calendar(date, boolean) from anon, public;
grant execute on function public.build_shift_report(date), public.send_shift_reports(date), public.can_edit_calendar(),
  public.calendar_published_at(date), public.publish_calendar(date),
  public.fill_shift_pattern(text, date, text, date, date, text), public.continue_shift_calendar(date, boolean) to authenticated;

select public.reschedule_telegram() as jadval;

commit;

-- Migratsiya belgisi
do $$ begin if to_regclass('public.schema_migrations') is not null then insert into public.schema_migrations(version) values ('13') on conflict do nothing; end if; end $$;
