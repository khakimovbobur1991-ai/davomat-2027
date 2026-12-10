-- 19: smena almashtirish grafikka qo'llanadi; ta'til qoldig'i; oylik hisobot; tahlil (dinamika); kirish xavfsizligi; tashqi zaxira holati.
-- 17 va 18 dan keyin ishga tushiring. Qayta ishga tushirish xavfsiz.
begin;

do $$ begin
  if to_regclass('public.requests') is null then raise exception 'Avval 17_xavfsizlik_zaxira_sorovlar.sql faylini ishga tushiring'; end if;
end $$;

-- =====================================================================
--  A) SMENA ALMASHTIRISH GRAFIKKA QO'LLANADI
-- =====================================================================
create table if not exists public.shift_swaps (
  id          bigint generated always as identity primary key,
  date        date not null,
  employee_id bigint not null references public.employees(id) on delete cascade,
  duty        text not null check (duty in ('kunduzgi', 'tungi', 'dam')),
  request_id  bigint references public.requests(id) on delete cascade,
  created_at  timestamptz not null default now(),
  unique (date, employee_id)
);
create index if not exists shift_swaps_req_idx on public.shift_swaps(request_id);
alter table public.shift_swaps enable row level security;
drop policy if exists shift_swaps_admin_select on public.shift_swaps;
create policy shift_swaps_admin_select on public.shift_swaps for select to authenticated using (public.is_admin());
revoke all on public.shift_swaps from anon, authenticated;
grant select on public.shift_swaps to authenticated;

-- Grafik bo'yicha asl vaqt (almashtirishsiz)
create or replace function public._emp_duty_base(p_employee bigint, p_date date) returns text
language sql stable security definer set search_path = public as $$
  select case
    when e.shift in ('C','K') or coalesce(s.grafik, '3') = '1' then 'kunduzgi'
    else (select c.shift_time from public.shift_calendar c
          where c.grafik = coalesce(s.grafik, '3') and c.date = p_date and c.shift = e.shift)
  end
  from public.employees e left join public.sections s on s.id = e.section_id
  where e.id = p_employee
$$;

-- Xodim berilgan kuni qaysi vaqtda ishlaydi: avval almashtirish, keyin grafik
create or replace function public.emp_duty(p_employee bigint, p_date date) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select sw.duty from public.shift_swaps sw where sw.employee_id = p_employee and sw.date = p_date),
                  public._emp_duty_base(p_employee, p_date))
$$;

create or replace function public._apply_swap(r public.requests) returns void
language plpgsql security definer set search_path = public as $$
declare da text; db text;
begin
  da := public._emp_duty_base(r.employee_id, r.date_from);
  db := public._emp_duty_base(r.with_employee_id, r.date_from);
  if exists (select 1 from public.shift_swaps where date = r.date_from and employee_id in (r.employee_id, r.with_employee_id)) then
    raise exception 'Shu kunga almashtirish allaqachon qayd etilgan';
  end if;
  if da is null or db is null then raise exception 'Shu kun uchun smena grafigi kiritilmagan, almashtirib bo''lmaydi'; end if;
  if da = db then raise exception 'Ikkalasi ham shu kuni bir xil vaqtda ishlaydi, almashtirish shart emas'; end if;
  insert into public.shift_swaps(date, employee_id, duty, request_id) values
    (r.date_from, r.employee_id, db, r.id), (r.date_from, r.with_employee_id, da, r.id);
end $$;

create or replace function public._duty_uz(p text) returns text
language sql immutable as $$ select case p when 'kunduzgi' then '☀️ kunduzgi' when 'tungi' then '🌙 tungi' else '💤 dam' end $$;

