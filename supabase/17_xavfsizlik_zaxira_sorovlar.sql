-- DAVOMAT 2027 — 17: avtomatik zaxira, parolni o'zgartirish, «Mening tabelim», so'rovlar, vazifaga izoh va fayl
--  * Har hafta (yakshanba 03:00) bazada zaxira nusxa olinadi (oxirgi 6 tasi saqlanadi), adminga Telegram xabari boradi
--  * Parol: foydalanuvchi o'zi almashtiradi; admin bergan yangi parol bilan kirganda almashtirish majburiy
--  * Yangi rol «Xodim»: faqat o'z davomati, tabeli, ta'tillari; ta'til va smena almashtirish so'rovi yuboradi
--  * So'rovlar: usta / smena ustasi / admin tasdiqlaydi (ta'til tasdiqlansa — «Ta'tillar»ga o'zi yoziladi)
--  * Vazifaga izoh va rasm/PDF biriktirish
-- 16-fayldan keyin, SQL Editor'da bir marta ishga tushiring. Qayta ishga tushirish xavfsiz.
begin;

do $$ begin
  if to_regproc('public.task_list') is null then
    raise exception 'Avval 16_vazifalar_telegram.sql faylini ishga tushiring';
  end if;
end $$;

-- =====================================================================
--  A) PAROL VA XODIM ROLI
-- =====================================================================
alter table public.profiles add column if not exists employee_id bigint references public.employees(id) on delete set null;
create unique index if not exists profiles_employee_uidx on public.profiles(employee_id) where employee_id is not null;
alter table public.profiles add column if not exists pw_changed_at timestamptz;

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('admin','usta','viewer','muhandis','bolim_boshligi','bolinma_boshligi','smena_ustasi','tabelchi','xodim'));

create or replace function public.protect_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() and auth.uid() is not null then
    if new.role is distinct from old.role or new.active is distinct from old.active
       or new.username is distinct from old.username or new.shift is distinct from old.shift
       or new.employee_id is distinct from old.employee_id then
      raise exception 'Ruxsat yo''q';
    end if;
    if new.tg_chat_id is distinct from old.tg_chat_id
       and coalesce(current_setting('davomat.tg_link', true), '') <> '1' then
      raise exception 'Ruxsat yo''q';
    end if;
    if new.pw_changed_at is distinct from old.pw_changed_at
       and coalesce(current_setting('davomat.sys', true), '') <> '1' then
      raise exception 'Ruxsat yo''q';
    end if;
  end if;
  return new;
end $$;

-- Foydalanuvchi parolni almashtirgach ilova shuni belgilaydi
create or replace function public.password_changed() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Ruxsat yo''q'; end if;
  perform set_config('davomat.sys', '1', true);
  update public.profiles set pw_changed_at = now() where id = auth.uid();
  perform set_config('davomat.sys', '', true);
end $$;

