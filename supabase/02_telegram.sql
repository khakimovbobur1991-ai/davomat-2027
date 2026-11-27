-- =====================================================================
--  DAVOMAT 2027 — Telegram hisobot va ogohlantirishlar
--  01_schema.sql dan keyin ishga tushiring (SQL Editor > New query > Run).
--  Bot tokeni ilovadagi Sozlamalar oynasidan kiritiladi va Supabase Vault'da shifrlangan saqlanadi.
-- =====================================================================

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- Bot tokenini saqlash (faqat admin)
create or replace function public.set_telegram_token(p_token text) returns void
language plpgsql security definer set search_path = public, vault as $$
declare v_id uuid;
begin
  if not public.is_admin() then raise exception 'Ruxsat yo''q'; end if;
  if p_token is null or p_token !~ '^[0-9]+:[A-Za-z0-9_-]{30,}$' then
    raise exception 'Token noto''g''ri formatda';
  end if;
  select id into v_id from vault.secrets where name = 'telegram_bot_token';
  if v_id is null then
    perform vault.create_secret(p_token, 'telegram_bot_token', 'Davomat Telegram bot');
  else
    perform vault.update_secret(v_id, p_token);
  end if;
end $$;

create or replace function public.telegram_token_set() returns boolean
language sql stable security definer set search_path = public, vault as $$
  select public.is_staff() and exists (select 1 from vault.secrets where name = 'telegram_bot_token')
$$;

create or replace function public._tg_token() returns text
language sql stable security definer set search_path = public, vault as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'telegram_bot_token' limit 1
$$;

