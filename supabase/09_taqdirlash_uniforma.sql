-- DAVOMAT 2027 — xodimlarni taqdirlash va uniforma berilishi
--  * employee_awards   — korxona yoki kasaba uyushma qo'mitasi tomonidan taqdirlash
--  * employee_uniforms — ish joyidan uniforma (maxsus kiyim) olingan sana
-- Ko'rish: xodimni ko'ra oladigan har kim (kuzatuvchidan tashqari). Kiritish va o'chirish: faqat admin.
-- 08 dan keyin, SQL Editor'da bir marta ishga tushiring. Qayta ishga tushirish xavfsiz.
begin;

create table if not exists public.employee_awards (
  id          bigint generated always as identity primary key,
  employee_id bigint not null references public.employees(id) on delete cascade,
  award_date  date not null,
  awarded_by  text not null check (awarded_by in ('korxona','kasaba')),
  award_type  text not null,
  order_no    text,
  note        text,
  created_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists employee_awards_emp_idx on public.employee_awards(employee_id, award_date desc);

create table if not exists public.employee_uniforms (
  id          bigint generated always as identity primary key,
  employee_id bigint not null references public.employees(id) on delete cascade,
  issue_date  date not null,
  item        text not null,
  size        text,
  qty         int not null default 1 check (qty > 0),
  next_date   date,
  note        text,
  created_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  check (next_date is null or next_date >= issue_date)
);
create index if not exists employee_uniforms_emp_idx on public.employee_uniforms(employee_id, issue_date desc);

alter table public.employee_awards enable row level security;
alter table public.employee_uniforms enable row level security;

do $$
declare t text;
begin
  foreach t in array array['employee_awards','employee_uniforms'] loop
    execute format('drop policy if exists %1$s_select on public.%1$I', t);
    execute format($p$create policy %1$s_select on public.%1$I for select to authenticated
      using (public.is_staff() or employee_id in (select id from public.employees where section_id in (select public.my_section_ids())))$p$, t);
    execute format('drop policy if exists %1$s_admin on public.%1$I', t);
    execute format('create policy %1$s_admin on public.%1$I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
    execute format('grant select, insert, update, delete on public.%1$I to authenticated', t);
    execute format('drop trigger if exists audit_%1$s on public.%1$I', t);
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$I for each row execute function public.audit_trg()', t);
  end loop;
end $$;

commit;

select 'employee_awards' as jadval, count(*) from public.employee_awards
union all select 'employee_uniforms', count(*) from public.employee_uniforms;

-- Migratsiya belgisi (12-fayldagi jurnal mavjud bo'lsa)
do $$ begin if to_regclass('public.schema_migrations') is not null then insert into public.schema_migrations(version) values ('09') on conflict do nothing; end if; end $$;