create or replace function public.decide_request(p_id bigint, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r public.requests; v_prof uuid; v_txt text; v_a text; v_b text;
begin
  select * into r from public.requests where id = p_id;
  if not found or r.status <> 'pending' then raise exception 'So''rov topilmadi yoki allaqachon ko''rib chiqilgan'; end if;
  if not public._can_decide(r.employee_id) then raise exception 'Ruxsat yo''q'; end if;
  update public.requests set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid(), decided_at = now(),
         decision_note = nullif(btrim(coalesce(p_note, '')), '') where id = p_id;
  if p_approve and r.kind = 'tatil' then
    insert into public.leaves(employee_id, reason_code, date_from, date_to, note) values (r.employee_id, r.reason_code, r.date_from, r.date_to, 'So''rov #' || r.id);
  elsif p_approve and r.kind = 'almashtirish' then
    perform public._apply_swap(r);
    v_a := public._duty_uz(public.emp_duty(r.employee_id, r.date_from));
    v_b := public._duty_uz(public.emp_duty(r.with_employee_id, r.date_from));
  end if;
  v_txt := case when p_approve then '✅ <b>So''rovingiz tasdiqlandi</b>' else '❌ <b>So''rovingiz rad etildi</b>' end
    || E'\n\n' || case when r.kind = 'tatil' then '🏖️ Ta''til' else '🔄 Smena almashtirish' end
    || E'\n📅 ' || to_char(r.date_from, 'DD.MM.YYYY') || case when r.date_to <> r.date_from then ' – ' || to_char(r.date_to, 'DD.MM.YYYY') else '' end
    || case when v_a is not null then E'\n🕒 Siz shu kuni: ' || v_a else '' end
    || E'\n👤 ' || public._h(public._pname(auth.uid()))
    || coalesce(E'\n💬 ' || public._h(nullif(btrim(coalesce(p_note, '')), '')), '');
  for v_prof in select id from public.profiles where employee_id = r.employee_id loop
    perform public._task_notify(v_prof, v_txt, 'sorov');
  end loop;
  if p_approve and r.kind = 'almashtirish' then
    for v_prof in select id from public.profiles where employee_id = r.with_employee_id loop
      perform public._task_notify(v_prof, '🔄 <b>Smena almashtirildi</b>' || E'\n\n📅 ' || to_char(r.date_from, 'DD.MM.YYYY')
        || E'\n👤 ' || public._h((select full_name from public.employees where id = r.employee_id)) || ' bilan'
        || E'\n🕒 Siz shu kuni: ' || v_b, 'sorov');
    end loop;
  end if;
end $$;

-- Tasdiqlangan almashtirishni qaytarish (faqat bugun va undan keyingi kunlar uchun)
create or replace function public.revert_request(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r public.requests; v_prof uuid; v_txt text;
begin
  select * into r from public.requests where id = p_id;
  if not found or r.kind <> 'almashtirish' or r.status <> 'approved' then raise exception 'Qaytariladigan almashtirish topilmadi'; end if;
  if not public._can_decide(r.employee_id) then raise exception 'Ruxsat yo''q'; end if;
  if r.date_from < (now() at time zone 'Asia/Tashkent')::date then raise exception 'O''tgan kundagi almashtirishni qaytarib bo''lmaydi'; end if;
  delete from public.shift_swaps where request_id = p_id;
  update public.requests set status = 'cancelled', decision_note = trim(both ' ·' from coalesce(decision_note, '') || ' · almashtirish qaytarildi') where id = p_id;
  v_txt := '↩️ <b>Smena almashtirish bekor qilindi</b>' || E'\n📅 ' || to_char(r.date_from, 'DD.MM.YYYY') || E'\n👤 ' || public._h(public._pname(auth.uid()));
  for v_prof in select id from public.profiles where employee_id in (r.employee_id, r.with_employee_id) loop
    perform public._task_notify(v_prof, v_txt, 'sorov');
  end loop;
end $$;

-- Davomat kiritish sahifasi uchun: shu kundagi almashtirishlar
create or replace function public.day_swaps(p_date date) returns table(employee_id bigint, duty text, original text, with_name text)
language sql stable security definer set search_path = public as $$
  select sw.employee_id, sw.duty, public._emp_duty_base(sw.employee_id, p_date), ow.full_name
  from public.shift_swaps sw
  join public.employees e on e.id = sw.employee_id
  left join public.shift_swaps s2 on s2.request_id = sw.request_id and s2.employee_id <> sw.employee_id
  left join public.employees ow on ow.id = s2.employee_id
  where sw.date = p_date and auth.uid() is not null
    and (public.is_staff() or e.section_id in (select public.my_section_ids()))
$$;

-- =====================================================================
--  B) TA'TIL QOLDIG'I
-- =====================================================================
alter table public.reasons add column if not exists is_annual boolean not null default false;
update public.reasons set is_annual = true where code = 'TO' and not exists (select 1 from public.reasons where is_annual);
alter table public.employees add column if not exists leave_quota int;
alter table public.employees drop constraint if exists employees_leave_quota_check;
alter table public.employees add constraint employees_leave_quota_check check (leave_quota is null or leave_quota between 0 and 365);
insert into public.settings(key, value) values ('annual_leave_days', '21') on conflict (key) do nothing;

create or replace function public.leave_balances(p_employees bigint[]) returns table(employee_id bigint, quota int, used int, pending int, remaining int)
language plpgsql stable security definer set search_path = public as $$
declare v_def int := coalesce(nullif((select value from public.settings where key = 'annual_leave_days'), '')::int, 21);
        v_ys date := date_trunc('year', (now() at time zone 'Asia/Tashkent')::date)::date;
        v_ye date := (date_trunc('year', (now() at time zone 'Asia/Tashkent')::date) + interval '1 year - 1 day')::date;
        v_me bigint := (select p.employee_id from public.profiles p where p.id = auth.uid());
begin
  if auth.uid() is null then raise exception 'Ruxsat yo''q'; end if;
  return query
  select e.id, coalesce(e.leave_quota, v_def),
         coalesce((select sum(greatest(0, least(l.date_to, v_ye) - greatest(l.date_from, v_ys) + 1)) from public.leaves l
                   join public.reasons r on r.code = l.reason_code and r.is_annual where l.employee_id = e.id), 0)::int,
         coalesce((select sum(greatest(0, least(q.date_to, v_ye) - greatest(q.date_from, v_ys) + 1)) from public.requests q
                   join public.reasons r on r.code = q.reason_code and r.is_annual
                   where q.employee_id = e.id and q.kind = 'tatil' and q.status = 'pending'), 0)::int,
         (coalesce(e.leave_quota, v_def) - coalesce((select sum(greatest(0, least(l.date_to, v_ye) - greatest(l.date_from, v_ys) + 1)) from public.leaves l
                   join public.reasons r on r.code = l.reason_code and r.is_annual where l.employee_id = e.id), 0))::int
  from public.employees e
  where e.id = any(p_employees) and (public.is_admin() or e.id = v_me or public._can_decide(e.id));
end $$;

-- =====================================================================
--  C) OYLIK HISOBOT (Telegram)
-- =====================================================================
create or replace function public._month_uz(p date) returns text
language sql immutable as $$
  select (array['Yanvar','Fevral','Mart','Aprel','May','Iyun','Iyul','Avgust','Sentabr','Oktabr','Noyabr','Dekabr'])[extract(month from p)::int] || ' ' || extract(year from p)::int
