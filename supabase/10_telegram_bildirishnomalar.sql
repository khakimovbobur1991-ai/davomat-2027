-- DAVOMAT 2027 — Telegram bildirishnomalari (2-versiya)
--  * Yuborish natijalari jurnali: Telegram xatosi ilovada ko'rinadi (chat not found, bot was kicked ...)
--  * Har bir foydalanuvchi o'z Telegram'ini ulaydi (Mini App imzosi tekshiriladi)
--  * Ustalar / muhandislar / smena ustalariga: topshirilmagan uchastkalar eslatmasi (kunduzgi va tungi alohida)
--  * Rahbarlarga: kun topshirilganda va tasdiqlanganda xabar
--  * Har bir rahbarga: faqat o'z uchastkalari bo'yicha kunlik hisobot
-- 02_telegram.sql va 09 dan keyin, SQL Editor'da bir marta ishga tushiring. Qayta ishga tushirish xavfsiz.
begin;

do $$ begin
  if to_regproc('public._tg_token') is null then
    raise exception 'Avval 02_telegram.sql faylini ishga tushiring, keyin bu faylni qayta ishga tushiring';
  end if;
end $$;

create extension if not exists pgcrypto with schema extensions;

-- 1) Foydalanuvchining Telegram'i
alter table public.profiles add column if not exists tg_chat_id bigint;
alter table public.profiles add column if not exists tg_notify boolean not null default true;
alter table public.profiles add column if not exists tg_linked_at timestamptz;

-- tg_chat_id ni faqat admin yoki link_telegram() o'zgartiradi
create or replace function public.protect_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() and auth.uid() is not null then
    if new.role is distinct from old.role or new.active is distinct from old.active
       or new.username is distinct from old.username or new.shift is distinct from old.shift then
      raise exception 'Ruxsat yo''q';
    end if;
    if new.tg_chat_id is distinct from old.tg_chat_id
       and coalesce(current_setting('davomat.tg_link', true), '') <> '1' then
      raise exception 'Ruxsat yo''q';
    end if;
  end if;
  return new;
end $$;

-- 2) Yuborishlar jurnali
create table if not exists public.tg_log (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  kind        text not null,
  chat_id     text not null,
  profile_id  uuid references public.profiles(id) on delete set null,
  request_id  bigint
);
create index if not exists tg_log_at_idx on public.tg_log(created_at desc);
alter table public.tg_log enable row level security;
drop policy if exists tg_log_admin on public.tg_log;
create policy tg_log_admin on public.tg_log for select to authenticated using (public.is_admin());
grant select on public.tg_log to authenticated;

-- 3) Istalgan chatga yuborish (uzun matn 4096 belgidan bo'laklarga bo'linadi)
create or replace function public._tg_send_to(p_chat text, p_text text, p_kind text default 'xabar', p_profile uuid default null)
returns bigint language plpgsql security definer set search_path = public, net as $$
declare v_token text := public._tg_token(); v_rest text := p_text; v_part text; v_cut int; v_req bigint;
begin
  if v_token is null or coalesce(p_chat, '') = '' or coalesce(p_text, '') = '' then return null; end if;
  while length(v_rest) > 0 loop
    if length(v_rest) <= 3900 then v_part := v_rest; v_rest := '';
    else
      v_cut := 3900 - position(E'\n' in reverse(left(v_rest, 3900)));
      if v_cut < 1000 then v_cut := 3900; end if;
      v_part := left(v_rest, v_cut); v_rest := substr(v_rest, v_cut + 1);
    end if;
    v_req := net.http_post(
      url     := 'https://api.telegram.org/bot' || v_token || '/sendMessage',
      body    := jsonb_build_object('chat_id', p_chat, 'text', v_part, 'parse_mode', 'HTML', 'disable_web_page_preview', true),
      headers := '{"Content-Type":"application/json"}'::jsonb);
    insert into public.tg_log(kind, chat_id, profile_id, request_id) values (p_kind, p_chat, p_profile, v_req);
  end loop;
  return v_req;
