# Davomat 2027

Xodimlar davomatini hisobga olish tizimi. Telefon va kompyuterda ishlaydi, telefonga ilova kabi o'rnatiladi, o'zbek va rus tillarida.

## Imkoniyatlar

| | |
|---|---|
| **Rollar** | Admin, Bo'lim boshlig'i, Bo'linma boshlig'i, Smena ustasi, Usta, Muhandis, Tabelchi, Kuzatuvchi |
| **Davomat** | Usta o'z xodimlarini belgilaydi: keldi, kechikdi (soati bilan) yoki 14 xil sabab. faqat kelmaganlarni belgilab, qolganlarini bitta tugma bilan "Keldi" qilib topshirish mumkin |
| **Topshirish va tasdiqlash** | Usta kunni topshiradi, admin tasdiqlaydi. Tasdiqlangan kunni usta o'zgartira olmaydi |
| **Bosh sahifa** | Bugungi holat, bo'limlar, sabablar, 30 kunlik trend, topshirmagan uchastkalar |
| **Ogohlantirish** | Ketma-ket N kun sababsiz kelmaganlar |
| **Oylik tabel** | Har bir xodim bo'yicha kunlar jadvali, Excel'ga eksport |
| **Xodim kartochkasi** | Ma'lumotlar, oylik kalendar, yillik statistika, ta'tillar |
| **Ta'til va kasallik** | Oldindan kiritiladi va ustaning ro'yxatida avtomatik belgilanadi |
| **Smena grafigi** | A/B/D smenalar uchun kalendar, naqsh bilan to'ldirish (masalan, `KKTTDD`) |
| **Telegram** | Guruh va shaxsiy hisobotlar, eslatmalar, topshirish/tasdiqlash va erta ketish xabarlari, Mini App |
| **Erta ketish** | Ruxsat bilan erta ketganlar, ishlanmagan soat tabelga tushadi |
| **Jurnal** | Har bir o'zgarish: kim, qachon, nima |
| **Oflayn ishlash** | Internet yo'q bo'lsa, belgilashlar telefonda saqlanadi va keyin yuboriladi |

## Texnologiya