$$;

create or replace function public._abs_num(p_unpl bigint, p_pres bigint) returns numeric
language sql immutable as $$
  select case when coalesce(p_unpl, 0) + coalesce(p_pres, 0) > 0 then round(100.0 * coalesce(p_unpl, 0) / (coalesce(p_unpl, 0) + coalesce(p_pres, 0)), 1) end
$$;

create or replace function public._build_monthly_report(p_month date, p_sections bigint[] default null) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  v_from date := date_trunc('month', p_month)::date; v_to date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  v_pf date := (date_trunc('month', p_month) - interval '1 month')::date; v_pt date := (date_trunc('month', p_month) - interval '1 day')::date;
  t text; r record; body text := ''; reasons text; top text;
  m_mark int; m_pres int; m_late int; m_abs int; m_unpl int; p_unpl int; p_pres int; cur numeric; prev numeric; trend text;
begin
  select count(*)::int, (count(*) filter (where not rs.is_absence))::int, (count(*) filter (where rs.is_late))::int,
         (count(*) filter (where rs.is_absence))::int, (count(*) filter (where rs.is_unplanned))::int
    into m_mark, m_pres, m_late, m_abs, m_unpl
  from public.attendance a join public.employees e on e.id = a.employee_id join public.reasons rs on rs.code = a.status
  where a.date between v_from and v_to and (p_sections is null or e.section_id = any(p_sections));
  if m_mark = 0 then return null; end if;
  select (count(*) filter (where rs.is_unplanned))::int, (count(*) filter (where not rs.is_absence))::int into p_unpl, p_pres
  from public.attendance a join public.employees e on e.id = a.employee_id join public.reasons rs on rs.code = a.status
  where a.date between v_pf and v_pt and (p_sections is null or e.section_id = any(p_sections));
  cur := public._abs_num(m_unpl, m_pres); prev := public._abs_num(p_unpl, p_pres);
  trend := case when cur is null or prev is null then ''
                when cur < prev then ' ⬇️ o''tgan oydagi ' || prev || '% dan kam'
                when cur > prev then ' ⬆️ o''tgan oydagi ' || prev || '% dan ko''p'
                else ' ➡️ o''tgan oy bilan bir xil' end;

  for r in
    select d.name dep, count(a.id)::int mark, (count(a.id) filter (where not rs.is_absence))::int pres,
           (count(a.id) filter (where rs.is_absence))::int abs, (count(a.id) filter (where rs.is_late))::int late,
           (count(a.id) filter (where rs.is_unplanned))::int unpl
    from public.departments d
    join public.sections s on s.department_id = d.id and (p_sections is null or s.id = any(p_sections))
    join public.employees e on e.section_id = s.id
    join public.attendance a on a.employee_id = e.id and a.date between v_from and v_to
    join public.reasons rs on rs.code = a.status
    group by d.id, d.name, d.sort order by d.sort, d.name
  loop
    body := body || case when coalesce(public._abs_num(r.unpl, r.pres), 0) < 3 then '🟢 ' when public._abs_num(r.unpl, r.pres) < 6 then '🟡 ' else '🔴 ' end
         || '<b>' || public._h(r.dep) || '</b> — absentizm ' || public._abs_pct(r.unpl, r.pres)
         || ' · ❌ ' || r.abs || case when r.late > 0 then ' · ⏱ ' || r.late else '' end || E'\n';
  end loop;

  select string_agg('• ' || public._h(rs.name_uz) || ' — ' || x.c, E'\n' order by x.c desc) into reasons
  from (select a.status, count(*) c from public.attendance a join public.employees e on e.id = a.employee_id
        where a.date between v_from and v_to and a.status <> 'K' and a.status <> 'VAQT' and (p_sections is null or e.section_id = any(p_sections))
        group by a.status order by count(*) desc limit 5) x
  join public.reasons rs on rs.code = x.status;

  select string_agg('• ' || public._h(z.full_name) || ' <i>(' || public._h(z.tabel) || ')</i> — ' || z.c || ' kun', E'\n' order by z.c desc) into top
  from (select e.full_name, e.tabel, count(*) c from public.attendance a join public.employees e on e.id = a.employee_id
        join public.reasons rs on rs.code = a.status and rs.is_unplanned
        where a.date between v_from and v_to and (p_sections is null or e.section_id = any(p_sections))
        group by e.id, e.full_name, e.tabel order by count(*) desc limit 5) z;

  t := '📅 <b>Oylik hisobot</b> — ' || public._month_uz(v_from)
       || case when p_sections is not null then E'\n<i>Sizning uchastkalaringiz</i>' else '' end || E'\n\n'
       || '📊 <b>Jami:</b> ' || m_pres || '/' || m_mark || ' keldi (' || round(100.0 * m_pres / m_mark, 1) || E'%)\n'
       || '❌ Kelmadi ' || m_abs || ' · ⏱ Kechikdi ' || m_late || E'\n'
       || '📉 <b>Absentizm:</b> ' || public._abs_pct(m_unpl, m_pres) || trend || E'\n\n'
       || '🏭 <b>Bo''limlar</b>' || E'\n' || body;
  if reasons is not null then t := t || E'\n📝 <b>Eng ko''p sabablar</b>\n' || reasons || E'\n'; end if;
  if top is not null then t := t || E'\n🚨 <b>Eng ko''p sababsiz yo''qlik</b>\n' || top || E'\n'; end if;
  return t;
