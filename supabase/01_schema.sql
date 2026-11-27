-- =====================================================================
--  DAVOMAT 2027 — baza sxemasi
--  Supabase > SQL Editor > New query > shu faylni to'liq joylab, Run.
--  Qayta ishga tushirish xavfsiz (mavjud ma'lumot o'chmaydi).
-- =====================================================================

-- ---------- Foydalanuvchi profillari ----------
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  username    text unique not null,
  full_name   text not null default '',
  role        text not null default 'usta' check (role in ('admin','usta','viewer')),
  phone       text,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

-- ---------- Bo'limlar ----------
create table if not exists public.departments (
  id          bigint generated always as identity primary key,
  name        text not null unique,
  sort        int not null default 0,
  created_at  timestamptz not null default now()
);

-- ---------- Uchastkalar (har biriga usta biriktiriladi) ----------
create table if not exists public.sections (
  id             bigint generated always as identity primary key,
  department_id  bigint not null references public.departments(id) on delete restrict,
  name           text not null,
  usta_id        uuid references public.profiles(id) on delete set null,
  slots          int not null default 0 check (slots >= 0),   -- ish o'rinlari soni (vakant hisobi uchun)
  active         boolean not null default true,
  created_at     timestamptz not null default now(),
  unique (department_id, name)
);
create index if not exists sections_usta_idx on public.sections(usta_id);

-- ---------- Xodimlar ----------
create table if not exists public.employees (
  id           bigint generated always as identity primary key,
  tabel        text not null unique,
  full_name    text not null,
  position     text,
  phone        text,
  section_id   bigint references public.sections(id) on delete set null,
  shift        text not null default 'A' check (shift in ('A','B','D','K')),  -- K = smenasiz (kunduzgi doimiy)
  hire_date    date,
  birth_date   date,
  notes        text,
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists employees_section_idx on public.employees(section_id);

-- ---------- Holat / sabab kodlari ----------
create table if not exists public.reasons (
  code        text primary key,
  name_uz     text not null,
  name_ru     text not null,
  color       text not null default '#64748b',
  is_absence  boolean not null default true,   -- kelmaganlik hisoblanadimi
  is_late     boolean not null default false,  -- kechikish (keldi, lekin kech)
  sort        int not null default 0,
  active      boolean not null default true
);

insert into public.reasons(code,name_uz,name_ru,color,is_absence,is_late,sort) values
 ('K',     'Keldi',                          'Явка',                         '#16a34a', false, false, 0),
 ('VAQT',  'Kechikib keldi',                 'Опоздание',                    '#d97706', false, true,  1),
 ('BS',    'Kasallik (1 kunlik)',            'Болезнь (1 день)',             '#f59e0b', true,  false, 10),
 ('B',     'Kasallik (bir necha kunlik)',    'Больничный',                   '#fb923c', true,  false, 11),
 ('OT',    'Otgul',                          'Отгул',                        '#3b82f6', true,  false, 12),
 ('TO',    'Mehnat ta''tili',                'Трудовой отпуск',              '#8b5cf6', true,  false, 13),
 ('UO',    'O''qish ta''tili',               'Учебный отпуск',               '#06b6d4', true,  false, 14),
 ('G',     'Davlat xizmatlari',              'Гос. обязанности',             '#10b981', true,  false, 15),
 ('V',     'Dam olish kuni',                 'Выходной',                     '#64748b', true,  false, 16),
 ('P',     'Sababsiz kelmaganlik',           'Прогул',                       '#dc2626', true,  false, 17),
 ('KM',    'Komandirovka',                   'Командировка',                 '#0ea5e9', true,  false, 18),
 ('A/ART', 'Har xil holatlar 1',             'Прочее 1',                     '#d946ef', true,  false, 19),
 ('AP/APT','Har xil holatlar 2',             'Прочее 2',                     '#ec4899', true,  false, 20),
 ('AS/AST','Har xil holatlar 3',             'Прочее 3',                     '#f43f5e', true,  false, 21),
 ('?',     'Noma''lum',                      'Неизвестно',                   '#94a3b8', true,  false, 22)
on conflict (code) do nothing;

-- ---------- Kunlik davomat (har xodimga kuniga bitta yozuv) ----------
create table if not exists public.attendance (
  id           bigint generated always as identity primary key,
  date         date not null,
  employee_id  bigint not null references public.employees(id) on delete cascade,
  status       text not null default 'K' references public.reasons(code) on update cascade,
  shift_time   text not null default 'kunduzgi' check (shift_time in ('kunduzgi','tungi')),
  late_hours   numeric(4,1) check (late_hours is null or (late_hours >= 0 and late_hours <= 24)),
  note         text,
  marked_by    uuid references public.profiles(id) on delete set null default auth.uid(),
  updated_at   timestamptz not null default now(),
  unique (employee_id, date)
);
create index if not exists attendance_date_idx on public.attendance(date);

-- ---------- Oldindan rejalashtirilgan ta'til / kasallik ----------
create table if not exists public.leaves (
  id           bigint generated always as identity primary key,
  employee_id  bigint not null references public.employees(id) on delete cascade,
  reason_code  text not null references public.reasons(code) on update cascade,
  date_from    date not null,
  date_to      date not null,
  note         text,
  created_by   uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  check (date_to >= date_from)
);
create index if not exists leaves_emp_idx on public.leaves(employee_id, date_from, date_to);

-- ---------- Uchastka kunlik hisoboti: topshirish / tasdiqlash ----------
create table if not exists public.day_reports (
  id            bigint generated always as identity primary key,
  section_id    bigint not null references public.sections(id) on delete cascade,
  date          date not null,
  status        text not null default 'submitted' check (status in ('submitted','approved')),
  submitted_by  uuid references public.profiles(id) on delete set null,
  submitted_at  timestamptz,
  approved_by   uuid references public.profiles(id) on delete set null,
  approved_at   timestamptz,
  unique (section_id, date)
);

-- ---------- Smena grafigi ----------
create table if not exists public.shift_calendar (
  date        date not null,
  shift       text not null check (shift in ('A','B','D')),
  shift_time  text not null check (shift_time in ('kunduzgi','tungi','dam')),
  primary key (date, shift)
);

-- ---------- Sozlamalar ----------
create table if not exists public.settings (
  key    text primary key,
  value  text
);
insert into public.settings(key,value) values
  ('telegram_chat_id',''),
  ('report_time','18:00'),
  ('reminder_time','10:00'),
  ('streak_days','3'),
  ('company_name','Davomat')
on conflict (key) do nothing;

-- ---------- O'zgarishlar jurnali ----------
create table if not exists public.audit_log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  user_id     uuid,
  action      text not null,
  table_name  text not null,
  row_id      text,
  old_data    jsonb,
  new_data    jsonb
);
create index if not exists audit_at_idx on public.audit_log(at desc);

