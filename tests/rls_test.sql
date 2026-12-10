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
select t_ok(array_length(applied_migrations(), 1) = 19, 'migratsiyalar jurnali: 19 ta fayl qayd etilgan');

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

-- ---------- 15: damdagi smenadan yordamga chiqqanlar
reset role;
insert into sections(department_id, name, usta_id) values ((select id from departments where name = 'UB'), 'UB-2', null);
insert into employees(tabel, full_name, section_id, shift) values ('T4', 'Soli', (select id from sections where name = 'UB-2'), 'B');
insert into shift_calendar(grafik, date, shift, shift_time) values
  ('3', date '2027-02-10', 'B', 'dam'), ('3', date '2027-02-11', 'B', 'kunduzgi'), ('3', (now() at time zone 'Asia/Tashkent')::date - 3, 'B', 'dam')
  on conflict (grafik, date, shift) do update set shift_time = excluded.shift_time;
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select t_ok((select count(*) from help_candidates((select id from sections where name = 'UB-1'), date '2027-02-10') where employee_id = public.t_emp('T4')) = 1, 'dam olayotgan xodim nomzodlar ro''yxatida');
select t_ok((select count(*) from help_candidates((select id from sections where name = 'UB-1'), date '2027-02-11')) = 0, 'ish kunida nomzod yo''q');
select set_help((select id from sections where name = 'UB-1'), date '2027-02-10', public.t_emp('T4'), 'kunduzgi');
select t_ok((select is_help from attendance where employee_id = public.t_emp('T4') and date = date '2027-02-10'), 'yordamga chiqqan belgilandi');
select t_ok((select count(*) from day_helpers((select id from sections where name = 'UB-1'), date '2027-02-10')) = 1, 'uchastka yordamchilar ro''yxati');
select t_ok((select help from period_report(date '2027-02-01', date '2027-02-28') where employee_id = public.t_emp('T4')) = 1, 'davr hisobotida yordam kuni hisoblandi');
select set_help((select id from sections where name = 'UB-1'), date '2027-02-10', public.t_emp('T4'), 'kunduzgi', 2);
select t_ok((select status from attendance where employee_id = public.t_emp('T4') and date = date '2027-02-10') = 'VAQT', 'yordamchi kechikdi deb belgilandi');
select t_fails($$select set_help((select id from sections where name = 'UB-1'), date '2027-02-10', public.t_emp('T3'), 'kunduzgi')$$, 'boshqa bo''limdan yordamga kiritib bo''lmaydi');
select t_fails($$select set_help((select id from sections where name = 'UB-1'), date '2027-02-11', public.t_emp('T4'), 'kunduzgi')$$, 'ish kunida yordamga kiritib bo''lmaydi');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
select set_help((select id from sections where name = 'UB-1'), (now() at time zone 'Asia/Tashkent')::date - 3, public.t_emp('T4'), 'kunduzgi');
select t_ok((select count(*) from day_helpers((select id from sections where name = 'UB-1'), (now() at time zone 'Asia/Tashkent')::date - 3)) = 1, 'usta o''z uchastkasiga yordamchi kiritdi');
select t_fails($$select set_help((select id from sections where name = 'PPS-1'), (now() at time zone 'Asia/Tashkent')::date - 3, public.t_emp('T4'), 'kunduzgi')$$, 'usta boshqa uchastkaga yordamchi kirita olmaydi');
select remove_help((select id from sections where name = 'UB-1'), (now() at time zone 'Asia/Tashkent')::date - 3, public.t_emp('T4'));
select t_ok((select count(*) from day_helpers((select id from sections where name = 'UB-1'), (now() at time zone 'Asia/Tashkent')::date - 3)) = 0, 'yordamchi olib tashlandi');
reset role;