end $$;

create or replace function public.send_monthly_report(p_month date default null) returns int
language plpgsql security definer set search_path = public as $$
declare v_m date := coalesce(p_month, (date_trunc('month', (now() at time zone 'Asia/Tashkent')::date) - interval '1 month')::date);
        r record; v_secs bigint[]; v_txt text; n int := 0;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Ruxsat yo''q'; end if;
  if public._tg_token() is null then return 0; end if;
  for r in select id, role, tg_chat_id from public.profiles
           where active and tg_notify and tg_chat_id is not null and role in ('admin','bolim_boshligi','bolinma_boshligi') loop
    v_secs := case when r.role in ('admin','bolim_boshligi') then null else array(select public._profile_section_ids(r.id)) end;
    if v_secs is not null and cardinality(v_secs) = 0 then continue; end if;
    v_txt := public._build_monthly_report(v_m, v_secs);
    if v_txt is null then continue; end if;
    perform public._tg_send_to(r.tg_chat_id::text, v_txt, 'oylik_hisobot', r.id);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Admin o'ziga o'tgan oy hisobotini sinov uchun yuboradi
create or replace function public.tg_test_monthly() returns bigint
language plpgsql security definer set search_path = public as $$
declare p record; v_txt text; v_m date := (date_trunc('month', (now() at time zone 'Asia/Tashkent')::date) - interval '1 month')::date;
begin
  select * into p from public.profiles where id = auth.uid();
  if p.tg_chat_id is null then raise exception 'Telegram ulanmagan'; end if;
  v_txt := public._build_monthly_report(v_m, case when p.role in ('admin','bolim_boshligi') then null else array(select public._profile_section_ids(p.id)) end);
  if v_txt is null then raise exception 'O''tgan oy uchun davomat ma''lumoti yo''q'; end if;
  return public._tg_send_to(p.tg_chat_id::text, v_txt, 'oylik_hisobot', p.id);
