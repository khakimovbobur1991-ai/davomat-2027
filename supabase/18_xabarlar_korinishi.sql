-- 18: Telegram xabarlarini tartibli va ixcham ko'rinishga keltirish.
-- Faqat matn shakli o'zgaradi; ma'lumot va hisob-kitoblar o'sha-o'sha. Qayta ishga tushirish xavfsiz.
begin;

-- Yordamchi: uchastka nomidan "grafigi" so'zini olib tashlaydi ("B smena (UA grafigi)" -> "B smena (UA)")
create or replace function public._short_name(p text) returns text
language sql immutable as $$ select regexp_replace(coalesce(p, ''), '\s*grafigi', '', 'g') $$;

-- Yordamchi: bo'lim qatori: 🟢 UB — 25/27 (93%) · ❌ 2 · ⏱ 1 · 🆘 1 · abs 7.4%
create or replace function public._dep_line(p_name text, p_letters text, p_emp int, p_mark int, p_pres int,
  p_abs int, p_late int, p_help int, p_unpl int) returns text
language sql stable set search_path = public as $$
  select case when p_mark = 0 then '⚪ ' else case when 100.0 * p_pres / p_mark >= 95 then '🟢 ' when 100.0 * p_pres / p_mark >= 85 then '🟡 ' else '🔴 ' end end
    || '<b>' || public._h(p_name) || '</b>' || coalesce(' <i>(' || nullif(public._h(p_letters), '') || ')</i>', '')
    || case when p_mark = 0 then ' — hali belgilanmagan' else ' — ' || p_pres || '/' || p_mark || ' (' || round(100.0 * p_pres / p_mark)::int || '%)' end
    || case when p_abs > 0 then ' · ❌ ' || p_abs else '' end
    || case when p_late > 0 then ' · ⏱ ' || p_late else '' end
    || case when p_help > 0 then ' · 🆘 ' || p_help else '' end
    || case when p_unpl > 0 then ' · abs ' || public._abs_pct(p_unpl, p_pres) else '' end
    || case when p_mark > 0 and p_mark < p_emp then ' · ⚠️ ' || (p_emp - p_mark) || ' ta belgilanmagan' else '' end
$$;

-- Yordamchi: yakuniy "Jami" bloki
create or replace function public._tot_block(p_pres int, p_mark int, p_abs int, p_late int, p_unpl int, p_title text default 'Jami') returns text
language sql stable set search_path = public as $$
  select '📊 <b>' || p_title || ':</b> ' || p_pres || '/' || p_mark || ' keldi'
    || case when p_mark > 0 then ' (' || round(100.0 * p_pres / p_mark, 1) || '%)' else '' end || E'\n'
    || '❌ Kelmadi ' || p_abs || ' · ⏱ Kechikdi ' || p_late || E'\n'
    || '📉 <b>Absentizm:</b> ' || public._abs_pct(p_unpl, p_pres) || ' (rejasiz yo''qliklar: ' || p_unpl || ')'
$$;

-- Yordamchi: topshirmagan uchastkalar — bo'lim bo'yicha guruhlangan, bitta qatorda
create or replace function public._missing_block(p_date date, p_sections bigint[], p_duty text default null) returns text
language sql stable security definer set search_path = public as $$
  select '⚠️ <b>Topshirmaganlar (' || sum(c) || '):</b>' || E'\n' || string_agg('• ' || public._h(dep) || ': ' || names, E'\n' order by srt, dep)
  from (
    select d.name dep, d.sort srt, count(*) c, string_agg(public._h(public._short_name(s.name)), ', ' order by s.name) names
    from public.sections s join public.departments d on d.id = s.department_id
    where s.active and (p_sections is null or s.id = any(p_sections))
      and exists (select 1 from public.employees e where e.section_id = s.id and e.active
                  and (p_duty is null or coalesce(public.emp_duty(e.id, p_date),
                       (select a0.shift_time from public.attendance a0 where a0.employee_id = e.id and a0.date = p_date)) = p_duty))
      and not exists (select 1 from public.day_reports dr where dr.section_id = s.id and dr.date = p_date)
    group by d.id, d.name, d.sort) z
  having sum(c) > 0
$$;

-- Kunlik hisobot
create or replace function public._build_daily_report(p_date date, p_sections bigint[] default null) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  t text; r record; body text := ''; tot_emp int := 0; tot_mark int := 0; tot_pres int := 0; tot_late int := 0; tot_abs int := 0; tot_unpl int := 0; tot_help int := 0; tot_vac int := 0;
  missing text; streaks text; reasons text; v_streak int;
