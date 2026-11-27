-- DAVOMAT 2027 — Tabelchi roli va Kuzatuvchi rolining yangi huquqlari
--  * tabelchi — hamma bo'limlar oylik tabelini ko'radi va Excelga oladi, hech narsani o'zgartirmaydi
--  * viewer (Kuzatuvchi) — faqat TASDIQLANGAN davomatni sana va smena bo'yicha ko'radi, boshqa hech narsa
-- 07_rollar.sql dan keyin, SQL Editor'da bir marta ishga tushiring. Qayta ishga tushirish xavfsiz.
begin;

-- 1) Rollar
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('admin','usta','viewer','muhandis','bolim_boshligi','bolinma_boshligi','smena_ustasi','tabelchi'));

-- 2) "Hammasini ko'radiganlar": admin, bo'lim boshlig'i, tabelchi (kuzatuvchi endi bu ro'yxatda emas)
create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('admin','bolim_boshligi','tabelchi'), false)
$$;

create or replace function public.is_viewer() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() = 'viewer', false)
$$;
revoke execute on function public.is_viewer() from anon, public;
grant execute on function public.is_viewer() to authenticated;

-- 3) Kuzatuvchi: uchastka va xodim nomlari (davomatni ko'rsatish uchun)
drop policy if exists sec_select_viewer on public.sections;
create policy sec_select_viewer on public.sections for select to authenticated using (public.is_viewer());
drop policy if exists emp_select_viewer on public.employees;
create policy emp_select_viewer on public.employees for select to authenticated using (public.is_viewer());

-- 4) Kuzatuvchi: faqat tasdiqlangan kunlar
drop policy if exists dr_select_viewer on public.day_reports;
create policy dr_select_viewer on public.day_reports for select to authenticated
  using (public.is_viewer() and status = 'approved');

drop policy if exists att_select_viewer on public.attendance;
create policy att_select_viewer on public.attendance for select to authenticated
  using (public.is_viewer() and exists (
    select 1 from public.employees e
    join public.day_reports r on r.section_id = e.section_id and r.date = attendance.date and r.status = 'approved'
    where e.id = attendance.employee_id));

commit;

select role, count(*) from public.profiles group by role order by role;

-- Migratsiya belgisi (12-fayldagi jurnal mavjud bo'lsa)
do $$ begin if to_regclass('public.schema_migrations') is not null then insert into public.schema_migrations(version) values ('08') on conflict do nothing; end if; end $$;