end $$;

create or replace function public.schedule_monthly() returns void
language plpgsql security definer set search_path = public, cron as $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'davomat_monthly';
  perform cron.schedule('davomat_monthly', '0 4 1 * *', 'select public.send_monthly_report()');   -- har oyning 1-kuni 04:00 UTC = 09:00 Toshkent
end $$;

-- =====================================================================
--  D) TAHLIL: bo'limlar bo'yicha dinamika
-- =====================================================================
create or replace function public.trend_report(p_from date, p_to date, p_bucket text default 'week')
returns table(bucket date, dep text, dep_sort int, marked int, present int, late int, absent int, unplanned int)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._period_check(p_from, p_to);
  if p_bucket not in ('week', 'month') then raise exception 'Davr turi noto''g''ri'; end if;
  return query
  select date_trunc(p_bucket, a.date)::date, d.name, d.sort, count(*)::int,
         (count(*) filter (where not rs.is_absence))::int, (count(*) filter (where rs.is_late))::int,
         (count(*) filter (where rs.is_absence))::int, (count(*) filter (where rs.is_unplanned))::int
  from public.attendance a
  join public.employees e on e.id = a.employee_id
  join public.sections s on s.id = e.section_id and (public.is_staff() or s.id in (select public.my_section_ids()))
  join public.departments d on d.id = s.department_id
  join public.reasons rs on rs.code = a.status
  where a.date between p_from and p_to
  group by 1, d.id, d.name, d.sort order by 1, d.sort;
end $$;

-- =====================================================================
--  E) KIRISH XAVFSIZLIGI
-- =====================================================================
alter table public.profiles add column if not exists last_login_at timestamptz;
alter table public.profiles add column if not exists sec_alert_at timestamptz;
create table if not exists public.login_attempts (
  id       bigint generated always as identity primary key,
  username text not null,
  at       timestamptz not null default now()
);
create index if not exists login_attempts_idx on public.login_attempts(username, at desc);
alter table public.login_attempts enable row level security;
revoke all on public.login_attempts from anon, authenticated;

-- Noto'g'ri parol urinishi qayd etiladi. Eslatma: bu funksiyani brauzer chaqiradi, shuning uchun u faqat kuzatuv va ogohlantirish uchun.
create or replace function public.log_login_failure(p_username text) returns void
language plpgsql security definer set search_path = public as $$
declare u text := lower(btrim(coalesce(p_username, ''))); v_cnt int; v_prof public.profiles; a record;
begin
  if u = '' or length(u) > 60 then return; end if;
  if (select count(*) from public.login_attempts where at > now() - interval '1 hour') >= 500 then return; end if;
  insert into public.login_attempts(username) values (u);
  if random() < 0.02 then delete from public.login_attempts where at < now() - interval '30 days'; end if;
  select * into v_prof from public.profiles where lower(username) = u and active;
  if not found then return; end if;
  select count(*) into v_cnt from public.login_attempts where username = u and at > now() - interval '15 minutes';
  if v_cnt >= 5 and (v_prof.sec_alert_at is null or v_prof.sec_alert_at < now() - interval '1 hour') then
    update public.profiles set sec_alert_at = now() where id = v_prof.id;
    for a in select id from public.profiles where role = 'admin' and active loop
      perform public._task_notify(a.id, '⚠️ <b>Xavfsizlik ogohlantirishi</b>' || E'\n\n👤 ' || public._h(coalesce(nullif(v_prof.full_name, ''), v_prof.username))
        || ' (' || public._h(v_prof.username) || E') hisobiga oxirgi 15 daqiqada ' || v_cnt || ' marta noto''g''ri parol kiritildi.'
        || E'\n\nBu o''zi bo''lmasa, Foydalanuvchilar bo''limida parolni yangilang.', 'xavfsizlik');
    end loop;
  end if;
