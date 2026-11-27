-- DAVOMAT 2027 — keyingi oy smena grafigini avtomatik tuzish
-- Administrator har oy oxirida "Keyingi oy grafigini tuzish" tugmasini bosadi.
-- Har bir smena (3 smenali A/B/D, 2 smenali A/B) uchun oldingi kunlardagi aylanish
-- davri (masalan 12 yoki 14 kun) aniqlanadi va yangi oyga davom ettiriladi.
-- SQL Editor'da bir marta ishga tushiring. Qayta ishga tushirish xavfsiz.

create or replace function public.continue_shift_calendar(p_month date, p_overwrite boolean default false)
returns int language plpgsql security definer set search_path = public as $$
declare
  m_start date := date_trunc('month', p_month)::date;
  m_end   date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  win_from date := m_start - 56;
  r record; p int; best int; ok boolean; cnt int; total int := 0; d date; v text;
begin
  if not public.is_admin() then raise exception 'Ruxsat yo''q'; end if;

  for r in select distinct grafik, shift from public.shift_calendar
           where date >= win_from and date < m_start order by 1, 2 loop
    -- aylanish davrini topish: oldingi 56 kunda d va d-p kunlar doim bir xil bo'ladigan eng kichik p
    best := null;
    for p in 1..28 loop
      select bool_and(a.shift_time = b.shift_time), count(*) into ok, cnt
      from public.shift_calendar a
      join public.shift_calendar b on b.grafik = a.grafik and b.shift = a.shift and b.date = a.date - p
      where a.grafik = r.grafik and a.shift = r.shift and a.date >= win_from and a.date < m_start;
      if ok and cnt >= p then best := p; exit; end if;
    end loop;
    if best is null then
      raise exception 'Smena % (% smenali): oldingi oy grafigida takrorlanuvchi naqsh topilmadi. Grafikni qo''lda to''ldiring.', r.shift, r.grafik;
    end if;

    d := m_start;
    while d <= m_end loop
      select shift_time into v from public.shift_calendar where grafik = r.grafik and shift = r.shift and date = d - best;
      if v is not null then
        if p_overwrite then
          insert into public.shift_calendar(grafik, date, shift, shift_time) values (r.grafik, d, r.shift, v)
          on conflict (grafik, date, shift) do update set shift_time = excluded.shift_time;
        else
          insert into public.shift_calendar(grafik, date, shift, shift_time) values (r.grafik, d, r.shift, v)
          on conflict (grafik, date, shift) do nothing;
        end if;
        total := total + 1;
      end if;
      d := d + 1;
    end loop;
  end loop;
  return total;
end $$;
revoke execute on function public.continue_shift_calendar(date, boolean) from anon, public;
grant execute on function public.continue_shift_calendar(date, boolean) to authenticated;

-- Oy grafigi to'liqmi (bosh sahifadagi eslatma uchun): har bir smena uchun nechta kun to'ldirilgan
create or replace function public.calendar_month_status(p_month date)
returns table (grafik text, shift text, days int) language sql stable security definer set search_path = public as $$
  select grafik, shift, count(*)::int from public.shift_calendar
  where date >= date_trunc('month', p_month) and date < date_trunc('month', p_month) + interval '1 month'
  group by grafik, shift
$$;
revoke execute on function public.calendar_month_status(date) from anon, public;
grant execute on function public.calendar_month_status(date) to authenticated;

-- Migratsiya belgisi (12-fayldagi jurnal mavjud bo'lsa)
do $$ begin if to_regclass('public.schema_migrations') is not null then insert into public.schema_migrations(version) values ('05') on conflict do nothing; end if; end $$;
