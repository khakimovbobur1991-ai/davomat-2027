-- DAVOMAT 2027 — 16: vazifa buyurish + Telegram xabarnomalarini takomillashtirish
--  VAZIFALAR
--   * Bo'lim boshlig'i va bo'linma boshlig'i o'zidan quyidagi xodimlarga vazifa buyuradi: matn, muddat (sana + soat), muhimlik
--       - bo'lim boshlig'i: bo'linma boshliqlari, smena ustalari, ustalar, muhandislar
--       - bo'linma boshlig'i: o'z uchastkalaridagi smena ustalari, ustalar, muhandislar
--   * Ijrochi vazifani ko'radi, «Bajardim» (izoh bilan) belgilaydi; buyurgan odam jarayonni ko'radi
--   * Telegram: yangi vazifa, muddat o'zgarishi, bekor qilish, bajarilganda buyurganga xabar, har kuni eslatma (digest)
--  TELEGRAM
--   * Xabar tagida «📲 Ilovani ochish» tugmasi (kerakli sahifaga olib boradi) — faqat shaxsiy xabarlarda
--   * Har bir foydalanuvchi xabar turlarini o'zi yoqadi/o'chiradi: hisobotlar, eslatmalar, jarayon, vazifalar
--   * Kunlik hisobotda yordamga chiqqanlar (🆘)
-- 15-fayldan keyin, SQL Editor'da bir marta ishga tushiring. Qayta ishga tushirish xavfsiz.
begin;

do $$ begin
  if to_regproc('public.help_candidates') is null then
    raise exception 'Avval 15_yordamga_chiqish.sql faylini ishga tushiring';
  end if;
end $$;

-- =====================================================================
--  A) TELEGRAM
-- =====================================================================
alter table public.profiles add column if not exists tg_mute text[] not null default '{}';

insert into public.settings(key, value) values ('app_url', ''), ('task_remind_time', '09:00') on conflict (key) do nothing;