-- =====================================================================
--  Yordamchi funksiyalar
-- =====================================================================
create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and active
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() = 'admin', false)
$$;

create or replace function public.is_staff() returns boolean   -- admin yoki kuzatuvchi
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('admin','viewer'), false)
$$;

create or replace function public.my_section_ids() returns setof bigint
language sql stable security definer set search_path = public as $$
  select id from public.sections where usta_id = auth.uid() and public.my_role() = 'usta'
$$;

create or replace function public.can_edit_employee_day(p_employee bigint, p_date date) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.is_admin() then true
    when public.my_role() <> 'usta' then false
    else exists (
      select 1 from public.employees e
      where e.id = p_employee
        and e.section_id in (select public.my_section_ids())
        and not exists (select 1 from public.day_reports r
                        where r.section_id = e.section_id and r.date = p_date and r.status = 'approved')
        and p_date <= (now() at time zone 'Asia/Tashkent')::date
        and p_date >= (now() at time zone 'Asia/Tashkent')::date - 7
    )
  end
$$;

-- Yangi auth foydalanuvchi -> profil. Birinchi foydalanuvchi avtomatik admin bo'ladi.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_role text;
begin
  -- Rol foydalanuvchi yuborgan ma'lumotdan OLINMAYDI (xavfsizlik). Birinchi foydalanuvchi — admin,
  -- qolganlari 'usta' (uchastka biriktirilmaguncha hech narsani ko'rmaydi). Rolni admin keyin belgilaydi.
  v_role := case when not exists (select 1 from public.profiles) then 'admin' else 'usta' end;
  insert into public.profiles(id, username, full_name, role)
  values (new.id,
          lower(split_part(new.email,'@',1)),
          coalesce(new.raw_user_meta_data->>'full_name', ''),
          v_role)
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Oddiy foydalanuvchi o'z rolini o'zgartira olmasin
create or replace function public.protect_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() and auth.uid() is not null then
    if new.role is distinct from old.role or new.active is distinct from old.active
       or new.username is distinct from old.username then
      raise exception 'Ruxsat yo''q';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists protect_profile_trg on public.profiles;
create trigger protect_profile_trg before update on public.profiles
  for each row execute function public.protect_profile();

-- updated_at
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists employees_touch on public.employees;
create trigger employees_touch before update on public.employees for each row execute function public.touch_updated_at();
drop trigger if exists attendance_touch on public.attendance;
create trigger attendance_touch before update on public.attendance for each row execute function public.touch_updated_at();

-- Davomat: kim belgilaganini avtomatik yozish, VAQT bo'lmasa kechikishni tozalash
create or replace function public.attendance_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then new.marked_by := auth.uid(); end if;
  if new.status <> 'VAQT' then new.late_hours := null; end if;
  return new;
end $$;
drop trigger if exists attendance_before_trg on public.attendance;
create trigger attendance_before_trg before insert or update on public.attendance
  for each row execute function public.attendance_before();

-- Jurnal triggeri
create or replace function public.audit_trg() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_id text;
begin
  v_id := coalesce(to_jsonb(new)->>'id', to_jsonb(old)->>'id', to_jsonb(new)->>'key', to_jsonb(old)->>'key');
  insert into public.audit_log(user_id, action, table_name, row_id, old_data, new_data)
  values (auth.uid(), tg_op, tg_table_name, v_id,
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['employees','sections','departments','attendance','leaves','day_reports','profiles','settings','reasons']
  loop
    execute format('drop trigger if exists audit_%1$s on public.%1$I', t);
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$I for each row execute function public.audit_trg()', t);
  end loop;
end $$;

-- =====================================================================
--  Hisobot funksiyalari (RPC)
-- =====================================================================

-- Kun bo'yicha uchastkalar jamlanmasi
create or replace function public.day_summary(p_date date)
returns table(section_id bigint, section_name text, department_id bigint, department_name text,
              usta_name text, slots int, employees int, marked int, present int, late int, absent int,
              report_status text)
language sql stable security definer set search_path = public as $$
  select s.id, s.name, d.id, d.name, coalesce(nullif(p.full_name,''), p.username),
         s.slots,
         count(e.id)::int,
         count(a.id)::int,
         count(a.id) filter (where r.is_absence = false)::int,
         count(a.id) filter (where r.is_late)::int,
         count(a.id) filter (where r.is_absence)::int,
         dr.status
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

-- Kunlik trend (davr bo'yicha)
create or replace function public.trend(p_from date, p_to date)
returns table(date date, marked int, present int, late int, absent int)
language sql stable security definer set search_path = public as $$
  select a.date,
         count(*)::int,
         count(*) filter (where not r.is_absence)::int,
         count(*) filter (where r.is_late)::int,
         count(*) filter (where r.is_absence)::int
  from public.attendance a
  join public.reasons r on r.code = a.status
  join public.employees e on e.id = a.employee_id
  where a.date between p_from and p_to
    and (public.is_staff() or e.section_id in (select public.my_section_ids()))
  group by a.date order by a.date
$$;

-- Sabablar bo'yicha taqsimot
create or replace function public.reason_stats(p_from date, p_to date)
returns table(code text, cnt int)
language sql stable security definer set search_path = public as $$
  select a.status, count(*)::int
  from public.attendance a
  join public.employees e on e.id = a.employee_id
  where a.date between p_from and p_to and a.status <> 'K'
    and (public.is_staff() or e.section_id in (select public.my_section_ids()))
  group by a.status order by 2 desc
$$;

-- Ketma-ket sababsiz kelmaganlar (oxirgi belgilangan kunlardan boshlab)
create or replace function public.absence_streaks(p_min int default 3, p_codes text[] default array['P','?'])
returns table(employee_id bigint, tabel text, full_name text, section_name text, days int, last_date date)
language sql stable security definer set search_path = public as $$
  with marks as (
    select a.employee_id, a.date, a.status,
           row_number() over (partition by a.employee_id order by a.date desc) rn
    from public.attendance a
    where a.date >= (now() at time zone 'Asia/Tashkent')::date - 60
  ), firstgood as (
    select employee_id, min(rn) as rn from marks where not (status = any(p_codes)) group by employee_id
  ), streak as (
    select m.employee_id, count(*)::int as days, max(m.date) as last_date
    from marks m left join firstgood f on f.employee_id = m.employee_id
    where m.rn < coalesce(f.rn, 100000)
    group by m.employee_id
  )
  select e.id, e.tabel, e.full_name, s.name, st.days, st.last_date
  from streak st
  join public.employees e on e.id = st.employee_id and e.active
  left join public.sections s on s.id = e.section_id
  where st.days >= p_min
    and (auth.uid() is null or public.is_staff() or e.section_id in (select public.my_section_ids()))
  order by st.days desc
$$;

-- Usta kunni topshiradi
create or replace function public.submit_day(p_section bigint, p_date date) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_admin() or p_section in (select public.my_section_ids())) then
    raise exception 'Ruxsat yo''q';
  end if;
  insert into public.day_reports(section_id, date, status, submitted_by, submitted_at)
  values (p_section, p_date, 'submitted', auth.uid(), now())
  on conflict (section_id, date) do update
    set submitted_by = excluded.submitted_by, submitted_at = excluded.submitted_at
    where public.day_reports.status <> 'approved';
end $$;

-- Admin tasdiqlaydi / tasdiqni bekor qiladi
create or replace function public.approve_day(p_section bigint, p_date date, p_approve boolean default true) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Ruxsat yo''q'; end if;
  if p_approve then
    insert into public.day_reports(section_id, date, status, approved_by, approved_at)
    values (p_section, p_date, 'approved', auth.uid(), now())
    on conflict (section_id, date) do update
      set status = 'approved', approved_by = auth.uid(), approved_at = now();
  else
    update public.day_reports set status = 'submitted', approved_by = null, approved_at = null
    where section_id = p_section and date = p_date;
  end if;
end $$;

-- Smena grafigini naqsh bo'yicha to'ldirish. p_pattern: K=kunduzgi, T=tungi, D=dam (masalan 'KKTTDD')
create or replace function public.fill_shift_pattern(p_shift text, p_start date, p_pattern text, p_from date, p_to date)
returns int language plpgsql security definer set search_path = public as $$
declare d date; n int := 0; len int := length(p_pattern); idx int; ch text;
begin
  if not public.is_admin() then raise exception 'Ruxsat yo''q'; end if;
  if len = 0 or p_pattern !~ '^[KTDktd]+$' then raise exception 'Naqsh faqat K, T, D harflaridan iborat bo''lsin'; end if;
  d := p_from;
  while d <= p_to loop
    idx := (((d - p_start) % len) + len) % len;
    ch := upper(substr(p_pattern, idx + 1, 1));
    insert into public.shift_calendar(date, shift, shift_time)
    values (d, p_shift, case ch when 'K' then 'kunduzgi' when 'T' then 'tungi' else 'dam' end)
    on conflict (date, shift) do update set shift_time = excluded.shift_time;
    n := n + 1; d := d + 1;
  end loop;
  return n;
end $$;

-- =====================================================================
--  Kirish huquqlari (RLS)
-- =====================================================================
alter table public.profiles       enable row level security;
alter table public.departments    enable row level security;
alter table public.sections       enable row level security;
alter table public.employees      enable row level security;
alter table public.reasons        enable row level security;
alter table public.attendance     enable row level security;
alter table public.leaves         enable row level security;
alter table public.day_reports    enable row level security;
alter table public.shift_calendar enable row level security;
alter table public.settings       enable row level security;
alter table public.audit_log      enable row level security;

do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public'
           and tablename in ('profiles','departments','sections','employees','reasons','attendance',
                             'leaves','day_reports','shift_calendar','settings','audit_log')
  loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- profiles
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_staff()
         or id in (select usta_id from public.sections where id in (select public.my_section_ids())));
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());
create policy profiles_admin_delete on public.profiles for delete to authenticated using (public.is_admin());

