-- DAVOMAT 2027 — navbatchi muhandis roli
-- Muhandis (A, B yoki D smena) o'sha kuni o'zi bilan bir vaqtda (kunduzgi yoki tungi) ishlayotgan
-- "muhandis belgilaydigan" bo'limlar (Ofis xodimlari, Tarozibonlar) xodimlarini belgilaydi.
-- SQL Editor'da bir marta ishga tushiring. Qayta ishga tushirish xavfsiz.
begin;

-- 1) Rol va muhandis smenasi
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('admin','usta','viewer','muhandis'));
alter table public.profiles add column if not exists shift text;
alter table public.profiles drop constraint if exists profiles_shift_check;
alter table public.profiles add constraint profiles_shift_check check (shift is null or shift in ('A','B','D'));

-- 2) Qaysi bo'limlarni navbatchi muhandis belgilaydi
alter table public.departments add column if not exists muhandis_belgilaydi boolean not null default false;
update public.departments set muhandis_belgilaydi = true where name in ('Ofis xodimlari', 'Tarozibonlar');

-- 3) Rol/smenani faqat admin o'zgartiradi
create or replace function public.protect_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() and auth.uid() is not null then
    if new.role is distinct from old.role or new.active is distinct from old.active
       or new.username is distinct from old.username or new.shift is distinct from old.shift then
      raise exception 'Ruxsat yo''q';
    end if;
  end if;
  return new;
end $$;

-- 4) Xodim berilgan kuni qaysi vaqtda ishlaydi: kunduzgi / tungi / dam (grafik bo'lmasa null)
create or replace function public.emp_duty(p_employee bigint, p_date date) returns text
language sql stable security definer set search_path = public as $$
  select case
    when e.shift in ('C','K') or coalesce(s.grafik, '3') = '1' then 'kunduzgi'
    else (select c.shift_time from public.shift_calendar c
          where c.grafik = coalesce(s.grafik, '3') and c.date = p_date and c.shift = e.shift)
  end
  from public.employees e left join public.sections s on s.id = e.section_id
  where e.id = p_employee
$$;

-- Joriy muhandis o'sha kuni qaysi vaqtda navbatchi (3 smenali grafik bo'yicha)
create or replace function public.my_duty(p_date date) returns text
language sql stable security definer set search_path = public as $$
  select c.shift_time from public.profiles p
  join public.shift_calendar c on c.grafik = '3' and c.date = p_date and c.shift = p.shift
  where p.id = auth.uid() and p.role = 'muhandis' and p.active
$$;

-- 5) Muhandis ko'radigan uchastkalar: muhandis belgilaydigan bo'limlarning hammasi (ko'rish uchun)
create or replace function public.my_section_ids() returns setof bigint
language sql stable security definer set search_path = public as $$
  select id from public.sections where usta_id = auth.uid() and public.my_role() = 'usta'
  union
  select s.id from public.sections s join public.departments d on d.id = s.department_id
  where d.muhandis_belgilaydi and public.my_role() = 'muhandis'
$$;

-- 6) Belgilash huquqi: muhandis faqat o'zi bilan bir vaqtda ishlayotgan xodimni
create or replace function public.can_edit_employee_day(p_employee bigint, p_date date) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.is_admin() then true
    when public.my_role() not in ('usta','muhandis') then false
    else exists (
      select 1 from public.employees e
      where e.id = p_employee
        and e.section_id in (select public.my_section_ids())
        and not exists (select 1 from public.day_reports r
                        where r.section_id = e.section_id and r.date = p_date and r.status = 'approved')
        and p_date <= (now() at time zone 'Asia/Tashkent')::date
        and p_date >= (now() at time zone 'Asia/Tashkent')::date - 7
        and (public.my_role() = 'usta'
             or (public.my_duty(p_date) in ('kunduzgi','tungi') and public.emp_duty(e.id, p_date) = public.my_duty(p_date)))
    )
  end
$$;

revoke execute on function public.emp_duty(bigint, date), public.my_duty(date) from anon, public;
grant execute on function public.emp_duty(bigint, date), public.my_duty(date) to authenticated;

-- Muhandis o'z bo'limlaridagi uchastkalarni ko'radi
drop policy if exists sec_select_muh on public.sections;
create policy sec_select_muh on public.sections for select to authenticated
  using (public.my_role() = 'muhandis' and id in (select public.my_section_ids()));

commit;

select name as bolim, muhandis_belgilaydi from public.departments order by sort, name;

-- Migratsiya belgisi (12-fayldagi jurnal mavjud bo'lsa)
do $$ begin if to_regclass('public.schema_migrations') is not null then insert into public.schema_migrations(version) values ('06') on conflict do nothing; end if; end $$;
