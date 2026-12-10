-- DAVOMAT 2027 — Xodimni boshqa smena / uchastkaga ko'chirish (ko'p bosqichli tasdiqlash)
--  * Smena ustasi o'z qo'l ostidagi xodimni boshqa uchastka va/yoki smenaga ko'chirish so'rovini yuboradi.
--  * Tasdiqlashlar (hammasi kerak, parallel):
--      1) qabul qiluvchi uchastkaning smena ustasi,
--      2) chiqayotgan uchastkaning bo'linma boshlig'i,
--      3) qabul qiluvchi uchastkaning bo'linma boshlig'i.
--    Bosqich uchun tasdiqlovchi biriktirilmagan bo'lsa, u bosqich yaratilmaydi; hech kim bo'lmasa — administrator tasdiqlaydi.
--  * Administrator istalgan bosqichni (hammasini) tasdiqlay oladi. Birortasi rad etsa — so'rov rad etiladi.
--  * Hammasi tasdiqlangach xodim o'zi ko'chadi (uchastka + smena). Eski davomat yozuvlari o'zgarmaydi.
-- 19_...sql dan keyin, SQL Editor'da bir marta ishga tushiring. Qayta ishga tushirish xavfsiz.
begin;

do $$ begin
  if to_regclass('public.shift_swaps') is null then
    raise exception 'Avval 19_almashtirish_qoldiq_oylik_xavfsizlik.sql faylini ishga tushiring';
  end if;
end $$;

create table if not exists public.employee_transfers (
  id              bigint generated always as identity primary key,
  employee_id     bigint not null references public.employees(id) on delete cascade,
  from_section_id bigint references public.sections(id) on delete set null,
  to_section_id   bigint not null references public.sections(id) on delete cascade,
  from_shift      text,
  to_shift        text not null check (to_shift in ('A','B','D','C')),
  note            text check (note is null or length(note) <= 500),
  requested_by    uuid references public.profiles(id) on delete set null default auth.uid(),
  status          text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  decision_note   text check (decision_note is null or length(decision_note) <= 500),
  created_at      timestamptz not null default now(),
  decided_at      timestamptz,
  applied_at      timestamptz
);
create index if not exists employee_transfers_emp_idx on public.employee_transfers(employee_id, status);

create table if not exists public.transfer_steps (
  id          bigint generated always as identity primary key,
  transfer_id bigint not null references public.employee_transfers(id) on delete cascade,
  step        text not null check (step in ('qabul_usta','chiqish_bolinma','qabul_bolinma','admin')),
  status      text not null default 'pending' check (status in ('pending','approved','rejected')),
  decided_by  uuid references public.profiles(id) on delete set null,
  decided_at  timestamptz,
  note        text check (note is null or length(note) <= 300),
  unique (transfer_id, step)
);
alter table public.employee_transfers enable row level security;
alter table public.transfer_steps enable row level security;
drop policy if exists transfers_admin_select on public.employee_transfers;
create policy transfers_admin_select on public.employee_transfers for select to authenticated using (public.is_admin());
drop policy if exists tsteps_admin_select on public.transfer_steps;
create policy tsteps_admin_select on public.transfer_steps for select to authenticated using (public.is_admin());
revoke all on public.employee_transfers, public.transfer_steps from anon, authenticated;
grant select on public.employee_transfers, public.transfer_steps to authenticated;

-- ---------------------------------------------------------------------
--  Yordamchilar
-- ---------------------------------------------------------------------
-- p_user shu bosqichni tasdiqlay oladimi?
create or replace function public._transfer_step_ok(p_step text, p_t public.employee_transfers, p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when pr.role = 'admin' then true
      when pr.id = p_t.requested_by then false
      when p_step = 'qabul_usta'      then pr.role = 'smena_ustasi'     and exists (select 1 from public.profile_sections ps where ps.profile_id = pr.id and ps.section_id = p_t.to_section_id)
      when p_step = 'chiqish_bolinma' then pr.role = 'bolinma_boshligi' and exists (select 1 from public.profile_sections ps where ps.profile_id = pr.id and ps.section_id = p_t.from_section_id)
      when p_step = 'qabul_bolinma'   then pr.role = 'bolinma_boshligi' and exists (select 1 from public.profile_sections ps where ps.profile_id = pr.id and ps.section_id = p_t.to_section_id)
      else false end
    from public.profiles pr where pr.id = p_user and pr.active), false)
