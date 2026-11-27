# Davomat 2027

Xodimlar davomatini hisobga olish tizimi. Telefon va kompyuterda ishlaydi, telefonga ilova kabi o'rnatiladi, o'zbek va rus tillarida.

## Imkoniyatlar

| | |
|---|---|
| **Rollar** | Admin (hammasi), Usta (faqat o'z uchastkasi), Kuzatuvchi (ko'rish va hisobot) |
| **Davomat** | Usta o'z xodimlarini belgilaydi: keldi, kechikdi (soati bilan) yoki 14 xil sabab. "Qolganlar keldi" tugmasi bor |
| **Topshirish va tasdiqlash** | Usta kunni topshiradi, admin tasdiqlaydi. Tasdiqlangan kunni usta o'zgartira olmaydi |
| **Bosh sahifa** | Bugungi holat, bo'limlar, sabablar, 30 kunlik trend, topshirmagan uchastkalar |
| **Ogohlantirish** | Ketma-ket N kun sababsiz kelmaganlar |
| **Oylik tabel** | Har bir xodim bo'yicha kunlar jadvali, Excel'ga eksport |
| **Xodim kartochkasi** | Ma'lumotlar, oylik kalendar, yillik statistika, ta'tillar |
| **Ta'til va kasallik** | Oldindan kiritiladi va ustaning ro'yxatida avtomatik belgilanadi |
| **Smena grafigi** | A/B/D smenalar uchun kalendar, naqsh bilan to'ldirish (masalan, `KKTTDD`) |
| **Telegram** | Har kuni hisobot va topshirmaganlarga eslatma |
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

## Fayllar
```
index.html, styles.css, app.js, i18n.js, config.js   — ilova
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
supabase/functions/admin-users/index.ts               — foydalanuvchilarni boshqarish
```