-- HTML belgilarni xavfsiz qilish
create or replace function public._h(p text) returns text language sql immutable as $$
  select replace(replace(replace(coalesce(p,''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;')
$$;

-- Xabar yuborish (ichki)
create or replace function public._tg_send(p_text text) returns bigint
language plpgsql security definer set search_path = public, net as $$
declare v_token text := public._tg_token();
        v_chat  text := (select value from public.settings where key = 'telegram_chat_id');
begin
  if v_token is null or coalesce(v_chat,'') = '' then
    raise exception 'Telegram sozlanmagan: token yoki chat ID yo''q';
  end if;
  return net.http_post(
    url     := 'https://api.telegram.org/bot' || v_token || '/sendMessage',
    body    := jsonb_build_object('chat_id', v_chat, 'text', p_text, 'parse_mode', 'HTML',
                                  'disable_web_page_preview', true),
    headers := '{"Content-Type":"application/json"}'::jsonb
  );
end $$;

-- Chat ID ni topish: 1) so'rov yuboriladi, 2) natija o'qiladi
create or replace function public.telegram_get_updates() returns bigint
language plpgsql security definer set search_path = public, net as $$
declare v_token text := public._tg_token();
begin
  if not public.is_admin() then raise exception 'Ruxsat yo''q'; end if;
  if v_token is null then raise exception 'Avval bot tokenini kiriting'; end if;
  return net.http_get(url := 'https://api.telegram.org/bot' || v_token || '/getUpdates');
end $$;

create or replace function public.telegram_updates_result(p_request bigint)
returns table(chat_id text, title text, chat_type text)
language plpgsql security definer set search_path = public, net as $$
declare v_body jsonb;
begin
  if not public.is_admin() then raise exception 'Ruxsat yo''q'; end if;
  select content::jsonb into v_body from net._http_response where id = p_request;
  if v_body is null then return; end if;
  return query
    select distinct (u->'chat'->>'id'),
           coalesce(u->'chat'->>'title', concat_ws(' ', u->'chat'->>'first_name', u->'chat'->>'last_name')),
           (u->'chat'->>'type')
    from jsonb_array_elements(v_body->'result') r,
         lateral (select coalesce(r->'message', r->'my_chat_member', r->'channel_post', r->'edited_message')) m(u)
    where u ? 'chat';
end $$;

-- Kunlik hisobot matni
create or replace function public.build_daily_report(p_date date) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  t text; r record; tot_emp int := 0; tot_mark int := 0; tot_pres int := 0; tot_late int := 0; tot_abs int := 0;
  missing text := ''; streaks text := ''; reasons text := ''; v_streak int;
begin
  if auth.uid() is not null and not public.is_staff() then raise exception 'Ruxsat yo''q'; end if;
  v_streak := coalesce(nullif((select value from public.settings where key='streak_days'),'')::int, 3);
  t := '📋 <b>' || coalesce((select value from public.settings where key='company_name'),'Davomat')
       || '</b> — ' || to_char(p_date, 'DD.MM.YYYY') || E'\n\n';
  for r in
    select d.name dep, count(distinct e.id) emp, count(a.id) mark,
           count(a.id) filter (where not rs.is_absence) pres,
           count(a.id) filter (where rs.is_late) late,
           count(a.id) filter (where rs.is_absence) abs
    from public.departments d
    join public.sections s on s.department_id = d.id and s.active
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

  t := t || E'\n<b>Jami:</b> keldi ' || tot_pres || '/' || tot_mark
       || case when tot_mark > 0 then ' (' || round(100.0 * tot_pres / tot_mark, 1) || '%)' else '' end
       || ', kelmadi ' || tot_abs || ', kechikdi ' || tot_late || E'\n';

  select string_agg('  • ' || public._h(rs.name_uz) || ': ' || c, E'\n' order by c desc) into reasons
  from (select a.status, count(*) c from public.attendance a
        join public.employees e on e.id = a.employee_id and e.active
        where a.date = p_date and a.status <> 'K' group by a.status) x
  join public.reasons rs on rs.code = x.status;
  if reasons is not null then t := t || E'\n<b>Sabablar:</b>\n' || reasons || E'\n'; end if;

  select string_agg('  • ' || public._h(s.name) || coalesce(' (' || public._h(nullif(p.full_name,'')) || ')', ''), E'\n' order by s.name) into missing
  from public.sections s
  left join public.profiles p on p.id = s.usta_id
  where s.active
    and exists (select 1 from public.employees e where e.section_id = s.id and e.active)
    and not exists (select 1 from public.day_reports dr where dr.section_id = s.id and dr.date = p_date);
  if missing is not null then t := t || E'\n⚠️ <b>Topshirmagan uchastkalar:</b>\n' || missing || E'\n'; end if;

  select string_agg('  • ' || public._h(x.full_name) || ' (' || public._h(x.tabel) || ', ' || public._h(coalesce(x.section_name,'—')) || ') — ' || x.days || ' kun', E'\n')
  into streaks from public.absence_streaks(v_streak) x;
  if streaks is not null then
    t := t || E'\n🚨 <b>Ketma-ket ' || v_streak || '+ kun sababsiz kelmaganlar:</b>' || E'\n' || streaks || E'\n';
  end if;
  return t;
end $$;

-- Hisobotni yuborish (cron yoki admin "Sinab ko'rish" tugmasi)
create or replace function public.send_daily_report(p_date date default null) returns bigint
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Ruxsat yo''q'; end if;
  return public._tg_send(public.build_daily_report(coalesce(p_date, (now() at time zone 'Asia/Tashkent')::date)));
end $$;

-- Eslatma: hali topshirilmagan uchastkalar
create or replace function public.send_reminder() returns bigint
language plpgsql security definer set search_path = public as $$
declare v_date date := (now() at time zone 'Asia/Tashkent')::date; v_list text;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Ruxsat yo''q'; end if;
  select string_agg('  • ' || public._h(s.name) || coalesce(' — ' || public._h(nullif(p.full_name,'')), ''), E'\n' order by s.name) into v_list
  from public.sections s left join public.profiles p on p.id = s.usta_id
  where s.active
    and exists (select 1 from public.employees e where e.section_id = s.id and e.active)
    and not exists (select 1 from public.day_reports dr where dr.section_id = s.id and dr.date = v_date);
  if v_list is null then return null; end if;
  return public._tg_send('⏰ <b>Eslatma</b> — ' || to_char(v_date,'DD.MM.YYYY') || E'\nDavomat hali topshirilmagan:\n' || v_list);
end $$;

-- Jadvalni sozlamalardagi vaqt bo'yicha qayta o'rnatish (Toshkent vaqti -> UTC)
create or replace function public.reschedule_telegram() returns text
language plpgsql security definer set search_path = public, cron as $$
declare rep text; rem text; h int; m int; res text := '';
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Ruxsat yo''q'; end if;
  rep := (select value from public.settings where key='report_time');
  rem := (select value from public.settings where key='reminder_time');
  perform cron.unschedule(jobid) from cron.job where jobname in ('davomat_report','davomat_reminder');
  if coalesce(rep,'') ~ '^\d{1,2}:\d{2}$' then
    h := (split_part(rep,':',1)::int - 5 + 24) % 24; m := split_part(rep,':',2)::int;
    perform cron.schedule('davomat_report', format('%s %s * * *', m, h), 'select public.send_daily_report()');
    res := res || 'hisobot ' || rep || '; ';
  end if;
  if coalesce(rem,'') ~ '^\d{1,2}:\d{2}$' then
    h := (split_part(rem,':',1)::int - 5 + 24) % 24; m := split_part(rem,':',2)::int;
    perform cron.schedule('davomat_reminder', format('%s %s * * 1-6', m, h), 'select public.send_reminder()');
    res := res || 'eslatma ' || rem || ' (Du–Sha)';
  end if;
  return res;
end $$;

revoke execute on function public.set_telegram_token(text), public.telegram_token_set(), public._tg_token(),
  public._tg_send(text), public.telegram_get_updates(), public.telegram_updates_result(bigint),
  public.build_daily_report(date), public.send_daily_report(date), public.send_reminder(),
  public.reschedule_telegram() from anon, public;
grant execute on function public.set_telegram_token(text), public.telegram_token_set(),
  public.telegram_get_updates(), public.telegram_updates_result(bigint), public.build_daily_report(date),
  public.send_daily_report(date), public.send_reminder(), public.reschedule_telegram() to authenticated;

select public.reschedule_telegram();

-- Migratsiya belgisi (12-fayldagi jurnal mavjud bo'lsa)
do $$ begin if to_regclass('public.schema_migrations') is not null then insert into public.schema_migrations(version) values ('02') on conflict do nothing; end if; end $$;