end $$;

-- Guruhga yuborish (eski funksiya, endi jurnal bilan)
create or replace function public._tg_send(p_text text) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_chat text := (select value from public.settings where key = 'telegram_chat_id');
begin
  if public._tg_token() is null or coalesce(v_chat, '') = '' then
    raise exception 'Telegram sozlanmagan: token yoki chat ID yo''q';
  end if;
  return public._tg_send_to(v_chat, p_text, 'guruh');
end $$;

-- 4) Oxirgi yuborishlar va Telegram javobi (admin uchun)
create or replace function public.telegram_status(p_limit int default 30)
returns table(created_at timestamptz, kind text, chat_id text, who text, ok boolean, status_code int, error text)
language plpgsql security definer set search_path = public, net as $$
declare r record; v_new text;
begin
  if not public.is_admin() then raise exception 'Ruxsat yo''q'; end if;
  -- guruh supergroup'ga aylangan bo'lsa — yangi chat ID ni avtomatik yozib qo'yamiz
  for r in select l.chat_id, (x.content::jsonb -> 'parameters' ->> 'migrate_to_chat_id') as new_id
           from public.tg_log l join net._http_response x on x.id = l.request_id
           where l.kind = 'guruh' and x.content like '%migrate_to_chat_id%' order by l.id desc limit 1 loop
    if r.new_id is not null and r.chat_id = (select value from public.settings where key = 'telegram_chat_id') then
      update public.settings set value = r.new_id where key = 'telegram_chat_id';
    end if;
  end loop;
  return query
    select l.created_at, l.kind, l.chat_id, coalesce(p.full_name, p.username),
           case when x.id is null then null when x.content like '{%' then coalesce((x.content::jsonb ->> 'ok')::boolean, false) else false end,
           x.status_code,
           coalesce(x.error_msg, case when x.content is not null and x.content like '{%' then x.content::jsonb ->> 'description' end)
    from public.tg_log l
    left join net._http_response x on x.id = l.request_id
    left join public.profiles p on p.id = l.profile_id
    order by l.id desc limit p_limit;
end $$;

-- 5) URL-decode (Telegram initData uchun)
create or replace function public._urldecode(p text) returns text
language plpgsql immutable as $$
declare r bytea := ''::bytea; i int := 1; n int := length(p); c text;
begin
  while i <= n loop
    c := substr(p, i, 1);
    if c = '%' and i + 2 <= n then r := r || decode(substr(p, i + 1, 2), 'hex'); i := i + 3;
    elsif c = '+' then r := r || convert_to(' ', 'UTF8'); i := i + 1;
    else r := r || convert_to(c, 'UTF8'); i := i + 1;
    end if;
  end loop;
  return convert_from(r, 'UTF8');
end $$;