exception when others then null;
end $$;

create or replace function public.touch_login() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  update public.profiles set last_login_at = now() where id = auth.uid();
  delete from public.login_attempts where username = (select lower(username) from public.profiles where id = auth.uid());
end $$;

create or replace function public.security_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Ruxsat yo''q'; end if;
  return jsonb_build_object(
    'failed', coalesce((select jsonb_agg(x order by x.cnt desc) from (
        select la.username, count(*)::int cnt, max(la.at) last_at from public.login_attempts la
        where la.at > now() - interval '7 days' group by la.username having count(*) >= 3 order by count(*) desc limit 10) x), '[]'::jsonb),
    'inactive', coalesce((select jsonb_agg(y order by y.last_login_at nulls first) from (
        select p.username, p.full_name, p.last_login_at from public.profiles p
        where p.active and (p.last_login_at is null or p.last_login_at < now() - interval '45 days') order by p.last_login_at nulls first limit 20) y), '[]'::jsonb));
end $$;

-- =====================================================================
--  F) ZAXIRA: ko'proq jadval, tashqi zaxira holati
-- =====================================================================
create or replace function public.make_backup(p_kind text default 'qo''lda') returns bigint
language plpgsql security definer set search_path = public as $$
declare t text; v jsonb; res jsonb := '{}'::jsonb; v_id bigint; v_txt text;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Ruxsat yo''q'; end if;
  foreach t in array array['departments','sections','employees','profiles','profile_sections','reasons','attendance','day_reports','leaves',
                           'shift_calendar','early_leaves','employee_awards','employee_uniforms','tasks','task_assignees','task_comments','requests','shift_swaps','settings'] loop
    if to_regclass('public.' || t) is not null then
      execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x', t) into v;
      res := res || jsonb_build_object(t, v);
    end if;
  end loop;
  v_txt := (jsonb_build_object('app', 'Davomat 2027', 'created_at', now(), 'created_by', 'server', 'tables', res))::text;
  insert into public.db_backups(kind, bytes, data) values (p_kind, length(v_txt), v_txt::jsonb) returning id into v_id;
  delete from public.db_backups where id not in (select id from public.db_backups order by id desc limit 8);
  return v_id;
end $$;

create or replace function public.backup_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Ruxsat yo''q'; end if;
  return jsonb_build_object(
    'last_any', (select max(created_at) from public.db_backups),
    'last_external', (select max(created_at) from public.db_backups where kind = 'github'));
end $$;

-- «Xavfsizlik» va «oylik hisobot» xabarlari guruhlari
create or replace function public._tg_group(p_kind text) returns text
language sql immutable as $$
  select case
    when p_kind in ('hisobot', 'smena_hisobot', 'guruh', 'oylik_hisobot') then 'hisobot'
    when p_kind in ('eslatma') then 'eslatma'
    when p_kind in ('vazifa', 'vazifa_eslatma') then 'vazifa'
    when p_kind in ('topshirildi', 'tasdiqlandi', 'erta_ketish', 'grafik', 'sorov') then 'jarayon'
    else 'tizim' end
$$;

-- Huquqlar
revoke execute on function public._emp_duty_base(bigint, date), public._apply_swap(public.requests), public._duty_uz(text),
  public.decide_request(bigint, boolean, text), public.revert_request(bigint), public.day_swaps(date), public.leave_balances(bigint[]),
  public._month_uz(date), public._abs_num(bigint, bigint), public._build_monthly_report(date, bigint[]), public.send_monthly_report(date),
  public.tg_test_monthly(), public.schedule_monthly(), public.trend_report(date, date, text),
  public.log_login_failure(text), public.touch_login(), public.security_overview(), public.make_backup(text), public.backup_status(),
  public._tg_group(text) from anon, public;
grant execute on function public.decide_request(bigint, boolean, text), public.revert_request(bigint), public.day_swaps(date),
  public.leave_balances(bigint[]), public.tg_test_monthly(), public.trend_report(date, date, text),
  public.touch_login(), public.security_overview(), public.make_backup(text), public.backup_status() to authenticated;
grant execute on function public.log_login_failure(text) to anon, authenticated;

select public.schedule_monthly();

commit;

do $$ begin if to_regclass('public.schema_migrations') is not null then insert into public.schema_migrations(version) values ('19') on conflict do nothing; end if; end $$;