begin
  v_streak := coalesce(nullif((select value from public.settings where key = 'streak_days'), '')::int, 3);
  for r in
    select d.name dep, count(distinct e.id)::int emp, count(a.id)::int mark,
           (count(a.id) filter (where not rs.is_absence))::int pres,
           (count(a.id) filter (where rs.is_late))::int late,
           (count(a.id) filter (where rs.is_absence))::int abs,
           (count(a.id) filter (where rs.is_unplanned))::int unpl,
           (count(a.id) filter (where a.is_help))::int help,
           coalesce((select sum(greatest(0, s2.slots - (select count(*) from public.employees e2 where e2.section_id = s2.id and e2.active)))
                     from public.sections s2 where s2.department_id = d.id and s2.active and (p_sections is null or s2.id = any(p_sections))), 0)::int vac
    from public.departments d
    join public.sections s on s.department_id = d.id and s.active and (p_sections is null or s.id = any(p_sections))
    left join public.employees e on e.section_id = s.id and e.active
    left join public.attendance a on a.employee_id = e.id and a.date = p_date
    left join public.reasons rs on rs.code = a.status
    group by d.id, d.name, d.sort order by d.sort, d.name
  loop
    if r.emp = 0 and r.vac = 0 then continue; end if;
    body := body || public._dep_line(r.dep, null, r.emp, r.mark, r.pres, r.abs, r.late, r.help, r.unpl)
                 || case when r.vac > 0 then ' · 🪑 vakant ' || r.vac else '' end || E'\n';
    tot_vac := tot_vac + r.vac;
    tot_emp := tot_emp + r.emp; tot_mark := tot_mark + r.mark; tot_pres := tot_pres + r.pres;
    tot_late := tot_late + r.late; tot_abs := tot_abs + r.abs; tot_unpl := tot_unpl + r.unpl; tot_help := tot_help + r.help;
  end loop;
  if tot_emp = 0 then return null; end if;

  t := '📋 <b>' || public._h(coalesce((select nullif(value, '') from public.settings where key = 'company_name'), 'Davomat'))
       || '</b> — ' || to_char(p_date, 'DD.MM.YYYY')
       || case when p_sections is not null then E'\n<i>Sizning uchastkalaringiz</i>' else '' end || E'\n\n'
       || public._tot_block(tot_pres, tot_mark, tot_abs, tot_late, tot_unpl)
       || case when tot_help > 0 then E'\n🆘 Yordamga chiqqan: ' || tot_help else '' end
       || E'\n🪑 Vakant o''rinlar: ' || tot_vac
       || E'\n\n🏭 <b>Bo''limlar</b>\n' || body;

  select string_agg('• ' || public._h(rs.name_uz) || ' — ' || c, E'\n' order by c desc) into reasons
  from (select a.status, count(*) c from public.attendance a
        join public.employees e on e.id = a.employee_id and e.active
        where a.date = p_date and a.status <> 'K' and (p_sections is null or e.section_id = any(p_sections))
        group by a.status) x
  join public.reasons rs on rs.code = x.status;
  if reasons is not null then t := t || E'\n📝 <b>Sabablar</b>\n' || reasons || E'\n'; end if;

  missing := public._missing_block(p_date, p_sections, null);
  if missing is not null then t := t || E'\n' || missing || E'\n'; end if;

  select string_agg('• ' || public._h(x.full_name) || ' <i>(' || public._h(x.tabel) || ', ' || public._h(coalesce(x.section_name, '—')) || ')</i> — ' || x.days || ' kun', E'\n')
  into streaks from public.absence_streaks(v_streak) x
  where p_sections is null or exists (select 1 from public.employees e where e.id = x.employee_id and e.section_id = any(p_sections));
  if streaks is not null then
    t := t || E'\n🚨 <b>' || v_streak || '+ kun ketma-ket sababsiz kelmagan</b>' || E'\n' || streaks || E'\n';
  end if;
  return t;
end $$;