-- 6) Telegram'ni ulash: Mini App initData imzosi bot tokeni bilan tekshiriladi
create or replace function public.link_telegram(p_init_data text) returns bigint
language plpgsql security definer set search_path = public, extensions as $$
declare v_token text := public._tg_token(); v_hash text; v_check text; v_calc text; v_user jsonb; v_auth bigint; v_chat bigint;
begin
  if auth.uid() is null then raise exception 'Ruxsat yo''q'; end if;
  if v_token is null then raise exception 'Bot tokeni kiritilmagan (Sozlamalar)'; end if;
  select public._urldecode(substr(kv, 6)) into v_hash from unnest(string_to_array(p_init_data, '&')) kv where kv like 'hash=%';
  select string_agg(public._urldecode(split_part(kv, '=', 1)) || '=' || public._urldecode(substr(kv, position('=' in kv) + 1)), E'\n'
                    order by public._urldecode(split_part(kv, '=', 1)))
    into v_check from unnest(string_to_array(p_init_data, '&')) kv where kv not like 'hash=%' and kv <> '';
  v_calc := encode(hmac(convert_to(v_check, 'UTF8'), hmac(convert_to(v_token, 'UTF8'), convert_to('WebAppData', 'UTF8'), 'sha256'), 'sha256'), 'hex');
  if v_hash is null or v_calc <> lower(v_hash) then raise exception 'Telegram imzosi noto''g''ri'; end if;
  select public._urldecode(substr(kv, 11))::bigint into v_auth from unnest(string_to_array(p_init_data, '&')) kv where kv like 'auth_date=%';
  if v_auth is null or extract(epoch from now()) - v_auth > 86400 then raise exception 'Telegram ma''lumoti eskirgan, ilovani qayta oching'; end if;
  select public._urldecode(substr(kv, 6))::jsonb into v_user from unnest(string_to_array(p_init_data, '&')) kv where kv like 'user=%';
  v_chat := (v_user ->> 'id')::bigint;
  if v_chat is null then raise exception 'Telegram foydalanuvchisi aniqlanmadi'; end if;
  -- bitta Telegram — bitta login
  perform set_config('davomat.tg_link', '1', true);
  update public.profiles set tg_chat_id = null where tg_chat_id = v_chat and id <> auth.uid();
  update public.profiles set tg_chat_id = v_chat, tg_linked_at = now() where id = auth.uid();
  perform set_config('davomat.tg_link', '', true);
  perform public._tg_send_to(v_chat::text, '✅ <b>Davomat 2027</b>: bildirishnomalar ulandi — '
    || public._h(coalesce((select nullif(full_name, '') from public.profiles where id = auth.uid()), '')), 'ulanish', auth.uid());
  return v_chat;
end $$;

create or replace function public.unlink_telegram(p_profile uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_id uuid := coalesce(p_profile, auth.uid());
begin
  if auth.uid() is null or (v_id <> auth.uid() and not public.is_admin()) then raise exception 'Ruxsat yo''q'; end if;
  perform set_config('davomat.tg_link', '1', true);
  update public.profiles set tg_chat_id = null, tg_linked_at = null where id = v_id;
  perform set_config('davomat.tg_link', '', true);
end $$;

-- 7) Foydalanuvchining uchastkalari (cron ichida auth.uid() yo'q — shuning uchun profil bo'yicha)
create or replace function public._profile_section_ids(p_profile uuid) returns setof bigint
language sql stable security definer set search_path = public as $$
  with p as (select id, role from public.profiles where id = p_profile and active)
  select s.id from public.sections s, p where s.active and p.role in ('admin','bolim_boshligi')
  union
  select s.id from public.sections s, p where s.active and p.role = 'usta' and s.usta_id = p.id
  union
  select s.id from public.sections s join public.departments d on d.id = s.department_id, p
    where s.active and d.muhandis_belgilaydi and p.role = 'muhandis'
  union
  select ps.section_id from public.profile_sections ps join p on p.id = ps.profile_id
    where p.role in ('bolinma_boshligi','smena_ustasi')
$$;

-- Uchastka berilgan kuni qaysi vaqtda ishlaydi (xodimlarining ko'pchiligi bo'yicha)
create or replace function public._section_duty(p_section bigint, p_date date) returns text
language sql stable security definer set search_path = public as $$
  select d from (select public.emp_duty(e.id, p_date) d from public.employees e where e.section_id = p_section and e.active) x
  where d is not null group by d order by count(*) desc limit 1
$$;

-- Uchastka bo'yicha qisqa natija: "keldi 18/20 · kelmadi 2 · kechikdi 1"
create or replace function public._section_line(p_section bigint, p_date date) returns text
language sql stable security definer set search_path = public as $$
  select 'keldi ' || count(a.id) filter (where not rs.is_absence) || '/' || count(distinct e.id)
         || case when count(a.id) filter (where rs.is_absence) > 0 then ' · kelmadi ' || count(a.id) filter (where rs.is_absence) else '' end
         || case when count(a.id) filter (where rs.is_late) > 0 then ' · kechikdi ' || count(a.id) filter (where rs.is_late) else '' end
         || case when count(distinct e.id) > count(a.id) then ' · belgilanmagan ' || (count(distinct e.id) - count(a.id)) else '' end
  from public.employees e
  left join public.attendance a on a.employee_id = e.id and a.date = p_date
  left join public.reasons rs on rs.code = a.status
  where e.section_id = p_section and e.active