-- ---------- 16: vazifalar va Telegram
reset role;
select set_config('request.jwt.claim.sub', '', false);
insert into auth.users(id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-0000000000b1', 'bolim@davomat.local', '{"full_name":"Bolim Boshligi"}'),
 ('00000000-0000-0000-0000-0000000000b2', 'bolinma@davomat.local', '{"full_name":"Bolinma Boshligi"}');
update profiles set role = 'bolim_boshligi', tg_chat_id = 333 where username = 'bolim';
update profiles set role = 'bolinma_boshligi', tg_chat_id = 444 where username = 'bolinma';
insert into profile_sections(profile_id, section_id) values ('00000000-0000-0000-0000-0000000000b2', (select id from sections where name = 'UB-1'));
delete from net.calls;

create or replace function public.t_task(p text) returns bigint language sql security definer set search_path = public as $$ select id from tasks where title = p $$;
grant execute on function public.t_task(text) to authenticated;
-- bo'lim boshlig'i: hamma quyidagilarga
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
select t_ok((select count(*) from task_targets()) = 5, 'bo''lim boshlig''i 5 ta quyi xodimni ko''radi (bo''linma, smena ustasi, 2 usta)');
select t_ok((select count(*) from task_targets() where role in ('admin', 'bolim_boshligi', 'viewer')) = 0, 'bo''lim boshlig''i o''zidan yuqori/begona rollarni ko''rmaydi');
select create_task('Ombor tekshiruvi', 'Hamma uchastkalarda', (now() at time zone 'Asia/Tashkent')::date + 2, time '17:00', 'muhim',
  array['00000000-0000-0000-0000-00000000000e', '00000000-0000-0000-0000-000000000001']::uuid[]);
select t_fails($$select create_task('Admin ga', null, current_date + 1, null, 'oddiy', array['00000000-0000-0000-0000-00000000000a']::uuid[])$$, 'bo''lim boshlig''i adminga vazifa buyura olmaydi');
select t_fails($$select create_task('Eski', null, current_date - 2, null, 'oddiy', array['00000000-0000-0000-0000-000000000001']::uuid[])$$, 'o''tgan sanaga vazifa bo''lmaydi');
select t_fails($$select create_task('', null, current_date + 1, null, 'oddiy', array['00000000-0000-0000-0000-000000000001']::uuid[])$$, 'bo''sh matn rad etiladi');
select t_fails($$select create_task('Hech kim', null, current_date + 1, null, 'oddiy', array[]::uuid[])$$, 'ijrochisiz vazifa rad etiladi');
select t_ok((select count(*) from task_list('given')) = 1, 'buyurgan vazifa «buyurganlar» ro''yxatida');
select t_ok((select jsonb_array_length(assignees) from task_list('given') limit 1) = 2, 'ikki ijrochi ko''rinadi');
reset role;
select t_ok((select count(*) from net.calls where body->>'text' like '%Yangi vazifa%Ombor tekshiruvi%') = 1, 'faqat Telegram ulangan ijrochiga (smena ustasi) xabar ketdi');
select t_ok((select body->'reply_markup' is null from net.calls where body->>'text' like '%Yangi vazifa%'), 'app_url yo''q — tugma qo''shilmaydi');
update settings set value = 'https://example.github.io/davomat-2027/' where key = 'app_url';
delete from net.calls;

-- smena ustasi: o'ziga buyurilganni ko'radi va bajaradi
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', false);
select t_ok((select count(*) from task_list('mine')) = 1, 'ijrochi o''ziga buyurilgan vazifani ko''radi');
select t_ok((select mine_new from task_counts()) = 1 and (select mine_open from task_counts()) = 1, 'yangi vazifa soni');
select task_mark_seen();
select t_ok((select my_status from task_list('mine')) = 'seen', 'ochilganda «ko''rildi» bo''ladi');
select t_fails($$select create_task('Menga', null, current_date + 1, null, 'oddiy', array['00000000-0000-0000-0000-000000000001']::uuid[])$$, 'smena ustasi vazifa buyura olmaydi');
select t_fails($$select cancel_task(public.t_task('Ombor tekshiruvi'))$$, 'ijrochi vazifani bekor qila olmaydi');
select t_fails($$select task_set_status(public.t_task('Ombor tekshiruvi'), 'tugadi')$$, 'noto''g''ri holat rad etiladi');
select task_set_status(public.t_task('Ombor tekshiruvi'), 'done', 'Tekshirdim, hammasi joyida');
select t_ok((select my_status from task_list('mine')) = 'done', 'ijrochi «bajardim» belgiladi');
select t_ok((select mine_open from task_counts()) = 0, 'ochiq vazifa qolmadi');
reset role;
select t_ok((select count(*) from net.calls where body->>'text' like '%Vazifa bajarildi%' and body->>'chat_id' = '333') = 1, 'buyurgan odamga «bajarildi» xabari ketdi');
select t_ok((select body #>> '{reply_markup,inline_keyboard,0,0,web_app,url}' from net.calls where body->>'text' like '%Vazifa bajarildi%') like '%?go=tasks', 'xabarda vazifalar sahifasiga tugma bor');

-- usta: begona vazifani ko'rmaydi
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
select t_ok((select count(*) from task_list('mine')) = 0 and (select count(*) from task_list('given')) = 0, 'begona foydalanuvchi vazifani ko''rmaydi');
select t_ok((select count(*) from tasks) = 0, 'jadvaldan vazifalar ko''rinmaydi (faqat admin)');
select t_fails($$insert into tasks(title, due_date) values ('X', current_date)$$, 'jadvalga to''g''ridan-to''g''ri yozib bo''lmaydi');
select t_fails($$select task_set_status(public.t_task('Ombor tekshiruvi'), 'done')$$, 'ijrochi bo''lmagan odam bajarilgan deb belgilay olmaydi');
reset role;

-- bo'linma boshlig'i: faqat o'z uchastkalaridagilarga
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
select t_ok((select count(*) from task_targets()) = 2, 'bo''linma boshlig''i faqat o''z uchastkasidagilarni ko''radi (smena ustasi + usta)');
select t_fails($$select create_task('Boshqa', null, current_date + 1, null, 'oddiy', array['00000000-0000-0000-0000-000000000002']::uuid[])$$, 'bo''linma boshlig''i boshqa uchastka ustasiga buyura olmaydi');
select create_task('Smena tozaligi', null, (now() at time zone 'Asia/Tashkent')::date + 1, null, 'shoshilinch', array['00000000-0000-0000-0000-000000000001']::uuid[]);
select update_task(public.t_task('Smena tozaligi'), 'Smena tozaligi', 'Soat 10 gacha', (now() at time zone 'Asia/Tashkent')::date + 3, time '10:00', 'muhim');
select t_ok((select due_time from task_list('given') where title = 'Smena tozaligi') = time '10:00', 'muddat o''zgartirildi');
select t_fails($$select update_task(public.t_task('Ombor tekshiruvi'), 'X', null, current_date + 5, null, 'oddiy')$$, 'boshqa odamning vazifasini tahrirlab bo''lmaydi');
reset role;
select t_ok((select count(*) from net.calls where body->>'text' like '%Vazifa muddati o''zgardi%') = 0, 'ijrochida Telegram yo''q — xabar ketmadi');

-- xabar turlarini o'chirish
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', false);
select set_tg_mute(array['vazifa', 'hisobot', 'noma''lum']);
select t_ok((select tg_mute from profiles where id = auth.uid()) = array['hisobot', 'vazifa'], 'faqat tanish xabar turlari saqlanadi');
reset role;
select set_config('request.jwt.claim.sub', '', false);
delete from net.calls;
select _tg_send_to('111', 'sinov vazifa', 'vazifa', '00000000-0000-0000-0000-00000000000e');
select _tg_send_to('111', 'sinov tizim', 'sinov', '00000000-0000-0000-0000-00000000000e');
select t_ok((select count(*) from net.calls where body->>'text' = 'sinov vazifa') = 0, 'o''chirilgan tur (vazifa) yuborilmadi');
select t_ok((select count(*) from net.calls where body->>'text' = 'sinov tizim') = 1, 'tizim xabarini o''chirib bo''lmaydi');
update profiles set tg_mute = '{}' where username = 'su';

-- kunlik eslatma (digest)
update tasks set due_date = (now() at time zone 'Asia/Tashkent')::date - 2, due_time = null where title = 'Smena tozaligi';
delete from net.calls;
select t_ok(send_task_reminders() >= 1, 'vazifa eslatmasi yuborildi');
select t_ok((select count(*) from net.calls where body->>'text' like '%Siz buyurgan, muddati o''tgan%Smena tozaligi%' and body->>'chat_id' = '444') = 1, 'buyurganga: kechikkan vazifa haqida digest');
select t_ok((select count(*) from net.calls where body->>'text' like '%Muddati o''tgan:%' ) = 0, 'ijrochi (usta1) Telegram ulamagan — unga xabar yo''q');
select set_config('request.jwt.claim.sub', '', false);
update profiles set tg_chat_id = 555 where username = 'usta1';
delete from net.calls;
select send_task_reminders();
select t_ok((select count(*) from net.calls where body->>'text' like '%Muddati o''tgan:%Smena tozaligi%' and body->>'chat_id' = '555') = 1, 'ijrochiga: muddati o''tgan vazifa digesti');
select t_ok((select count(*) from cron.job where jobname = 'davomat_tasks') = 1, 'vazifa eslatmasi jadvalga qo''shildi');

-- bekor qilish
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
select cancel_task(public.t_task('Smena tozaligi'));
select t_ok((select cancelled from task_list('given') where title = 'Smena tozaligi'), 'vazifa bekor qilindi');
reset role;
select t_ok((select count(*) from net.calls where body->>'text' like '%Vazifa bekor qilindi%' and body->>'chat_id' = '555') = 1, 'ijrochiga «bekor qilindi» xabari ketdi');

-- kunlik hisobotda yordamga chiqqanlar
select t_ok(_build_daily_report(date '2027-02-10') like '%🆘 1%', 'kunlik hisobotda yordamga chiqqanlar ko''rinadi');

-- ---------- 17: zaxira, parol, xodim, so'rovlar, vazifaga izoh/fayl
reset role;
select set_config('request.jwt.claim.sub', '', false);
insert into auth.users(id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000c1', 'xodim@davomat.local', '{"full_name":"Xodim Ali"}');
update profiles set role = 'xodim', employee_id = public.t_emp('T1'), tg_chat_id = 666 where username = 'xodim';
insert into attendance(date, employee_id, status) values (date '2027-03-05', public.t_emp('T1'), 'K'), (date '2027-03-06', public.t_emp('T1'), 'K');
insert into day_reports(section_id, date, status) values ((select id from sections where name = 'UB-1'), date '2027-03-05', 'approved');

-- parol
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false);
select t_ok((select pw_changed_at is null from profiles where id = auth.uid()), 'yangi foydalanuvchi parolni almashtirishi shart');
select t_fails($$update profiles set pw_changed_at = now() where id = auth.uid()$$, 'parol belgisini to''g''ridan-to''g''ri o''zgartirib bo''lmaydi');
select t_fails($$update profiles set employee_id = public.t_emp('T3') where id = auth.uid()$$, 'xodim o''ziga boshqa xodimni biriktira olmaydi');
select password_changed();
select t_ok((select pw_changed_at is not null from profiles where id = auth.uid()), 'parol almashtirilgani belgilandi');
-- Mening tabelim
select t_ok((select count(*) from my_employee()) = 1 and (select tabel from my_employee()) = 'T1', 'xodim o''z ma''lumotini ko''radi');
select t_ok((select count(*) from my_month(date '2027-03-01')) = 1, 'faqat tasdiqlangan kun ko''rinadi');
select t_ok((select count(*) from employees) = 0, 'xodim jadvallardan boshqa xodimlarni ko''rmaydi');
select t_fails($$select create_request('tatil', current_date + 1, current_date + 3, 'P', null, null)$$, 'rejasiz sabab bilan ta''til so''rab bo''lmaydi');
select t_fails($$select create_request('tatil', current_date - 1, current_date + 3, 'TO', null, null)$$, 'o''tgan sanaga so''rov bo''lmaydi');
select t_fails($$select create_request('almashtirish', current_date + 1, null, null, public.t_emp('T3'), null)$$, 'boshqa bo''lim xodimi bilan almashib bo''lmaydi');
select create_request('tatil', current_date + 5, current_date + 9, 'TO', null, 'Oilaviy sabab');
select create_request('almashtirish', current_date + 2, null, null, public.t_emp('T2'), 'Almashamiz');
select t_fails($$select create_request('tatil', current_date + 5, current_date + 9, 'TO', null, null)$$, 'takroriy so''rov rad etiladi');
select t_ok((select count(*) from my_requests() where status = 'pending') = 2, 'o''z so''rovlari ro''yxati');
select t_ok((select count(*) from swap_candidates()) = 2 and (select count(*) from swap_candidates() where tabel = 'T3') = 0, 'almashish uchun faqat o''sha bo''lim hamkasblari (T2, T4)');
reset role;
select t_ok((select count(*) from net.calls where body->>'text' like '%Ta''til so''rovi%' and body->>'chat_id' = '111') = 1, 'smena ustasiga so''rov xabari ketdi');

-- tasdiqlash: o'z uchastkasi ustasi ko'radi, boshqasi ko'rmaydi
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
select t_ok((select count(*) from pending_requests()) = 0 and (select pending_request_count()) = 0, 'boshqa uchastka ustasi so''rovni ko''rmaydi');
select t_fails($$select decide_request((select min(id) from requests), true)$$, 'begona usta tasdiqlay olmaydi');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
select t_ok((select pending_request_count()) = 2, 'usta o''z xodimining so''rovlarini ko''radi');
select decide_request((select id from pending_requests() where kind = 'tatil' limit 1), true, 'Mayli');
select t_ok((select count(*) from leaves where note like 'So''rov #%') = 1, 'tasdiqlangan ta''til «Ta''tillar»ga yozildi');
select decide_request((select id from pending_requests() where kind = 'almashtirish' limit 1), false, 'Mumkin emas');
select t_fails($$select decide_request((select id from requests where status = 'approved' limit 1), false)$$, 'ko''rib chiqilgan so''rovni qayta hal qilib bo''lmaydi');
reset role;
select t_ok((select count(*) from net.calls where body->>'text' like '%So''rovingiz tasdiqlandi%' and body->>'chat_id' = '666') = 1, 'xodimga qaror xabari ketdi');

-- admin yangi parol bergach
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select require_pw_change('00000000-0000-0000-0000-0000000000c1');
select t_ok((select pw_changed_at is null from profiles where username = 'xodim'), 'admin parolni qayta almashtirishni talab qildi');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
select t_fails($$select require_pw_change('00000000-0000-0000-0000-0000000000c1')$$, 'oddiy foydalanuvchi buni talab qila olmaydi');
reset role;

-- vazifaga izoh va fayl
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', false);
select add_task_comment(public.t_task('Ombor tekshiruvi'), 'Boshladik');
select add_task_file(public.t_task('Ombor tekshiruvi'), 'foto.jpg', 'image/jpeg', repeat('QUJD', 100));
select t_ok((select comments from task_extra(array[public.t_task('Ombor tekshiruvi')])) = 1 and (select files from task_extra(array[public.t_task('Ombor tekshiruvi')])) = 1, 'izoh va fayl soni');
select t_ok((select count(*) from task_file((select id from task_files(public.t_task('Ombor tekshiruvi')) limit 1))) = 1, 'fayl yuklab olinadi');
select t_fails($$select add_task_file(public.t_task('Ombor tekshiruvi'), 'x.exe', 'application/x-msdownload', 'QUJD')$$, 'xavfli fayl turi rad etiladi');
select t_fails($$select add_task_file(public.t_task('Ombor tekshiruvi'), 'katta.jpg', 'image/jpeg', repeat('A', 700001))$$, 'katta fayl rad etiladi');
reset role;
select t_ok((select count(*) from net.calls where body->>'text' like '%Vazifaga izoh%' and body->>'chat_id' = '333') = 1, 'buyurgan odamga izoh xabari ketdi');
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
select t_fails($$select * from task_comments(public.t_task('Ombor tekshiruvi'))$$, 'begona odam izohni o''qiy olmaydi');
select t_fails($$select * from task_file(1)$$, 'begona odam faylni ocha olmaydi');
reset role;

-- zaxira
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select make_backup('sinov');
select t_ok((select count(*) from list_backups()) = 1, 'zaxira nusxa olindi');
select t_ok((select jsonb_array_length(get_backup((select id from list_backups() limit 1)) #> '{tables,employees}')) >= 4, 'zaxirada xodimlar bor');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
select t_fails($$select * from list_backups()$$, 'oddiy foydalanuvchi zaxirani ko''ra olmaydi');
select t_fails($$select make_backup()$$, 'oddiy foydalanuvchi zaxira ola olmaydi');
reset role;
select set_config('request.jwt.claim.sub', '', false);
select t_ok(weekly_backup() is not null, 'haftalik zaxira ishladi');
select t_ok((select count(*) from net.calls where body->>'text' like '%Haftalik zaxira nusxa tayyor%' and body->>'chat_id' = '222') = 1, 'adminga zaxira xabari ketdi');
select t_ok((select count(*) from cron.job where jobname = 'davomat_backup') = 1, 'haftalik zaxira jadvalga qo''shildi');

-- ---------- 19: smena almashtirish, ta'til qoldig'i, oylik hisobot, tahlil, kirish xavfsizligi
reset role;
select set_config('request.jwt.claim.sub', '', false);
create or replace function public.t_req(d date) returns bigint language sql security definer set search_path = public as $$ select id from requests where kind = 'almashtirish' and date_from = d order by id desc limit 1 $$;
grant execute on function public.t_req(date) to authenticated, anon;
insert into employees(tabel, full_name, section_id, shift) values ('T9', 'Sobir', (select id from sections where name = 'UB-1'), 'B');
insert into shift_calendar(grafik, date, shift, shift_time) values
  ('3', current_date + 2000, 'A', 'kunduzgi'), ('3', current_date + 2000, 'B', 'dam'),
  ('3', current_date + 2001, 'A', 'kunduzgi'), ('3', current_date + 2001, 'B', 'kunduzgi');
select t_ok(emp_duty(public.t_emp('T1'), current_date + 2000) = 'kunduzgi' and emp_duty(public.t_emp('T9'), current_date + 2000) = 'dam', 'almashtirishdan oldin grafik bo''yicha');

set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false);
select create_request('almashtirish', current_date + 2000, null, null, public.t_emp('T9'), 'Sinov');
select create_request('almashtirish', current_date + 2001, null, null, public.t_emp('T9'), 'Bir xil vaqt');
reset role;

set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
select t_fails($$select decide_request(public.t_req(current_date + 2001), true)$$, 'ikkalasi bir xil vaqtda ishlasa almashtirib bo''lmaydi');
select decide_request(public.t_req(current_date + 2000), true, 'Mayli');
select t_ok(emp_duty(public.t_emp('T1'), current_date + 2000) = 'dam' and emp_duty(public.t_emp('T9'), current_date + 2000) = 'kunduzgi', 'almashtirish grafikka qo''llandi');
select t_ok((select count(*) from day_swaps(current_date + 2000)) = 2, 'usta shu kundagi almashtirishlarni ko''radi');
reset role;
select t_ok((select count(*) from net.calls where body->>'text' like '%Smena almashtirish%' and body->>'chat_id' = '666') >= 1, 'xodimga almashtirish xabari ketdi');
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
select t_ok((select count(*) from day_swaps(current_date + 2000)) = 0, 'begona usta almashtirishni ko''rmaydi');
select t_fails($$select revert_request(public.t_req(current_date + 2000))$$, 'begona usta almashtirishni qaytara olmaydi');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
select t_fails($$select revert_request(public.t_req(current_date + 2001))$$, 'tasdiqlanmagan so''rovni qaytarib bo''lmaydi');
select revert_request(public.t_req(current_date + 2000));
select t_ok(emp_duty(public.t_emp('T1'), current_date + 2000) = 'kunduzgi', 'almashtirish qaytarildi');
reset role;
select t_ok((select status from requests where id = public.t_req(current_date + 2000)) = 'cancelled', 'so''rov holati: bekor qilindi');

-- ta'til qoldig'i
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false);
select t_ok((select quota from leave_balances(array[public.t_emp('T1')])) = 21, 'ta''til kvotasi (standart 21)');
select t_ok((select used from leave_balances(array[public.t_emp('T1')])) between 1 and 5 and (select remaining from leave_balances(array[public.t_emp('T1')])) = 21 - (select used from leave_balances(array[public.t_emp('T1')])), 'ishlatilgan va qoldiq kun');
select t_ok((select count(*) from leave_balances(array[public.t_emp('T3')])) = 0, 'xodim boshqa xodim qoldig''ini ko''rmaydi');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
select t_ok((select count(*) from leave_balances(array[public.t_emp('T1'), public.t_emp('T2')])) = 2, 'usta o''z xodimlari qoldig''ini ko''radi');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
select t_ok((select count(*) from leave_balances(array[public.t_emp('T1')])) = 0, 'begona usta qoldiqni ko''rmaydi');
reset role;

-- oylik hisobot
select set_config('request.jwt.claim.sub', '', false);
select t_ok(_build_monthly_report(date '2027-03-10') like '%Oylik hisobot%' and _build_monthly_report(date '2027-03-10') like '%Mart 2027%', 'oylik hisobot tuziladi');
select t_ok(_build_monthly_report(date '2030-01-01') is null, 'ma''lumot yo''q oy uchun hisobot bo''sh');
select t_ok(send_monthly_report(date '2027-03-01') >= 1, 'oylik hisobot yuborildi');
select t_ok((select count(*) from net.calls where body->>'text' like '%Oylik hisobot%' and body->>'chat_id' = '222') = 1, 'adminga oylik hisobot ketdi');
select t_ok((select count(*) from cron.job where jobname = 'davomat_monthly') = 1, 'oylik hisobot jadvalga qo''shildi');

-- dinamika
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select t_ok((select count(*) from trend_report(date '2027-03-01', date '2027-03-31', 'week')) >= 1, 'dinamika hisoboti');
select t_fails($$select * from trend_report(date '2027-03-01', date '2027-03-31', 'kun')$$, 'noto''g''ri davr turi rad etiladi');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false);
select t_fails($$select * from trend_report(date '2027-03-01', date '2027-03-31', 'week')$$, 'xodim tahlilni ko''ra olmaydi');
reset role;

-- kirish xavfsizligi
select set_config('request.jwt.claim.sub', '', false);
set role anon;
select log_login_failure('usta1'); select log_login_failure('usta1'); select log_login_failure('usta1'); select log_login_failure('usta1');
reset role;
select t_ok((select count(*) from net.calls where body->>'text' like '%Xavfsizlik ogohlantirishi%') = 0, '4 ta urinishda ogohlantirish yo''q');
set role anon; select log_login_failure('usta1'); select log_login_failure('usta1'); select log_login_failure('yoq-odam'); reset role;
select t_ok((select count(*) from net.calls where body->>'text' like '%Xavfsizlik ogohlantirishi%' and body->>'chat_id' = '222') = 1, '5 ta urinishda adminga ogohlantirish, qayta-qayta emas');
set role anon; select t_fails($$select * from login_attempts$$, 'jurnalni anonim o''qiy olmaydi'); reset role;
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select t_ok((select jsonb_array_length(security_overview() -> 'failed')) >= 1, 'admin muvaffaqiyatsiz urinishlarni ko''radi');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
select t_fails($$select security_overview()$$, 'oddiy foydalanuvchi xavfsizlik ko''rinishini ocha olmaydi');
select touch_login();
select t_ok((select last_login_at is not null from profiles where id = auth.uid()), 'oxirgi kirish vaqti yozildi');
reset role;
select t_ok((select count(*) from login_attempts where username = 'usta1') = 0, 'muvaffaqiyatli kirishdan keyin urinishlar tozalandi');

-- tashqi zaxira holati va yangi jadvallar zaxirada
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select t_ok((backup_status() ->> 'last_external') is null, 'tashqi zaxira hali yo''q');
select make_backup('github');
select t_ok((backup_status() ->> 'last_external') is not null, 'tashqi zaxira qayd etildi');
select t_ok(get_backup((select max(id) from list_backups())) -> 'tables' ? 'shift_swaps', 'zaxirada almashtirishlar jadvali bor');
reset role;

-- ---------- 20: xodimni ko'chirish (ko'p bosqichli tasdiqlash)
reset role;
create or replace function public.t_sid(p text) returns bigint language sql security definer set search_path = public as $$ select id from sections where name = p $$;
grant execute on function public.t_sid(text) to authenticated, anon;
select set_config('request.jwt.claim.sub', '', false);
insert into auth.users(id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-0000000000d1', 'su2@davomat.local',  '{"full_name":"Smena ustasi 2"}'),
 ('00000000-0000-0000-0000-0000000000d2', 'bolinma2@davomat.local', '{"full_name":"Bolinma Boshligi 2"}');
update profiles set role = 'smena_ustasi', tg_chat_id = 555 where username = 'su2';
update profiles set role = 'bolinma_boshligi', tg_chat_id = 556 where username = 'bolinma2';
insert into profile_sections(profile_id, section_id) values
  ('00000000-0000-0000-0000-0000000000d1', public.t_sid('PPS-1')),
  ('00000000-0000-0000-0000-0000000000d2', public.t_sid('PPS-1'));
create or replace function public.t_tr(p text) returns bigint language sql security definer set search_path = public as $$ select max(id) from employee_transfers where employee_id = public.t_emp(p) $$;
create or replace function public.t_trs(p text) returns text language sql security definer set search_path = public as $$ select status from employee_transfers where id = public.t_tr(p) $$;
create or replace function public.t_esec(p text) returns text language sql security definer set search_path = public as $$ select s.name || '/' || e.shift from employees e join sections s on s.id = e.section_id where e.tabel = p $$;
grant execute on function public.t_tr(text), public.t_trs(text), public.t_esec(text), public.t_sid(text) to authenticated, anon;

-- smena ustasi (UB-1) so'rov yuboradi
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', false);
select t_ok((select count(*) from transfer_targets()) >= 2, 'smena ustasi barcha uchastkalarni tanlay oladi');
select t_fails($$select create_transfer(public.t_emp('T3'), public.t_sid('UB-1'), 'A')$$, 'boshqa uchastka xodimini ko''chira olmaydi');
select t_fails($$select create_transfer(public.t_emp('T1'), public.t_sid('PPS-1'), 'C')$$, 'uchastkada yo''q smenani tanlab bo''lmaydi');
select t_fails($$select create_transfer(public.t_emp('T1'), public.t_sid('UB-1'), 'A')$$, 'o''sha joyga ko''chirib bo''lmaydi');
select create_transfer(public.t_emp('T1'), public.t_sid('PPS-1'), 'B', 'ishlab chiqarish ehtiyoji');
select t_ok((select count(*) from transfer_steps where transfer_id = public.t_tr('T1')) = 0, 'qadamlar jadvali to''g''ridan-to''g''ri ko''rinmaydi (RLS)');
select t_fails($$select create_transfer(public.t_emp('T1'), public.t_sid('PPS-1'), 'A')$$, 'ikkinchi kutilayotgan so''rov mumkin emas');
select t_ok((select jsonb_array_length(steps) from transfer_list() where employee_id = public.t_emp('T1')) = 3, '3 ta tasdiqlash bosqichi yaratildi');
select t_ok((select can_decide from transfer_list() where employee_id = public.t_emp('T1')) = false, 'so''rov egasi o''zini tasdiqlay olmaydi');
select t_fails($$select decide_transfer(public.t_tr('T1'), true)$$, 'egasi tasdiqlay olmaydi');

-- qabul qiluvchi smena ustasi
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', false);
select t_ok((select pending_request_count()) >= 1, 'qabul qiluvchi smena ustasiga belgi chiqadi');
select decide_transfer(public.t_tr('T1'), true);
reset role; select t_ok(public.t_trs('T1') = 'pending' and public.t_esec('T1') = 'UB-1/A', '1 ta tasdiqdan keyin xodim hali ko''chmagan');
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', false);
select t_fails($$select decide_transfer(public.t_tr('T1'), true)$$, 'bir kishi o''z bosqichini ikki marta tasdiqlay olmaydi');

-- begona usta ko'rmaydi
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
select t_ok((select count(*) from transfer_list()) = 0, 'begona foydalanuvchi so''rovni ko''rmaydi');
select t_fails($$select create_transfer(public.t_emp('T2'), public.t_sid('PPS-1'), 'A')$$, 'usta ko''chirish so''rovini yubora olmaydi');

-- chiqayotgan uchastka bo'linma boshlig'i
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
select t_ok((select can_decide from transfer_list() where employee_id = public.t_emp('T1')), 'chiqish bo''linma boshlig''i tasdiqlay oladi');
select decide_transfer(public.t_tr('T1'), true);
reset role; select t_ok(public.t_trs('T1') = 'pending', '2 ta tasdiqdan keyin ham kutilmoqda');

-- qabul qiluvchi bo'linma boshlig'i — oxirgi tasdiq
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d2', false);
select decide_transfer(public.t_tr('T1'), true, 'qabul qildim');
reset role; select t_ok(public.t_trs('T1') = 'approved' and public.t_esec('T1') = 'PPS-1/B', 'hammasi tasdiqlangach xodim ko''chdi (uchastka + smena)');

-- rad etish yo'li
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', false);
select create_transfer(public.t_emp('T2'), public.t_sid('PPS-1'), 'B');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d2', false);
select decide_transfer(public.t_tr('T2'), false, 'joy yo''q');
reset role; select t_ok(public.t_trs('T2') = 'rejected' and public.t_esec('T2') = 'UB-1/A', 'birortasi rad etsa xodim ko''chmaydi');

-- bekor qilish
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', false);
select create_transfer(public.t_emp('T2'), public.t_sid('PPS-1'), 'A');
select cancel_transfer(public.t_tr('T2'));
reset role; select t_ok(public.t_trs('T2') = 'cancelled', 'egasi so''rovni bekor qila oladi');

-- administrator hamma bosqichni bir o'zi tasdiqlaydi
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', false);
select create_transfer(public.t_emp('T2'), public.t_sid('PPS-1'), 'A');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select t_ok((select count(*) from transfer_list() where status = 'pending') = 1, 'administrator barcha so''rovlarni ko''radi');
select decide_transfer(public.t_tr('T2'), true);
reset role; select t_ok(public.t_trs('T2') = 'approved' and public.t_esec('T2') = 'PPS-1/A', 'administrator hamma bosqichni tasdiqlay oladi');

-- tasdiqlovchisiz uchastka: administrator bosqichi yaratiladi
insert into departments(name) values ('ZZ');
insert into sections(department_id, name) values ((select id from departments where name = 'ZZ'), 'ZZ-1');
insert into employees(tabel, full_name, section_id, shift) values ('T10', 'Karim', public.t_sid('UB-1'), 'A');
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', false);
select create_transfer(public.t_emp('T10'), public.t_sid('ZZ-1'), 'A');
select t_ok((select jsonb_array_length(steps) from transfer_list() where employee_id = public.t_emp('T10')) = 1, 'tasdiqlovchisi bor bosqichlar yaratiladi, yo''qlari tashlanadi');
reset role;
select t_ok((select count(*) from pg_tables where schemaname = 'public' and tablename in ('employee_transfers', 'transfer_steps')) = 2, 'yangi jadvallar mavjud');
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select make_backup('tekshiruv');
select t_ok(get_backup((select max(id) from list_backups())) -> 'tables' ? 'employee_transfers', 'zaxirada ko''chirishlar jadvali bor');
reset role;
