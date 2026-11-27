-- DAVOMAT 2027 — smena uchastkalari va ikki xil smena grafigi
-- SQL Editor'da ishga tushiring. Qayta ishga tushirish xavfsiz.
--   3 smenali grafik (UB tipi)  : A, B, D — ikkitasi ishlaydi (kunduzgi/tungi), bittasi dam
--     UB, PPS1, Cleaning, Tarozibonlar
--   2 smenali grafik (UA tipi)  : A, B — bir sutkada ikki smena
--     UA, PPS2
--   Ofis xodimlari: A/B/D (UB grafigi), A/B (UA grafigi), C (1 smenali, kunduzgi)
begin;

-- 1) C smena (1 smenali, kunduzgi)
alter table public.employees drop constraint if exists employees_shift_check;
alter table public.employees add constraint employees_shift_check check (shift in ('A','B','D','C','K'));
update public.employees set shift = 'C' where shift = 'K';

-- 2) Uchastka qaysi grafik bo'yicha ishlaydi: '3' = 3 smenali, '2' = 2 smenali, '1' = 1 smenali (C)
alter table public.sections add column if not exists grafik text not null default '3';
alter table public.sections drop constraint if exists sections_grafik_check;
alter table public.sections add constraint sections_grafik_check check (grafik in ('3','2','1'));

-- 3) Smena grafigi endi har bir grafik uchun alohida
alter table public.shift_calendar add column if not exists grafik text not null default '3';
alter table public.shift_calendar drop constraint if exists shift_calendar_grafik_check;
alter table public.shift_calendar add constraint shift_calendar_grafik_check check (grafik in ('3','2'));
alter table public.shift_calendar drop constraint if exists shift_calendar_pkey;
alter table public.shift_calendar add primary key (grafik, date, shift);

drop function if exists public.fill_shift_pattern(text, date, text, date, date);
create or replace function public.fill_shift_pattern(p_shift text, p_start date, p_pattern text, p_from date, p_to date, p_grafik text default '3')
returns int language plpgsql security definer set search_path = public as $$
declare d date; n int := 0; len int := length(p_pattern); idx int; ch text;
begin
  if not public.is_admin() then raise exception 'Ruxsat yo''q'; end if;
  if len = 0 or p_pattern !~ '^[KTDktd]+$' then raise exception 'Naqsh faqat K, T, D harflaridan iborat bo''lsin'; end if;
  if p_grafik not in ('3','2') then raise exception 'Grafik 3 yoki 2 bo''lsin'; end if;
  d := p_from;
  while d <= p_to loop
    idx := (((d - p_start) % len) + len) % len;
    ch := upper(substr(p_pattern, idx + 1, 1));
    insert into public.shift_calendar(grafik, date, shift, shift_time)
    values (p_grafik, d, p_shift, case ch when 'K' then 'kunduzgi' when 'T' then 'tungi' else 'dam' end)
    on conflict (grafik, date, shift) do update set shift_time = excluded.shift_time;
    n := n + 1; d := d + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.fill_shift_pattern(text, date, text, date, date, text) from anon, public;
grant execute on function public.fill_shift_pattern(text, date, text, date, date, text) to authenticated;

-- 4) Yangi bo'limlar
insert into public.departments(name, sort) values ('Tarozibonlar', 5), ('Ofis xodimlari', 6)
on conflict (name) do nothing;

-- 5) Har bir bo'limni smena uchastkalariga bo'lish va xodimlarni ko'chirish
do $$
declare
  plan constant jsonb := '{
    "UB": ["3", ["A","B","D"]], "PPS1": ["3", ["A","B","D"]], "Cleaning": ["3", ["A","B","D"]],
    "Tarozibonlar": ["3", ["A","B","D"]],
    "UA": ["2", ["A","B"]], "PPS2": ["2", ["A","B"]]
  }';
  dep record; sh text; n int; old_sec record; per int; new_id bigint; g text; shifts jsonb;
begin
  for dep in select d.id, d.name from public.departments d where plan ? d.name loop
    g := plan -> dep.name ->> 0;
    shifts := plan -> dep.name -> 1;
    n := jsonb_array_length(shifts);
    select * into old_sec from public.sections where department_id = dep.id and name = dep.name || ' uchastkasi';
    per := case when old_sec.id is null then 0 else coalesce(old_sec.slots, 0) / n end;

    for sh in select jsonb_array_elements_text(shifts) loop
      insert into public.sections(department_id, name, slots, grafik)
      values (dep.id, sh || ' smena', per, g)
      on conflict (department_id, name) do update set grafik = excluded.grafik;
      select id into new_id from public.sections where department_id = dep.id and name = sh || ' smena';

      if old_sec.id is not null then
        update public.employees set section_id = new_id where section_id = old_sec.id and shift = sh;
        if sh = 'A' and old_sec.usta_id is not null then
          update public.sections set usta_id = old_sec.usta_id where id = new_id and usta_id is null;
        end if;
      end if;
    end loop;

    if old_sec.id is not null then
      -- smenasi rejada yo'q xodimlar birinchi smenaga
      update public.employees set section_id = (select id from public.sections where department_id = dep.id and name = (shifts->>0) || ' smena')
      where section_id = old_sec.id;
      if exists (select 1 from public.day_reports where section_id = old_sec.id) then
        update public.sections set active = false where id = old_sec.id;
      else
        delete from public.sections where id = old_sec.id;
      end if;
    end if;
  end loop;
end $$;

-- 6) Ofis xodimlari: UB grafigi, UA grafigi va C smena uchastkalari
with ofis as (select id from public.departments where name = 'Ofis xodimlari')
insert into public.sections(department_id, name, slots, grafik)
select ofis.id, v.name, 0, v.g from ofis, (values
  ('A smena (UB grafigi)', '3'), ('B smena (UB grafigi)', '3'), ('D smena (UB grafigi)', '3'),
  ('A smena (UA grafigi)', '2'), ('B smena (UA grafigi)', '2'),
  ('C smena', '1')) as v(name, g)
on conflict (department_id, name) do update set grafik = excluded.grafik;

-- avvalgi versiya yaratgan bo'sh ofis uchastkalarini tozalash
delete from public.sections s using public.departments d
where s.department_id = d.id and d.name = 'Ofis xodimlari' and s.name in ('A smena','B smena','D smena')
  and not exists (select 1 from public.employees e where e.section_id = s.id)
  and not exists (select 1 from public.day_reports r where r.section_id = s.id);

commit;

-- Natija
select d.name as bolim, s.name as uchastka,
       case s.grafik when '3' then '3 smenali' when '2' then '2 smenali' else '1 smenali' end as grafik,
       s.slots as orinlar,
       (select count(*) from public.employees e where e.section_id = s.id and e.active) as xodimlar
from public.sections s join public.departments d on d.id = s.department_id
where s.active order by d.sort, d.name, s.name;

-- Migratsiya belgisi (12-fayldagi jurnal mavjud bo'lsa)
do $$ begin if to_regclass('public.schema_migrations') is not null then insert into public.schema_migrations(version) values ('04') on conflict do nothing; end if; end $$;