$$;

create or replace function public._sec_name(p_section bigint) returns text
language sql stable security definer set search_path = public as $$
  select public._h(coalesce(d.name || ' · ', '') || s.name) from public.sections s left join public.departments d on d.id = s.department_id where s.id = p_section
$$;

-- 8) Kunlik hisobot: p_sections berilsa — faqat shu uchastkalar bo'yicha
drop function if exists public.send_daily_report(date);
drop function if exists public.build_daily_report(date);
create or replace function public._build_daily_report(p_date date, p_sections bigint[] default null) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  t text; r record; tot_emp int := 0; tot_mark int := 0; tot_pres int := 0; tot_late int := 0; tot_abs int := 0;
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
           count(a.id) filter (where rs.is_absence) abs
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
         || case when r.mark < r.emp then ' · ⚠️ belgilanmagan ' || (r.emp - r.mark) else '' end
         || E'\n';
    tot_emp := tot_emp + r.emp; tot_mark := tot_mark + r.mark; tot_pres := tot_pres + r.pres;
    tot_late := tot_late + r.late; tot_abs := tot_abs + r.abs;
  end loop;
  if tot_emp = 0 then return null; end if;

  t := t || E'\n<b>Jami:</b> keldi ' || tot_pres || '/' || tot_mark
       || case when tot_mark > 0 then ' (' || round(100.0 * tot_pres / tot_mark, 1) || '%)' else '' end
       || ', kelmadi ' || tot_abs || ', kechikdi ' || tot_late || E'\n';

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