Statik veb-ilova (HTML/JS, yig'ish talab qilinmaydi) va [Supabase](https://supabase.com) (PostgreSQL, Auth, RLS, pg_cron).
Barcha himoya bazada, Row Level Security orqali amalga oshiriladi. `config.js` dagi publishable kalit ochiq bo'lishi mumkin.

## O'rnatish

### 1. Bazani sozlash (Supabase → SQL Editor)
Fayllarni tartib bilan ishga tushiring:
1. `supabase/01_schema.sql`: jadvallar, rollar, himoya.
2. `supabase/02_telegram.sql`: Telegram hisobot va jadval (pg_cron, pg_net).
3. Xodimlar ro'yxati: Excel'dan import qilinadi (ilovada **Xodimlar → Excel'dan import**) yoki alohida SQL fayl orqali. Shaxsiy ma'lumotli faylni repozitoriyga qo'ymang.
4. `supabase/04_smena_uchastkalar.sql`: bo'limlarni smenalar bo'yicha uchastkalarga bo'lish (A/B/D, A/B, C).
5. `supabase/05_keyingi_oy_grafigi.sql`: har oy oxirida keyingi oy smena grafigini avtomatik tuzish.
6. `supabase/06_muhandis.sql`: navbatchi muhandis roli (A/B/D).
7. `supabase/07_rollar.sql`: Bo'lim boshlig'i, Bo'linma boshlig'i, Smena ustasi rollari.
8. `supabase/08_tabelchi_kuzatuvchi.sql`: Tabelchi roli, Kuzatuvchi faqat tasdiqlangan davomatni ko'radi.
9. `supabase/09_taqdirlash_uniforma.sql`: xodimlarni taqdirlash va uniforma berilishi.
10. `supabase/10_telegram_bildirishnomalar.sql`: shaxsiy Telegram bildirishnomalari, yuborish jurnali.
11. `supabase/11_erta_ketish.sql`: ruxsat bilan ishdan erta ketganlar, smena ustasiga Telegram xabari.
12. `supabase/12_tizim_yangilanishi.sql`: qaysi SQL fayllar bajarilganini yozib borish, erta ketishdagi ishlanmagan soat, «Parolni unutdim», zaxira nusxa sanasi.
13. `supabase/13_soat_absentizm_grafik.sql`: oylik tabelda ishlagan soatlar (11 soatlik kun), barcha hisobotlarda absentizm, har kuni 08:40 da tungi va kunduzgi smena hisoboti, smena grafigini muhandislar ham kiritadi, «Grafik tayyor» xabari.
14. `supabase/14_davr_hisobot_reyting.sql`: «Hisobotlar» sahifasi — istalgan davr bo'yicha jamlanma va xodimlar reytingi.
15. `supabase/15_yordamga_chiqish.sql`: damdagi smenadan yordamga chiqqan xodimlarni kiritish va hisobga olish.
16. `supabase/16_vazifalar_telegram.sql`: bo'lim va bo'linma boshliqlari vazifa buyuradi (matn, muddat, ijrochilar), Telegram: «Ilovani ochish» tugmasi, xabar turlarini yoqish/o'chirish, vazifa eslatmalari.
17. `supabase/17_xavfsizlik_zaxira_sorovlar.sql`: parolni o'zgartirish (majburiy), «Xodim» roli va «Mening tabelim», ta'til/smena almashtirish so'rovlari, vazifaga izoh va fayl, haftalik avtomatik zaxira.
18. `supabase/18_xabarlar_korinishi.sql`: Telegram hisobot va eslatma xabarlari ixcham, rangli belgilar bilan tartibli ko'rinishda.
19. `supabase/19_almashtirish_qoldiq_oylik_xavfsizlik.sql`: tasdiqlangan smena almashtirish grafikka qo'llanadi, yillik ta'til qoldig'i, oylik hisobotning Telegram xulosasi, absentizm dinamikasi (tahlil), kirish xavfsizligi (noto'g'ri urinishlar, oxirgi kirish) va tashqi zaxira holati. Tashqi zaxira sozlash tartibi: `ZAXIRA.md`.
20. `supabase/20_xodim_kochirish.sql`: smena ustasi o'z xodimini boshqa uchastka/smenaga ko'chirish so'rovini yuboradi; qabul qiluvchi smena ustasi, chiqayotgan va qabul qiluvchi uchastkaning bo'linma boshliqlari tasdiqlaydi (tasdiqlovchisi yo'q bosqich tashlanadi; hech kim bo'lmasa administrator). Hammasi tasdiqlangach xodim o'zi ko'chadi. Administrator istalgan so'rovni bir o'zi tasdiqlay oladi.

Admin ilovaga kirganda bajarilmagan SQL fayl bo'lsa, ekranning yuqorisida ogohlantirish chiqadi.

### 2. Birinchi admin
**Authentication → Users → Add user → Create new user** ga o'ting:
- Email: `admin@davomat.local`, bu yerda `admin` login bo'ladi
- Parol: kuchli parol
- **Auto Confirm User** belgilangan bo'lsin

Birinchi yaratilgan foydalanuvchi avtomatik **admin** bo'ladi.

Keyin **Authentication → Sign In / Providers → Email** bo'limida **Allow new users to sign up** ni o'chiring.

### 3. Foydalanuvchi yaratish funksiyasi
**Edge Functions → Deploy a new function → Via Editor** ga o'ting:
- Nomi: `admin-users`
- Kod: `supabase/functions/admin-users/index.ts`
- **Enforce JWT verification** ni o'chiring, chunki tekshiruv kodning ichida bajariladi.

### 4. Saytni joylash (GitHub Pages)
Repozitoriyda **Settings → Pages → Deploy from a branch → main / (root)** ni tanlang.

### 5. Ilovada
1. `admin` bilan kiring.
2. **Tuzilma**: bo'limlar va uchastkalarni yarating.
3. **Foydalanuvchilar**: ustalarni yarating.
4. **Tuzilma**: ustalarni uchastkalarga biriktiring.
5. **Sozlamalar → Telegram**: bot tokenini va chatni kiriting.

## Zaxira nusxa
**Sozlamalar → Zaxira nusxa olish** barcha ma'lumotlarni bitta JSON faylga yuklab beradi. Oyiga kamida bir marta oling.
30 kundan oshsa, admin ekranida eslatma chiqadi.

## Avtomatik tekshiruv
Har push'dan keyin GitHub **Actions** bo'limida «Tekshiruv» ishlaydi:
- `tests/check_js.js`: ilova fayllari sintaksisi, tugmalar va tarjimalar;
- `tests/run_sql_tests.sh`: SQL fayllar toza bazada 01→12 tartibda ishlashi va huquqlar (RLS) testi (`tests/rls_test.sql`).

Qizil ✗ chiqsa, o'zgarishda xato bor — saytga ta'sir qilmaydi, lekin tuzatish kerak.

## Fayllar
```
index.html, styles.css, i18n.js, config.js          — ilova
js/core.js … js/main.js                              — ilova kodi (index.html'dagi tartibda yuklanadi)
sw.js, manifest.webmanifest, icon.svg                 — oflayn ishlash / o'rnatish
supabase/01_schema.sql                                — baza
supabase/02_telegram.sql                              — Telegram
supabase/04_smena_uchastkalar.sql                     — smena uchastkalari
supabase/05_keyingi_oy_grafigi.sql                    — keyingi oy grafigi
supabase/06_muhandis.sql                              — navbatchi muhandis roli
supabase/07_rollar.sql                                — rahbar rollari
supabase/08_tabelchi_kuzatuvchi.sql                   — tabelchi, kuzatuvchi
supabase/09_taqdirlash_uniforma.sql                   — taqdirlash, uniforma
supabase/10_telegram_bildirishnomalar.sql             — Telegram bildirishnomalari
supabase/11_erta_ketish.sql                           — Erta ketish yozuvlari
supabase/12_tizim_yangilanishi.sql                    — migratsiyalar jurnali, parol so'rovlari va h.k.
supabase/13_soat_absentizm_grafik.sql                 — ishlagan soat, absentizm, smena hisoboti, grafik e'loni
supabase/15_yordamga_chiqish.sql                  — yordamga chiqqan xodimlar
supabase/16_vazifalar_telegram.sql                 — vazifalar va Telegram yaxshilanishlari
supabase/14_davr_hisobot_reyting.sql                  — davr hisoboti va reyting
tests/                                                — avtomatik testlar
.github/workflows/tekshiruv.yml                       — GitHub Actions
supabase/functions/admin-users/index.ts               — foydalanuvchilarni boshqarish
```

## Telefonga o'rnatish
Ilova PWA: Android'da Chrome → «📲 Telefonga o'rnatish» tugmasi (kirish sahifasi va menyu), iPhone'da Safari → Ulashish → «Bosh ekranga qo'shish» (tugma ko'rsatma ochadi). Ikonkalar: icon-192.png, icon-512.png, icon-maskable-512.png, apple-touch-icon.png.
