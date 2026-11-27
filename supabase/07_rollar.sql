-- DAVOMAT 2027 — yangi rollar: Bo'lim boshlig'i, Bo'linma boshlig'i, Smena ustasi
--  * bolim_boshligi   — hamma bo'limlarni faqat ko'radi va hisobot oladi
--  * bolinma_boshligi — biriktirilgan uchastkalarni faqat ko'radi va hisobot oladi
--  * smena_ustasi     — biriktirilgan smena va uchastkalarda belgilaydi, topshiradi, tasdiqlaydi
-- 06_muhandis.sql dan keyin, SQL Editor'da bir marta ishga tushiring. Qayta ishga tushirish xavfsiz.
begin;

-- 1) Rollar
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('admin','usta','viewer','muhandis','bolim_boshligi','bolinma_boshligi','smena_ustasi'));

-- 2) Rahbarlarga biriktirilgan uchastkalar
create table if not exists public.profile_sections (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  section_id bigint not null references public.sections(id) on delete cascade,
  primary key (profile_id, section_id)
);
create index if not exists profile_sections_sec_idx on public.profile_sections(section_id);
alter table public.profile_sections enable row level security;
drop policy if exists ps_select on public.profile_sections;
create policy ps_select on public.profile_sections for select to authenticated
  using (profile_id = auth.uid() or public.is_admin());
drop policy if exists ps_admin on public.profile_sections;
create policy ps_admin on public.profile_sections for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.profile_sections to authenticated;

-- 3) Bo'lim boshlig'i hammasini ko'radi (kuzatuvchi kabi)
create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('admin','viewer','bolim_boshligi'), false)
$$;

-- 4) Foydalanuvchi ko'radigan uchastkalar
create or replace function public.my_section_ids() returns setof bigint
language sql stable security definer set search_path = public as $$
  select id from public.sections where usta_id = auth.uid() and public.my_role() = 'usta'
  union
  select s.id from public.sections s join public.departments d on d.id = s.department_id
  where d.muhandis_belgilaydi and public.my_role() = 'muhandis'
  union
  select ps.section_id from public.profile_sections ps
  where ps.profile_id = auth.uid() and public.my_role() in ('bolinma_boshligi','smena_ustasi')
$$;

-- 5) Uchastkalarni ko'rish (muhandis, bo'linma boshlig'i, smena ustasi)
drop policy if exists sec_select_muh on public.sections;
drop policy if exists sec_select_assigned on public.sections;
create policy sec_select_assigned on public.sections for select to authenticated
  using (id in (select public.my_section_ids()));

-- 6) Belgilash huquqi: usta, muhandis (navbatchilik bo'yicha), smena ustasi
create or replace function public.can_edit_employee_day(p_employee bigint, p_date date) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.is_admin() then true
    when public.my_role() not in ('usta','muhandis','smena_ustasi') then false
    else exists (
      select 1 from public.employees e
      where e.id = p_employee
        and e.section_id in (select public.my_section_ids())
        and not exists (select 1 from public.day_reports r
                        where r.section_id = e.section_id and r.date = p_date and r.status = 'approved')
        and p_date <= (now() at time zone 'Asia/Tashkent')::date
        and p_date >= (now() at time zone 'Asia/Tashkent')::date - 7
        and (public.my_role() <> 'muhandis'
             or (public.my_duty(p_date) in ('kunduzgi','tungi') and public.emp_duty(e.id, p_date) = public.my_duty(p_date)))
    )
  end
$$;

-- 7) Kunni topshirish: faqat belgilaydiganlar
create or replace function public.submit_day(p_section bigint, p_date date) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_admin()
          or (public.my_role() in ('usta','muhandis','smena_ustasi') and p_section in (select public.my_section_ids()))) then
    raise exception 'Ruxsat yo''q';
  end if;
  insert into public.day_reports(section_id, date, status, submitted_by, submitted_at)
  values (p_section, p_date, 'submitted', auth.uid(), now())
  on conflict (section_id, date) do update
    set submitted_by = excluded.submitted_by, submitted_at = excluded.submitted_at
    where public.day_reports.status <> 'approved';
end $$;

-- 8) Tasdiqlash: admin yoki o'z uchastkasida smena ustasi
create or replace function public.approve_day(p_section bigint, p_date date, p_approve boolean default true) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_admin()
          or (public.my_role() = 'smena_ustasi' and p_section in (select public.my_section_ids()))) then
    raise exception 'Ruxsat yo''q';
  end if;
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

-- 9) Ta'til/kasallik: admin, usta, muhandis kiritadi (rahbarlar faqat ko'radi)
drop policy if exists lv_write on public.leaves;
create policy lv_write on public.leaves for all to authenticated
  using (public.is_admin() or (public.my_role() in ('usta','muhandis')
         and employee_id in (select id from public.employees where section_id in (select public.my_section_ids()))))
  with check (public.is_admin() or (public.my_role() in ('usta','muhandis')
         and employee_id in (select id from public.employees where section_id in (select public.my_section_ids()))));

commit;

select role, count(*) from public.profiles group by role order by role;

-- Migratsiya belgisi (12-fayldagi jurnal mavjud bo'lsa)
do $$ begin if to_regclass('public.schema_migrations') is not null then insert into public.schema_migrations(version) values ('07') on conflict do nothing; end if; end $$;