-- Smena hisoboti
create or replace function public._build_shift_report(p_date date, p_sections bigint[] default null) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  t text; blk record; r record; v_any boolean := false; v_body text; missing text;
  tot_mark int := 0; tot_pres int := 0; tot_late int := 0; tot_abs int := 0; tot_unpl int := 0;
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
      select d.name dep, string_agg(distinct em.shift, ', ') letters,
             count(distinct em.id)::int emp, count(a.id)::int mark,
             (count(a.id) filter (where not rs.is_absence))::int pres,
             (count(a.id) filter (where rs.is_late))::int late,
             (count(a.id) filter (where rs.is_absence))::int abs,
             (count(a.id) filter (where rs.is_unplanned))::int unpl,
             (count(a.id) filter (where a.is_help))::int help
      from em join public.sections s on s.id = em.section_id
      join public.departments d on d.id = s.department_id
      left join public.attendance a on a.employee_id = em.id and a.date = blk.d
      left join public.reasons rs on rs.code = a.status
      group by d.id, d.name, d.sort order by d.sort, d.name
    loop
      v_body := v_body || public._dep_line(r.dep, case when r.letters ~ ',' then null else r.letters end, r.emp, r.mark, r.pres, r.abs, r.late, r.help, r.unpl) || E'\n';
      b_emp := b_emp + r.emp; b_mark := b_mark + r.mark; b_pres := b_pres + r.pres;
      b_late := b_late + r.late; b_abs := b_abs + r.abs; b_unpl := b_unpl + r.unpl;
    end loop;
    if b_emp = 0 then continue; end if;
    v_any := true;
    missing := public._missing_block(blk.d, p_sections, blk.duty);
    t := t || E'\n<b>' || blk.title || '</b> · ' || to_char(blk.d, 'DD.MM') || E'\n' || v_body
         || '— keldi ' || b_pres || '/' || b_mark
         || case when b_mark > 0 then ' (' || round(100.0 * b_pres / b_mark, 1) || '%)' else '' end
         || ', kelmadi ' || b_abs || ', kechikdi ' || b_late || ', absentizm ' || public._abs_pct(b_unpl, b_pres) || E'\n'
         || coalesce(missing || E'\n', '');
    tot_mark := tot_mark + b_mark; tot_pres := tot_pres + b_pres;
    tot_late := tot_late + b_late; tot_abs := tot_abs + b_abs; tot_unpl := tot_unpl + b_unpl;
  end loop;
  if not v_any then return null; end if;
  t := t || E'\n' || public._tot_block(tot_pres, tot_mark, tot_abs, tot_late, tot_unpl, 'Ikki smena jami');
  return t;
end $$;

-- Eslatma (davomat topshirmagan belgilovchiga)
create or replace function public.send_personal_reminders(p_time text) returns int
language plpgsql security definer set search_path = public as $$
declare v_date date := (now() at time zone 'Asia/Tashkent')::date; r record; v_list text; n int := 0;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Ruxsat yo''q'; end if;
  if public._tg_token() is null then return 0; end if;
  for r in select p.id, p.role, p.shift, p.tg_chat_id from public.profiles p
           where p.active and p.tg_notify and p.tg_chat_id is not null and p.role in ('usta','smena_ustasi','muhandis') loop
    if r.role = 'muhandis' and coalesce((select c.shift_time from public.shift_calendar c
         where c.grafik = '3' and c.date = v_date and c.shift = r.shift), '') <> p_time then continue; end if;
    select string_agg('• ' || public._sec_name(x.id), E'\n' order by public._sec_name(x.id)) into v_list
    from public._profile_section_ids(r.id) x(id)
    where exists (select 1 from public.employees e where e.section_id = x.id and e.active)
      and not exists (select 1 from public.day_reports dr where dr.section_id = x.id and dr.date = v_date)
      and public._section_duty(x.id, v_date) = p_time;
    if v_list is null then continue; end if;
    perform public._tg_send_to(r.tg_chat_id::text,
      '⏰ <b>Eslatma</b> · ' || case when p_time = 'tungi' then '🌙 tungi' else '☀️ kunduzgi' end || ' smena, ' || to_char(v_date, 'DD.MM.YYYY')
      || E'\n\nDavomat hali topshirilmagan:\n' || v_list || E'\n\nIlovada «Davomat» bo''limiga kiring.', 'eslatma', r.id);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Topshirildi / tasdiqlandi xabarlarining qisqa natija qatori
create or replace function public._section_line(p_section bigint, p_date date) returns text
language sql stable security definer set search_path = public as $$
  select '✔️ keldi ' || count(a.id) filter (where not rs.is_absence) || '/' || count(distinct e.id)
         || case when count(a.id) filter (where rs.is_absence) > 0 then ' · ❌ ' || count(a.id) filter (where rs.is_absence) else '' end
         || case when count(a.id) filter (where rs.is_late) > 0 then ' · ⏱ ' || count(a.id) filter (where rs.is_late) else '' end
         || case when count(distinct e.id) > count(a.id) then ' · ⚠️ belgilanmagan ' || (count(distinct e.id) - count(a.id)) else '' end
         || ' · absentizm ' || public._abs_pct(count(a.id) filter (where rs.is_unplanned), count(a.id) filter (where not rs.is_absence))
  from public.employees e
  left join public.attendance a on a.employee_id = e.id and a.date = p_date
  left join public.reasons rs on rs.code = a.status
  where e.section_id = p_section and e.active
$$;

revoke execute on function public._short_name(text), public._dep_line(text, text, int, int, int, int, int, int, int),
  public._tot_block(int, int, int, int, int, text), public._missing_block(date, bigint[], text) from anon, public;

commit;

do $$ begin if to_regclass('public.schema_migrations') is not null then insert into public.schema_migrations(version) values ('18') on conflict do nothing; end if; end $$;