-- Ilovadan chaqirish uchun (faqat hammasini ko'radiganlar)
create or replace function public.build_daily_report(p_date date, p_sections bigint[] default null) returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_staff() then raise exception 'Ruxsat yo''q'; end if;
  return public._build_daily_report(p_date, p_sections);
end $$;

-- Rahbarlarga shaxsiy kunlik hisobot
create or replace function public.send_personal_reports(p_date date default null) returns int
language plpgsql security definer set search_path = public as $$
declare v_date date := coalesce(p_date, (now() at time zone 'Asia/Tashkent')::date); r record; v_secs bigint[]; v_txt text; n int := 0;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Ruxsat yo''q'; end if;
  if public._tg_token() is null then return 0; end if;
  for r in select id, role from public.profiles
           where active and tg_notify and tg_chat_id is not null
             and role in ('admin','bolim_boshligi','bolinma_boshligi','smena_ustasi','usta','muhandis') loop
    v_secs := case when r.role in ('admin','bolim_boshligi') then null
                   else array(select public._profile_section_ids(r.id)) end;
    if v_secs is not null and cardinality(v_secs) = 0 then continue; end if;
    v_txt := public._build_daily_report(v_date, v_secs);
    if v_txt is null then continue; end if;
    perform public._tg_send_to((select tg_chat_id from public.profiles where id = r.id)::text, v_txt, 'hisobot', r.id);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Kunlik hisobot: guruhga + (cron'dan chaqirilganda) har bir rahbarga
create or replace function public.send_daily_report(p_date date default null, p_personal boolean default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_date date := coalesce(p_date, (now() at time zone 'Asia/Tashkent')::date); v_req bigint;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Ruxsat yo''q'; end if;
  if coalesce((select value from public.settings where key = 'telegram_chat_id'), '') <> '' then
    v_req := public._tg_send(public._build_daily_report(v_date));
  end if;
  if coalesce(p_personal, auth.uid() is null) then perform public.send_personal_reports(v_date); end if;
  return v_req;
end $$;

-- 9) Eslatma: belgilovchiga (usta / smena ustasi / muhandis) — topshirilmagan o'z uchastkalari
create or replace function public.send_personal_reminders(p_time text) returns int
language plpgsql security definer set search_path = public as $$
declare v_date date := (now() at time zone 'Asia/Tashkent')::date; r record; v_list text; n int := 0;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Ruxsat yo''q'; end if;
  if public._tg_token() is null then return 0; end if;
  for r in select p.id, p.role, p.shift, p.tg_chat_id from public.profiles p
           where p.active and p.tg_notify and p.tg_chat_id is not null and p.role in ('usta','smena_ustasi','muhandis') loop
    -- navbatchi muhandis faqat o'z navbatchiligida
    if r.role = 'muhandis' and coalesce((select c.shift_time from public.shift_calendar c
         where c.grafik = '3' and c.date = v_date and c.shift = r.shift), '') <> p_time then continue; end if;
    select string_agg('  • ' || public._sec_name(x.id), E'\n' order by public._sec_name(x.id)) into v_list
    from public._profile_section_ids(r.id) x(id)
    where exists (select 1 from public.employees e where e.section_id = x.id and e.active)
      and not exists (select 1 from public.day_reports dr where dr.section_id = x.id and dr.date = v_date)
      and public._section_duty(x.id, v_date) = p_time;
    if v_list is null then continue; end if;
    perform public._tg_send_to(r.tg_chat_id::text,
      '⏰ <b>Eslatma</b> — ' || to_char(v_date, 'DD.MM.YYYY') || ', ' || case when p_time = 'tungi' then 'tungi' else 'kunduzgi' end
      || E' smena\nDavomat hali topshirilmagan:\n' || v_list, 'eslatma', r.id);
    n := n + 1;
  end loop;
  return n;
end $$;

-- 10) Kun topshirilganda / tasdiqlanganda rahbarlarga xabar
create or replace function public.day_report_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_txt text; r record; v_actor uuid := auth.uid(); v_who text;
begin
  if public._tg_token() is null then return new; end if;
  v_who := (select public._h(coalesce(nullif(full_name, ''), username)) from public.profiles where id = v_actor);
  if new.status = 'submitted' and (tg_op = 'INSERT' or old.submitted_at is distinct from new.submitted_at) then
    v_txt := '📨 <b>' || public._sec_name(new.section_id) || '</b> — ' || to_char(new.date, 'DD.MM.YYYY')
             || E' davomati topshirildi' || coalesce(' (' || v_who || ')', '') || E'\n' || public._section_line(new.section_id, new.date);
    for r in select p.id, p.tg_chat_id from public.profiles p join public.profile_sections ps on ps.profile_id = p.id
             where ps.section_id = new.section_id and p.active and p.tg_notify and p.tg_chat_id is not null
               and p.role in ('smena_ustasi','bolinma_boshligi') and p.id is distinct from v_actor loop
      perform public._tg_send_to(r.tg_chat_id::text, v_txt, 'topshirildi', r.id);
    end loop;
  elsif new.status = 'approved' and (tg_op = 'INSERT' or old.status is distinct from 'approved') then
    v_txt := '✅ <b>' || public._sec_name(new.section_id) || '</b> — ' || to_char(new.date, 'DD.MM.YYYY')
             || ' davomati tasdiqlandi' || coalesce(' (' || v_who || ')', '') || E'\n' || public._section_line(new.section_id, new.date);
    for r in select distinct p.id, p.tg_chat_id from public.profiles p
             where p.active and p.tg_notify and p.tg_chat_id is not null and p.id is distinct from v_actor
               and (p.id = new.submitted_by
                    or p.id = (select usta_id from public.sections where id = new.section_id)
                    or (p.role = 'bolinma_boshligi' and exists (select 1 from public.profile_sections ps where ps.profile_id = p.id and ps.section_id = new.section_id))) loop
      perform public._tg_send_to(r.tg_chat_id::text, v_txt, 'tasdiqlandi', r.id);
    end loop;
  end if;
  return new;
exception when others then
  return new;   -- bildirishnoma xatosi davomatni topshirishga to'sqinlik qilmasin
end $$;
drop trigger if exists day_report_notify_trg on public.day_reports;
create trigger day_report_notify_trg after insert or update on public.day_reports
  for each row execute function public.day_report_notify();

-- 11) Sinov: o'zimga bugungi hisobot
create or replace function public.tg_test_me() returns bigint
language plpgsql security definer set search_path = public as $$
declare p record; v_secs bigint[]; v_txt text;
begin
  select * into p from public.profiles where id = auth.uid();
  if p.tg_chat_id is null then raise exception 'Telegram ulanmagan'; end if;
  v_secs := case when p.role in ('admin','bolim_boshligi','tabelchi','viewer') then null else array(select public._profile_section_ids(p.id)) end;
  v_txt := case when p.role = 'viewer' then null else public._build_daily_report((now() at time zone 'Asia/Tashkent')::date, v_secs) end;
  return public._tg_send_to(p.tg_chat_id::text,
    '🔔 <b>Sinov xabari</b> — bildirishnomalar ishlayapti.' || coalesce(E'\n\n' || v_txt, ''), 'sinov', p.id);
