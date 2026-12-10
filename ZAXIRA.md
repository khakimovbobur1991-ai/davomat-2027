# Tashqi zaxira: GitHub → Telegram

Har yakshanba tunda GitHub bazadan to'liq nusxa oladi va **alohida Telegram bot** orqali faqat sizga fayl qilib yuboradi
(`davomat-zaxira-YYYY-MM-DD.json.gz`). Baza yo'qolsa ham ma'lumot Telegram'dagi faylda qoladi.
Ilovaning Sozlamalar → Zaxira bo'limida oxirgi kelgan zaxira vaqti ko'rinadi; 10 kundan oshsa, adminga ogohlantirish chiqadi.

> Faylda xodimlarning shaxsiy ma'lumotlari bor. Uni boshqalarga yubormang va ochiq joyga qo'ymang.
> Zaxira boti tokeni **faqat GitHub Secrets**'da turadi (ilovadagi Telegram botdan alohida).

## Bir martalik sozlash

1. **Yangi bot.** Telegram'da @BotFather → `/newbot` → nom bering (masalan, «Davomat zaxira»). Berilgan tokenni saqlab qo'ying.
2. **Chat ID.** Telegram'da @userinfobot ga `/start` yozing, u sizning ID raqamingizni aytadi. So'ng yangi botingizni toping va unga `/start` yozing (aks holda bot sizga yoza olmaydi).
3. **Zaxira uchun admin hisobi.** Ilovada Foydalanuvchilar → «+ Foydalanuvchi» → rol: **Administrator**, login masalan `zaxira`, **kuchli parol** (16+ belgi). Bu hisob bilan ilovaga kirmaysiz, faqat GitHub ishlatadi.
4. **GitHub sirlari.** Repo → Settings → Secrets and variables → Actions → New repository secret. 6 ta qo'shing:

| Nomi | Qiymati |
|---|---|
| `SUPABASE_URL` | `config.js` dagi `SUPABASE_URL` |
| `SUPABASE_ANON_KEY` | `config.js` dagi `SUPABASE_KEY` (ochiq kalit) |
| `BACKUP_EMAIL` | `zaxira@davomat.local` (login + `@` + `LOGIN_DOMAIN`) |
| `BACKUP_PASSWORD` | 3-qadamdagi parol |
| `BACKUP_TG_BOT_TOKEN` | 1-qadamdagi bot tokeni |
| `BACKUP_TG_CHAT_ID` | 2-qadamdagi ID raqamingiz |

5. **Sinash.** Repo → Actions → «Zaxira (Telegram)» → Run workflow. 1–2 daqiqada Telegram'ga fayl keladi.
   Xato bo'lsa, bot «Davomat zaxirasi olinmadi» deb yozadi; sababi Actions jurnalida.

## Zaxiradan tiklash
Fayl `.gz` ni oching (7-Zip), ichidagi `.json` Sozlamalar bo'limidagi zaxira fayli bilan bir xil tuzilishda. Tiklash kerak bo'lsa, menga yuboring: jadvallarni qaytarish skriptini tayyorlayman.