-- Xabar turi -> guruh (foydalanuvchi guruhlarni o'chirib qo'yishi mumkin; 'tizim' o'chirilmaydi)
create or replace function public._tg_group(p_kind text) returns text
language sql immutable as $$
  select case
    when p_kind in ('hisobot', 'smena_hisobot', 'guruh') then 'hisobot'
    when p_kind in ('eslatma') then 'eslatma'
    when p_kind in ('vazifa', 'vazifa_eslatma') then 'vazifa'
    when p_kind in ('topshirildi', 'tasdiqlandi', 'erta_ketish', 'grafik') then 'jarayon'
    else 'tizim' end
$$;

-- Istalgan chatga yuborish: uzun matn bo'laklanadi; shaxsiy xabarga «Ilovani ochish» tugmasi; o'chirilgan turlar o'tkazib yuboriladi
create or replace function public._tg_send_to(p_chat text, p_text text, p_kind text default 'xabar', p_profile uuid default null)
returns bigint language plpgsql security definer set search_path = public, net as $$
declare
  v_token text := public._tg_token(); v_rest text := p_text; v_part text; v_cut int; v_req bigint;
  v_url text := nullif(btrim((select value from public.settings where key = 'app_url')), '');
  v_grp text := public._tg_group(p_kind); v_body jsonb; v_btn jsonb;
begin
  if v_token is null or coalesce(p_chat, '') = '' or coalesce(p_text, '') = '' then return null; end if;
  if p_profile is not null and v_grp <> 'tizim'
     and exists (select 1 from public.profiles where id = p_profile and v_grp = any(tg_mute)) then
    return null;
  end if;
  if p_profile is not null and v_url like 'https://%' and p_kind not in ('ulanish', 'parol') then
    v_btn := jsonb_build_object('inline_keyboard', jsonb_build_array(jsonb_build_array(jsonb_build_object(
      'text', case v_grp when 'vazifa' then '📌 Vazifalarni ochish' else '📲 Ilovani ochish' end,
      'web_app', jsonb_build_object('url', rtrim(split_part(v_url, '?', 1), '/') || '/?go=' || case v_grp when 'vazifa' then 'tasks' else 'start' end)))));
  end if;
  while length(v_rest) > 0 loop
    if length(v_rest) <= 3900 then v_part := v_rest; v_rest := '';
    else
      v_cut := 3900 - position(E'\n' in reverse(left(v_rest, 3900)));
      if v_cut < 1000 then v_cut := 3900; end if;
      v_part := left(v_rest, v_cut); v_rest := substr(v_rest, v_cut + 1);
    end if;
    v_body := jsonb_build_object('chat_id', p_chat, 'text', v_part, 'parse_mode', 'HTML', 'disable_web_page_preview', true);
    if v_btn is not null and v_rest = '' then v_body := v_body || jsonb_build_object('reply_markup', v_btn); end if;
    v_req := net.http_post(url := 'https://api.telegram.org/bot' || v_token || '/sendMessage', body := v_body,
                           headers := '{"Content-Type":"application/json"}'::jsonb);
    insert into public.tg_log(kind, chat_id, profile_id, request_id) values (p_kind, p_chat, p_profile, v_req);
  end loop;
  return v_req;
end $$;

-- Foydalanuvchi o'z xabar turlarini sozlaydi (masalan: '{eslatma,jarayon}' — shularni olmaydi)
create or replace function public.set_tg_mute(p_mute text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Ruxsat yo''q'; end if;
  update public.profiles set tg_mute = coalesce((select array_agg(distinct x) from unnest(p_mute) x
                                                 where x in ('hisobot', 'eslatma', 'jarayon', 'vazifa')), '{}')
   where id = auth.uid();
end $$;

-- =====================================================================
--  B) VAZIFALAR
-- =====================================================================
create table if not exists public.tasks (
  id          bigint generated always as identity primary key,
  title       text not null check (length(btrim(title)) between 1 and 200),
  body        text check (body is null or length(body) <= 2000),
  due_date    date not null,
  due_time    time,
  priority    text not null default 'oddiy' check (priority in ('oddiy', 'muhim', 'shoshilinch')),
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  cancelled_at timestamptz
);
create index if not exists tasks_creator_idx on public.tasks(created_by);
create index if not exists tasks_due_idx on public.tasks(due_date);

create table if not exists public.task_assignees (
  task_id    bigint not null references public.tasks(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  status     text not null default 'new' check (status in ('new', 'seen', 'done')),
  seen_at    timestamptz,
  done_at    timestamptz,
  done_note  text check (done_note is null or length(done_note) <= 1000),
  primary key (task_id, profile_id)
);
create index if not exists task_assignees_profile_idx on public.task_assignees(profile_id, status);

-- Jadvallarga to'g'ridan-to'g'ri yozish yo'q: hammasi funksiyalar orqali. Admin faqat ko'ra oladi (zaxira nusxa uchun).
alter table public.tasks enable row level security;
alter table public.task_assignees enable row level security;
drop policy if exists tasks_admin_select on public.tasks;
create policy tasks_admin_select on public.tasks for select to authenticated using (public.is_admin());
drop policy if exists task_assignees_admin_select on public.task_assignees;
create policy task_assignees_admin_select on public.task_assignees for select to authenticated using (public.is_admin());
revoke all on public.tasks, public.task_assignees from anon, authenticated;
grant select on public.tasks, public.task_assignees to authenticated;

drop trigger if exists audit_tasks on public.tasks;
create trigger audit_tasks after insert or update or delete on public.tasks
  for each row execute function public.audit_trg();

-- Muddat (Toshkent vaqti bilan): vaqt kiritilmasa kun oxiri
create or replace function public._task_deadline(p_date date, p_time time) returns timestamptz
language sql immutable as $$ select (p_date + coalesce(p_time, time '23:59')) at time zone 'Asia/Tashkent' $$;

create or replace function public._task_today() returns date
language sql stable as $$ select (now() at time zone 'Asia/Tashkent')::date $$;

-- «ertaga», «3 kun qoldi», «2 kun kechikdi»
create or replace function public._task_left(p_date date, p_time time) returns text
language sql stable as $$
  select case
    when public._task_deadline(p_date, p_time) < now() then 'muddati o''tgan: ' || greatest(1, public._task_today() - p_date) || ' kun'
    when p_date = public._task_today() then 'bugun'
    when p_date = public._task_today() + 1 then 'ertaga'
    else (p_date - public._task_today()) || ' kun qoldi' end
$$;

create or replace function public._task_due_txt(p_date date, p_time time) returns text
language sql stable as $$
  select to_char(p_date, 'DD.MM.YYYY') || coalesce(', ' || to_char(p_time, 'HH24:MI'), '') || ' (' || public._task_left(p_date, p_time) || ')'
$$;

create or replace function public._task_prio(p text) returns text
language sql immutable as $$ select case p when 'shoshilinch' then '🔴 shoshilinch' when 'muhim' then '🟠 muhim' else '' end $$;

create or replace function public._pname(p_profile uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(full_name, ''), username, '—') from public.profiles where id = p_profile
$$;

-- Kim kimga vazifa buyura oladi
create or replace function public._task_target_ids(p_creator uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  with me as (select id, role from public.profiles where id = p_creator and active)
  select p.id from public.profiles p, me
  where p.active and p.id <> me.id and (
    (me.role = 'bolim_boshligi' and p.role in ('bolinma_boshligi', 'smena_ustasi', 'usta', 'muhandis'))
    or (me.role = 'bolinma_boshligi' and p.role in ('smena_ustasi', 'usta', 'muhandis')
        and exists (select 1 from public._profile_section_ids(me.id) a(id) join public._profile_section_ids(p.id) b(id) on a.id = b.id))
  )
$$;

create or replace function public.task_targets()
returns table(id uuid, full_name text, role text, shift text, sections text, tg boolean)
language sql stable security definer set search_path = public as $$
  select p.id, coalesce(nullif(p.full_name, ''), p.username), p.role, p.shift,
         (select string_agg(x.nm, ', ' order by x.nm) from (
            select s.name nm from public.sections s where s.id in (select public._profile_section_ids(p.id)) order by s.name limit 3) x),
         p.tg_chat_id is not null
  from public.profiles p
  where p.id in (select public._task_target_ids(auth.uid()))
  order by case p.role when 'bolim_boshligi' then 1 when 'bolinma_boshligi' then 2 when 'smena_ustasi' then 3 when 'usta' then 4 else 5 end,
           coalesce(nullif(p.full_name, ''), p.username)
$$;

-- Xabar yuborish (xatosi vazifaga to'sqinlik qilmasin)
create or replace function public._task_notify(p_profile uuid, p_text text, p_kind text default 'vazifa') returns void
language plpgsql security definer set search_path = public as $$
declare v_chat bigint;
begin
  select tg_chat_id into v_chat from public.profiles where id = p_profile and active and tg_notify;
  if v_chat is not null then perform public._tg_send_to(v_chat::text, p_text, p_kind, p_profile); end if;
exception when others then null;
end $$;

create or replace function public._task_card(p_task bigint) returns text
language sql stable security definer set search_path = public as $$
  select '<b>' || public._h(t.title) || '</b>'
      || coalesce(E'\n' || public._h(t.body), '')
      || E'\n\n⏳ Muddat: ' || public._task_due_txt(t.due_date, t.due_time)
      || E'\n👤 Buyurdi: ' || public._h(public._pname(t.created_by))
      || coalesce(' · ' || nullif(public._task_prio(t.priority), ''), '')
  from public.tasks t where t.id = p_task
$$;

create or replace function public.create_task(p_title text, p_body text, p_due date, p_due_time time, p_priority text, p_assignees uuid[])
returns bigint language plpgsql security definer set search_path = public as $$
declare v_role text := public.my_role(); v_id bigint; v_a uuid; v_card text;
begin
  if auth.uid() is null or v_role not in ('bolim_boshligi', 'bolinma_boshligi') then raise exception 'Ruxsat yo''q'; end if;
  if length(btrim(coalesce(p_title, ''))) = 0 then raise exception 'Vazifa matnini kiriting'; end if;
  if p_due is null or p_due < public._task_today() then raise exception 'Muddat o''tgan sana bo''lishi mumkin emas'; end if;
  if public._task_deadline(p_due, p_due_time) < now() then raise exception 'Muddat o''tgan vaqt bo''lishi mumkin emas'; end if;
  if coalesce(p_priority, 'oddiy') not in ('oddiy', 'muhim', 'shoshilinch') then raise exception 'Muhimlik noto''g''ri'; end if;
  if coalesce(cardinality(p_assignees), 0) = 0 then raise exception 'Kamida bitta ijrochini tanlang'; end if;
  if cardinality(p_assignees) > 200 then raise exception 'Ijrochilar juda ko''p'; end if;
  if exists (select 1 from unnest(p_assignees) a where a not in (select public._task_target_ids(auth.uid()))) then
    raise exception 'Ruxsat yo''q: faqat o''zingizdan quyidagilarga vazifa buyura olasiz';
  end if;
  insert into public.tasks(title, body, due_date, due_time, priority, created_by)
  values (btrim(p_title), nullif(btrim(coalesce(p_body, '')), ''), p_due, p_due_time, coalesce(p_priority, 'oddiy'), auth.uid())
  returning id into v_id;
  insert into public.task_assignees(task_id, profile_id) select v_id, x from (select distinct unnest(p_assignees) x) u;
  v_card := '📌 <b>Yangi vazifa</b>' || E'\n\n' || public._task_card(v_id);
  for v_a in select profile_id from public.task_assignees where task_id = v_id loop
    perform public._task_notify(v_a, v_card);
  end loop;
  return v_id;
end $$;

create or replace function public.update_task(p_task bigint, p_title text, p_body text, p_due date, p_due_time time, p_priority text)
returns void language plpgsql security definer set search_path = public as $$
declare v_old public.tasks; v_a uuid; v_head text;
begin
  select * into v_old from public.tasks where id = p_task;
  if not found or v_old.cancelled_at is not null then raise exception 'Vazifa topilmadi'; end if;
  if not (public.is_admin() or v_old.created_by = auth.uid()) then raise exception 'Ruxsat yo''q'; end if;
  if length(btrim(coalesce(p_title, ''))) = 0 then raise exception 'Vazifa matnini kiriting'; end if;
  if p_due is null then raise exception 'Muddatni kiriting'; end if;
  if coalesce(p_priority, 'oddiy') not in ('oddiy', 'muhim', 'shoshilinch') then raise exception 'Muhimlik noto''g''ri'; end if;
  if (p_due, p_due_time) is distinct from (v_old.due_date, v_old.due_time) and public._task_deadline(p_due, p_due_time) < now() then
    raise exception 'Muddat o''tgan vaqt bo''lishi mumkin emas';
  end if;
  update public.tasks set title = btrim(p_title), body = nullif(btrim(coalesce(p_body, '')), ''), due_date = p_due, due_time = p_due_time,
         priority = coalesce(p_priority, 'oddiy'), updated_at = now() where id = p_task;
  v_head := case when (p_due, p_due_time) is distinct from (v_old.due_date, v_old.due_time) then '🔁 <b>Vazifa muddati o''zgardi</b>'
                 else '✏️ <b>Vazifa yangilandi</b>' end;
  for v_a in select profile_id from public.task_assignees where task_id = p_task and status <> 'done' loop
    perform public._task_notify(v_a, v_head || E'\n\n' || public._task_card(p_task));
  end loop;
end $$;

create or replace function public.cancel_task(p_task bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v_t public.tasks; v_a uuid;
begin
  select * into v_t from public.tasks where id = p_task;
  if not found or v_t.cancelled_at is not null then raise exception 'Vazifa topilmadi'; end if;
  if not (public.is_admin() or v_t.created_by = auth.uid()) then raise exception 'Ruxsat yo''q'; end if;
  update public.tasks set cancelled_at = now(), updated_at = now() where id = p_task;
  for v_a in select profile_id from public.task_assignees where task_id = p_task and status <> 'done' loop
    perform public._task_notify(v_a, '🚫 <b>Vazifa bekor qilindi</b>' || E'\n\n<s>' || public._h(v_t.title) || '</s>' || E'\n👤 ' || public._h(public._pname(auth.uid())));
  end loop;
end $$;

-- Ijrochi: 'done' — bajardim (izoh bilan), 'open' — qayta ochish
create or replace function public.task_set_status(p_task bigint, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_t public.tasks; v_left int; v_total int;
begin
  if p_status not in ('done', 'open') then raise exception 'Holat noto''g''ri'; end if;
  select * into v_t from public.tasks where id = p_task;
  if not found or v_t.cancelled_at is not null then raise exception 'Vazifa topilmadi'; end if;
  if not exists (select 1 from public.task_assignees where task_id = p_task and profile_id = auth.uid()) then raise exception 'Ruxsat yo''q'; end if;
  if p_status = 'done' then
    update public.task_assignees set status = 'done', done_at = now(), seen_at = coalesce(seen_at, now()), done_note = nullif(btrim(coalesce(p_note, '')), '')
     where task_id = p_task and profile_id = auth.uid();
    select count(*) filter (where status <> 'done'), count(*) into v_left, v_total from public.task_assignees where task_id = p_task;
    if v_t.created_by is not null and v_t.created_by <> auth.uid() then
      perform public._task_notify(v_t.created_by,
        case when v_left = 0 and v_total > 1 then '🎉 <b>Vazifani hamma bajardi</b>' else '✅ <b>Vazifa bajarildi</b>' end
        || E'\n\n<b>' || public._h(v_t.title) || '</b>'
        || E'\n👤 ' || public._h(public._pname(auth.uid()))
        || case when public._task_deadline(v_t.due_date, v_t.due_time) < now() then E'\n⏱ muddatdan keyin bajarildi' else E'\n⏱ muddatida bajarildi' end
        || coalesce(E'\n💬 ' || public._h(nullif(btrim(coalesce(p_note, '')), '')), '')
        || case when v_total > 1 then E'\n📊 Bajarildi: ' || (v_total - v_left) || '/' || v_total else '' end);
    end if;
  else
    update public.task_assignees set status = 'seen', done_at = null, done_note = null where task_id = p_task and profile_id = auth.uid();
  end if;
end $$;

-- Ijrochi vazifalar sahifasini ochganda yangilar «ko'rildi» bo'ladi
create or replace function public.task_mark_seen() returns void
language sql security definer set search_path = public as $$
  update public.task_assignees ta set status = 'seen', seen_at = now()
  where ta.profile_id = auth.uid() and ta.status = 'new'
    and exists (select 1 from public.tasks t where t.id = ta.task_id and t.cancelled_at is null)
$$;

-- p_scope: 'mine' — menga buyurilganlar, 'given' — men buyurganlar (admin hammasini ko'radi)
create or replace function public.task_list(p_scope text)
returns table(id bigint, title text, body text, due_date date, due_time time, priority text, created_by uuid, creator_name text,
              created_at timestamptz, cancelled boolean, my_status text, my_done_at timestamptz, my_note text, assignees jsonb)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Ruxsat yo''q'; end if;
  if p_scope not in ('mine', 'given') then raise exception 'Noto''g''ri so''rov'; end if;
  return query
  select t.id, t.title, t.body, t.due_date, t.due_time, t.priority, t.created_by, public._pname(t.created_by), t.created_at,
         t.cancelled_at is not null, me.status, me.done_at, me.done_note,
         case when p_scope = 'given' then
           (select coalesce(jsonb_agg(jsonb_build_object('id', a.profile_id, 'name', public._pname(a.profile_id), 'status', a.status,
                                                           'done_at', a.done_at, 'note', a.done_note) order by public._pname(a.profile_id)), '[]'::jsonb)
            from public.task_assignees a where a.task_id = t.id)
         else '[]'::jsonb end
  from public.tasks t
  left join public.task_assignees me on me.task_id = t.id and me.profile_id = auth.uid()
  where (case when p_scope = 'mine' then me.profile_id is not null else (t.created_by = auth.uid() or public.is_admin()) end)
    and (t.cancelled_at is null or t.cancelled_at > now() - interval '7 days')
    and (t.created_at > now() - interval '120 days'
         or exists (select 1 from public.task_assignees x where x.task_id = t.id and x.status <> 'done'))
  order by (t.cancelled_at is not null), t.due_date, t.due_time nulls last, t.id;
end $$;

-- Menyu belgisi uchun sonlar
create or replace function public.task_counts()
returns table(mine_open int, mine_overdue int, mine_new int, given_overdue int)
language sql stable security definer set search_path = public as $$
  select
    (select count(*)::int from public.task_assignees a join public.tasks t on t.id = a.task_id
      where a.profile_id = auth.uid() and a.status <> 'done' and t.cancelled_at is null),
    (select count(*)::int from public.task_assignees a join public.tasks t on t.id = a.task_id
      where a.profile_id = auth.uid() and a.status <> 'done' and t.cancelled_at is null and public._task_deadline(t.due_date, t.due_time) < now()),
    (select count(*)::int from public.task_assignees a join public.tasks t on t.id = a.task_id
      where a.profile_id = auth.uid() and a.status = 'new' and t.cancelled_at is null),
    (select count(*)::int from public.tasks t
      where t.created_by = auth.uid() and t.cancelled_at is null and public._task_deadline(t.due_date, t.due_time) < now()
        and exists (select 1 from public.task_assignees a where a.task_id = t.id and a.status <> 'done'))
$$;

-- Kunlik eslatma (digest): ijrochiga — muddati o'tgan / bugun / ertaga; buyurganga — muddati o'tganlar
create or replace function public._task_digest(p_profile uuid, p_group int) returns text
language plpgsql stable security definer set search_path = public as $$
declare v_lines text; v_n int;
begin
  select count(*), string_agg(x.line, E'\n' order by x.dd, x.tt) filter (where x.rn <= 12) into v_n, v_lines from (
    select row_number() over (order by t.due_date, t.due_time nulls last) rn, t.due_date dd, t.due_time tt,
           '  • <b>' || public._h(t.title) || '</b> — ' || case p_group
             when 1 then to_char(t.due_date, 'DD.MM') || coalesce(' ' || to_char(t.due_time, 'HH24:MI'), '') || ' (' || public._task_left(t.due_date, t.due_time) || ')'
             else coalesce(to_char(t.due_time, 'HH24:MI'), 'kun oxirigacha') end
           || ' · ' || public._h(public._pname(t.created_by)) line
    from public.task_assignees a join public.tasks t on t.id = a.task_id
    where a.profile_id = p_profile and a.status <> 'done' and t.cancelled_at is null
      and case p_group
            when 1 then public._task_deadline(t.due_date, t.due_time) < now()
            when 2 then public._task_deadline(t.due_date, t.due_time) >= now() and t.due_date = public._task_today()
            else t.due_date = public._task_today() + 1 end
  ) x;
  if v_n = 0 or v_lines is null then return null; end if;
  return v_lines || case when v_n > 12 then E'\n  … va yana ' || (v_n - 12) || ' ta' else '' end;
end $$;

create or replace function public.send_task_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare r record; v_txt text; v_g text; v_given text; n int := 0;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Ruxsat yo''q'; end if;
  if public._tg_token() is null then return 0; end if;
  for r in select id, tg_chat_id from public.profiles where active and tg_notify and tg_chat_id is not null loop
    v_txt := '';
    v_g := public._task_digest(r.id, 1);
    if v_g is not null then v_txt := v_txt || E'🔴 <b>Muddati o''tgan:</b>\n' || v_g || E'\n\n'; end if;
    v_g := public._task_digest(r.id, 2);
    if v_g is not null then v_txt := v_txt || E'🟠 <b>Bugun muddati:</b>\n' || v_g || E'\n\n'; end if;
    v_g := public._task_digest(r.id, 3);
    if v_g is not null then v_txt := v_txt || E'🟡 <b>Ertaga muddati:</b>\n' || v_g || E'\n\n'; end if;
    -- buyurgan odamga: ijrochilari kechikkan vazifalar
    select string_agg('  • <b>' || public._h(t.title) || '</b> — ' || (
             select string_agg(public._h(public._pname(a.profile_id)), ', ') from public.task_assignees a where a.task_id = t.id and a.status <> 'done')
           || ' · ' || public._task_left(t.due_date, t.due_time), E'\n' order by t.due_date, t.due_time nulls last)
      into v_given
    from (select * from public.tasks t0 where t0.created_by = r.id and t0.cancelled_at is null
            and public._task_deadline(t0.due_date, t0.due_time) < now()
            and exists (select 1 from public.task_assignees a0 where a0.task_id = t0.id and a0.status <> 'done')
          order by t0.due_date limit 12) t;
    if v_given is not null then v_txt := v_txt || E'🚨 <b>Siz buyurgan, muddati o''tgan vazifalar:</b>\n' || v_given || E'\n\n'; end if;
    if v_txt = '' then continue; end if;
    perform public._tg_send_to(r.tg_chat_id::text, E'⏰ <b>Vazifalar eslatmasi</b> — ' || to_char(public._task_today(), 'DD.MM.YYYY') || E'\n\n' || rtrim(v_txt, E'\n'), 'vazifa_eslatma', r.id);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Jadval: vazifa eslatmasi ham (13-fayldagi funksiyaning yangilangan varianti)
create or replace function public.reschedule_telegram() returns text
language plpgsql security definer set search_path = public, cron as $$
declare v text; h int; m int; res text := ''; j record;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Ruxsat yo''q'; end if;
  perform cron.unschedule(jobid) from cron.job
    where jobname in ('davomat_report','davomat_reminder','davomat_remind_day','davomat_remind_night','davomat_shift_report','davomat_tasks');
  for j in select * from (values
      ('report_time',       'davomat_report',       'select public.send_daily_report()',                  'hisobot'),
      ('shift_report_time', 'davomat_shift_report', 'select public.send_shift_reports()',                 'smena hisoboti'),
      ('reminder_time',     'davomat_reminder',     'select public.send_reminder()',                      'guruhga eslatma'),
      ('remind_day_time',   'davomat_remind_day',   'select public.send_personal_reminders(''kunduzgi'')', 'kunduzgi eslatma'),
      ('remind_night_time', 'davomat_remind_night', 'select public.send_personal_reminders(''tungi'')',    'tungi eslatma'),
      ('task_remind_time',  'davomat_tasks',        'select public.send_task_reminders()',                'vazifa eslatmasi')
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

-- Kunlik hisobot: yordamga chiqqanlar (🆘) ko'rsatiladi (13-fayldagi funksiyaning yangilangan varianti)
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
           count(a.id) filter (where rs.is_unplanned) unpl,
           count(a.id) filter (where a.is_help) help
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
         || case when r.help > 0 then ' · 🆘 ' || r.help else '' end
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

-- Huquqlar
revoke execute on function public._tg_group(text), public._tg_send_to(text, text, text, uuid), public.set_tg_mute(text[]),
  public._task_deadline(date, time), public._task_today(), public._task_left(date, time), public._task_due_txt(date, time),
  public._task_prio(text), public._pname(uuid), public._task_target_ids(uuid), public.task_targets(), public._task_notify(uuid, text, text),
  public._task_card(bigint), public.create_task(text, text, date, time, text, uuid[]), public.update_task(bigint, text, text, date, time, text),
  public.cancel_task(bigint), public.task_set_status(bigint, text, text), public.task_mark_seen(), public.task_list(text), public.task_counts(),
  public._task_digest(uuid, int), public.send_task_reminders(), public.reschedule_telegram(), public._build_daily_report(date, bigint[])
  from anon, public;
grant execute on function public.set_tg_mute(text[]), public.task_targets(), public.create_task(text, text, date, time, text, uuid[]),
  public.update_task(bigint, text, text, date, time, text), public.cancel_task(bigint), public.task_set_status(bigint, text, text),
  public.task_mark_seen(), public.task_list(text), public.task_counts(), public.send_task_reminders(), public.reschedule_telegram() to authenticated;

select public.reschedule_telegram() as jadval;

commit;

-- Migratsiya belgisi
do $$ begin if to_regclass('public.schema_migrations') is not null then insert into public.schema_migrations(version) values ('16') on conflict do nothing; end if; end $$;
