-- =====================================================================
--  12. TIZIM YANGILANISHI
--   A) Qaysi SQL fayllar ishga tushirilganini yozib borish (schema_migrations)
--   B) Erta ketish: ishlanmagan soatlar (tabel uchun) va smena tugash vaqtlari
--   C) "Parolni unutdim" — so'rov adminlarga Telegram orqali boradi
--   D) Zaxira nusxa sanasi (settings.last_backup_at)
--  Talab: 01–11 fayllar avval ishga tushirilgan bo'lsin.
-- =====================================================================

-- ---------------------------------------------------------------------
-- A) Migratsiyalar jurnali
-- ---------------------------------------------------------------------
create table if not exists public.schema_migrations (
  version    text primary key,
  applied_at timestamptz not null default now()
);
alter table public.schema_migrations enable row level security;
drop policy if exists sm_select on public.schema_migrations;
create policy sm_select on public.schema_migrations for select to authenticated using (true);
grant select on public.schema_migrations to authenticated;

-- Oldin ishga tushirilgan fayllarni ular yaratgan obyektlar bo'yicha aniqlaymiz
do $$
declare v text;
begin
  for v in
    select x.v from (values
      ('01', to_regclass('public.attendance') is not null),
      ('02', to_regprocedure('public._tg_token()') is not null),
      ('04', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'sections' and column_name = 'grafik')),
      ('05', exists (select 1 from pg_proc where proname = 'continue_shift_calendar' and pronamespace = 'public'::regnamespace)),
      ('06', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'shift')),
      ('07', to_regclass('public.profile_sections') is not null),
      ('08', exists (select 1 from pg_proc where proname = 'is_viewer' and pronamespace = 'public'::regnamespace)),
      ('09', to_regclass('public.employee_awards') is not null),
      ('10', to_regclass('public.tg_log') is not null),
      ('11', to_regclass('public.early_leaves') is not null)
    ) as x(v, ok) where x.ok
  loop
    insert into public.schema_migrations(version) values (v) on conflict do nothing;
  end loop;
end $$;

create or replace function public.applied_migrations() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(version order by version), '{}') from public.schema_migrations
$$;
grant execute on function public.applied_migrations() to authenticated;

-- ---------------------------------------------------------------------
-- B) Erta ketish: ishlanmagan soat
-- ---------------------------------------------------------------------
alter table public.early_leaves add column if not exists hours numeric(4,1)
  check (hours is null or (hours >= 0 and hours <= 24));

insert into public.settings(key, value) values
  ('day_end_time', '20:00'),
  ('night_end_time', '08:00')
on conflict (key) do nothing;

-- Smena tugash vaqtlari (sozlamalar faqat rahbarlarga ochiq, shu sabab alohida funksiya)
create or replace function public.shift_end_times() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'kunduzgi', coalesce((select nullif(value, '') from public.settings where key = 'day_end_time'), '20:00'),
    'tungi',    coalesce((select nullif(value, '') from public.settings where key = 'night_end_time'), '08:00'))
$$;
grant execute on function public.shift_end_times() to authenticated;