-- departments / reasons / shift_calendar: hamma ko'radi, admin o'zgartiradi
create policy dep_select on public.departments for select to authenticated using (true);
create policy dep_admin  on public.departments for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy rsn_select on public.reasons for select to authenticated using (true);
create policy rsn_admin  on public.reasons for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy cal_select on public.shift_calendar for select to authenticated using (true);
create policy cal_admin  on public.shift_calendar for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- sections
create policy sec_select on public.sections for select to authenticated
  using (public.is_staff() or usta_id = auth.uid());
create policy sec_admin on public.sections for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- employees
create policy emp_select on public.employees for select to authenticated
  using (public.is_staff() or section_id in (select public.my_section_ids()));
create policy emp_admin on public.employees for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- attendance
create policy att_select on public.attendance for select to authenticated
  using (public.is_staff() or employee_id in (select id from public.employees where section_id in (select public.my_section_ids())));
create policy att_insert on public.attendance for insert to authenticated
  with check (public.can_edit_employee_day(employee_id, date));
create policy att_update on public.attendance for update to authenticated
  using (public.can_edit_employee_day(employee_id, date))
  with check (public.can_edit_employee_day(employee_id, date));
create policy att_delete on public.attendance for delete to authenticated using (public.is_admin());

-- leaves: usta o'z xodimlariga kiritadi, admin hammasiga
create policy lv_select on public.leaves for select to authenticated
  using (public.is_staff() or employee_id in (select id from public.employees where section_id in (select public.my_section_ids())));
