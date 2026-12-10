/* DAVOMAT 2027 — Jurnal, sozlamalar, zaxira nusxa, Excel'dan import.
   Fayllar index.html'da tartib bilan yuklanadi: core → kirish → davomat → bosh → xodimlar → tabel → tatil_grafik → tuzilma → sozlamalar → main. */
"use strict";
// =====================================================================
//  JURNAL
// =====================================================================
async function loadAudit() {
  S.audit.list = null; rerenderView();
  try { S.audit.list = await q(sb.from("audit_log").select("*").order("at", { ascending: false }).limit(300)); }
  catch (e) { S.audit.list = []; toast(errMsg(e)); }
  rerenderView();
}
function auditDesc(a) {
  const n = a.new_data || {}, o = a.old_data || {};
  const tbl = { attendance: t("Davomat"), employees: t("Xodim"), sections: t("Uchastka"), departments: t("Bo'lim"), leaves: t("Ta'til"), day_reports: t("Kunlik hisobot"), profiles: t("Foydalanuvchi"), tasks: t("Vazifa"), settings: t("Sozlama"), reasons: t("Sabab") }[a.table_name] || a.table_name;
  let what = "";
  if (a.table_name === "attendance") { const e = empById(n.employee_id || o.employee_id); what = `${e ? e.full_name : ""} · ${disp(n.date || o.date)} · ${o.status ? esc(o.status) + " → " : ""}${esc(n.status || "")}`; }
  else if (a.table_name === "day_reports") { const s = secById(n.section_id || o.section_id); what = `${s ? s.name : ""} · ${disp(n.date || o.date)} · ${esc(n.status || "")}`; }
  else if (a.table_name === "settings") what = `${esc(n.key || o.key)}`;
  else what = esc(n.full_name || n.name || o.full_name || o.name || n.username || "");
  const act = { INSERT: "➕", UPDATE: "✏️", DELETE: "🗑️" }[a.action] || a.action;
  return `${act} <b>${tbl}</b> ${what}`;
}
function renderAudit() {
  const L = S.audit.list;
  const head = `<div class="page-head"><div><h1>${t("O'zgarishlar jurnali")}</h1><div class="sub">${t("Kim, qachon, nimani o'zgartirgani (oxirgi 300 ta)")}</div></div><button class="btn" onclick="A.loadAudit()">🔄</button></div>`;
  if (!L) return head + `<div class="spinner"></div>`;
  return head + `<div class="table-wrap"><table><thead><tr><th>${t("Vaqt")}</th><th>${t("Foydalanuvchi")}</th><th>${t("O'zgarish")}</th></tr></thead><tbody>
    ${L.map(a => `<tr><td class="muted">${new Date(a.at).toLocaleString(S.lang === "ru" ? "ru-RU" : "uz-UZ", { timeZone: C.TIMEZONE, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</td>
      <td>${esc(a.user_id ? profName(a.user_id) || "?" : t("tizim"))}</td><td style="white-space:normal">${auditDesc(a)}</td></tr>`).join("") || `<tr><td colspan="3" class="empty">${t("Ma'lumot yo'q")}</td></tr>`}
  </tbody></table></div>`;
}

// =====================================================================
//  SOZLAMALAR
// =====================================================================
async function loadSettings() {
  try {
    const rows = await q(sb.from("settings").select("*"));
    S.settings = Object.fromEntries(rows.map(r => [r.key, r.value]));
    try { S.settings._token = await q(sb.rpc("telegram_token_set")); } catch (e) { S.settings._token = null; }
    try { S.settings._log = await q(sb.rpc("telegram_status", { p_limit: 25 })); } catch (e) { S.settings._log = null; }
  } catch (e) { toast(errMsg(e)); }
  rerenderView();
  if (S.stTab === "zaxira") loadBackups();
}
function renderSettings() {
  const st = S.settings;
  const head = `<div class="page-head"><div><h1>${t("Sozlamalar")}</h1></div></div>`;
  if (!st) return head + `<div class="spinner"></div>`;
  const tgReady = st._token !== null;
  const tab = S.stTab || "umumiy", sh = k => tab === k ? "" : ' style="display:none"';
  const tabs = [["umumiy", "🏢 " + t("Umumiy")], ["telegram", "✈️ Telegram"], ["zaxira", "💾 " + t("Zaxira")], ["sabab", "🏷️ " + t("Sabablar")]];
  return head + `<div class="seg" style="margin-bottom:14px">${tabs.map(([k, l]) => `<button class="${tab === k ? "on" : ""}" onclick="A.stTab('${k}')">${l}</button>`).join("")}</div>
  <div class="grid g2">
  <div class="card"${sh("umumiy")}><h2 style="margin-bottom:12px">🏢 ${t("Umumiy")}</h2>
    <div class="field"><label>${t("Korxona nomi (hisobotlarda)")}</label><input class="input" id="st-company" value="${esc(st.company_name || "")}"></div>
    <div class="field"><label>${t("Necha kun ketma-ket sababsiz kelmasa ogohlantirilsin")}</label><input class="input" type="number" min="1" max="30" id="st-streak" value="${esc(st.streak_days || 3)}"></div>
    <div class="grid g2">
      <div class="field"><label>${t("Kunduzgi smena tugashi")}</label><input class="input" type="time" id="st-day-end" value="${esc(st.day_end_time || "20:00")}"></div>
      <div class="field"><label>${t("Tungi smena tugashi")}</label><input class="input" type="time" id="st-night-end" value="${esc(st.night_end_time || "08:00")}"></div>
    </div>
    <div class="muted small" style="margin:-4px 0 12px">${t("Erta ketganda ishlanmagan soat shu vaqtdan hisoblanadi.")}</div>
    <div class="field"><label>${t("To'liq ish kuni (soat, tabel uchun)")}</label><input class="input" type="number" min="1" max="24" step="0.5" id="st-work-hours" value="${esc(st.work_hours || 11)}"></div>
    <div class="field"><label>${t("Yillik ta'til kunlari (bir xodimga)")}</label><input class="input" type="number" min="0" max="365" id="st-leave-days" value="${esc(st.annual_leave_days || 21)}">
      <div class="muted small" style="margin-top:4px">${t("Qaysi sabab kodlari ta'til hisobiga kirishini «Sabablar» bo'limida belgilang. Alohida xodim uchun xodim kartochkasida o'zgartirish mumkin.")}</div></div>
    <button class="btn primary" onclick="A.saveSettings()">${t("Saqlash")}</button>
  </div>
  <div class="card"${sh("telegram")}><h2 style="margin-bottom:6px">✈️ Telegram</h2>
    ${!tgReady ? `<div class="banner warn">${t("Telegram qismi o'rnatilmagan: 02_telegram.sql faylini Supabase'da ishga tushiring.")}</div>` : ""}
    <ol class="steps small muted" style="margin:0 0 12px">
      <li>${t("@BotFather orqali bot yarating, tokenni va bot nomini shu yerga kiriting.")}</li>
      <li>${t("Umumiy hisobot uchun: botni rahbarlar guruhiga qo'shing, guruhda /start yozing va 'Chatni topish' ni bosing.")}</li>
      <li>${t("Shaxsiy xabarlar uchun: har bir foydalanuvchi botdagi \"Davomat\" tugmasi orqali ilovaga bir marta kiradi.")}</li>
    </ol>
    <div class="field"><label>${t("Bot tokeni")} ${st._token ? `<span class="chip ok">✓ ${t("saqlangan")}</span>` : ""}</label>
      <div class="row"><input class="input" id="st-token" style="flex:1" type="password" placeholder="${st._token ? "••••••••" : "123456789:AA..."}" autocomplete="off"><button class="btn" onclick="A.saveToken()">${t("Saqlash")}</button></div></div>
    <div class="field"><label>${t("Bot nomi")}</label><input class="input" id="st-bot" value="${esc(st.telegram_bot_username || "")}" placeholder="@davomat_bot"></div>
    <div class="field"><label>${t("Guruh chat ID")}</label><div class="row"><input class="input" id="st-chat" style="flex:1" value="${esc(st.telegram_chat_id || "")}"><button class="btn" onclick="A.findChat()">🔍 ${t("Chatni topish")}</button></div><div id="st-chats"></div></div>
    <div class="grid g2" style="gap:0 12px">
      <div class="field"><label>${t("Kunlik hisobot vaqti")}</label><input class="input" type="time" id="st-report" value="${esc(st.report_time || "")}"></div>
      <div class="field"><label>${t("Smena hisoboti vaqti (tungi + kunduzgi)")}</label><input class="input" type="time" id="st-shift-report" value="${esc(st.shift_report_time || "")}"></div>
      <div class="field"><label>${t("Guruhga eslatma vaqti")}</label><input class="input" type="time" id="st-remind" value="${esc(st.reminder_time || "")}"></div>
      <div class="field"><label>${t("Kunduzgi smena eslatmasi (shaxsan)")}</label><input class="input" type="time" id="st-remind-day" value="${esc(st.remind_day_time || "")}"></div>
      <div class="field"><label>${t("Tungi smena eslatmasi (shaxsan)")}</label><input class="input" type="time" id="st-remind-night" value="${esc(st.remind_night_time || "")}"></div>
      <div class="field"><label>${t("Vazifalar eslatmasi (har kuni)")}</label><input class="input" type="time" id="st-remind-task" value="${esc(st.task_remind_time || "")}"></div>
    </div>
    <div class="muted small" style="margin:-4px 0 12px">${t("Vaqtni bo'sh qoldirsangiz, o'sha xabar yuborilmaydi.")}</div>
    <div class="row"><button class="btn primary" onclick="A.saveTelegram()">${t("Saqlash")}</button><button class="btn" onclick="A.testReport()">📨 ${t("Hozir hisobot yuborish")}</button><button class="btn" onclick="A.testShiftReport()">🔄 ${t("Smena hisobotini yuborish")}</button><button class="btn" onclick="A.testMonthly()">📅 ${t("O'tgan oy hisobotini sinash")}</button></div>
  </div>
  </div>
  <div${sh("telegram")}>${tgLogCard(st)}</div>
  <div class="card"${sh("zaxira")}><h2 style="margin-bottom:6px">💾 ${t("Zaxira nusxa")}</h2>
    <div class="muted small" style="margin-bottom:12px">${t("Barcha ma'lumotlar (xodimlar, davomat, ta'tillar, tuzilma, sozlamalar va h.k.) bitta faylga yuklab olinadi. Oyiga kamida bir marta oling va faylni kompyuter yoki fleshkada saqlang.")}
      ${st.last_backup_at ? `<br>${t("Oxirgi zaxira nusxa")}: <b>${new Date(st.last_backup_at).toLocaleString(S.lang === "ru" ? "ru-RU" : "uz-UZ", { timeZone: C.TIMEZONE })}</b>` : ""}</div>
    <button class="btn primary" onclick="A.backupNow()">💾 ${t("Zaxira nusxa olish")}</button>
  </div>
  <div class="card"${sh("zaxira")}><h2 style="margin-bottom:6px">☁️ ${t("Tashqi zaxira (GitHub → Telegram)")}</h2>
    <div id="ext-bk">${extBackupHtml()}</div>
    <div class="muted small" style="margin-top:8px">${t("Har yakshanba GitHub o'zi zaxirani olib, alohida Telegram botingiz orqali yopiq chatga fayl qilib yuboradi. Baza yo'qolsa ham ma'lumot saqlanadi. Sozlash tartibi loyihadagi ZAXIRA.md faylida.")}</div>
  </div>
  <div class="card"${sh("zaxira")}><h2 style="margin-bottom:6px">🗄️ ${t("Avtomatik zaxira (bazada)")}</h2>
    <div class="muted small" style="margin-bottom:10px">${t("Har yakshanba tunda baza o'zi nusxa oladi, oxirgi 6 tasi saqlanadi. Bu nusxa shu bazaning ichida turadi: tasodifan o'chirib yuborilgan ma'lumotni qaytarishga yordam beradi, lekin baza butunlay yo'qolsa saqlamaydi. Shuning uchun faylni ham vaqti-vaqti bilan yuklab oling.")}</div>
    <div id="bk-list">${S.backups === undefined ? `<div class="spinner"></div>` : backupListHtml()}</div>
    <button class="btn" style="margin-top:10px" onclick="A.backupServer()">+ ${t("Hozir nusxa olish")}</button>
  </div>
  <div class="card"${sh("sabab")}><h2 style="margin-bottom:12px">🏷️ ${t("Sabab kodlari")}</h2>
    <div class="table-wrap"><table><thead><tr><th>${t("Kod")}</th><th>${t("Nomi (uz)")}</th><th>${t("Nomi (ru)")}</th><th>${t("Rang")}</th><th>${t("Kelmaganlik")}</th><th title="${t("Absentizmga kiradi (rejasiz yo'qlik)")}">${t("Rejasiz")}</th><th title="${t("Yillik ta'til qoldig'iga kiradi")}">${t("Ta'til")}</th><th>${t("Faol")}</th></tr></thead><tbody>
    ${S.reasons.map(r => `<tr><td><span class="code" style="background:${esc(r.color)}">${esc(r.code)}</span></td>
      <td><input class="input" value="${esc(r.name_uz)}" onchange="A.updReason(${jsq(r.code)},'name_uz',this.value)"></td>
      <td><input class="input" value="${esc(r.name_ru)}" onchange="A.updReason(${jsq(r.code)},'name_ru',this.value)"></td>
      <td><input type="color" value="${esc(r.color)}" onchange="A.updReason(${jsq(r.code)},'color',this.value)"></td>
      <td>${r.code === "K" || r.code === "VAQT" ? "—" : `<input type="checkbox"${r.is_absence ? " checked" : ""} onchange="A.updReason(${jsq(r.code)},'is_absence',this.checked)">`}</td>
      <td>${r.code === "K" || r.code === "VAQT" ? "—" : `<input type="checkbox"${r.is_unplanned ? " checked" : ""} onchange="A.updReason(${jsq(r.code)},'is_unplanned',this.checked)">`}</td>
      <td>${r.code === "K" || r.code === "VAQT" ? "—" : `<input type="checkbox"${r.is_annual ? " checked" : ""} onchange="A.updReason(${jsq(r.code)},'is_annual',this.checked)">`}</td>
      <td>${r.code === "K" ? "—" : `<input type="checkbox"${r.active ? " checked" : ""} onchange="A.updReason(${jsq(r.code)},'active',this.checked)">`}</td></tr>`).join("")}
    </tbody></table></div>
    <button class="btn" style="margin-top:10px" onclick="A.newReason()">+ ${t("Yangi kod")}</button>
  </div>`;
}
function tgLogCard(st) {
  const L = st._log;
  if (!L) return "";
  const kinds = { guruh: "Guruh", hisobot: "Hisobot", eslatma: "Eslatma", topshirildi: "Topshirildi", tasdiqlandi: "Tasdiqlandi", sinov: "Sinov", ulanish: "Ulanish", vazifa: "Vazifa", vazifa_eslatma: "Vazifa eslatmasi", erta_ketish: "Erta ketish", smena_hisobot: "Smena hisoboti", grafik: "Grafik" };
  const ERR_HELP = [[/chat not found/i, "Chat topilmadi: chat ID noto'g'ri yoki bot guruhda yo'q."], [/bot was kicked|not a member/i, "Bot guruhdan chiqarilgan — qayta qo'shing."],
    [/blocked by the user/i, "Foydalanuvchi botni bloklagan."], [/Unauthorized/i, "Bot tokeni noto'g'ri — yangidan kiriting."], [/can't initiate|bot can't/i, "Foydalanuvchi botda START ni bosmagan."],
    [/upgraded to a supergroup/i, "Guruh supergroup'ga aylangan — yangi chat ID avtomatik yozildi, qayta yuboring."]];
  const help = e => { const h = ERR_HELP.find(([re]) => re.test(e || "")); return h ? t(h[1]) : ""; };
  return `<div class="card"><div class="row" style="justify-content:space-between;margin-bottom:10px"><h2 style="margin:0">${t("Oxirgi yuborishlar")}</h2><button class="btn sm" onclick="A.loadSettings()">🔄</button></div>
    ${L.length ? `<div class="table-wrap" style="box-shadow:none"><table><thead><tr><th>${t("Vaqt")}</th><th>${t("Turi")}</th><th>${t("Kimga")}</th><th>${t("Natija")}</th></tr></thead><tbody>
    ${L.map(r => `<tr><td class="muted small">${(d => [d.getDate(), d.getMonth() + 1].map(x => String(x).padStart(2, "0")).join(".") + " " + [d.getHours(), d.getMinutes()].map(x => String(x).padStart(2, "0")).join(":"))(new Date(r.created_at))}</td><td>${t(kinds[r.kind] || r.kind)}</td>
      <td>${esc(r.who || r.chat_id)}</td>
      <td style="white-space:normal">${r.ok === true ? `<span class="chip ok">✓ ${t("yetkazildi")}</span>` : r.ok === null && !r.error ? `<span class="chip grey">${t("kutilmoqda")}</span>` : `<span class="chip bad">✕ ${esc(r.error || ("HTTP " + (r.status_code || "?")))}</span><div class="small">${help(r.error)}</div>`}</td></tr>`).join("")}
    </tbody></table></div>` : `<div class="muted small">${t("Hali hech narsa yuborilmagan.")}</div>`}</div>`;
}
async function setSetting(key, value) { await q(sb.from("settings").upsert({ key, value: value == null ? "" : String(value) })); S.settings[key] = value; }
// ---------- Zaxira nusxa (JSON fayl)
const BACKUP_TABLES = ["departments", "sections", "employees", "profiles", "profile_sections", "reasons", "attendance", "day_reports", "leaves",
  "shift_calendar", "early_leaves", "employee_awards", "employee_uniforms", "tasks", "task_assignees", "settings", "audit_log"];
async function backupNow() {
  if (TG) {
    if (await ask(t("Telegram ichida faylni yuklab bo'lmaydi. Ilovani brauzerda ochasizmi?"))) { try { TG.openLink(location.href.split("#")[0]); } catch (e) { } }
    return;
  }
  toast("💾 " + t("Zaxira nusxa tayyorlanmoqda…"), 6000);
  const out = { app: "Davomat 2027", created_at: new Date().toISOString(), created_by: S.profile.username, tables: {} };
  const failed = [];
  for (const tb of BACKUP_TABLES) {
    const ord = { settings: "key", reasons: "code", profile_sections: "profile_id", shift_calendar: "date", task_assignees: "task_id" }[tb] || "id";
    try { out.tables[tb] = await fetchAll(() => sb.from(tb).select("*").order(ord)); }
    catch (e) { failed.push(tb); }
  }
  const stamp = new Date().toLocaleString("sv-SE", { timeZone: C.TIMEZONE }).replace(/[: ]/g, "-").slice(0, 16);
  const blob = new Blob([JSON.stringify(out)], { type: "application/json" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `davomat_zaxira_${stamp}.json`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  const now = new Date().toISOString();
  try { await setSetting("last_backup_at", now); } catch (e) { }
  if (S.health) S.health.backupAt = now;
  const n = Object.values(out.tables).reduce((s, x) => s + x.length, 0);
  toast(`💾 ${t("Zaxira nusxa yuklab olindi")}: ${n} ${t("ta yozuv")}${failed.length ? ` (${t("o'qilmadi")}: ${failed.join(", ")})` : ""}`, 6000);
  render();
}
async function saveSettings() {
  try {
    await setSetting("company_name", document.getElementById("st-company").value.trim()); await setSetting("streak_days", document.getElementById("st-streak").value);
    const wh = Number(document.getElementById("st-work-hours").value);
    if (!(wh > 0 && wh <= 24)) { toast(t("Ish kuni 1 dan 24 soatgacha bo'lsin")); return; }
    await setSetting("work_hours", String(wh));
    const ld = Number(document.getElementById("st-leave-days").value);
    if (!(ld >= 0 && ld <= 365)) { toast(t("Ta'til kunlari 0 dan 365 gacha bo'lsin")); return; }
    await setSetting("annual_leave_days", String(ld));
    await setSetting("day_end_time", document.getElementById("st-day-end").value || "20:00"); await setSetting("night_end_time", document.getElementById("st-night-end").value || "08:00");
    S.shiftEnds = null; toast("✅ " + t("Saqlandi"));
  }
  catch (e) { toast(errMsg(e)); }
}
async function saveToken() {
  const v = document.getElementById("st-token").value.trim(); if (!v) return;
  try { await q(sb.rpc("set_telegram_token", { p_token: v })); document.getElementById("st-token").value = ""; toast("✅ " + t("Token saqlandi")); loadSettings(); }
  catch (e) { toast(errMsg(e), 4000); }
}
async function findChat() {
  const box = document.getElementById("st-chats"); box.innerHTML = `<div class="spinner" style="margin:10px auto"></div>`;
  try {
    const reqId = await q(sb.rpc("telegram_get_updates"));
    let chats = [];
    for (let i = 0; i < 6 && !chats.length; i++) { await new Promise(r => setTimeout(r, 1200)); chats = await q(sb.rpc("telegram_updates_result", { p_request: reqId })); }
    box.innerHTML = chats.length ? chats.map(c => `<button class="btn sm" style="margin:6px 6px 0 0" onclick="document.getElementById('st-chat').value=${jsq(c.chat_id)}">${esc(c.title || c.chat_id)} <span class="muted">(${esc(c.chat_type)})</span></button>`).join("")
      : `<div class="muted small" style="margin-top:6px">${t("Chat topilmadi. Botni guruhga qo'shib, guruhga xabar yozing va qayta urinib ko'ring.")}</div>`;
  } catch (e) { box.innerHTML = ""; toast(errMsg(e), 4000); }
}
async function saveTelegram() {
  try {
    await setSetting("telegram_chat_id", document.getElementById("st-chat").value.trim());
    await setSetting("report_time", document.getElementById("st-report").value);
    await setSetting("shift_report_time", document.getElementById("st-shift-report").value);
    await setSetting("reminder_time", document.getElementById("st-remind").value);
    await setSetting("remind_day_time", document.getElementById("st-remind-day").value);
    await setSetting("remind_night_time", document.getElementById("st-remind-night").value);
    if (document.getElementById("st-remind-task")) await setSetting("task_remind_time", document.getElementById("st-remind-task").value);
    await setSetting("telegram_bot_username", document.getElementById("st-bot").value.trim().replace(/^@/, "").replace(/^https?:\/\/t\.me\//, ""));
    S.botName = undefined;
    const res = await q(sb.rpc("reschedule_telegram"));
    toast("✅ " + t("Saqlandi") + (res ? ": " + res : ""), 4000);
  } catch (e) { toast(errMsg(e), 4000); }
}
async function testReport() {
  try {
    await q(sb.rpc("send_daily_report", { p_date: today(), p_personal: false })); toast("📨 " + t("Yuborildi, natija tekshirilmoqda..."), 4000);
    await new Promise(r => setTimeout(r, 4000)); await loadSettings();
    const last = (S.settings._log || []).find(x => x.kind === "guruh");
    if (last && last.ok === false) toast("✕ " + (last.error || "HTTP " + last.status_code), 6000);
    else if (last && last.ok) toast("✅ " + t("Telegram xabarni qabul qildi"));
  } catch (e) { toast(errMsg(e), 4000); }
}
async function testShiftReport() {
  try { const n = await q(sb.rpc("send_shift_reports", { p_date: today() })); toast("🔄 " + t("Smena hisoboti yuborildi") + ": " + (n || 0), 4000); }
  catch (e) { toast(errMsg(e), 4000); }
}
async function updReason(code, field, value) {
  try { await q(sb.from("reasons").update({ [field]: value }).eq("code", code)); S.reasonMap[code][field] = value; toast("✅ " + t("Saqlandi"), 1200); }
  catch (e) { toast(errMsg(e)); }
}
async function newReason() {
  const code = (prompt(t("Yangi kod (masalan: DK)")) || "").trim().toUpperCase(); if (!code) return;
  const name = (prompt(t("Nomi")) || "").trim(); if (!name) return;
  try { await q(sb.from("reasons").insert({ code, name_uz: name, name_ru: name, sort: 50 })); await loadBase(); rerenderView(); }
  catch (e) { toast(errMsg(e)); }
}

// =====================================================================
//  EXCEL'DAN XODIMLARNI IMPORT QILISH
// =====================================================================
function importEmployees() {
  openModal(modalHead(t("Excel'dan import"), t("Ustunlar: tabel, fio, lavozim, telefon, bolim, uchastka, smena. Birinchi qator — sarlavha. Mavjud tabel raqamlari yangilanadi.")) + `
    <input type="file" class="input" id="imp-file" accept=".xlsx,.xls,.csv" onchange="A.readImport(this.files[0])">
    <div id="imp-preview" style="margin-top:12px"></div>`, true);
}
async function readImport(file) {
  if (!file) return;
  const box = document.getElementById("imp-preview"); box.innerHTML = `<div class="spinner"></div>`;
  try {
    const X = await ensureXLSX();
    const wb = X.read(await file.arrayBuffer());
    const raw = X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: "" });
    const norm = s => String(s).toLowerCase().replace(/[^a-zа-я0-9]/g, "");
    const pickCol = (row, names) => { for (const k of Object.keys(row)) if (names.includes(norm(k))) return String(row[k]).trim(); return ""; };
    const rows = raw.map(r => ({
      tabel: pickCol(r, ["tabel", "tabelraqami", "табель", "табельныйномер"]),
      full_name: pickCol(r, ["fio", "fish", "ism", "fullname", "фио", "ismfamiliya"]).toUpperCase(),
      position: pickCol(r, ["lavozim", "должность", "position"]),
      phone: pickCol(r, ["telefon", "телефон", "phone"]),
      dept: pickCol(r, ["bolim", "bulim", "отдел", "цех", "department"]),
      section: pickCol(r, ["uchastka", "участок", "section"]),
      shift: (pickCol(r, ["smena", "смена", "shift"]) || "A").toUpperCase().slice(0, 1)
    })).filter(r => r.tabel && r.full_name);
    S._import = rows;
    box.innerHTML = rows.length ? `<div class="banner info">${rows.length} ${t("ta xodim topildi")}</div>
      <div class="table-wrap" style="max-height:300px"><table><thead><tr><th>${t("Tabel")}</th><th>${t("F.I.Sh.")}</th><th>${t("Bo'lim")}</th><th>${t("Uchastka")}</th><th>${t("Smena")}</th></tr></thead><tbody>
      ${rows.slice(0, 50).map(r => `<tr><td>${esc(r.tabel)}</td><td>${esc(r.full_name)}</td><td>${esc(r.dept)}</td><td>${esc(r.section)}</td><td>${esc(r.shift)}</td></tr>`).join("")}</tbody></table></div>
      <button class="btn primary block" style="margin-top:12px" onclick="A.runImport()">${t("Import qilish")}</button>`
      : `<div class="banner warn">${t("Mos ustunlar topilmadi")}</div>`;
  } catch (e) { box.innerHTML = `<div class="banner warn">${esc(errMsg(e))}</div>`; }
}
async function runImport() {
  const rows = S._import || []; if (!rows.length) return;
  try {
    for (const name of [...new Set(rows.map(r => r.dept).filter(Boolean))]) if (!S.departments.some(d => d.name === name)) await q(sb.from("departments").insert({ name }));
    await loadBase();
    for (const r of rows) {
      if (!r.section) continue; const d = S.departments.find(x => x.name === (r.dept || "Umumiy"));
      if (!d) { await q(sb.from("departments").insert({ name: "Umumiy" })); await loadBase(); }
      const dep = S.departments.find(x => x.name === (r.dept || "Umumiy"));
      if (!S.sections.some(s => s.name === r.section && s.department_id === dep.id)) { const s = await q(sb.from("sections").insert({ name: r.section, department_id: dep.id }).select().single()); S.sections.push(s); }
    }
    const payload = rows.map(r => { const dep = S.departments.find(x => x.name === (r.dept || "Umumiy")); const sec = dep && S.sections.find(s => s.name === r.section && s.department_id === dep.id);
      return { tabel: r.tabel, full_name: r.full_name, position: r.position || null, phone: r.phone || null, section_id: sec ? sec.id : null, shift: ["A", "B", "D", "C"].includes(String(r.shift).toUpperCase()) ? String(r.shift).toUpperCase() : (String(r.shift).toUpperCase() === "K" ? "C" : "A"), active: true }; });
    for (let i = 0; i < payload.length; i += 200) await q(sb.from("employees").upsert(payload.slice(i, i + 200), { onConflict: "tabel" }));
    await loadBase(); closeModal(); rerenderView(); toast(`✅ ${payload.length} ${t("ta xodim import qilindi")}`, 4000);
  } catch (e) { toast(errMsg(e), 5000); }
}

// ---------- bo'limlar va bazadagi zaxiralar
function stTab(k) { S.stTab = k; rerenderView(); if (k === "zaxira") loadBackups(); }
async function loadBackups() {
  try { S.backups = (await q(sb.rpc("list_backups"))) || []; } catch (e) { S.backups = null; }
  const el = document.getElementById("bk-list"); if (el) el.innerHTML = backupListHtml();
  const ex = document.getElementById("ext-bk"); if (ex) ex.innerHTML = extBackupHtml();
}
function backupListHtml() {
  if (S.backups === null) return `<div class="muted small">${t("Avval 17_xavfsizlik_zaxira_sorovlar.sql ni ishga tushiring")}</div>`;
  if (!S.backups.length) return `<div class="muted small">${t("Hali nusxa yo'q")}</div>`;
  return S.backups.map(b => `<div class="row" style="justify-content:space-between;padding:7px 0;border-top:1px solid var(--line-soft)"><span>${stamp(b.created_at)} <span class="chip grey">${esc(b.kind)}</span> <span class="muted small">${Math.max(1, Math.round(b.bytes / 1024))} KB</span></span><button class="btn sm" onclick="A.backupDownload(${b.id})">⬇️</button></div>`).join("");
}
async function backupServer() {
  try { await q(sb.rpc("make_backup", { p_kind: "qo'lda" })); toast("✅ " + t("Nusxa olindi")); loadBackups(); } catch (e) { toast(errMsg(e), 4000); }
}
async function backupDownload(id) {
  try {
    const data = await q(sb.rpc("get_backup", { p_id: id }));
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
    a.download = "davomat-zaxira-" + id + ".json"; document.body.appendChild(a); a.click(); a.remove();
  } catch (e) { toast(errMsg(e)); }
}

function extBackupHtml() {
  const L = (S.backups || []).filter(b => b.kind === "github");
  if (S.backups === undefined) return `<div class="spinner"></div>`;
  if (!L.length) return `<div class="banner warn">${t("Hali tashqi zaxira kelmagan. ZAXIRA.md bo'yicha sozlang.")}</div>`;
  const d = Math.floor((Date.now() - new Date(L[0].created_at).getTime()) / 864e5);
  return `<div class="${d > 10 ? "banner warn" : "banner info"}">${t("Oxirgi tashqi zaxira")}: <b>${stamp(L[0].created_at)}</b> (${d} ${t("kun oldin")})</div>`;
}
async function testMonthly() {
  try { await q(sb.rpc("tg_test_monthly")); toast("✅ " + t("O'tgan oy hisoboti Telegram'ga yuborildi"), 4000); } catch (e) { toast(errMsg(e), 4500); }
}