-- Bildirishnoma matniga soatni qo'shamiz (11-dagi funksiyaning yangilangan varianti)
create or replace function public.early_leave_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare e record; v_txt text; v_who text; r record; v_act text; v_h numeric;
begin
  if public._tg_token() is null then return new; end if;
  -- hours ustuni 12-faylda qo'shiladi; to_jsonb orqali o'qiymiz, shunda funksiya ikkala holatda ham ishlaydi
  v_h := nullif(to_jsonb(new) ->> 'hours', '')::numeric;
  if tg_op = 'UPDATE' and old.left_at = new.left_at and old.reason = new.reason
     and old.note is not distinct from new.note
     and (to_jsonb(old) ->> 'hours') is not distinct from (to_jsonb(new) ->> 'hours') then return new; end if;
  select em.*, public._sec_name(em.section_id) as sec into e from public.employees em where em.id = new.employee_id;
  v_who := (select public._h(coalesce(nullif(full_name, ''), username)) from public.profiles where id = auth.uid());
  v_act := case when tg_op = 'UPDATE' then ' (tuzatildi)' else '' end;
  v_txt := '🚪 <b>Ishdan erta ketish</b>' || v_act || E'\n'
        || '<b>' || public._h(e.full_name) || '</b> (' || public._h(coalesce(e.tabel, '')) || ', ' || public._h(coalesce(e.shift, '')) || E' smena)\n'
        || 'Uchastka: ' || coalesce(e.sec, '') || E'\n'
        || 'Sana: ' || to_char(new.date, 'DD.MM.YYYY') || ', ketdi: <b>' || to_char(new.left_at, 'HH24:MI') || '</b>'
        || coalesce(' (' || to_char(v_h, 'FM990.0') || ' soat ishlanmadi)', '') || E'\n'
        || 'Sabab: ' || public._h(new.reason)
        || case when nullif(trim(coalesce(new.note, '')), '') is not null then E'\nIzoh: ' || public._h(new.note) else '' end
        || coalesce(E'\nKiritdi: ' || v_who, '');
  -- Avval xodim smenasi (A/B/D) bilan bir xil smena ustasi; bunday bo'lmasa — uchastkaning barcha smena ustalari
  for r in
    with cand as (
      select p.id, p.tg_chat_id, p.shift, p.tg_notify from public.profiles p
      join public.profile_sections ps on ps.profile_id = p.id
      where ps.section_id = e.section_id and p.role = 'smena_ustasi' and p.active
    ), pick as (
      select * from cand where shift = e.shift
      union all
      select * from cand where not exists (select 1 from cand where shift = e.shift)
    )
    select distinct id, tg_chat_id from pick
    where tg_chat_id is not null and coalesce(tg_notify, true) and id is distinct from auth.uid()
  loop
    perform public._tg_send_to(r.tg_chat_id::text, v_txt, 'erta_ketish', r.id);
  end loop;
  return new;
exception when others then
  return new;   -- bildirishnoma xatosi ma'lumot saqlashga to'sqinlik qilmasin
end $$;

-- ---------------------------------------------------------------------
-- C) "Parolni unutdim"
-- ---------------------------------------------------------------------
create table if not exists public.password_requests (
  id          bigint generated always as identity primary key,
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  created_at  timestamptz not null default now(),
  handled_at  timestamptz,
  handled_by  uuid references public.profiles(id) on delete set null
);
create index if not exists password_requests_open_idx on public.password_requests(created_at desc) where handled_at is null;
alter table public.password_requests enable row level security;
drop policy if exists pr_admin on public.password_requests;
create policy pr_admin on public.password_requests for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
grant select, update, delete on public.password_requests to authenticated;

-- Kirmagan foydalanuvchi ham chaqira oladi. Login mavjudligini oshkor qilmaydi:
-- natija har doim bir xil. Cheklov: bitta login uchun 30 daqiqada 1 ta, jami soatiga 30 ta.
create or replace function public.request_password_reset(p_username text) returns void
language plpgsql security definer set search_path = public as $$
declare p record; v_txt text; a record;
begin
  if p_username is null or length(p_username) > 64 then return; end if;
  if (select count(*) from public.password_requests where created_at > now() - interval '1 hour') >= 30 then return; end if;
  select * into p from public.profiles where lower(username) = lower(trim(p_username)) and active;
  if not found then return; end if;
  if exists (select 1 from public.password_requests where profile_id = p.id and created_at > now() - interval '30 minutes') then return; end if;
  insert into public.password_requests(profile_id) values (p.id);
  if public._tg_token() is null then return; end if;
  v_txt := '🔑 <b>Parolni tiklash so''rovi</b>' || E'\n'
        || public._h(coalesce(nullif(p.full_name, ''), p.username)) || ' (login: <code>' || public._h(p.username) || '</code>, '
        || public._h(p.role) || E')\n'
        || 'Ilova → Foydalanuvchilar bo''limida yangi parol bering va uni xodimga ayting.';
  for a in select id, tg_chat_id from public.profiles where role = 'admin' and active and tg_chat_id is not null loop
    perform public._tg_send_to(a.tg_chat_id::text, v_txt, 'parol', a.id);
  end loop;
exception when others then
  return;
end $$;
revoke all on function public.request_password_reset(text) from public;
grant execute on function public.request_password_reset(text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- D) Zaxira nusxa sanasi
-- ---------------------------------------------------------------------
insert into public.settings(key, value) values ('last_backup_at', '') on conflict (key) do nothing;

-- ---------------------------------------------------------------------
insert into public.schema_migrations(version) values ('12') on conflict do nothing;
notify pgrst, 'reload schema';