$$;

create or replace function public._transfer_label(p_section bigint) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(d.name || ' · ', '') || s.name from public.sections s left join public.departments d on d.id = s.department_id where s.id = p_section
$$;

-- Bosqich uchun tasdiqlovchilar (adminlarsiz)
create or replace function public._transfer_step_people(p_step text, p_t public.employee_transfers) returns setof uuid
language sql stable security definer set search_path = public as $$
  select pr.id from public.profiles pr
  where pr.active and pr.id is distinct from p_t.requested_by and pr.role <> 'admin'
    and public._transfer_step_ok(p_step, p_t, pr.id)
$$;

create or replace function public._transfer_text(p_id bigint, p_head text) returns text
language sql stable security definer set search_path = public as $$
  select p_head || E'\n\n👤 <b>' || public._h(e.full_name) || '</b> (' || public._h(e.tabel) || ')'
      || E'\n➡️ ' || public._h(coalesce(public._transfer_label(t.from_section_id), '—')) || ' (' || coalesce(t.from_shift, '—') || ')'
      || E'\n⬅️ ' || public._h(public._transfer_label(t.to_section_id)) || ' (' || t.to_shift || ')'
      || E'\n✍️ ' || public._h(public._pname(t.requested_by))
      || coalesce(E'\n💬 ' || public._h(t.note), '')
  from public.employee_transfers t join public.employees e on e.id = t.employee_id where t.id = p_id
$$;