-- Admin yangi parol bergach foydalanuvchi birinchi kirishda uni almashtirishi shart
create or replace function public.require_pw_change(p_profile uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Ruxsat yo''q'; end if;
  update public.profiles set pw_changed_at = null where id = p_profile;
end $$;

-- Xodim o'z ma'lumotini ko'radi
create or replace function public.my_employee()
returns table(id bigint, full_name text, tabel text, shift text, job text, section_name text)
language sql stable security definer set search_path = public as $$
  select e.id, e.full_name, e.tabel, e.shift, e."position", coalesce(d.name || ' · ', '') || s.name
  from public.profiles p join public.employees e on e.id = p.employee_id
  left join public.sections s on s.id = e.section_id left join public.departments d on d.id = s.department_id
  where p.id = auth.uid() and p.active
$$;

-- Oy davomati: tasdiqlangan kunlar (yordamga chiqqan kunlar ham)
create or replace function public.my_month(p_month date)
returns table(date date, status text, late_hours numeric, shift_time text, is_help boolean)
language sql stable security definer set search_path = public as $$
  select a.date, a.status, a.late_hours, a.shift_time, a.is_help
  from public.profiles p join public.employees e on e.id = p.employee_id
  join public.attendance a on a.employee_id = e.id
  where p.id = auth.uid() and p.active
    and a.date >= date_trunc('month', p_month)::date and a.date < (date_trunc('month', p_month) + interval '1 month')::date
    and (a.is_help or exists (select 1 from public.day_reports dr where dr.section_id = e.section_id and dr.date = a.date and dr.status = 'approved'))
  order by a.date
$$;

create or replace function public.my_leaves()
returns table(id bigint, reason_code text, date_from date, date_to date, note text)
language sql stable security definer set search_path = public as $$
  select l.id, l.reason_code, l.date_from, l.date_to, l.note
  from public.profiles p join public.leaves l on l.employee_id = p.employee_id
  where p.id = auth.uid() and p.active and l.date_to >= (now() at time zone 'Asia/Tashkent')::date - 365
  order by l.date_from desc
$$;

-- =====================================================================
--  B) SO'ROVLAR (ta'til, smena almashtirish)
-- =====================================================================
create table if not exists public.requests (
  id           bigint generated always as identity primary key,
  kind         text not null check (kind in ('tatil', 'almashtirish')),
  employee_id  bigint not null references public.employees(id) on delete cascade,
  requested_by uuid references public.profiles(id) on delete set null default auth.uid(),
  date_from    date not null,
  date_to      date not null,
  reason_code  text references public.reasons(code) on update cascade,
  with_employee_id bigint references public.employees(id) on delete set null,
  note         text check (note is null or length(note) <= 500),
  status       text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  decided_by   uuid references public.profiles(id) on delete set null,
  decided_at   timestamptz,
  decision_note text check (decision_note is null or length(decision_note) <= 500),
  created_at   timestamptz not null default now(),
  check (date_to >= date_from)
);
create index if not exists requests_emp_idx on public.requests(employee_id, status);
alter table public.requests enable row level security;
drop policy if exists requests_admin_select on public.requests;
create policy requests_admin_select on public.requests for select to authenticated using (public.is_admin());
revoke all on public.requests from anon, authenticated;
grant select on public.requests to authenticated;

