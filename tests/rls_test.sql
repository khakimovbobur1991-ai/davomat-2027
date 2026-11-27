-- =====================================================================
--  Huquqlar (RLS) va asosiy funksiyalar testi. Xato bo'lsa — to'xtaydi.
--  Faqat test bazasida ishga tushiriladi (tests/run_sql_tests.sh).
-- =====================================================================
\set ON_ERROR_STOP 1

create or replace function public.t_ok(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'TEST XATO: %', msg; end if;
  raise notice 'ok: %', msg;
end $$;
-- sql bajarilganda xato chiqishi KERAK
create or replace function public.t_fails(sql text, msg text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then raise notice 'ok: % (%)', msg, sqlerrm; return; end;
  raise exception 'TEST XATO (rad etilishi kerak edi): %', msg;
end $$;
-- tabel raqami bo'yicha xodim id (RLS'dan qat'i nazar)
create or replace function public.t_emp(p text) returns bigint language sql security definer set search_path = public as $$ select id from employees where tabel = p $$;
grant execute on function public.t_ok(boolean, text), public.t_fails(text, text), public.t_emp(text) to authenticated, anon;

-- ---------- foydalanuvchilar va tuzilma
insert into auth.users(id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a', 'admin@davomat.local', '{"full_name":"Admin"}'),
 ('00000000-0000-0000-0000-000000000001', 'usta1@davomat.local', '{"full_name":"Usta Bir"}'),
 ('00000000-0000-0000-0000-000000000002', 'usta2@davomat.local', '{"full_name":"Usta Ikki"}'),
 ('00000000-0000-0000-0000-000000000003', 'kuz@davomat.local',   '{"full_name":"Kuzatuvchi"}'),
 ('00000000-0000-0000-0000-00000000000e', 'su@davomat.local',    '{"full_name":"Smena ustasi"}'),
 ('00000000-0000-0000-0000-00000000000f', 'tb@davomat.local',    '{"full_name":"Tabelchi"}');
select t_ok((select role from profiles where username = 'admin') = 'admin', 'birinchi foydalanuvchi — admin');
select t_ok((select role from profiles where username = 'usta2') = 'usta', 'keyingilar — usta (rol so''rovdan olinmaydi)');
update profiles set role = 'viewer' where username = 'kuz';
update profiles set role = 'smena_ustasi', shift = 'A' where username = 'su';
update profiles set role = 'tabelchi' where username = 'tb';
update profiles set tg_chat_id = 111 where username = 'su';
update profiles set tg_chat_id = 222 where username = 'admin';

insert into departments(name) values ('UB'), ('PPS');
insert into sections(department_id, name, usta_id) values
  ((select id from departments where name = 'UB'),  'UB-1',  '00000000-0000-0000-0000-000000000001'),
  ((select id from departments where name = 'PPS'), 'PPS-1', '00000000-0000-0000-0000-000000000002');
insert into employees(tabel, full_name, section_id, shift) values
  ('T1', 'Ali',  (select id from sections where name = 'UB-1'),  'A'),
  ('T2', 'Vali', (select id from sections where name = 'UB-1'),  'A'),
  ('T3', 'Gani', (select id from sections where name = 'PPS-1'), 'B');
insert into profile_sections(profile_id, section_id) values
  ('00000000-0000-0000-0000-00000000000e', (select id from sections where name = 'UB-1'));
select vault.create_secret('123:TEST', 'telegram_bot_token');

-- ---------- migratsiyalar jurnali
select t_ok(array_length(applied_migrations(), 1) = 13, 'migratsiyalar jurnali: 13 ta fayl qayd etilgan');

-- ---------- usta1
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
select t_ok((select count(*) from employees) = 2, 'usta faqat o''z uchastkasi xodimlarini ko''radi');
select t_ok((select count(*) from sections) = 1, 'usta faqat o''z uchastkasini ko''radi');
insert into attendance(date, employee_id, status) select (now() at time zone 'Asia/Tashkent')::date, id, 'K' from employees where tabel = 'T1';
select t_ok((select count(*) from attendance) = 1, 'usta o''z xodimini belgilay oladi');
select t_fails($$insert into attendance(date, employee_id, status) values ((now() at time zone 'Asia/Tashkent')::date, (select public.t_emp('T3')), 'K')$$,
               'usta boshqa uchastka xodimini belgilay olmaydi');
select t_fails($$update profiles set role = 'admin' where id = auth.uid()$$, 'usta o''ziga admin rolini bera olmaydi');

-- erta ketish
insert into early_leaves(employee_id, date, left_at, reason, hours)
  select id, (now() at time zone 'Asia/Tashkent')::date, '16:00', 'Oilaviy sabab', 4 from employees where tabel = 'T1';
select t_ok((select count(*) from early_leaves) = 1, 'usta erta ketishni kirita oladi');
select t_fails($$insert into early_leaves(employee_id, date, left_at, reason) values ((select public.t_emp('T3')), (now() at time zone 'Asia/Tashkent')::date, '16:00', 'x')$$,
               'boshqa uchastka xodimiga erta ketish kiritib bo''lmaydi');
select t_fails($$insert into early_leaves(employee_id, date, left_at, reason) values ((select public.t_emp('T2')), (now() at time zone 'Asia/Tashkent')::date - 5, '16:00', 'x')$$,
               '5 kun oldingi sanaga erta ketish kiritib bo''lmaydi');
select t_ok((select count(*) from password_requests) = 0, 'usta parol so''rovlarini ko''rmaydi');
reset role;
select t_ok((select count(*) from net.calls where body->>'text' like '%Ishdan erta ketish%' and body->>'chat_id' = '111') = 1,
            'erta ketish xabari smena ustasiga yuborildi');

-- ---------- usta2: usta1 ning ma'lumotlarini ko'rmaydi
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
select t_ok((select count(*) from employees) = 1, 'usta2 faqat o''z xodimini ko''radi');
select t_ok((select count(*) from attendance) = 0, 'usta2 boshqa uchastka davomatini ko''rmaydi');
select t_ok((select count(*) from early_leaves) = 0, 'usta2 boshqa uchastka erta ketishlarini ko''rmaydi');
reset role;

-- ---------- kuzatuvchi: faqat tasdiqlangan kunlar
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000003', false);
select t_ok((select count(*) from attendance) = 0, 'kuzatuvchi tasdiqlanmagan davomatni ko''rmaydi');
select t_ok((select count(*) from early_leaves) = 0, 'kuzatuvchi erta ketishlarni ko''rmaydi');
select t_fails($$insert into attendance(date, employee_id, status) values ((now() at time zone 'Asia/Tashkent')::date, (select public.t_emp('T2')), 'K')$$,
               'kuzatuvchi belgilay olmaydi');
reset role;
insert into day_reports(section_id, date, status, approved_at)
  values ((select id from sections where name = 'UB-1'), (now() at time zone 'Asia/Tashkent')::date, 'approved', now());
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000003', false);
select t_ok((select count(*) from attendance) = 1, 'kuzatuvchi tasdiqlangan davomatni ko''radi');
reset role;

-- ---------- tabelchi
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000f', false);
select t_ok((select count(*) from employees) = 3, 'tabelchi hamma xodimni ko''radi');
select t_fails($$insert into attendance(date, employee_id, status) values ((now() at time zone 'Asia/Tashkent')::date, (select public.t_emp('T2')), 'K')$$,
               'tabelchi davomat kirita olmaydi');
reset role;

-- ---------- parolni unutdim (kirmagan foydalanuvchi)
set role anon; select set_config('request.jwt.claim.sub', '', false);
select request_password_reset('USTA1');
select request_password_reset('usta1');   -- 30 daqiqa ichida takror — e'tiborsiz
select request_password_reset('yoq_bunday');
select t_fails($$select count(*) from password_requests$$, 'kirmagan foydalanuvchi so''rovlar jadvalini o''qiy olmaydi');
reset role;
select t_ok((select count(*) from password_requests) = 1, 'parol so''rovi bitta yozildi (takror va noma''lum login hisobga olinmadi)');
select t_ok((select count(*) from net.calls where body->>'text' like '%Parolni tiklash%' and body->>'chat_id' = '222') = 1,
            'parol so''rovi adminga Telegram orqali yuborildi');
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select t_ok((select count(*) from password_requests) = 1, 'admin parol so''rovlarini ko''radi');
reset role;

-- ---------- 13: absentizm, smena hisoboti, grafikni muhandis kiritadi
insert into auth.users(id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000d', 'muh@davomat.local', '{"full_name":"Muhandis"}');
update profiles set role = 'muhandis', shift = 'A' where username = 'muh';
select t_ok((select is_unplanned from reasons where code = 'P') and not (select is_unplanned from reasons where code = 'TO'),
            'P rejasiz, TO rejali yo''qlik');
select t_ok(public._abs_pct(1, 9) = '10.0%', 'absentizm = rejasiz / (kelgan + rejasiz)');
select t_ok((public.shift_end_times()->>'work_hours')::numeric = 11, 'ish kuni 11 soat');
select t_ok(public._build_daily_report((now() at time zone 'Asia/Tashkent')::date) like '%Absentizm%', 'kunlik hisobotda absentizm bor');
insert into shift_calendar(grafik, date, shift, shift_time) values
  ('3', (now() at time zone 'Asia/Tashkent')::date, 'A', 'kunduzgi'), ('3', (now() at time zone 'Asia/Tashkent')::date - 1, 'B', 'tungi')
  on conflict do nothing;
select t_ok(public._build_shift_report((now() at time zone 'Asia/Tashkent')::date) like '%Smena hisoboti%', 'smena hisoboti tuziladi');
select public.send_shift_reports();
select t_ok((select count(*) from net.calls where body->>'text' like '%Smena hisoboti%') >= 1, 'smena hisoboti Telegram''ga yuborildi');
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', false);
select t_ok(public.fill_shift_pattern('A', date '2027-01-01', 'KKTTDD', date '2027-01-01', date '2027-01-31', '3') = 31, 'muhandis grafik kiritadi');
select t_fails($$select public.publish_calendar(date '2027-01-01')$$, 'to''liq bo''lmagan grafik e''lon qilinmaydi');
select public.fill_shift_pattern(s, date '2027-01-01', 'KKTTDD', date '2027-01-01', date '2027-01-31', '3') from unnest(array['B','D']) s;
select public.fill_shift_pattern(s, date '2027-01-01', 'KTDD', date '2027-01-01', date '2027-01-31', '2') from unnest(array['A','B']) s;
select t_ok(public.publish_calendar(date '2027-01-01') >= 1, 'grafik e''lon qilindi va xabar yuborildi');
select t_ok(public.calendar_published_at(date '2027-01-15') is not null, 'e''lon qilingan sana saqlandi');
reset role;
select t_ok((select count(*) from net.calls where body->>'text' like '%Yanvar 2027%') >= 1, 'grafik xabari yuborildi');
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
select t_fails($$select public.fill_shift_pattern('A', date '2027-01-01', 'KKTTDD', date '2027-02-01', date '2027-02-02', '3')$$, 'usta grafik kirita olmaydi');
select t_fails($$insert into shift_calendar(grafik, date, shift, shift_time) values ('3', date '2027-03-01', 'A', 'dam')$$, 'usta grafik jadvaliga yozolmaydi');
reset role;

-- ---------- 14: davr hisoboti va reyting
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select t_ok((select count(*) from period_report(current_date - 30, current_date + 1)) = 3, 'admin davr hisobotida hamma xodimni ko''radi');
select t_ok((select present from period_report(current_date - 30, current_date + 1) where employee_id = public.t_emp('T1')) >= 1, 'kelgan kunlar hisoblanadi');
select t_ok((select hours from period_report(current_date - 30, current_date + 1) where employee_id = public.t_emp('T1')) > 0, 'ishlagan soat hisoblanadi');
select t_ok((select count(*) from period_daily(current_date - 30, current_date + 1)) >= 1, 'kunma-kun jamlanma');
select t_fails($$select * from period_report(current_date, current_date - 5)$$, 'teskari davr rad etiladi');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', false);
select t_ok((select count(*) from period_report(current_date - 30, current_date + 1)) = 2, 'smena ustasi faqat o''z uchastkasini ko''radi');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
select t_fails($$select * from period_report(current_date - 30, current_date)$$, 'usta davr hisobotini ko''ra olmaydi');
reset role;