create policy lv_write on public.leaves for all to authenticated
  using (public.is_admin() or employee_id in (select id from public.employees where section_id in (select public.my_section_ids())))
  with check (public.is_admin() or employee_id in (select id from public.employees where section_id in (select public.my_section_ids())));

-- day_reports: o'qish; yozish faqat RPC orqali
create policy dr_select on public.day_reports for select to authenticated
  using (public.is_staff() or section_id in (select public.my_section_ids()));
create policy dr_admin on public.day_reports for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- settings / audit
create policy set_select on public.settings for select to authenticated using (public.is_staff());
create policy set_admin  on public.settings for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy aud_select on public.audit_log for select to authenticated using (public.is_admin());

-- Jadval huquqlari (anon hech narsa ko'rmaydi)
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on
  public.profiles, public.departments, public.sections, public.employees, public.reasons,
  public.attendance, public.leaves, public.day_reports, public.shift_calendar, public.settings
  to authenticated;
grant select on public.audit_log to authenticated;
grant usage, select on all sequences in schema public to authenticated;

revoke execute on function
  public.my_role(), public.is_admin(), public.is_staff(), public.my_section_ids(),
  public.can_edit_employee_day(bigint, date),
  public.day_summary(date), public.trend(date, date), public.reason_stats(date, date),
  public.absence_streaks(int, text[]), public.submit_day(bigint, date),
  public.approve_day(bigint, date, boolean), public.fill_shift_pattern(text, date, text, date, date),
  public.handle_new_user(), public.protect_profile(), public.attendance_before(), public.audit_trg()
  from anon, public;
grant execute on function
  public.my_role(), public.is_admin(), public.is_staff(), public.my_section_ids(),
  public.can_edit_employee_day(bigint, date),
  public.day_summary(date), public.trend(date, date), public.reason_stats(date, date),
  public.absence_streaks(int, text[]), public.submit_day(bigint, date),
  public.approve_day(bigint, date, boolean), public.fill_shift_pattern(text, date, text, date, date)
  to authenticated;

-- Migratsiya belgisi (12-fayldagi jurnal mavjud bo'lsa)
do $$ begin if to_regclass('public.schema_migrations') is not null then insert into public.schema_migrations(version) values ('01') on conflict do nothing; end if; end $$;