end $$;

-- 12) Jadval: guruh hisoboti + shaxsiy hisobotlar, guruh eslatmasi, kunduzgi va tungi shaxsiy eslatmalar
create or replace function public.reschedule_telegram() returns text
language plpgsql security definer set search_path = public, cron as $$
declare v text; h int; m int; res text := ''; j record;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Ruxsat yo''q'; end if;
  perform cron.unschedule(jobid) from cron.job
    where jobname in ('davomat_report','davomat_reminder','davomat_remind_day','davomat_remind_night');
  for j in select * from (values
      ('report_time',       'davomat_report',       'select public.send_daily_report()',                  'hisobot'),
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

-- Standart vaqtlar (agar hali kiritilmagan bo'lsa)
insert into public.settings(key, value) values ('remind_day_time', '10:00'), ('remind_night_time', '22:00'), ('telegram_bot_username', '')
on conflict (key) do nothing;

-- Bot nomi (hamma foydalanuvchiga — "Botni ochish" havolasi uchun)
create or replace function public.telegram_bot_username() returns text
language sql stable security definer set search_path = public as $$
  select nullif(ltrim((select value from public.settings where key = 'telegram_bot_username'), '@'), '')
$$;
revoke execute on function public.telegram_bot_username() from anon, public;
grant execute on function public.telegram_bot_username() to authenticated;

-- Huquqlar
revoke execute on function public._build_daily_report(date, bigint[]), public._tg_send_to(text, text, text, uuid), public._urldecode(text),
  public._profile_section_ids(uuid), public._section_duty(bigint, date), public._section_line(bigint, date), public._sec_name(bigint),
  public.day_report_notify(), public.send_personal_reports(date), public.send_personal_reminders(text),
  public.telegram_status(int), public.link_telegram(text), public.unlink_telegram(uuid), public.tg_test_me(),
  public.build_daily_report(date, bigint[]), public.send_daily_report(date, boolean), public.reschedule_telegram() from anon, public;
grant execute on function public.telegram_status(int), public.link_telegram(text), public.unlink_telegram(uuid), public.tg_test_me(),
  public.build_daily_report(date, bigint[]), public.send_daily_report(date, boolean), public.reschedule_telegram(),
  public.send_personal_reports(date), public.send_personal_reminders(text) to authenticated;

select public.reschedule_telegram() as jadval;

commit;

-- Migratsiya belgisi (12-fayldagi jurnal mavjud bo'lsa)
do $$ begin if to_regclass('public.schema_migrations') is not null then insert into public.schema_migrations(version) values ('10') on conflict do nothing; end if; end $$;