-- Qaysi uchastkalarga ko'chirish mumkin (hammasi: o'z uchastkasidan tashqari ham)
create or replace function public.transfer_targets() returns table(id bigint, label text, grafik text, department_id bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if public.my_role() not in ('admin', 'smena_ustasi') then raise exception 'Ruxsat yo''q'; end if;
  return query select s.id, coalesce(d.name || ' · ', '') || s.name, s.grafik, s.department_id
               from public.sections s left join public.departments d on d.id = s.department_id
               where s.active order by 2;
end $$;

-- ---------------------------------------------------------------------
--  So'rov yuborish
-- ---------------------------------------------------------------------
create or replace function public.create_transfer(p_employee bigint, p_to_section bigint, p_to_shift text, p_note text default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare e public.employees; s public.sections; t public.employee_transfers; v_id bigint; v_step text; v_n int := 0; v_p uuid; v_txt text;
begin
  if public.my_role() <> 'smena_ustasi' then raise exception 'Faqat smena ustasi xodimni ko''chirish so''rovini yubora oladi'; end if;
  select * into e from public.employees where id = p_employee and active;
  if not found or e.section_id is null or e.section_id not in (select public.my_section_ids()) then
    raise exception 'Bu xodim sizning qo''l ostingizda emas';
  end if;
  select * into s from public.sections where id = p_to_section and active;
  if not found then raise exception 'Qabul qiluvchi uchastka topilmadi'; end if;
  if p_to_shift not in ('A','B','D','C') then raise exception 'Smena noto''g''ri'; end if;
  if (s.grafik = '3' and p_to_shift not in ('A','B','D')) or (s.grafik = '2' and p_to_shift not in ('A','B')) or (s.grafik = '1' and p_to_shift <> 'C') then
    raise exception 'Bu uchastkada «%» smena yo''q', p_to_shift;
  end if;
  if e.section_id = p_to_section and e.shift = p_to_shift then raise exception 'Xodim allaqachon shu uchastka va smenada'; end if;
  if exists (select 1 from public.employee_transfers where employee_id = p_employee and status = 'pending') then
    raise exception 'Bu xodim uchun ko''chirish so''rovi allaqachon kutilmoqda';
  end if;

  insert into public.employee_transfers(employee_id, from_section_id, to_section_id, from_shift, to_shift, note)
  values (p_employee, e.section_id, p_to_section, e.shift, p_to_shift, nullif(btrim(coalesce(p_note, '')), ''))
  returning * into t;
  v_id := t.id;

  foreach v_step in array array['qabul_usta','chiqish_bolinma','qabul_bolinma'] loop
    if exists (select 1 from public._transfer_step_people(v_step, t)) then
      insert into public.transfer_steps(transfer_id, step) values (v_id, v_step);
      v_n := v_n + 1;
    end if;
  end loop;
  if v_n = 0 then insert into public.transfer_steps(transfer_id, step) values (v_id, 'admin'); end if;

  v_txt := public._transfer_text(v_id, '🔀 <b>Xodimni ko''chirish so''rovi</b>' || E'\nSizning tasdig''ingiz kutilmoqda');
  for v_p in
    select distinct x from (
      select public._transfer_step_people(st.step, t) x from public.transfer_steps st where st.transfer_id = v_id and st.step <> 'admin'
      union all
      select pr.id from public.profiles pr where pr.active and pr.role = 'admin' and v_n = 0
    ) q
  loop
    perform public._task_notify(v_p, v_txt, 'sorov');
  end loop;
  return v_id;
end $$;

-- ---------------------------------------------------------------------
--  Tasdiqlash / rad etish
-- ---------------------------------------------------------------------
create or replace function public.decide_transfer(p_id bigint, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare t public.employee_transfers; st record; v_mine int := 0; v_left int; v_txt text; v_name text := public._pname(auth.uid()); v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into t from public.employee_transfers where id = p_id for update;
  if not found or t.status <> 'pending' then raise exception 'So''rov topilmadi yoki allaqachon ko''rib chiqilgan'; end if;
  for st in select * from public.transfer_steps where transfer_id = p_id and status = 'pending' loop
    if public._transfer_step_ok(st.step, t, auth.uid()) then
      update public.transfer_steps set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid(), decided_at = now(), note = left(v_note, 300)
       where id = st.id;
      v_mine := v_mine + 1;
    end if;
  end loop;
  if v_mine = 0 then raise exception 'Ruxsat yo''q'; end if;

  if not p_approve then
    update public.employee_transfers set status = 'rejected', decided_at = now(), decision_note = v_note where id = p_id;
    perform public._task_notify(t.requested_by,
      public._transfer_text(p_id, '❌ <b>Ko''chirish so''rovingiz rad etildi</b>' || E'\n🙅 ' || public._h(v_name) || coalesce(E'\n📝 ' || public._h(v_note), '')), 'sorov');
    return;
  end if;

  select count(*) into v_left from public.transfer_steps where transfer_id = p_id and status = 'pending';
  if v_left = 0 then
    update public.employees set section_id = t.to_section_id, shift = t.to_shift where id = t.employee_id;
    update public.employee_transfers set status = 'approved', decided_at = now(), applied_at = now(), decision_note = v_note where id = p_id;
    v_txt := public._transfer_text(p_id, '✅ <b>Xodim ko''chirildi</b>');
    perform public._task_notify(t.requested_by, v_txt, 'sorov');
    -- qabul qiluvchi smena ustalariga ham xabar
    perform public._task_notify(x, v_txt, 'sorov')
      from (select distinct ps.profile_id x from public.profile_sections ps join public.profiles pr on pr.id = ps.profile_id
            where ps.section_id = t.to_section_id and pr.active and pr.role = 'smena_ustasi' and pr.id is distinct from t.requested_by) q;
  else
    perform public._task_notify(t.requested_by,
      public._transfer_text(p_id, '👍 <b>Ko''chirish so''rovingizni tasdiqladi</b>' || E'\n✔️ ' || public._h(v_name) || E'\n⏳ Yana ' || v_left || ' ta tasdiq kutilmoqda'), 'sorov');
  end if;
end $$;

create or replace function public.cancel_transfer(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.employee_transfers set status = 'cancelled', decided_at = now()
   where id = p_id and status = 'pending' and (requested_by = auth.uid() or public.is_admin());
  if not found then raise exception 'So''rov topilmadi yoki bekor qilib bo''lmaydi'; end if;
end $$;

-- ---------------------------------------------------------------------
--  Ro'yxat va sanoq
-- ---------------------------------------------------------------------
create or replace function public.transfer_list(p_all boolean default false)
returns table(id bigint, employee_id bigint, full_name text, tabel text, from_name text, to_name text, from_shift text, to_shift text, note text,
              status text, requested_name text, created_at timestamptz, decided_at timestamptz, decision_note text, mine boolean, can_decide boolean, steps jsonb)
language sql stable security definer set search_path = public as $$
  select t.id, t.employee_id, e.full_name, e.tabel, public._transfer_label(t.from_section_id), public._transfer_label(t.to_section_id),
         t.from_shift, t.to_shift, t.note, t.status, public._pname(t.requested_by), t.created_at, t.decided_at, t.decision_note,
         t.requested_by = auth.uid(),
         t.status = 'pending' and exists (select 1 from public.transfer_steps s where s.transfer_id = t.id and s.status = 'pending' and public._transfer_step_ok(s.step, t, auth.uid())),
         coalesce((select jsonb_agg(jsonb_build_object('step', s.step, 'status', s.status, 'by', public._pname(s.decided_by)) order by s.id)
                   from public.transfer_steps s where s.transfer_id = t.id), '[]'::jsonb)
  from public.employee_transfers t join public.employees e on e.id = t.employee_id
  where (public.is_admin() or t.requested_by = auth.uid()
         or exists (select 1 from public.transfer_steps s where s.transfer_id = t.id and public._transfer_step_ok(s.step, t, auth.uid())))
    and (t.status = 'pending' or (p_all and t.created_at > now() - interval '60 days'))
  order by (t.status = 'pending') desc, t.created_at desc
$$;

create or replace function public.transfer_pending_count() returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.employee_transfers t
  where t.status = 'pending'
    and exists (select 1 from public.transfer_steps s where s.transfer_id = t.id and s.status = 'pending' and public._transfer_step_ok(s.step, t, auth.uid()))
$$;

-- So'rovlar sonchasi (menyudagi belgi): ta'til/almashtirish + ko'chirish
create or replace function public.pending_request_count() returns int
language sql stable security definer set search_path = public as $$
  select (select count(*)::int from public.requests r where r.status = 'pending' and public._can_decide(r.employee_id))
       + public.transfer_pending_count()
$$;

-- Zaxiraga yangi jadvallar
create or replace function public.make_backup(p_kind text default 'qo''lda') returns bigint
language plpgsql security definer set search_path = public as $$
declare t text; v jsonb; res jsonb := '{}'::jsonb; v_id bigint; v_txt text;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Ruxsat yo''q'; end if;
  foreach t in array array['departments','sections','employees','profiles','profile_sections','reasons','attendance','day_reports','leaves',
                           'shift_calendar','early_leaves','employee_awards','employee_uniforms','tasks','task_assignees','task_comments','requests','shift_swaps',
                           'employee_transfers','transfer_steps','settings'] loop
    if to_regclass('public.' || t) is not null then
      execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x', t) into v;
      res := res || jsonb_build_object(t, v);
    end if;
  end loop;
  v_txt := (jsonb_build_object('app', 'Davomat 2027', 'created_at', now(), 'created_by', 'server', 'tables', res))::text;
  insert into public.db_backups(kind, bytes, data) values (p_kind, length(v_txt), v_txt::jsonb) returning id into v_id;
  delete from public.db_backups where id not in (select id from public.db_backups order by id desc limit 8);
  return v_id;
end $$;

-- ---------------------------------------------------------------------
--  Huquqlar
-- ---------------------------------------------------------------------
revoke execute on function public._transfer_step_ok(text, public.employee_transfers, uuid), public._transfer_label(bigint),
  public._transfer_step_people(text, public.employee_transfers), public._transfer_text(bigint, text),
  public.transfer_targets(), public.create_transfer(bigint, bigint, text, text), public.decide_transfer(bigint, boolean, text),
  public.cancel_transfer(bigint), public.transfer_list(boolean), public.transfer_pending_count(), public.pending_request_count(),
  public.make_backup(text) from public, anon;
grant execute on function public.transfer_targets(), public.create_transfer(bigint, bigint, text, text), public.decide_transfer(bigint, boolean, text),
  public.cancel_transfer(bigint), public.transfer_list(boolean), public.transfer_pending_count(), public.pending_request_count(),
  public.make_backup(text) to authenticated;

commit;

do $$ begin if to_regclass('public.schema_migrations') is not null then insert into public.schema_migrations(version) values ('20') on conflict do nothing; end if; end $$;