create or replace function public._can_decide(p_employee bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(case
    when public.is_admin() then true
    when public.my_role() in ('usta', 'smena_ustasi')
      then exists (select 1 from public.employees e where e.id = p_employee and e.section_id in (select public.my_section_ids()))
    else false end, false)
$$;

-- Tasdiqlovchilarga xabar
create or replace function public._request_notify_deciders(p_employee bigint, p_text text) returns void
language plpgsql security definer set search_path = public as $$
declare r record; v_sec bigint := (select section_id from public.employees where id = p_employee);
begin
  for r in select p.id from public.profiles p
           where p.active and p.role in ('usta', 'smena_ustasi') and v_sec in (select public._profile_section_ids(p.id)) loop
    perform public._task_notify(r.id, p_text, 'sorov');
  end loop;
exception when others then null;
end $$;

create or replace function public.create_request(p_kind text, p_from date, p_to date, p_reason text, p_with bigint, p_note text)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_emp public.employees; v_id bigint; v_today date := (now() at time zone 'Asia/Tashkent')::date; v_txt text;
begin
  select e.* into v_emp from public.profiles p join public.employees e on e.id = p.employee_id where p.id = auth.uid() and p.active;
  if not found then raise exception 'Sizga xodim ma''lumoti biriktirilmagan. Administratorga murojaat qiling'; end if;
  if p_kind not in ('tatil', 'almashtirish') then raise exception 'So''rov turi noto''g''ri'; end if;
  if p_from is null or p_from < v_today then raise exception 'Sana o''tgan bo''lishi mumkin emas'; end if;
  if p_kind = 'almashtirish' then p_to := p_from; end if;
  if p_to is null or p_to < p_from or p_to > p_from + 365 then raise exception 'Muddat noto''g''ri'; end if;
  if p_kind = 'tatil' and not exists (select 1 from public.reasons r where r.code = p_reason and r.is_absence and not r.is_unplanned and r.active) then
    raise exception 'Sababni to''g''ri tanlang';
  end if;
  if p_kind = 'almashtirish' then
    if p_with is null or p_with = v_emp.id or not exists (
         select 1 from public.employees x join public.sections xs on xs.id = x.section_id join public.sections ms on ms.id = v_emp.section_id
         where x.id = p_with and x.active and xs.department_id = ms.department_id) then
      raise exception 'Almashadigan xodim o''sha bo''limdan bo''lishi kerak';
    end if;
    p_reason := null;
  else p_with := null;
  end if;
  if exists (select 1 from public.requests where employee_id = v_emp.id and kind = p_kind and status = 'pending' and date_from = p_from and date_to = p_to) then
    raise exception 'Bunday so''rov allaqachon yuborilgan';
  end if;
  insert into public.requests(kind, employee_id, date_from, date_to, reason_code, with_employee_id, note)
  values (p_kind, v_emp.id, p_from, p_to, p_reason, p_with, nullif(btrim(coalesce(p_note, '')), '')) returning id into v_id;
  v_txt := case when p_kind = 'tatil' then '🏖️ <b>Ta''til so''rovi</b>' else '🔄 <b>Smena almashtirish so''rovi</b>' end
    || E'\n\n👤 ' || public._h(v_emp.full_name) || ' (' || public._h(v_emp.tabel) || ')'
    || E'\n📅 ' || to_char(p_from, 'DD.MM.YYYY') || case when p_to <> p_from then ' – ' || to_char(p_to, 'DD.MM.YYYY') else '' end
    || coalesce(E'\n🔁 Almashadi: ' || (select public._h(full_name) from public.employees where id = p_with), '')
    || coalesce(E'\n💬 ' || public._h(nullif(btrim(coalesce(p_note, '')), '')), '')
    || E'\n\nIlovada «So''rovlar» bo''limida tasdiqlang.';
  perform public._request_notify_deciders(v_emp.id, v_txt);
  return v_id;
end $$;

-- Smena almashtirish uchun: o'sha bo'limdagi hamkasblar (xodim boshqa xodimlarni ko'ra olmaydi, shuning uchun funksiya orqali)
create or replace function public.swap_candidates() returns table(id bigint, full_name text, tabel text, shift text)
language sql stable security definer set search_path = public as $$
  select x.id, x.full_name, x.tabel, x.shift
  from public.profiles p join public.employees me on me.id = p.employee_id
  join public.sections ms on ms.id = me.section_id
  join public.sections xs on xs.department_id = ms.department_id
  join public.employees x on x.section_id = xs.id and x.active and x.id <> me.id
  where p.id = auth.uid() and p.active
  order by x.full_name
$$;

create or replace function public.my_requests()
returns table(id bigint, kind text, date_from date, date_to date, reason_code text, with_name text, note text, status text,
              decided_name text, decided_at timestamptz, decision_note text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select r.id, r.kind, r.date_from, r.date_to, r.reason_code, w.full_name, r.note, r.status, public._pname(r.decided_by), r.decided_at, r.decision_note, r.created_at
  from public.profiles p join public.requests r on r.employee_id = p.employee_id
  left join public.employees w on w.id = r.with_employee_id
  where p.id = auth.uid() and p.active and r.created_at > now() - interval '400 days'
  order by r.created_at desc
$$;

create or replace function public.cancel_request(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.requests r set status = 'cancelled', decided_at = now()
   where r.id = p_id and r.status = 'pending' and r.employee_id = (select employee_id from public.profiles where id = auth.uid());
  if not found then raise exception 'So''rov topilmadi'; end if;
end $$;

-- Tasdiqlovchi uchun: p_all = false — faqat kutayotganlar
create or replace function public.pending_requests(p_all boolean default false)
returns table(id bigint, kind text, employee_id bigint, full_name text, tabel text, section_name text, date_from date, date_to date,
              reason_code text, with_name text, note text, status text, decided_name text, decided_at timestamptz, decision_note text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select r.id, r.kind, e.id, e.full_name, e.tabel, coalesce(d.name || ' · ', '') || s.name, r.date_from, r.date_to, r.reason_code, w.full_name, r.note,
         r.status, public._pname(r.decided_by), r.decided_at, r.decision_note, r.created_at
  from public.requests r join public.employees e on e.id = r.employee_id
  left join public.sections s on s.id = e.section_id left join public.departments d on d.id = s.department_id
  left join public.employees w on w.id = r.with_employee_id
  where public._can_decide(r.employee_id) and (r.status = 'pending' or (p_all and r.created_at > now() - interval '60 days'))
  order by (r.status = 'pending') desc, r.created_at desc
$$;

create or replace function public.pending_request_count() returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.requests r where r.status = 'pending' and public._can_decide(r.employee_id)
$$;

create or replace function public.decide_request(p_id bigint, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r public.requests; v_prof uuid; v_emp public.employees; v_txt text;
begin
  select * into r from public.requests where id = p_id;
  if not found or r.status <> 'pending' then raise exception 'So''rov topilmadi yoki allaqachon ko''rib chiqilgan'; end if;
  if not public._can_decide(r.employee_id) then raise exception 'Ruxsat yo''q'; end if;
  update public.requests set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid(), decided_at = now(),
         decision_note = nullif(btrim(coalesce(p_note, '')), '') where id = p_id;
  if p_approve and r.kind = 'tatil' then
    insert into public.leaves(employee_id, reason_code, date_from, date_to, note) values (r.employee_id, r.reason_code, r.date_from, r.date_to, 'So''rov #' || r.id);
  end if;
  select * into v_emp from public.employees where id = r.employee_id;
  v_txt := case when p_approve then '✅ <b>So''rovingiz tasdiqlandi</b>' else '❌ <b>So''rovingiz rad etildi</b>' end
    || E'\n\n' || case when r.kind = 'tatil' then '🏖️ Ta''til' else '🔄 Smena almashtirish' end
    || E'\n📅 ' || to_char(r.date_from, 'DD.MM.YYYY') || case when r.date_to <> r.date_from then ' – ' || to_char(r.date_to, 'DD.MM.YYYY') else '' end
    || E'\n👤 ' || public._h(public._pname(auth.uid()))
    || coalesce(E'\n💬 ' || public._h(nullif(btrim(coalesce(p_note, '')), '')), '');
  for v_prof in select id from public.profiles where employee_id = r.employee_id loop
    perform public._task_notify(v_prof, v_txt, 'sorov');
  end loop;
end $$;

-- =====================================================================
--  C) VAZIFAGA IZOH VA FAYL
-- =====================================================================
create table if not exists public.task_comments (
  id         bigint generated always as identity primary key,
  task_id    bigint not null references public.tasks(id) on delete cascade,
  author     uuid references public.profiles(id) on delete set null default auth.uid(),
  body       text not null check (length(btrim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists task_comments_task_idx on public.task_comments(task_id);
create table if not exists public.task_files (
  id         bigint generated always as identity primary key,
  task_id    bigint not null references public.tasks(id) on delete cascade,
  uploader   uuid references public.profiles(id) on delete set null default auth.uid(),
  name       text not null check (length(name) <= 120),
  mime       text not null check (mime ~ '^(image/(jpeg|png|webp)|application/pdf)$'),
  size       int not null,
  data       text not null check (length(data) <= 700000),
  created_at timestamptz not null default now()
);
create index if not exists task_files_task_idx on public.task_files(task_id);
alter table public.task_comments enable row level security;
alter table public.task_files enable row level security;
drop policy if exists task_comments_admin_select on public.task_comments;
create policy task_comments_admin_select on public.task_comments for select to authenticated using (public.is_admin());
revoke all on public.task_comments, public.task_files from anon, authenticated;
grant select on public.task_comments to authenticated;

create or replace function public._task_access(p_task bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.is_admin()
    or exists (select 1 from public.tasks t where t.id = p_task and t.created_by = auth.uid())
    or exists (select 1 from public.task_assignees a where a.task_id = p_task and a.profile_id = auth.uid()), false)
$$;

create or replace function public.add_task_comment(p_task bigint, p_body text) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_t public.tasks; v_id bigint; v_p uuid;
begin
  if not public._task_access(p_task) then raise exception 'Ruxsat yo''q'; end if;
  select * into v_t from public.tasks where id = p_task;
  if length(btrim(coalesce(p_body, ''))) = 0 then raise exception 'Izoh bo''sh bo''lmasin'; end if;
  insert into public.task_comments(task_id, body) values (p_task, btrim(p_body)) returning id into v_id;
  for v_p in select x from (select v_t.created_by x union select profile_id from public.task_assignees where task_id = p_task) u where x is not null and x <> auth.uid() loop
    perform public._task_notify(v_p, '💬 <b>Vazifaga izoh</b>' || E'\n\n<b>' || public._h(v_t.title) || '</b>' || E'\n👤 ' || public._h(public._pname(auth.uid())) || E'\n' || public._h(btrim(p_body)));
  end loop;
  return v_id;
end $$;

create or replace function public.task_comments(p_task bigint)
returns table(id bigint, author uuid, author_name text, body text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public._task_access(p_task) then raise exception 'Ruxsat yo''q'; end if;
  return query select c.id, c.author, public._pname(c.author), c.body, c.created_at from public.task_comments c where c.task_id = p_task order by c.id;
end $$;

create or replace function public.add_task_file(p_task bigint, p_name text, p_mime text, p_data text) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  if not public._task_access(p_task) then raise exception 'Ruxsat yo''q'; end if;
  if exists (select 1 from public.tasks where id = p_task and cancelled_at is not null) then raise exception 'Vazifa bekor qilingan'; end if;
  if (select count(*) from public.task_files where task_id = p_task) >= 8 then raise exception 'Bir vazifaga 8 tagacha fayl biriktiriladi'; end if;
  if coalesce(length(p_data), 0) = 0 or length(p_data) > 700000 then raise exception 'Fayl juda katta (500 KB gacha)'; end if;
  insert into public.task_files(task_id, name, mime, size, data) values (p_task, left(coalesce(nullif(p_name, ''), 'fayl'), 120), p_mime, (length(p_data) * 3 / 4), p_data) returning id into v_id;
  return v_id;
end $$;

create or replace function public.task_files(p_task bigint)
returns table(id bigint, name text, mime text, size int, uploader_name text, created_at timestamptz, mine boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public._task_access(p_task) then raise exception 'Ruxsat yo''q'; end if;
  return query select f.id, f.name, f.mime, f.size, public._pname(f.uploader), f.created_at, f.uploader = auth.uid() from public.task_files f where f.task_id = p_task order by f.id;
end $$;

create or replace function public.task_file(p_file bigint) returns table(name text, mime text, data text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public._task_access((select task_id from public.task_files where id = p_file)) then raise exception 'Ruxsat yo''q'; end if;
  return query select f.name, f.mime, f.data from public.task_files f where f.id = p_file;
end $$;

create or replace function public.delete_task_file(p_file bigint) returns void
language plpgsql security definer set search_path = public as $$
declare f public.task_files;
begin
  select * into f from public.task_files where id = p_file;
  if not found then return; end if;
  if not (public.is_admin() or f.uploader = auth.uid() or exists (select 1 from public.tasks t where t.id = f.task_id and t.created_by = auth.uid())) then raise exception 'Ruxsat yo''q'; end if;
  delete from public.task_files where id = p_file;
end $$;

-- Ro'yxat uchun: izoh va fayl sonlari
create or replace function public.task_extra(p_ids bigint[]) returns table(task_id bigint, comments int, files int)
language sql stable security definer set search_path = public as $$
  select t, (select count(*)::int from public.task_comments c where c.task_id = t), (select count(*)::int from public.task_files f where f.task_id = t)
  from unnest(p_ids) t where public._task_access(t)
$$;

-- =====================================================================
--  D) AVTOMATIK ZAXIRA (bazada, oxirgi 6 ta)
-- =====================================================================
create table if not exists public.db_backups (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  kind       text not null default 'qo''lda',
  bytes      bigint not null default 0,
  data       jsonb not null
);
alter table public.db_backups enable row level security;
revoke all on public.db_backups from anon, authenticated;

create or replace function public.make_backup(p_kind text default 'qo''lda') returns bigint
language plpgsql security definer set search_path = public as $$
declare t text; v jsonb; res jsonb := '{}'::jsonb; v_id bigint; v_txt text;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Ruxsat yo''q'; end if;
  foreach t in array array['departments','sections','employees','profiles','profile_sections','reasons','attendance','day_reports','leaves',
                           'shift_calendar','early_leaves','employee_awards','employee_uniforms','tasks','task_assignees','task_comments','requests','settings'] loop
    if to_regclass('public.' || t) is not null then
      execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x', t) into v;
      res := res || jsonb_build_object(t, v);
    end if;
  end loop;
  v_txt := (jsonb_build_object('app', 'Davomat 2027', 'created_at', now(), 'created_by', 'server', 'tables', res))::text;
  insert into public.db_backups(kind, bytes, data) values (p_kind, length(v_txt), v_txt::jsonb) returning id into v_id;
  delete from public.db_backups where id not in (select id from public.db_backups order by id desc limit 6);
  return v_id;
end $$;

create or replace function public.list_backups() returns table(id bigint, created_at timestamptz, kind text, bytes bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Ruxsat yo''q'; end if;
  return query select b.id, b.created_at, b.kind, b.bytes from public.db_backups b order by b.id desc;
end $$;

create or replace function public.get_backup(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Ruxsat yo''q'; end if;
  return (select data from public.db_backups where id = p_id);
end $$;

-- Haftalik: nusxa olish + adminlarga xabar
create or replace function public.weekly_backup() returns bigint
language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_mb numeric; a record;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Ruxsat yo''q'; end if;
  v_id := public.make_backup('haftalik');
  v_mb := round((select bytes from public.db_backups where id = v_id) / 1048576.0, 1);
  for a in select id from public.profiles where role = 'admin' and active loop
    perform public._task_notify(a.id, '💾 <b>Haftalik zaxira nusxa tayyor</b>' || E'\n\nHajmi: ' || v_mb || E' MB\nBu nusxa bazada saqlanadi (oxirgi 6 ta). Loyiha yo''qolishidan himoya uchun faylni ham yuklab oling: Sozlamalar → Zaxira nusxa.', 'zaxira');
  end loop;
  return v_id;
exception when others then
  for a in select id from public.profiles where role = 'admin' and active loop
    perform public._task_notify(a.id, '⚠️ <b>Haftalik zaxira nusxa olinmadi</b>' || E'\n' || public._h(sqlerrm), 'zaxira');
  end loop;
  return null;
end $$;

create or replace function public.schedule_backup() returns void
language plpgsql security definer set search_path = public, cron as $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'davomat_backup';
  perform cron.schedule('davomat_backup', '0 22 * * 6', 'select public.weekly_backup()');   -- shanba 22:00 UTC = yakshanba 03:00 Toshkent
end $$;

-- «So'rov» xabarlari «jarayon» guruhida
create or replace function public._tg_group(p_kind text) returns text
language sql immutable as $$
  select case
    when p_kind in ('hisobot', 'smena_hisobot', 'guruh') then 'hisobot'
    when p_kind in ('eslatma') then 'eslatma'
    when p_kind in ('vazifa', 'vazifa_eslatma') then 'vazifa'
    when p_kind in ('topshirildi', 'tasdiqlandi', 'erta_ketish', 'grafik', 'sorov') then 'jarayon'
    else 'tizim' end
$$;

-- Huquqlar
revoke execute on function public.password_changed(), public.require_pw_change(uuid), public.my_employee(), public.my_month(date), public.my_leaves(),
  public._can_decide(bigint), public._request_notify_deciders(bigint, text), public.create_request(text, date, date, text, bigint, text),
  public.my_requests(), public.swap_candidates(), public.cancel_request(bigint), public.pending_requests(boolean), public.pending_request_count(), public.decide_request(bigint, boolean, text),
  public._task_access(bigint), public.add_task_comment(bigint, text), public.task_comments(bigint), public.add_task_file(bigint, text, text, text),
  public.task_files(bigint), public.task_file(bigint), public.delete_task_file(bigint), public.task_extra(bigint[]),
  public.make_backup(text), public.list_backups(), public.get_backup(bigint), public.weekly_backup(), public.schedule_backup(), public._tg_group(text)
  from anon, public;
grant execute on function public.password_changed(), public.require_pw_change(uuid), public.my_employee(), public.my_month(date), public.my_leaves(),
  public.create_request(text, date, date, text, bigint, text), public.my_requests(), public.swap_candidates(), public.cancel_request(bigint), public.pending_requests(boolean),
  public.pending_request_count(), public.decide_request(bigint, boolean, text), public.add_task_comment(bigint, text), public.task_comments(bigint),
  public.add_task_file(bigint, text, text, text), public.task_files(bigint), public.task_file(bigint), public.delete_task_file(bigint), public.task_extra(bigint[]),
  public.make_backup(text), public.list_backups(), public.get_backup(bigint) to authenticated;

select public.schedule_backup();

commit;

-- Migratsiya belgisi
do $$ begin if to_regclass('public.schema_migrations') is not null then insert into public.schema_migrations(version) values ('17') on conflict do nothing; end if; end $$;
