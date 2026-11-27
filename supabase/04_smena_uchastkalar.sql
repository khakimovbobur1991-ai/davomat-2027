-- DAVOMAT 2027 — har bir bo'limni smenalar bo'yicha uchastkalarga bo'lish
-- SQL Editor'da bir marta ishga tushiring. Qayta ishga tushirish xavfsiz.
--   UB, PPS1, Cleaning, Tarozibonlar : A, B, D smenalar
--   UA, PPS2                         : A, B smenalar
--   Ofis xodimlari                   : A, B, D va C (1 smenali, kunduzgi)
-- Har bir uchastka = "<smena> smena", ustasi alohida biriktiriladi.
begin;

-- 1) C smena (1 smenali, kunduzgi) — yangi qiymat
alter table public.employees drop constraint if exists employees_shift_check;
alter table public.employees add constraint employees_shift_check check (shift in ('A','B','D','C','K'));
update public.employees set shift = 'C' where shift = 'K';

-- 2) Yangi bo'limlar
insert into public.departments(name, sort) values ('Tarozibonlar', 5), ('Ofis xodimlari', 6)
on conflict (name) do nothing;

-- 3) Smena uchastkalarini yaratish, xodimlarni ko'chirish, eski umumiy uchastkani olib tashlash
do $$
declare
  plan constant jsonb := '{
    "UB": ["A","B","D"], "PPS1": ["A","B","D"], "Cleaning": ["A","B","D"], "Tarozibonlar": ["A","B","D"],
    "UA": ["A","B"], "PPS2": ["A","B"],
    "Ofis xodimlari": ["A","B","D","C"]
  }';
  dep record; sh text; n int; old_sec record; per int; new_id bigint;
begin
  for dep in select d.id, d.name, plan -> d.name as shifts from public.departments d where plan ? d.name loop
    n := jsonb_array_length(dep.shifts);
    select * into old_sec from public.sections where department_id = dep.id and name = dep.name || ' uchastkasi';
    per := case when old_sec.id is null then 0 else coalesce(old_sec.slots, 0) / n end;

    for sh in select jsonb_array_elements_text(dep.shifts) loop
      insert into public.sections(department_id, name, slots)
      values (dep.id, sh || ' smena', per)
      on conflict (department_id, name) do nothing;
      select id into new_id from public.sections where department_id = dep.id and name = sh || ' smena';

      -- shu bo'limdagi shu smena xodimlari yangi uchastkaga
      update public.employees e set section_id = new_id
      from public.sections s
      where e.section_id = s.id and s.department_id = dep.id and e.shift = sh and s.id <> new_id
        and s.name = dep.name || ' uchastkasi';

      -- eski uchastka ustasi A smenaga o'tadi (agar u bo'sh bo'lsa)
      if sh = 'A' and old_sec.id is not null and old_sec.usta_id is not null then
        update public.sections set usta_id = old_sec.usta_id where id = new_id and usta_id is null;
      end if;
    end loop;

    -- smenasi rejada yo'q xodimlar (masalan, UA'dagi D) birinchi smenaga
    if old_sec.id is not null then
      update public.employees set section_id = (select id from public.sections where department_id = dep.id and name = (dep.shifts->>0) || ' smena')
      where section_id = old_sec.id;
      if exists (select 1 from public.day_reports where section_id = old_sec.id) then
        update public.sections set active = false where id = old_sec.id;
      else
        delete from public.sections where id = old_sec.id;
      end if;
    end if;
  end loop;
end $$;

commit;

-- Natija
select d.name as bolim, s.name as uchastka, s.slots as orinlar,
       (select count(*) from public.employees e where e.section_id = s.id and e.active) as xodimlar
from public.sections s join public.departments d on d.id = s.department_id
where s.active order by d.sort, d.name, s.name;
