-- =====================================================================
--  11. ERTA KETISH (ruxsat bilan ishdan erta ketgan xodimlar)
--  Usta (yoki muhandis / smena ustasi) kiritadi, tegishli smena ustasiga
--  Telegram botda xabar boradi.
--  Talab: 07, 10 (Telegram bildirishnomalari) avval ishga tushirilgan bo'lsin.
-- =====================================================================

create table if not exists public.early_leaves (
  id          bigserial primary key,
  employee_id bigint not null references public.employees(id) on delete cascade,
  date        date   not null,
  left_at     time   not null,
  reason      text   not null check (length(trim(reason)) between 1 and 200),
  note        text   check (note is null or length(note) <= 300),
  created_by  uuid   default auth.uid() references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  unique (employee_id, date)
);
create index if not exists early_leaves_date_idx on public.early_leaves(date);

-- Kim kirita oladi: admin; usta, muhandis, smena ustasi — o'z uchastkasi xodimiga, bugun yoki kecha (tungi smena)
create or replace function public.can_early_leave(p_employee bigint, p_date date) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.is_admin() then true
    when public.my_role() not in ('usta','muhandis','smena_ustasi') then false
    else exists (select 1 from public.employees e
                 where e.id = p_employee and e.section_id in (select public.my_section_ids()))
         and p_date between (now() at time zone 'Asia/Tashkent')::date - 1 and (now() at time zone 'Asia/Tashkent')::date
  end
$$;

alter table public.early_leaves enable row level security;
drop policy if exists el_select on public.early_leaves;
create policy el_select on public.early_leaves for select to authenticated
  using (public.is_staff()
         or exists (select 1 from public.employees e where e.id = employee_id and e.section_id in (select public.my_section_ids())));
drop policy if exists el_insert on public.early_leaves;
create policy el_insert on public.early_leaves for insert to authenticated
  with check (public.can_early_leave(employee_id, date) and created_by is not distinct from auth.uid());
drop policy if exists el_update on public.early_leaves;
create policy el_update on public.early_leaves for update to authenticated
  using (public.can_early_leave(employee_id, date)) with check (public.can_early_leave(employee_id, date));
drop policy if exists el_delete on public.early_leaves;
create policy el_delete on public.early_leaves for delete to authenticated
  using (public.can_early_leave(employee_id, date));

grant select, insert, update, delete on public.early_leaves to authenticated;
grant usage, select on sequence public.early_leaves_id_seq to authenticated;

-- Audit (09-dagi kabi)
do $$ begin
  if exists (select 1 from pg_proc where proname = 'audit_trg' and pronamespace = 'public'::regnamespace) then
    drop trigger if exists audit_early_leaves on public.early_leaves;
    create trigger audit_early_leaves after insert or update or delete on public.early_leaves
      for each row execute function public.audit_trg();
  end if;
end $$;

-- Telegram: tegishli smena ustasiga xabar
--   Avval xodim smenasi (A/B/D) bilan bir xil smena ustasi; bunday bo'lmasa — uchastkaning barcha smena ustalari.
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
drop trigger if exists early_leave_notify_trg on public.early_leaves;
create trigger early_leave_notify_trg after insert or update on public.early_leaves
  for each row execute function public.early_leave_notify();

notify pgrst, 'reload schema';

-- Migratsiya belgisi (12-fayldagi jurnal mavjud bo'lsa)
do $$ begin if to_regclass('public.schema_migrations') is not null then insert into public.schema_migrations(version) values ('11') on conflict do nothing; end if; end $$;
