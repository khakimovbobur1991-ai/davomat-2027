/* =====================================================================
   DAVOMAT 2027 — asosiy ilova
   ===================================================================== */
"use strict";
const C = window.DAVOMAT_CONFIG;
const sb = supabase.createClient(C.SUPABASE_URL, C.SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: "davomat-auth" }
});

// ---------------------------------------------------------------- holat
const S = {
  session: null, profile: null, ready: false,
  view: "", lang: lsGet("dv_lang") || "uz",
  date: today(), sectionId: null, shiftTime: "kunduzgi", showAll: false,
  reasons: [], reasonMap: {}, departments: [], sections: [], employees: [], profiles: [],
  day: { rows: {}, original: {}, leaves: {}, report: null, loading: false, dirty: false },
  dash: { date: today(), data: null },
  emp: { q: "", section: "", shift: "", active: "1", award: "" }, awards: {},
  tabel: { month: today().slice(0, 7), dept: "", section: "", data: null },
  leaves: { list: null },
  cal: { month: today().slice(0, 7), data: null },
  audit: { list: null },
  settings: null,
  online: navigator.onLine
};

// ---------------------------------------------------------------- yordamchilar
function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { } }
function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function jsq(v) { return esc(JSON.stringify(v)); } // onclick argumentlari uchun
function today() { return new Intl.DateTimeFormat("en-CA", { timeZone: C.TIMEZONE }).format(new Date()); }
function addDays(d, n) { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
function disp(d) { if (!d) return ""; const [y, m, dd] = d.split("-"); return `${dd}.${m}.${y}`; }
function monthDays(ym) { const [y, m] = ym.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
function monthName(ym) {
  const [y, m] = ym.split("-").map(Number);
  const uz = ["Yanvar", "Fevral", "Mart", "Aprel", "May", "Iyun", "Iyul", "Avgust", "Sentabr", "Oktabr", "Noyabr", "Dekabr"];
  const ru = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
  return (S.lang === "ru" ? ru : uz)[m - 1] + " " + y;
}
function shiftMonth(ym, n) { const [y, m] = ym.split("-").map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7); }
function weekday(d) { return new Date(d + "T00:00:00Z").getUTCDay(); } // 0 = yakshanba
function pct(a, b) { return b > 0 ? Math.round((a / b) * 1000) / 10 : 0; }
function pctColor(p) { return p >= 90 ? "var(--ok)" : p >= 75 ? "var(--warn)" : "var(--bad)"; }
function rName(code) { const r = S.reasonMap[code]; return r ? (S.lang === "ru" ? r.name_ru : r.name_uz) : code; }
function rColor(code) { const r = S.reasonMap[code]; return r ? r.color : "#94a3b8"; }
function isAdmin() { return S.profile && S.profile.role === "admin"; }
function isMuhandis() { return S.profile && S.profile.role === "muhandis"; }
const ROLE_LABEL = { admin: "Administrator", bolim_boshligi: "Bo'lim boshlig'i", bolinma_boshligi: "Bo'linma boshlig'i", smena_ustasi: "Smena ustasi", usta: "Usta", muhandis: "Muhandis", tabelchi: "Tabelchi", viewer: "Kuzatuvchi" };
const ROLES = Object.keys(ROLE_LABEL);
const ROLE_CHIP = { admin: "bad", bolim_boshligi: "ok", bolinma_boshligi: "ok", smena_ustasi: "brand", usta: "brand", muhandis: "warn", tabelchi: "ok", viewer: "grey" };
const SHIFT_ROLES = ["muhandis", "smena_ustasi"];       // smena (A/B/D) biriktiriladi
const ASSIGN_ROLES = ["bolinma_boshligi", "smena_ustasi"]; // uchastkalar biriktiriladi
function myRole() { return S.profile ? S.profile.role : ""; }
function isStaff() { return ["admin", "bolim_boshligi", "tabelchi"].includes(myRole()); }
function isReadOnlyRole() { return ["viewer", "bolim_boshligi", "bolinma_boshligi", "tabelchi"].includes(myRole()); }
const WORK_ROLES = ["admin", "bolim_boshligi", "bolinma_boshligi", "smena_ustasi", "usta", "muhandis"];
function defaultView() { const r = myRole(); return r === "viewer" ? "ready" : r === "tabelchi" ? "tabel" : ["admin", "bolim_boshligi", "bolinma_boshligi"].includes(r) ? "dash" : "mark"; }
function isAssigned() { return ASSIGN_ROLES.includes(myRole()); }
function canApprove() { return ["admin", "smena_ustasi"].includes(myRole()); }
function canLeaves() { return ["admin", "usta", "muhandis"].includes(myRole()); }
function secById(id) { return S.sections.find(s => s.id === Number(id)); }
function depById(id) { return S.departments.find(d => d.id === Number(id)); }
function empById(id) { return S.employees.find(e => e.id === Number(id)); }
function profName(id) { const p = S.profiles.find(p => p.id === id); return p ? (p.full_name || p.username) : ""; }
function secLabel(s) { if (!s) return "—"; const d = depById(s.department_id); return (d ? d.name + " · " : "") + s.name; }

function toast(msg, ms = 2600) {
  const el = document.getElementById("toast-root");
  el.innerHTML = `<div class="toast">${esc(msg)}</div>`;
  if (/^(✅|📨)/.test(String(msg))) haptic("success");
  clearTimeout(toast._t); toast._t = setTimeout(() => el.innerHTML = "", ms);
}
// ---------------------------------------------------------------- Telegram Mini App
// Ilova Telegram ichida ochilganda: butun ekran, "Orqaga" tugmasi, titrash, Telegram oynalari.
const TG = (window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initData) ? window.Telegram.WebApp : null;
function tgVer(v) { try { return !!TG && TG.isVersionAtLeast(v); } catch (e) { return false; } }
function haptic(kind) {
  if (!TG || !tgVer("6.1")) return;
  try {
    if (kind === "select") TG.HapticFeedback.selectionChanged();
    else if (kind === "success" || kind === "error" || kind === "warning") TG.HapticFeedback.notificationOccurred(kind);
    else TG.HapticFeedback.impactOccurred(kind || "light");
  } catch (e) { }
}
// Tasdiqlash oynasi: Telegram'da Telegram oynasi, brauzerda oddiy confirm
function ask(msg) {
  if (tgVer("6.2")) return new Promise(res => { try { TG.showConfirm(msg, ok => res(!!ok)); } catch (e) { res(window.confirm(msg)); } });
  return Promise.resolve(window.confirm(msg));
}
function tgSync() {
  if (!TG) return;
  try {
    const modal = !!document.querySelector("#modal-root .overlay");
    if (tgVer("6.1")) (modal || (S.profile && S.view !== defaultView())) ? TG.BackButton.show() : TG.BackButton.hide();
    if (tgVer("6.2")) (S.view === "mark" && S.day && S.day.dirty) ? TG.enableClosingConfirmation() : TG.disableClosingConfirmation();
  } catch (e) { }
}
function tgInit() {
  if (!TG) return;
  document.documentElement.classList.add("tg");
  try {
    TG.ready(); TG.expand();
    if (tgVer("6.1")) {
      TG.setHeaderColor("#18232e"); TG.setBackgroundColor("#e8ebe8");
      TG.BackButton.onClick(() => { if (document.querySelector("#modal-root .overlay")) closeModal(); else go(defaultView()); });
    }
    if (tgVer("7.7")) TG.disableVerticalSwipes();   // ro'yxatni aylantirganda ilova tasodifan yopilmasin
  } catch (e) { }
}
function errMsg(e) {
  const m = (e && (e.message || e.error_description || e.error)) || String(e);
  if (/Failed to fetch|NetworkError|network/i.test(m)) return t("Internet aloqasi yo'q");
  if (/row-level security|permission denied|Ruxsat/i.test(m)) return t("Ruxsat yo'q");
  if (/duplicate key|unique/i.test(m)) return t("Bunday yozuv allaqachon mavjud");
  return m;
}
async function q(promise) { const { data, error } = await promise; if (error) throw error; return data; }
// 1000 qatordan ko'p ma'lumotni bo'lib-bo'lib olish
async function fetchAll(build) {
  let out = [], from = 0; const size = 1000;
  for (; ;) {
    const part = await q(build().range(from, from + size - 1));
    out = out.concat(part); if (part.length < size) break; from += size;
  }
  return out;
}

// ---------------------------------------------------------------- oflayn navbat
function queue() { try { return JSON.parse(lsGet("dv_queue") || "[]"); } catch (e) { return []; } }
function setQueue(qu) { lsSet("dv_queue", JSON.stringify(qu)); }
async function flushQueue() {
  let qu = queue(); if (!qu.length || !S.session) return;
  const left = [];
  for (const job of qu) {
    try {
      if (job.type === "upsert") await q(sb.from("attendance").upsert(job.rows, { onConflict: "employee_id,date" }));
      if (job.type === "submit") await q(sb.rpc("submit_day", { p_section: job.section, p_date: job.date }));
    } catch (e) {
      if (/Failed to fetch|NetworkError|network/i.test(String(e.message || e))) { left.push(job); }
      else console.warn("Navbatdagi yozuv rad etildi", e);
    }
  }
  setQueue(left);
  if (qu.length !== left.length) { toast(t("Navbatdagi ma'lumotlar yuborildi")); if (S.view === "mark") loadDay(); }
  render();
}
window.addEventListener("online", () => { S.online = true; flushQueue(); });
window.addEventListener("offline", () => { S.online = false; render(); });

// ---------------------------------------------------------------- modal
function openModal(html, wide) {
  document.getElementById("modal-root").innerHTML =
    `<div class="overlay" onmousedown="if(event.target===this)A.closeModal()"><div class="modal${wide ? " wide" : ""}">${html}</div></div>`;
  tgSync();
}
function closeModal() { document.getElementById("modal-root").innerHTML = ""; tgSync(); }
function modalHead(title, sub) {
  return `<div class="modal-head"><div><h2>${title}</h2>${sub ? `<div class="muted small">${sub}</div>` : ""}</div><button class="x" onclick="A.closeModal()">×</button></div>`;
}

// ---------------------------------------------------------------- ikonkalar
const ICONS = {
  tg: '<path d="M21 4.5L2.8 11.4c-.8.3-.8 1.5.1 1.7l4.6 1.4 1.8 5.4c.2.7 1.1.9 1.6.4l2.6-2.5 4.6 3.4c.6.4 1.4.1 1.6-.6L22.4 5.8c.2-.9-.6-1.6-1.4-1.3z"/><path d="M7.5 14.5l9-6.2-6.7 7.6"/>',
  dash: '<path d="M4 13h6V4H4zM14 20h6v-9h-6zM14 4v4h6V4zM4 20h6v-3H4z"/>',
  mark: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8.5 12.2l2.4 2.4 4.6-4.8"/>',
  employees: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3 2.8-4.8 5.5-4.8s4.9 1.8 5.5 4.8"/><path d="M15.5 5.6a3 3 0 010 5.8M17.5 14.6c1.6.6 2.7 2.1 3 4.4"/>',
  tabel: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4M8 14h2M14 14h2M8 17h2"/>',
  leaves: '<path d="M12 20V9"/><path d="M4 9a8 5 0 0116 0z"/><path d="M8 20h8"/>',
  calendar: '<path d="M4 7h16M4 12h16M4 17h16"/><path d="M9 4.5v15M15 4.5v15"/>',
  structure: '<rect x="9" y="3.5" width="6" height="5" rx="1"/><rect x="3" y="15.5" width="6" height="5" rx="1"/><rect x="15" y="15.5" width="6" height="5" rx="1"/><path d="M12 8.5V12M6 15.5V12h12v3.5"/>',
  users: '<circle cx="8" cy="15" r="4"/><path d="M11 12l8.5-8.5M16 7l2.5 2.5M18.5 4.5L21 7"/>',
  audit: '<path d="M7 3.5h8l4 4v13H7z"/><path d="M15 3.5v4h4M10 12h6M10 15.5h6"/><path d="M4 7v13.5h3"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>'
};
function icon(k) { return `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICONS[k] || ICONS[{ ready: "mark" }[k]] || ""}</svg>`; }
const LOGO = `<div class="logo"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></div>`;

// ---------------------------------------------------------------- navigatsiya
function navItems() {
  const r = S.profile ? S.profile.role : "";
  const all = [
    ["dash", "📊", "Bosh sahifa", ["admin", "bolim_boshligi", "bolinma_boshligi", "smena_ustasi"]],
    ["ready", "✅", "Tasdiqlangan davomat", ["viewer"]],
    ["mark", "✅", "Davomat", WORK_ROLES],
    ["employees", "👥", "Xodimlar", WORK_ROLES],
    ["tabel", "📅", "Oylik tabel", [...WORK_ROLES, "tabelchi"]],
    ["leaves", "🏖️", "Ta'tillar", WORK_ROLES],
    ["calendar", "🔄", "Smena grafigi", ["admin", "bolim_boshligi", "bolinma_boshligi", "smena_ustasi"]],
    ["structure", "🏭", "Tuzilma", ["admin"]],
    ["users", "🔑", "Foydalanuvchilar", ["admin"]],
    ["audit", "📜", "Jurnal", ["admin"]],
    ["settings", "⚙️", "Sozlamalar", ["admin"]]
  ];
  return all.filter(x => x[3].includes(r));
}
function go(v) { S.view = v; lsSet("dv_view", v); closeModal(); render(); loadView(); window.scrollTo(0, 0); }
function setLang(l) { S.lang = l; lsSet("dv_lang", l); document.documentElement.lang = l; render(); }
function langSwitch() {
  return `<div class="lang"><button class="${S.lang === "uz" ? "on" : ""}" onclick="A.setLang('uz')">UZ</button><button class="${S.lang === "ru" ? "on" : ""}" onclick="A.setLang('ru')">RU</button></div>`;
}

// ---------------------------------------------------------------- asosiy render
function render() {
  const root = document.getElementById("root");
  if (!S.ready) { root.innerHTML = `<div class="spinner"></div>`; return; }
  if (!S.session || !S.profile) { root.innerHTML = renderLogin(); return; }
  const items = navItems();
  const roleName = t(ROLE_LABEL[S.profile.role] || "Usta") + (SHIFT_ROLES.includes(S.profile.role) && S.profile.shift ? " · " + S.profile.shift + " " + t("smena") : "");
  const qn = queue().length;
  const mobileItems = items.slice(0, 4);
  root.innerHTML = `
  <div class="app">
    <aside class="side">
      <div class="brand">${LOGO}Davomat 2027</div>
      ${items.map(([v, ic, l]) => `<button class="nav-item${S.view === v ? " active" : ""}" onclick="A.go('${v}')"><span class="ic">${icon(v)}</span>${t(l)}</button>`).join("")}
      <div class="spacer"></div>
      <div class="me"><b>${esc(S.profile.full_name || S.profile.username)}</b>${roleName}
        <button class="tg-link${S.profile.tg_chat_id ? " on" : ""}" onclick="A.tgPanel()">${icon("tg")} ${S.profile.tg_chat_id ? t("Telegram ulangan") : t("Telegram'ni ulash")}</button>
        <div class="row" style="margin-top:10px;justify-content:space-between">${langSwitch()}
        <button class="btn sm out" onclick="A.logout()">${t("Chiqish")}</button></div>
      </div>
    </aside>
    <div class="main">
      <div class="topbar">
        <div class="brand">${LOGO.replace('class="logo"', 'class="logo" style="width:28px;height:28px"')}Davomat</div>
        <div class="row">${langSwitch()}<button class="btn sm" onclick="A.openMenu()" aria-label="${t("Yana")}">${icon("menu")}</button></div>
      </div>
      <div class="content">
        ${!S.online ? `<div class="banner warn">📴 ${t("Internet yo'q. Belgilashlar telefonda saqlanadi va aloqa tiklanganda yuboriladi.")}</div>` : ""}
        ${qn ? `<div class="banner info">⏳ ${qn} ${t("ta yuborilmagan yozuv navbatda")} <button class="btn sm" onclick="A.flushQueue()">${t("Yuborish")}</button></div>` : ""}
        <div id="view">${renderView()}</div>
      </div>
    </div>
    <nav class="bottom-nav">
      ${mobileItems.map(([v, ic, l]) => `<button class="${S.view === v ? "active" : ""}" onclick="A.go('${v}')"><span class="ic">${icon(v)}</span>${t(l)}</button>`).join("")}
      ${items.length > 4 ? `<button onclick="A.openMenu()"><span class="ic">${icon("menu")}</span>${t("Yana")}</button>` : ""}
    </nav>
  </div>`;
}
function rerenderView() { const el = document.getElementById("view"); if (el) el.innerHTML = renderView(); else render(); tgSync(); }

function openMenu() {
  const items = navItems();
  openModal(modalHead(esc(S.profile.full_name || S.profile.username)) +
    `<div class="grid" style="grid-template-columns:1fr 1fr;gap:8px">${items.map(([v, ic, l]) =>
      `<button class="btn" style="justify-content:flex-start;padding:12px" onclick="A.go('${v}')">${icon(v)} ${t(l)}</button>`).join("")}</div>
     <button class="btn block" style="margin-top:14px;justify-content:flex-start;padding:12px" onclick="A.tgPanel()">${icon("tg")} ${t("Telegram bildirishnomalari")}${S.profile.tg_chat_id ? ` <span class="chip ok" style="margin-left:auto">${t("ulangan")}</span>` : ""}</button>
     <button class="btn danger block" style="margin-top:8px" onclick="A.logout()">${t("Chiqish")}</button>`);
}
// ---------------------------------------------------------------- shaxsiy Telegram bildirishnomalari
const TG_WHAT = {
  usta: "Topshirilmagan uchastkalaringiz eslatmasi, kun tasdiqlanganda xabar va kunlik hisobot.",
  muhandis: "Navbatchilik kunlaringizda topshirilmagan uchastkalar eslatmasi va kunlik hisobot.",
  smena_ustasi: "Topshirilmagan uchastkalar eslatmasi, ustalar kunni topshirganda va xodim ishdan erta ketganda xabar, kunlik hisobot.",
  bolinma_boshligi: "Uchastkalaringizda kun topshirilganda va tasdiqlanganda xabar, kunlik hisobot.",
  bolim_boshligi: "Hamma bo'limlar bo'yicha kunlik hisobot.",
  admin: "Hamma bo'limlar bo'yicha kunlik hisobot.",
  tabelchi: "Hozircha bu rol uchun avtomatik bildirishnoma yo'q.",
  viewer: "Hozircha bu rol uchun avtomatik bildirishnoma yo'q."
};
async function tgPanel() {
  const p = S.profile, linked = !!p.tg_chat_id;
  if (S.botName === undefined) { try { S.botName = await q(sb.rpc("telegram_bot_username")); } catch (e) { S.botName = null; } }
  const bot = S.botName;
  openModal(modalHead(t("Telegram bildirishnomalari")) + `
    <div class="muted small" style="margin-bottom:12px">${t(TG_WHAT[p.role] || TG_WHAT.viewer)}</div>
    ${linked ? `<div class="banner ok" style="margin-bottom:12px">✅ ${t("Telegram ulangan. Xabarlar shu bot orqali keladi.")}</div>
      <label class="row" style="margin-bottom:14px"><input type="checkbox"${p.tg_notify ? " checked" : ""} onchange="A.tgNotify(this.checked)"> ${t("Bildirishnomalarni olish")}</label>
      <div class="row"><button class="btn" onclick="A.tgTest()">🔔 ${t("Sinov xabari")}</button><button class="btn danger" onclick="A.tgUnlink()">${t("Uzish")}</button></div>`
    : TG ? `<button class="btn primary block" onclick="A.tgLink()">${icon("tg")} ${t("Shu Telegram'ni ulash")}</button>`
    : `<ol class="steps">
        <li>${bot ? `<a class="btn sm" href="https://t.me/${esc(bot)}" target="_blank" rel="noopener">${icon("tg")} @${esc(bot)}</a> — ` : ""}${t("Telegram'da botni oching va START ni bosing.")}</li>
        <li>${t("Bot ichidagi pastki chap \"Davomat\" tugmasini bosing va login-parolingiz bilan kiring.")}</li>
        <li>${t("Ilova Telegram'ni avtomatik ulaydi va bot sizga \"bildirishnomalar ulandi\" deb yozadi.")}</li>
      </ol>${!bot ? `<div class="muted small">${t("Bot nomini administrator Sozlamalarda kiritadi.")}</div>` : ""}`}`);
}
async function tgLink(silent) {
  if (!TG) return;
  try {
    if (tgVer("6.9") && !silent) await new Promise(res => { try { TG.requestWriteAccess(() => res()); } catch (e) { res(); } });
    const chat = await q(sb.rpc("link_telegram", { p_init_data: TG.initData }));
    S.profile.tg_chat_id = chat; S.profile.tg_notify = S.profile.tg_notify !== false;
    if (!silent) { toast("✅ " + t("Telegram ulandi")); tgPanel(); }
    render();
  } catch (e) { if (!silent) toast(errMsg(e), 4500); }
}
async function tgNotify(v) {
  try { await q(sb.from("profiles").update({ tg_notify: v }).eq("id", S.profile.id)); S.profile.tg_notify = v; toast("✅ " + t("Saqlandi")); }
  catch (e) { toast(errMsg(e)); }
}
async function tgTest() {
  try { await q(sb.rpc("tg_test_me")); toast("📨 " + t("Yuborildi — Telegram'ni tekshiring")); } catch (e) { toast(errMsg(e), 4500); }
}
async function tgUnlink() {
  if (!(await ask(t("Telegram uzilsinmi? Bildirishnomalar kelmay qoladi.")))) return;
  try { await q(sb.rpc("unlink_telegram", {})); S.profile.tg_chat_id = null; closeModal(); render(); toast(t("Uzildi")); } catch (e) { toast(errMsg(e)); }
}

function renderView() {
  switch (S.view) {
    case "dash": return renderDash();
    case "mark": return renderMark();
    case "ready": return renderReady();
    case "employees": return renderEmployees();
    case "tabel": return renderTabel();
    case "leaves": return renderLeaves();
    case "calendar": return renderCalendar();
    case "structure": return renderStructure();
    case "users": return renderUsers();
    case "audit": return renderAudit();
    case "settings": return renderSettings();
  }
  return "";
}
function loadView() {
  switch (S.view) {
    case "dash": return loadDash();
    case "mark": return loadDay();
    case "ready": return loadReady();
    case "tabel": return loadTabel();
    case "leaves": return loadLeaves();
    case "calendar": return loadCalendar();
    case "audit": return loadAudit();
    case "settings": return loadSettings();
  }
}

// =====================================================================
//  KIRISH
// =====================================================================
function renderLogin() {
  return `<div class="login-wrap">
    <div class="login-art">
      <div class="brand">${LOGO}Davomat 2027</div>
      <div><h1>${t("Har bir smena bir qarashda")}</h1><p>${t("Ustalar o'z uchastkasini belgilaydi, rahbariyat butun korxona holatini real vaqtda ko'radi.")}</p></div>
      <div class="stripe"></div>
    </div>
    <div class="login-side"><div class="login">
    <h2>${t("Tizimga kirish")}</h2><div class="muted" style="margin-bottom:20px">${t("Xodimlar davomatini hisobga olish tizimi")}</div>
    <div class="card" style="padding:22px">
      <form onsubmit="event.preventDefault();A.login()">
        <div class="field"><label>${t("Login")}</label><input class="input" id="lg-u" autocomplete="username" autocapitalize="none" required></div>
        <div class="field"><label>${t("Parol")}</label><input class="input" id="lg-p" type="password" autocomplete="current-password" required></div>
        <div id="lg-err" class="small" style="color:var(--bad);font-weight:600;margin-bottom:10px"></div>
        <button class="btn primary block" id="lg-btn" style="padding:12px">${t("Kirish")}</button>
      </form>
    </div>
    <div>${langSwitch()}</div>
  </div></div></div>`;
}
async function login() {
  const u = document.getElementById("lg-u").value.trim().toLowerCase();
  const p = document.getElementById("lg-p").value;
  const btn = document.getElementById("lg-btn"); btn.disabled = true;
  const email = u.includes("@") ? u : `${u}@${C.LOGIN_DOMAIN}`;
  const { error } = await sb.auth.signInWithPassword({ email, password: p });
  btn.disabled = false;
  if (error) {
    document.getElementById("lg-err").textContent = /Invalid login/i.test(error.message) ? t("Login yoki parol noto'g'ri") : errMsg(error);
  }
}
async function logout() { closeModal(); await sb.auth.signOut(); }

async function afterLogin() {
  try {
    const uid = S.session.user.id;
    S.profile = await q(sb.from("profiles").select("*").eq("id", uid).single());
    if (!S.profile.active) { toast(t("Hisobingiz o'chirilgan")); await sb.auth.signOut(); return; }
    await loadBase();
    const saved = lsGet("dv_view");
    S.view = navItems().some(n => n[0] === saved) ? saved : defaultView();
    S.ready = true; render(); loadView(); flushQueue();
    // Telegram ichida ochilganda — shu Telegram'ni avtomatik ulash
    try { const u = TG && TG.initDataUnsafe && TG.initDataUnsafe.user; if (u && String(S.profile.tg_chat_id || "") !== String(u.id)) tgLink(true); } catch (e) { }
  } catch (e) {
    S.ready = true; S.profile = null; render();
    const el = document.getElementById("lg-err"); if (el) el.textContent = errMsg(e);
  }
}
async function loadBase() {
  const [reasons, deps, secs, emps, profs, psecs] = await Promise.all([
    q(sb.from("reasons").select("*").order("sort")),
    q(sb.from("departments").select("*").order("sort").order("name")),
    q(sb.from("sections").select("*").order("name")),
    fetchAll(() => sb.from("employees").select("*").order("full_name")),
    q(sb.from("profiles").select("*").order("full_name")),
    isAdmin() ? q(sb.from("profile_sections").select("*")).catch(() => []) : Promise.resolve([])
  ]);
  S.profSecs = psecs || [];
  await loadAwards();
  S.reasons = reasons; S.reasonMap = Object.fromEntries(reasons.map(r => [r.code, r]));
  S.departments = deps; S.sections = secs; S.employees = emps; S.profiles = profs;
  const mySecs = visibleSections();
  if (!S.sectionId || !mySecs.some(s => s.id === S.sectionId)) S.sectionId = mySecs.length ? mySecs[0].id : null;
}
// Taqdirlashlar xaritasi: xodim id -> [{award_date, awarded_by, award_type}]
async function loadAwards() {
  S.awards = {};
  if (myRole() === "viewer") return;
  try {
    const rows = await fetchAll(() => sb.from("employee_awards").select("employee_id,award_date,awarded_by,award_type").order("award_date", { ascending: false }));
    rows.forEach(a => (S.awards[a.employee_id] = S.awards[a.employee_id] || []).push(a));
  } catch (e) { /* jadval hali yaratilmagan bo'lishi mumkin */ }
}
const AWARD_BY = { korxona: "Korxona", kasaba: "Kasaba uyushma qo'mitasi" };
const MEDAL = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 2h3l1.5 5L14 2h3l-2.6 7.2A6 6 0 1 1 9.6 9.2Z" fill="currentColor" opacity=".35"/><circle cx="12" cy="15" r="5.2" fill="currentColor"/><path d="M12 12.2l.9 1.8 2 .3-1.45 1.4.35 2-1.8-.95-1.8.95.35-2L9.1 14.3l2-.3Z" fill="#fff"/></svg>`;
function awardBadge(e, big) {
  const list = S.awards[e.id]; if (!list || !list.length) return "";
  const by = new Set(list.map(a => a.awarded_by));
  const tip = list.map(a => `${disp(a.award_date)} — ${t(AWARD_BY[a.awarded_by])}: ${a.award_type}`).join("\n");
  return `<span class="award${big ? " big" : ""}" title="${esc(tip)}">${by.has("korxona") ? `<i class="m-k">${MEDAL}</i>` : ""}${by.has("kasaba") ? `<i class="m-u">${MEDAL}</i>` : ""}${list.length > 1 ? `<b>${list.length}</b>` : ""}</span>`;
}
function muhandisDept(id) { const d = S.departments.find(x => x.id === id); return !!(d && d.muhandis_belgilaydi); }
function visibleSections() {
  return S.sections.filter(s => s.active && (isStaff() || isAssigned() || (isMuhandis() ? muhandisDept(s.department_id) : s.usta_id === S.profile.id)))
    .sort((a, b) => secLabel(a).localeCompare(secLabel(b)));
}

// =====================================================================
//  DAVOMAT BELGILASH
// =====================================================================
// Muhandis: xodim shu kuni qaysi vaqtda ishlaydi (kunduzgi / tungi / dam)
function empDuty(e) {
  const g = secGrafik(e.section_id);
  if (e.shift === "C" || e.shift === "K" || g === "1") return "kunduzgi";
  return (S.day.calAll || {})[g + "|" + e.shift];
}
function onDuty(e) { return !!S.day.myDuty && S.day.myDuty !== "dam" && empDuty(e) === S.day.myDuty; }
function dayEmployees() {
  return S.employees.filter(e => e.active && e.section_id === S.sectionId && (!isMuhandis() || onDuty(e)))
    .sort((a, b) => a.shift.localeCompare(b.shift) || a.full_name.localeCompare(b.full_name));
}
async function loadDay() {
  if (isMuhandis()) {
    S.day.loading = true; rerenderView();
    try {
      const cal = await q(sb.from("shift_calendar").select("*").eq("date", S.date));
      S.day.calAll = Object.fromEntries(cal.map(c => [(c.grafik || "3") + "|" + c.shift, c.shift_time]));
      S.day.myDuty = S.day.calAll["3|" + S.profile.shift] || null;
    } catch (e) { S.day.calAll = {}; S.day.myDuty = null; }
    const secs = visibleSections().filter(s => S.employees.some(e => e.active && e.section_id === s.id && onDuty(e)));
    if (secs.length && !secs.some(s => s.id === S.sectionId)) S.sectionId = secs[0].id;
    if (!secs.length) { S.day.rows = {}; S.day.original = {}; S.day.leaves = {}; S.day.report = null; S.day.loading = false; rerenderView(); return; }
  }
  if (!S.sectionId) { rerenderView(); return; }
  S.day.loading = true; rerenderView();
  const emps = dayEmployees(); const ids = emps.map(e => e.id);
  try {
    const [att, lv, rep, cal, early] = await Promise.all([
      ids.length ? q(sb.from("attendance").select("*").eq("date", S.date).in("employee_id", ids)) : [],
      ids.length ? q(sb.from("leaves").select("*").lte("date_from", S.date).gte("date_to", S.date).in("employee_id", ids)) : [],
      q(sb.from("day_reports").select("*").eq("section_id", S.sectionId).eq("date", S.date).maybeSingle()),
      q(sb.from("shift_calendar").select("*").eq("date", S.date)),
      ids.length ? q(sb.from("early_leaves").select("*").eq("date", S.date).in("employee_id", ids)).catch(() => []) : []
    ]);
    S.day.early = Object.fromEntries((early || []).map(x => [x.employee_id, x]));
    const rows = {};
    att.forEach(a => rows[a.employee_id] = { status: a.status, late_hours: a.late_hours, note: a.note || "", shift_time: a.shift_time });
    const leaves = {}; lv.forEach(l => leaves[l.employee_id] = l);
    // Rejalashtirilgan ta'tillarni avtomatik to'ldirish
    Object.values(leaves).forEach(l => { if (!rows[l.employee_id]) rows[l.employee_id] = { status: l.reason_code, late_hours: null, note: "", auto: true }; });
    const grafik = secGrafik(S.sectionId);
    S.day.calendar = grafik === "1" ? {} : Object.fromEntries(cal.filter(c => (c.grafik || "3") === grafik).map(c => [c.shift, c.shift_time]));
    if (isMuhandis()) S.shiftTime = S.day.myDuty;
    else if (att.length) S.shiftTime = att[0].shift_time;
    else {
      const mine = new Set(emps.map(e => e.shift));
      const times = [...new Set(Object.entries(S.day.calendar).filter(([sh, x]) => mine.has(sh) && x !== "dam").map(([, x]) => x))];
      if (times.length === 1) S.shiftTime = times[0];
      else if (grafik === "1") S.shiftTime = "kunduzgi";
    }
    S.day.rows = rows; S.day.original = JSON.parse(JSON.stringify(rows)); S.day.leaves = leaves;
    S.day.report = rep; S.day.dirty = Object.values(rows).some(r => r.auto);
  } catch (e) { toast(errMsg(e)); }
  S.day.loading = false; rerenderView();
}
function dayReadonly() {
  if (isReadOnlyRole()) return true;
  if (isAdmin()) return false;
  if (isMuhandis() && !(S.day.myDuty === "kunduzgi" || S.day.myDuty === "tungi")) return true;
  if (S.day.report && S.day.report.status === "approved") return true;
  if (S.date > today() || S.date < addDays(today(), -7)) return true;
  return false;
}
function secGrafik(id) { const s = secById(id); return (s && s.grafik) || "3"; }
function isWorkingToday(e) {
  if (isMuhandis()) return true;
  const cal = S.day.calendar || {};
  if (!Object.keys(cal).length || e.shift === "K" || e.shift === "C") return true;
  return cal[e.shift] ? cal[e.shift] !== "dam" : true;
}
function renderMark() {
  const secs = isMuhandis() && S.day.calAll ? visibleSections().filter(s => S.employees.some(e => e.active && e.section_id === s.id && onDuty(e))) : visibleSections();
  if (isMuhandis() && !S.profile.shift) return `<div class="page-head"><h1>${t("Davomat")}</h1></div><div class="card empty">${t("Sizga hali smena (A, B yoki D) belgilanmagan. Administratorga murojaat qiling.")}</div>`;
  if (isMuhandis() && S.day.calAll && !secs.length) return `<div class="page-head"><div><h1>${t("Davomat")}</h1></div>
    <input type="date" class="input" style="width:auto" value="${S.date}" max="${today()}" onchange="A.setDate(this.value)"></div>
    <div class="card empty">${S.day.myDuty === "dam" ? t("Bu kuni sizning smenangiz dam oladi. Belgilash navbatdagi muhandisda.") : !S.day.myDuty ? t("Bu kun uchun smena grafigi kiritilmagan. Administratorga murojaat qiling.") : t("Bu kuni siz bilan bir vaqtda ishlaydigan ofis xodimi yoki tarozibon yo'q.")}</div>`;
  if (!secs.length) return `<div class="page-head"><h1>${t("Davomat")}</h1></div>
    <div class="card empty">${isAdmin() ? t("Avval Tuzilma bo'limida uchastka yarating va xodimlarni biriktiring.") : t("Sizga hali uchastka biriktirilmagan. Administratorga murojaat qiling.")}</div>`;
  const sec = secById(S.sectionId);
  const all = dayEmployees();
  const emps = S.showAll ? all : all.filter(e => isWorkingToday(e) || S.day.rows[e.id]);
  const hidden = all.length - emps.length;
  const ro = dayReadonly();
  let pres = 0, late = 0, abs = 0, unmarked = 0;
  emps.forEach(e => { const r = S.day.rows[e.id]; if (!r) { unmarked++; return; } const rs = S.reasonMap[r.status]; if (!rs) return; if (rs.is_late) late++; if (rs.is_absence) abs++; else pres++; });
  const marked = emps.length - unmarked;
  const vac = Math.max(0, (sec ? sec.slots : 0) - all.length);
  const rep = S.day.report;
  const repBar = rep && rep.status === "approved"
    ? `<div class="status-bar" style="background:var(--ok-soft);color:var(--ok)">${t("Tasdiqlangan")}${profName(rep.approved_by) ? " — " + esc(profName(rep.approved_by)) : ""}
        ${canApprove() ? `<button class="btn sm" onclick="A.approve(false)">${t("Tasdiqni bekor qilish")}</button>` : ""}</div>`
    : rep ? `<div class="status-bar" style="background:var(--brand-soft);color:var(--brand-2)">${t("Topshirilgan")} ${rep.submitted_at ? new Date(rep.submitted_at).toLocaleTimeString(S.lang, { hour: "2-digit", minute: "2-digit" }) : ""}
        ${canApprove() ? `<button class="btn sm ok" onclick="A.approve(true)">✓ ${t("Tasdiqlash")}</button>` : ""}</div>`
      : `<div class="status-bar" style="background:var(--warn-soft);color:#7a4a00">${t("Hali topshirilmagan")}</div>`;

  const list = S.day.loading ? `<div class="spinner"></div>` : !emps.length ? `<div class="empty">${t("Bu uchastkada xodim yo'q")}</div>` :
    `<div class="emp-list">${emps.map(e => {
      const r = S.day.rows[e.id]; const rs = r && S.reasonMap[r.status];
      const cls = !r ? " unmarked" : rs && rs.is_late ? " late" : rs && rs.is_absence ? " absent" : "";
      const lv = S.day.leaves[e.id];
      return `<div class="emp${cls}" onclick="${ro ? `A.openEmployee(${e.id})` : `A.pick(${e.id})`}">
        <span class="sh">${esc(e.shift)}</span><span class="tab">${esc(e.tabel)}</span>
        <span class="nm">${esc(e.full_name)}${lv ? ` <span class="chip brand">🏖️ ${t("reja")}</span>` : ""}${r && r.note ? ` <span class="muted small">· ${esc(r.note)}</span>` : ""}</span>
        ${(S.day.early || {})[e.id] ? `<span class="chip warn el-chip" title="${esc(S.day.early[e.id].reason)}">🚪 ${esc(String(S.day.early[e.id].left_at).slice(0, 5))}</span>` : ""}
        ${r ? `<span class="pill" style="background:${rColor(r.status)}">${esc(r.status === "K" ? "✓ " + t("Keldi") : r.status === "VAQT" ? "⏱ " + (r.late_hours ? r.late_hours + " " + t("soat") : t("Kechikdi")) : r.status)}</span>`
          : `<span class="chip grey">${t("belgilanmagan")}</span>`}
      </div>`;
    }).join("")}</div>`;

  return `
  <div class="page-head">
    <div><h1>${t("Davomat")}</h1><div class="sub">${esc(secLabel(sec))}${sec && sec.usta_id ? " · " + esc(profName(sec.usta_id)) : ""}</div></div>
  </div>
  ${isMuhandis() ? `<div class="banner info">${t("Navbatchi muhandis")}: ${esc(S.profile.shift)} ${t("smena")}, ${t(S.day.myDuty === "tungi" ? "tungi" : "kunduzgi")}. ${t("Siz bilan bir vaqtda ishlayotgan ofis xodimlari va tarozibonlar ko'rsatilgan.")}</div>` : ""}
  <div class="card">
    <div class="row" style="gap:10px">
      <input type="date" class="input" style="width:auto" value="${S.date}" max="${isAdmin() ? "" : today()}" onchange="A.setDate(this.value)">
      ${secs.length > 1 ? `<select class="input" style="width:auto;min-width:200px" onchange="A.setSection(this.value)">${secs.map(s => `<option value="${s.id}"${s.id === S.sectionId ? " selected" : ""}>${esc(secLabel(s))}</option>`).join("")}</select>` : ""}
      <div class="seg">
        <button class="${S.shiftTime === "kunduzgi" ? "on" : ""}" onclick="A.setShiftTime('kunduzgi')">${SUN} ${t("Kunduzgi")}</button>
        <button class="${S.shiftTime === "tungi" ? "on" : ""}" onclick="A.setShiftTime('tungi')">${MOON} ${t("Tungi")}</button>
      </div>
    </div>
  </div>
  ${repBar}
  <div class="kpis">
    <div class="kpi"><div class="v">${emps.length}</div><div class="l">${t("Ro'yxatda")}</div></div>
    <div class="kpi ok"><div class="v">${pres}</div><div class="l">${t("Keldi")}</div></div>
    <div class="kpi warn"><div class="v">${late}</div><div class="l">${t("Kechikdi")}</div></div>
    <div class="kpi bad"><div class="v">${abs}</div><div class="l">${t("Kelmadi")}</div></div>
    <div class="kpi brand"><div class="v">${pct(pres, marked)}%</div><div class="l">${t("Davomat")}</div></div>
    <div class="kpi"><div class="v">${vac}</div><div class="l">${t("Vakant")}</div></div>
    ${boardBar(pres - late, late, abs, unmarked)}
  </div>
  ${!ro && unmarked && !(rep && rep.status === "approved") ? `<div class="banner info quick-hint">⚡ ${t("Faqat kelmagan va kechikkanlarni bosib belgilang. Qolganlarni pastdagi tugma bir bosishda «Keldi» qiladi.")}</div>` : ""}
  <div class="card">
    <div class="card-head">
      <h2>${t("Xodimlar")} ${unmarked ? `<span class="chip warn">${unmarked} ${t("belgilanmagan")}</span>` : ""}</h2>
      <div class="row">
        ${hidden ? `<button class="btn sm" onclick="A.toggleAll()">${t("Dam olayotganlarni ko'rsatish")} (${hidden})</button>` : S.showAll ? `<button class="btn sm" onclick="A.toggleAll()">${t("Faqat bugun ishdagilar")}</button>` : ""}
        ${canEarly() ? `<button class="btn sm" onclick="A.earlyForm()">🚪 ${t("Erta ketdi")}</button>` : ""}
        ${!ro && unmarked ? `<button class="btn sm" onclick="A.allPresent()">✓ ${t("Qolganlar keldi")} (${unmarked})</button>` : ""}
      </div>
    </div>
    ${list}
  </div>
  ${!ro ? `<div class="sticky-actions">
    <button class="btn primary" onclick="A.saveDay(false)" ${S.day.loading ? "disabled" : ""}>${t("Saqlash")}</button>
    ${rep && rep.status === "approved" ? "" : unmarked
      ? `<button class="btn ok wide" onclick="A.restPresentSubmit()" ${S.day.loading ? "disabled" : ""}>✓ ${t("Qolgan")} ${unmarked} ${t("kishi keldi va topshirish")}</button>`
      : `<button class="btn ok" onclick="A.saveDay(true)" ${S.day.loading ? "disabled" : ""}>${t("Saqlash va topshirish")}</button>`}
  </div>` : ""}`;
}
// =====================================================================
//  KUZATUVCHI: tasdiqlangan davomat (sana va smena bo'yicha)
// =====================================================================
async function loadReady() {
  S.rd = S.rd || { date: today(), shift: "", time: "" };
  S.rd.data = null; rerenderView();
  try {
    const [reps, att] = await Promise.all([
      q(sb.from("day_reports").select("*").eq("date", S.rd.date).eq("status", "approved")),
      fetchAll(() => sb.from("attendance").select("*").eq("date", S.rd.date))
    ]);
    S.rd.data = { reps, att };
  } catch (e) { S.rd.data = { error: errMsg(e) }; }
  rerenderView();
}
function readyFilter(k, v) { S.rd[k] = v; if (k === "date") loadReady(); else rerenderView(); }
function renderReady() {
  const R = S.rd || { date: today(), shift: "", time: "" };
  const head = `<div class="page-head"><div><h1>${t("Tasdiqlangan davomat")}</h1><div class="sub">${t("Faqat tasdiqlangan kunlar ko'rsatiladi")}</div></div>
    <div class="row"><input type="date" class="input" style="width:auto" value="${R.date}" max="${today()}" onchange="A.readyFilter('date',this.value)">
    <select class="input" style="width:auto" onchange="A.readyFilter('shift',this.value)"><option value="">${t("Barcha smenalar")}</option>${["A", "B", "D", "C"].map(x => `<option value="${x}"${R.shift === x ? " selected" : ""}>${x} ${t("smena")}</option>`).join("")}</select>
    <select class="input" style="width:auto" onchange="A.readyFilter('time',this.value)"><option value="">${t("Kunduzgi va tungi")}</option><option value="kunduzgi"${R.time === "kunduzgi" ? " selected" : ""}>${t("Kunduzgi")}</option><option value="tungi"${R.time === "tungi" ? " selected" : ""}>${t("Tungi")}</option></select></div></div>`;
  const D = R.data;
  if (!D) return head + `<div class="spinner"></div>`;
  if (D.error) return head + `<div class="card empty">${esc(D.error)}</div>`;
  const attBy = {}; D.att.forEach(a => attBy[a.employee_id] = a);
  const groups = D.reps.map(r => {
    const sec = secById(r.section_id);
    const emps = S.employees.filter(e => e.section_id === r.section_id && (!R.shift || (e.shift === "K" ? "C" : e.shift) === R.shift))
      .map(e => [e, attBy[e.id]]).filter(([e, a]) => a && (!R.time || a.shift_time === R.time));
    return { sec, r, emps };
  }).filter(g => g.sec && g.emps.length).sort((a, b) => secLabel(a.sec).localeCompare(secLabel(b.sec)));
  if (!groups.length) return head + `<div class="card empty">${t("Bu sana va smena bo'yicha tasdiqlangan davomat yo'q.")}</div>`;
  let P = 0, L = 0, Ab = 0, N = 0;
  groups.forEach(g => g.emps.forEach(([e, a]) => { const rs = S.reasonMap[a.status]; N++; if (rs && rs.is_absence) Ab++; else { P++; if (rs && rs.is_late) L++; } }));
  return head + `<div class="kpis">
      <div class="kpi"><div class="v">${N}</div><div class="l">${t("Jami xodimlar")}</div></div>
      <div class="kpi ok"><div class="v">${P}</div><div class="l">${t("Keldi")}</div></div>
      <div class="kpi warn"><div class="v">${L}</div><div class="l">${t("Kechikdi")}</div></div>
      <div class="kpi bad"><div class="v">${Ab}</div><div class="l">${t("Kelmadi")}</div></div>
      <div class="kpi brand"><div class="v">${pct(P, N)}%</div><div class="l">${t("Davomat")}</div></div>
    </div>
    ${groups.map(g => `<div class="card"><div class="row" style="justify-content:space-between;margin-bottom:8px"><h3 style="margin:0">${esc(secLabel(g.sec))}</h3><span class="chip ok">🔒 ${t("Tasdiqlangan")}</span></div>
      <div class="table-wrap" style="box-shadow:none"><table><thead><tr><th>${t("F.I.Sh.")}</th><th>${t("Smena")}</th><th>${t("Holat")}</th></tr></thead><tbody>
      ${g.emps.map(([e, a]) => `<tr><td style="white-space:normal">${esc(e.full_name)}<div class="muted small">${esc(e.tabel)}</div></td><td title="${t(a.shift_time === "tungi" ? "Tungi" : "Kunduzgi")}">${esc(e.shift)} ${a.shift_time === "tungi" ? MOON : SUN}</td>
        <td style="white-space:normal"><span class="chip" style="white-space:normal;background:${rColor(a.status)}22;color:${rColor(a.status)}">${esc(rName(a.status))}${a.late_hours ? " · " + a.late_hours + " " + t("soat") : ""}</span></td></tr>`).join("")}
      </tbody></table></div></div>`).join("")}`;
}
async function setDate(v) { if (!v) return; if (!(await confirmLeave())) return; S.date = v; loadDay(); }
async function setSection(v) { if (!(await confirmLeave())) return; S.sectionId = Number(v); S.showAll = false; loadDay(); }
function setShiftTime(v) { S.shiftTime = v; S.day.dirty = true; rerenderView(); }
function toggleAll() { S.showAll = !S.showAll; rerenderView(); }
async function confirmLeave() { return !S.day.dirty || ask(t("Saqlanmagan o'zgarishlar bor. Davom etasizmi?")); }
// ---------- Erta ketish (ruxsat bilan) ----------
const EARLY_REASONS = ["Oilaviy sabab", "Kasallik / shifokorga", "Shaxsiy ish", "Rahbariyat topshirig'i", "O'qish / imtihon"];
function canEarly() {
  if (isAdmin()) return true;
  if (!["usta", "muhandis", "smena_ustasi"].includes(myRole())) return false;
  const d = today(), y = addDays(d, -1);
  return S.date === d || S.date === y;
}
function nowHM() {
  return new Intl.DateTimeFormat("en-GB", { timeZone: C.TIMEZONE, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
}
function earlyForm(empId) {
  const ex = empId ? (S.day.early || {})[empId] : null;
  const emps = dayEmployees().filter(e => S.showAll || isWorkingToday(e) || S.day.rows[e.id]);
  const e = empId ? empById(empId) : null;
  openModal(modalHead("🚪 " + t("Ishdan erta ketish"), `${disp(S.date)}${e ? " · " + esc(e.full_name) : ""}`) + `
    ${e ? `<input type="hidden" id="el-emp" value="${e.id}">` : `<div class="field"><label>${t("Xodim")}</label>
      <select class="input" id="el-emp"><option value="">— ${t("tanlang")} —</option>${emps.map(x => `<option value="${x.id}">${esc(x.full_name)} · ${esc(x.tabel)}${(S.day.early || {})[x.id] ? " 🚪" : ""}</option>`).join("")}</select></div>`}
    <div class="grid g2">
      <div class="field"><label>${t("Ketgan vaqti")}</label><input class="input" id="el-time" type="time" value="${ex ? String(ex.left_at).slice(0, 5) : nowHM()}"></div>
      <div class="field"><label>${t("Sabab")}</label><input class="input" id="el-reason" maxlength="200" value="${esc(ex ? ex.reason : "")}" placeholder="${t("masalan: oilaviy sabab")}"></div>
    </div>
    <div class="row" style="flex-wrap:wrap;gap:6px;margin:-4px 0 12px">${EARLY_REASONS.map(r => `<button class="chip-btn" onclick="document.getElementById('el-reason').value=${jsq(t(r))}">${esc(t(r))}</button>`).join("")}</div>
    <div class="field"><label>${t("Izoh")}</label><input class="input" id="el-note" maxlength="300" value="${esc(ex && ex.note || "")}" placeholder="${t("kim ruxsat berdi va h.k.")}"></div>
    <div class="muted small" style="margin-bottom:12px">📨 ${t("Saqlangach, tegishli smena ustasiga Telegram orqali xabar boradi.")}</div>
    <div class="row" style="justify-content:space-between">
      ${ex ? `<button class="btn danger" onclick="A.deleteEarly(${ex.id})">${t("O'chirish")}</button>` : "<span></span>"}
      <button class="btn primary" onclick="A.saveEarly()">${t("Saqlash")}</button>
    </div>`);
  if (!e) { const sel = document.getElementById("el-emp"); sel.onchange = () => { const v = +sel.value; if (v && (S.day.early || {})[v]) earlyForm(v); }; }
}
async function saveEarly() {
  const emp = +document.getElementById("el-emp").value;
  const left_at = document.getElementById("el-time").value;
  const reason = document.getElementById("el-reason").value.trim();
  const note = document.getElementById("el-note").value.trim() || null;
  if (!emp) return toast(t("Xodimni tanlang"));
  if (!left_at) return toast(t("Ketgan vaqtini kiriting"));
  if (!reason) return toast(t("Sababini kiriting"));
  try {
    const row = await q(sb.from("early_leaves").upsert({ employee_id: emp, date: S.date, left_at, reason, note }, { onConflict: "employee_id,date" }).select().single());
    S.day.early = S.day.early || {}; S.day.early[emp] = row;
    haptic("success"); closeModal(); toast("🚪 " + t("Saqlandi")); rerenderView();
  } catch (e) { toast(errMsg(e), 4000); }
}
async function deleteEarly(id) {
  if (!(await ask(t("Erta ketish yozuvi o'chirilsinmi?")))) return;
  try {
    await q(sb.from("early_leaves").delete().eq("id", id));
    for (const k in (S.day.early || {})) if (S.day.early[k].id === id) delete S.day.early[k];
    closeModal(); toast(t("O'chirildi")); rerenderView();
  } catch (e) { toast(errMsg(e)); }
}
function markRestPresent() {
  const all = dayEmployees().filter(e => S.showAll || isWorkingToday(e) || S.day.rows[e.id]);
  let n = 0;
  all.forEach(e => { if (!S.day.rows[e.id]) { S.day.rows[e.id] = { status: "K", late_hours: null, note: "" }; n++; } });
  if (n) S.day.dirty = true;
  return n;
}
function allPresent() { markRestPresent(); haptic("success"); rerenderView(); }
// Bir bosishda: belgilanmaganlar «Keldi» bo'ladi va kun topshiriladi
async function restPresentSubmit() {
  const all = dayEmployees().filter(e => S.showAll || isWorkingToday(e) || S.day.rows[e.id]);
  const n = all.filter(e => !S.day.rows[e.id]).length;
  const absent = all.filter(e => S.day.rows[e.id]).length;
  if (!(await ask(`${n} ${t("xodim «Keldi» deb belgilanadi")}${absent ? `, ${absent} ${t("xodim belgingiz bilan qoladi")}` : ""}. ${t("Kun topshirilsinmi?")}`))) return;
  markRestPresent(); haptic("success");
  await saveDay(true);
}
function pick(empId) {
  const e = empById(empId); const r = S.day.rows[empId] || {};
  const lv = S.day.leaves[empId];
  const reasons = S.reasons.filter(x => x.active);
  openModal(modalHead(esc(e.full_name), `${esc(e.tabel)} · ${esc(e.shift)} ${t("smena")}${lv ? ` · 🏖️ ${esc(rName(lv.reason_code))} ${disp(lv.date_from)}–${disp(lv.date_to)}` : ""}`) + `
    <div class="reason-grid" style="margin-bottom:14px">
      ${reasons.map(x => `<button class="reason-btn${r.status === x.code ? " on" : ""}" onclick="A.setStatus(${empId},${jsq(x.code)})">
        <span class="dot" style="background:${esc(x.color)}"></span><span><b>${esc(x.code === "K" ? "✓" : x.code)}</b> ${esc(S.lang === "ru" ? x.name_ru : x.name_uz)}</span></button>`).join("")}
    </div>
    <div class="grid g2">
      <div class="field"><label>⏱ ${t("Kechikish (soat)")}</label><input class="input" id="pk-late" type="number" min="0" max="24" step="0.5" value="${r.late_hours || ""}" placeholder="${t("faqat kechikkanda")}"></div>
      <div class="field"><label>${t("Izoh")}</label><input class="input" id="pk-note" value="${esc(r.note || "")}" maxlength="200"></div>
    </div>
    <div class="row" style="justify-content:space-between">
      ${S.day.rows[empId] ? `<button class="btn danger" onclick="A.clearStatus(${empId})">${t("Belgini olib tashlash")}</button>` : "<span></span>"}
      <div class="row">${canEarly() ? `<button class="btn" onclick="A.earlyForm(${empId})">🚪 ${t("Erta ketdi")}</button>` : ""}<button class="btn" onclick="A.openEmployee(${empId})">👤 ${t("Kartochka")}</button>
      <button class="btn primary" onclick="A.setStatus(${empId}, null)">${t("Tayyor")}</button></div>
    </div>`);
}
function setStatus(empId, code) {
  const late = document.getElementById("pk-late"), note = document.getElementById("pk-note");
  const cur = S.day.rows[empId] || { status: "K" };
  let status = code || cur.status;
  let lh = late && late.value !== "" ? Math.max(0, Math.min(24, parseFloat(late.value))) : null;
  if (lh && !code && status === "K") status = "VAQT";      // soat kiritilsa — kechikdi
  if (status !== "VAQT") lh = null;
  S.day.rows[empId] = { status, late_hours: lh, note: note ? note.value.trim() : "" };
  S.day.dirty = true; haptic("select");
  if (code === "VAQT") { pick(empId); setTimeout(() => { const el = document.getElementById("pk-late"); if (el) el.focus(); }, 30); rerenderView(); return; }
  closeModal(); rerenderView();
}
function clearStatus(empId) { delete S.day.rows[empId]; S.day.dirty = true; closeModal(); rerenderView(); }
async function saveDay(submit) {
  const sec = S.sectionId, date = S.date;
  const emps = dayEmployees();
  const rows = emps.filter(e => S.day.rows[e.id]).map(e => {
    const r = S.day.rows[e.id];
    return { date, employee_id: e.id, status: r.status, late_hours: r.status === "VAQT" ? r.late_hours : null, note: r.note || null, shift_time: S.shiftTime };
  });
  if (submit) {
    const visible = emps.filter(e => S.showAll || isWorkingToday(e) || S.day.rows[e.id]);
    const missing = visible.filter(e => !S.day.rows[e.id]).length;
    if (missing) {
      if (!(await ask(`${missing} ${t("xodim belgilanmagan. Ularni «Keldi» deb topshiraymi?")}`))) return;
      markRestPresent();
      return saveDay(true);
    }
  }
  if (!rows.length && !submit) { toast(t("Hech kim belgilanmagan")); return; }
  try {
    if (rows.length) await q(sb.from("attendance").upsert(rows, { onConflict: "employee_id,date" }));
    if (submit) await q(sb.rpc("submit_day", { p_section: sec, p_date: date }));
    S.day.dirty = false;
    toast(submit ? "📨 " + t("Saqlandi va topshirildi") : "✅ " + t("Saqlandi"));
    loadDay();
  } catch (e) {
    if (/Failed to fetch|NetworkError|network/i.test(String(e.message || e))) {
      const qu = queue(); if (rows.length) qu.push({ type: "upsert", rows }); if (submit) qu.push({ type: "submit", section: sec, date });
      setQueue(qu); S.day.dirty = false; toast("📴 " + t("Internet yo'q — telefonda saqlandi, keyin yuboriladi"), 4000); render();
    } else toast(errMsg(e), 4000);
  }
}
async function approve(yes) {
  try { await q(sb.rpc("approve_day", { p_section: S.sectionId, p_date: S.date, p_approve: yes })); toast(yes ? t("Tasdiqlandi") : t("Tasdiq bekor qilindi")); loadDay(); }
  catch (e) { toast(errMsg(e)); }
}

// =====================================================================
//  BOSH SAHIFA (DASHBOARD)
// =====================================================================
async function loadDash() {
  const d = S.dash.date; S.dash.data = null; rerenderView();
  try {
    const from30 = addDays(d, -29), m1 = d.slice(0, 7) + "-01";
    const streakDays = S.settings ? Number(S.settings.streak_days || 3) : 3;
    const [sum, tr, rs, st] = await Promise.all([
      q(sb.rpc("day_summary", { p_date: d })),
      q(sb.rpc("trend", { p_from: from30, p_to: d })),
      q(sb.rpc("reason_stats", { p_from: m1, p_to: d })),
      q(sb.rpc("absence_streaks", { p_min: streakDays }))
    ]);
    let calNext = null;
    const td = today(), ym = td.slice(0, 7);
    if (isAdmin() && Number(td.slice(8)) >= monthDays(ym) - 2) {
      const nm = shiftMonth(ym, 1);
      const rows = (await q(sb.rpc("calendar_month_status", { p_month: nm + "-01" })).catch(() => [])) || [];
      { const full = CAL_ROWS.every(([g, sh]) => (rows.find(r => r.grafik === g && r.shift === sh) || {}).days >= monthDays(nm)); if (!full) calNext = nm; }
    }
    S.dash.data = { sum, tr, rs, st, from30, calNext };
  } catch (e) { S.dash.data = { error: errMsg(e) }; }
  rerenderView();
}
function boardBar(p, l, a, u) {
  const tot = p + l + a + u; if (!tot) return "";
  const w = x => (x * 100 / tot).toFixed(2) + "%";
  return `<div class="board-bar">${p ? `<i style="width:${w(p)};background:#3fae6d"></i>` : ""}${l ? `<i style="width:${w(l)};background:var(--signal)"></i>` : ""}${a ? `<i style="width:${w(a)};background:#e5604f"></i>` : ""}${u ? `<i style="width:${w(u)};background:#4a5d6e"></i>` : ""}</div>
    <div class="board-legend"><span class="p">${t("O'z vaqtida")} ${p}</span><span class="l">${t("Kechikdi")} ${l}</span><span class="a">${t("Kelmadi")} ${a}</span><span class="u">${t("belgilanmagan")} ${u}</span></div>`;
}
function trendSvg(tr, from, to) {
  const days = []; for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  const map = Object.fromEntries(tr.map(x => [x.date, x]));
  const W = 900, H = 200, P = 46;
  const pts = days.map((d, i) => { const x = map[d]; return x && x.marked ? { i, d, v: pct(x.present, x.marked), x } : null; });
  const X = i => P + (i * (W - P - 24)) / Math.max(1, days.length - 1);
  const minV = Math.min(70, ...pts.filter(Boolean).map(p => p.v));
  const Y = v => 8 + (H - 30) * (1 - (v - minV) / (100 - minV || 1));
  const line = pts.filter(Boolean).map(p => `${X(p.i).toFixed(1)},${Y(p.v).toFixed(1)}`).join(" ");
  const grid = [minV, Math.round((minV + 100) / 2), 100].map(v => `<line x1="${P}" x2="${W - 24}" y1="${Y(v)}" y2="${Y(v)}" stroke="#e3e7e5"/><text x="${P - 5}" y="${Y(v) + 4}" text-anchor="end" font-size="10" fill="#8d979e">${v}%</text>`).join("");
  const labels = days.map((d, i) => i % 5 === 0 || i === days.length - 1 ? `<text x="${X(i)}" y="${H - 6}" text-anchor="middle" font-size="10" fill="#8d979e">${d.slice(8)}.${d.slice(5, 7)}</text>` : "").join("");
  const dots = pts.filter(Boolean).map(p => `<circle cx="${X(p.i)}" cy="${Y(p.v)}" r="3" fill="#1d5fa3"><title>${disp(p.d)}: ${p.v}% (${p.x.present}/${p.x.marked})</title></circle>`).join("");
  return `<svg viewBox="0 0 ${W} ${H}" role="img">${grid}${labels}${line ? `<polyline points="${line}" fill="none" stroke="#1d5fa3" stroke-width="2.5" stroke-linejoin="round"/>` : ""}${dots}</svg>`;
}
function renderDash() {
  const D = S.dash.data;
  const head = `<div class="page-head"><div><h1>${t("Bosh sahifa")}</h1><div class="sub">${t("Umumiy holat va ogohlantirishlar")}</div></div>
    <div class="row"><input type="date" class="input" style="width:auto" value="${S.dash.date}" onchange="A.dashDate(this.value)">
    <button class="btn" onclick="A.loadDash()">🔄</button></div></div>`;
  if (!D) return head + `<div class="spinner"></div>`;
  if (D.error) return head + `<div class="card empty">${esc(D.error)}</div>`;
  const sum = D.sum;
  const tot = sum.reduce((a, s) => ({ emp: a.emp + s.employees, mark: a.mark + s.marked, pres: a.pres + s.present, late: a.late + s.late, abs: a.abs + s.absent, slots: a.slots + s.slots }), { emp: 0, mark: 0, pres: 0, late: 0, abs: 0, slots: 0 });
  const withEmp = sum.filter(s => s.employees > 0);
  const submitted = withEmp.filter(s => s.report_status).length;
  const vac = Math.max(0, tot.slots - tot.emp);
  // bo'limlar bo'yicha
  const deps = {}; sum.forEach(s => { const k = s.department_name; deps[k] = deps[k] || { emp: 0, mark: 0, pres: 0, abs: 0, late: 0 }; ["emp", "mark", "pres", "abs", "late"].forEach((f, i) => deps[k][f] += [s.employees, s.marked, s.present, s.absent, s.late][i]); });
  const rsTotal = D.rs.reduce((a, x) => a + x.cnt, 0);
  return head + `
  <div class="kpis">
    <div class="kpi"><div class="v">${tot.emp}</div><div class="l">${t("Jami xodimlar")}</div></div>
    <div class="kpi ok"><div class="v">${tot.pres}</div><div class="l">${t("Keldi")}</div></div>
    <div class="kpi warn"><div class="v">${tot.late}</div><div class="l">${t("Kechikdi")}</div></div>
    <div class="kpi bad"><div class="v">${tot.abs}</div><div class="l">${t("Kelmadi")}</div></div>
    <div class="kpi brand"><div class="v">${pct(tot.pres, tot.mark)}%</div><div class="l">${t("Davomat")}</div></div>
    <div class="kpi"><div class="v">${submitted}/${withEmp.length}</div><div class="l">${t("Topshirgan uchastkalar")}</div></div>
    <div class="kpi"><div class="v">${vac}</div><div class="l">${t("Vakant o'rinlar")}</div></div>
    ${boardBar(tot.pres - tot.late, tot.late, tot.abs, tot.emp - tot.mark)}
  </div>
  ${D.calNext ? `<div class="card row" style="border-color:#efd9a8;background:var(--signal-soft);justify-content:space-between">
    <span><b>${t("Keyingi oy smena grafigi hali tuzilmagan")}</b> <span class="muted small">(${monthName(D.calNext)})</span></span>
    <button class="btn primary" onclick="A.buildNextMonth('${D.calNext}')">${t("Grafikni tuzish")}</button></div>` : ""}
  ${D.st.length ? `<div class="card" style="border-color:#ebc3bd;background:#fdf6f5">
    <div class="card-head"><h2 style="color:var(--bad)">${t("Ketma-ket sababsiz kelmaganlar")}</h2></div>
    ${D.st.map(x => `<div class="row" style="justify-content:space-between;padding:6px 0;border-bottom:1px solid #f3d9d5;cursor:pointer" onclick="A.openEmployee(${x.employee_id})">
      <span><b>${esc(x.full_name)}</b> <span class="muted small">${esc(x.tabel)} · ${esc(x.section_name || "")}</span></span>
      <span class="chip bad">${x.days} ${t("kun")}</span></div>`).join("")}
  </div>` : ""}
  <div class="grid g2">
    <div class="card"><div class="card-head"><h2>${t("Bo'limlar")}</h2></div>
      <div class="bars">${Object.entries(deps).map(([n, d]) => { const p = pct(d.pres, d.mark); return `<div class="b-row"><b>${esc(n)}</b>
        <div><div class="bar"><i style="width:${d.mark ? p : 0}%;background:${pctColor(p)}"></i></div>
        <div class="muted small" style="margin-top:3px">${d.pres}/${d.mark} · <span style="color:var(--bad)">${t("kelmadi")} ${d.abs}</span> · <span style="color:var(--warn)">${t("kech")} ${d.late}</span>${d.mark < d.emp ? ` · <span style="color:var(--warn)">${d.emp - d.mark} ${t("belgilanmagan")}</span>` : ""}</div></div>
        <b style="text-align:right;color:${d.mark ? pctColor(p) : "var(--soft)"}">${d.mark ? p + "%" : "—"}</b></div>`; }).join("") || `<div class="empty">${t("Ma'lumot yo'q")}</div>`}</div>
    </div>
    <div class="card"><div class="card-head"><h2>${t("Kelmaslik sabablari")}</h2><span class="muted small">${monthName(S.dash.date.slice(0, 7))}</span></div>
      <div class="bars">${D.rs.map(x => `<div class="b-row"><span><span class="code" style="background:${rColor(x.code)}">${esc(x.code)}</span> ${esc(rName(x.code))}</span>
        <div class="bar"><i style="width:${pct(x.cnt, rsTotal)}%;background:${rColor(x.code)}"></i></div><b style="text-align:right">${x.cnt}</b></div>`).join("") || `<div class="empty">${t("Ma'lumot yo'q")}</div>`}</div>
    </div>
  </div>
  <div class="card chart"><div class="card-head"><h2>${t("Davomat trendi")}</h2><span class="muted small">${t("oxirgi 30 kun")}</span></div>${trendSvg(D.tr, D.from30, S.dash.date)}</div>
  <div class="card"><div class="card-head"><h2>${t("Uchastkalar")}</h2></div>
    <div class="table-wrap"><table><thead><tr><th>${t("Uchastka")}</th><th>${t("Usta")}</th><th class="num">${t("Ro'yxat")}</th><th class="num">${t("Keldi")}</th><th class="num">${t("Kechikdi")}</th><th class="num">${t("Kelmadi")}</th><th class="num">%</th><th class="num">${t("Vakant")}</th><th>${t("Holat")}</th></tr></thead>
    <tbody>${sum.map(s => { const p = pct(s.present, s.marked); return `<tr class="click" onclick="A.openSectionDay(${s.section_id})">
      <td><b>${esc(s.department_name)}</b> · ${esc(s.section_name)}</td><td>${esc(s.usta_name || "—")}</td>
      <td class="num">${s.employees}</td><td class="num">${s.present}</td><td class="num">${s.late}</td><td class="num">${s.absent}</td>
      <td class="num" style="color:${s.marked ? pctColor(p) : "var(--soft)"};font-weight:700">${s.marked ? p + "%" : "—"}</td>
      <td class="num">${Math.max(0, s.slots - s.employees)}</td>
      <td>${s.report_status === "approved" ? `<span class="chip ok">🔒 ${t("Tasdiqlangan")}</span>` : s.report_status ? `<span class="chip brand">${t("Topshirilgan")}</span>` : s.employees ? `<span class="chip warn">${t("Kutilmoqda")}</span>` : `<span class="chip grey">—</span>`}</td></tr>`; }).join("")}</tbody></table></div>
  </div>`;
}
function dashDate(v) { if (v) { S.dash.date = v; loadDash(); } }
function openSectionDay(id) { S.sectionId = id; S.date = S.dash.date; S.showAll = false; go("mark"); }

// =====================================================================
//  XODIMLAR
// =====================================================================
function filteredEmployees() {
  const f = S.emp, qq = f.q.trim().toLowerCase();
  return S.employees.filter(e =>
    (f.active === "" || String(e.active ? 1 : 0) === f.active) &&
    (!f.section || String(e.section_id) === f.section) &&
    (!f.shift || e.shift === f.shift) &&
    (!f.award || (f.award === "1") === !!(S.awards[e.id] && S.awards[e.id].length)) &&
    (!qq || e.full_name.toLowerCase().includes(qq) || e.tabel.toLowerCase().includes(qq) || (e.position || "").toLowerCase().includes(qq)));
}
function renderEmployees() {
  const list = filteredEmployees();
  const secs = isStaff() ? S.sections : visibleSections();
  return `<div class="page-head"><div><h1>${t("Xodimlar")}</h1><div class="sub">${list.length} ${t("ta xodim")}</div></div>
    <div class="row">${isAdmin() ? `<button class="btn" onclick="A.importEmployees()">📥 ${t("Excel'dan import")}</button><button class="btn primary" onclick="A.editEmployee(null)">+ ${t("Xodim qo'shish")}</button>` : ""}</div></div>
  <div class="card"><div class="row">
    <input class="input" style="flex:1;min-width:180px" placeholder="🔍 ${t("Ism, tabel yoki lavozim")}" value="${esc(S.emp.q)}" oninput="A.empFilter('q',this.value)">
    <select class="input" style="width:auto" onchange="A.empFilter('section',this.value)"><option value="">${t("Barcha uchastkalar")}</option>${secs.map(s => `<option value="${s.id}"${String(s.id) === S.emp.section ? " selected" : ""}>${esc(secLabel(s))}</option>`).join("")}</select>
    <select class="input" style="width:auto" onchange="A.empFilter('shift',this.value)"><option value="">${t("Barcha smenalar")}</option>${["A", "B", "D", "C"].map(s => `<option${s === S.emp.shift ? " selected" : ""}>${s}</option>`).join("")}</select>
    <select class="input" style="width:auto" onchange="A.empFilter('active',this.value)"><option value="1"${S.emp.active === "1" ? " selected" : ""}>${t("Faol")}</option><option value="0"${S.emp.active === "0" ? " selected" : ""}>${t("Bo'shagan")}</option><option value=""${S.emp.active === "" ? " selected" : ""}>${t("Hammasi")}</option></select>
    <select class="input" style="width:auto" onchange="A.empFilter('award',this.value)"><option value="">${t("Taqdirlash: hammasi")}</option><option value="1"${S.emp.award === "1" ? " selected" : ""}>${t("Taqdirlanganlar")}</option><option value="0"${S.emp.award === "0" ? " selected" : ""}>${t("Taqdirlanmaganlar")}</option></select>
  </div>
  <div class="small muted" style="margin-top:10px;display:flex;gap:14px;flex-wrap:wrap"><span class="award"><i class="m-k">${MEDAL}</i></span> ${t("Korxona tomonidan taqdirlangan")} <span class="award"><i class="m-u">${MEDAL}</i></span> ${t("Kasaba uyushma qo'mitasi tomonidan taqdirlangan")}</div></div>
  <div id="emp-table">${empTable(list)}</div>`;
}
function empTable(list) {
  if (!list.length) return `<div class="card empty">${t("Xodim topilmadi")}</div>`;
  return `<div class="table-wrap"><table><thead><tr><th>${t("Tabel")}</th><th>${t("F.I.Sh.")}</th><th>${t("Lavozim")}</th><th>${t("Uchastka")}</th><th>${t("Smena")}</th><th>${t("Telefon")}</th></tr></thead><tbody>
  ${list.slice(0, 500).map(e => `<tr class="click${S.awards[e.id] ? " awarded" : ""}" onclick="A.openEmployee(${e.id})"><td class="muted">${esc(e.tabel)}</td><td><b>${esc(e.full_name)}</b>${awardBadge(e)}${e.active ? "" : ` <span class="chip grey">${t("bo'shagan")}</span>`}</td>
    <td>${esc(e.position || "")}</td><td>${esc(secLabel(secById(e.section_id)))}</td><td><span class="chip brand">${esc(e.shift)}</span></td><td>${esc(e.phone || "")}</td></tr>`).join("")}
  </tbody></table></div>`;
}
function empFilter(k, v) {
  S.emp[k] = v;
  if (k === "q") { const el = document.getElementById("emp-table"); if (el) { el.innerHTML = empTable(filteredEmployees()); return; } }
  rerenderView();
}
function editEmployee(id) {
  const e = id ? empById(id) : { tabel: "", full_name: "", position: "", phone: "", section_id: S.sectionId, shift: "A", hire_date: "", birth_date: "", notes: "", active: true };
  openModal(modalHead(id ? t("Xodimni tahrirlash") : t("Yangi xodim")) + `
    <form onsubmit="event.preventDefault();A.saveEmployee(${id || "null"})">
    <div class="grid g2" style="gap:0 12px">
      <div class="field"><label>${t("Tabel raqami")} *</label><input class="input" id="ef-tabel" value="${esc(e.tabel)}" required maxlength="20"></div>
      <div class="field"><label>${t("F.I.Sh.")} *</label><input class="input" id="ef-name" value="${esc(e.full_name)}" required maxlength="120"></div>
      <div class="field"><label>${t("Lavozim")}</label><input class="input" id="ef-pos" value="${esc(e.position || "")}" maxlength="80"></div>
      <div class="field"><label>${t("Telefon")}</label><input class="input" id="ef-phone" value="${esc(e.phone || "")}" maxlength="30" inputmode="tel"></div>
      <div class="field"><label>${t("Uchastka")}</label><select class="input" id="ef-sec"><option value="">—</option>${S.sections.map(s => `<option value="${s.id}"${s.id === e.section_id ? " selected" : ""}>${esc(secLabel(s))}</option>`).join("")}</select></div>
      <div class="field"><label>${t("Smena")}</label><select class="input" id="ef-shift">${[["A", "A"], ["B", "B"], ["D", "D"], ["C", t("C — 1 smenali (kunduzgi)")]].map(([v, l]) => `<option value="${v}"${v === e.shift ? " selected" : ""}>${l}</option>`).join("")}</select></div>
      <div class="field"><label>${t("Ishga kirgan sana")}</label><input class="input" type="date" id="ef-hire" value="${esc(e.hire_date || "")}"></div>
      <div class="field"><label>${t("Tug'ilgan sana")}</label><input class="input" type="date" id="ef-birth" value="${esc(e.birth_date || "")}"></div>
    </div>
    <div class="field"><label>${t("Izoh")}</label><textarea class="input" id="ef-notes" rows="2" maxlength="500">${esc(e.notes || "")}</textarea></div>
    <label class="row" style="margin-bottom:14px"><input type="checkbox" id="ef-active"${e.active ? " checked" : ""}> ${t("Faol (ishlayapti)")}</label>
    <div class="row" style="justify-content:space-between">
      ${id ? `<button type="button" class="btn danger" onclick="A.deleteEmployee(${id})">${t("O'chirish")}</button>` : "<span></span>"}
      <button class="btn primary">${t("Saqlash")}</button></div>
    </form>`);
}
async function saveEmployee(id) {
  const v = k => document.getElementById(k).value.trim();
  const row = { tabel: v("ef-tabel"), full_name: v("ef-name").toUpperCase(), position: v("ef-pos") || null, phone: v("ef-phone") || null,
    section_id: v("ef-sec") ? Number(v("ef-sec")) : null, shift: v("ef-shift"), hire_date: v("ef-hire") || null, birth_date: v("ef-birth") || null,
    notes: v("ef-notes") || null, active: document.getElementById("ef-active").checked };
  try {
    const saved = id ? await q(sb.from("employees").update(row).eq("id", id).select().single()) : await q(sb.from("employees").insert(row).select().single());
    const i = S.employees.findIndex(e => e.id === saved.id); if (i >= 0) S.employees[i] = saved; else S.employees.push(saved);
    S.employees.sort((a, b) => a.full_name.localeCompare(b.full_name));
    closeModal(); toast("✅ " + t("Saqlandi")); rerenderView();
  } catch (e) { toast(errMsg(e), 4000); }
}
async function deleteEmployee(id) {
  if (!(await ask(t("Xodim va uning butun davomat tarixi o'chiriladi. Buning o'rniga 'Faol' belgisini olib tashlash tavsiya etiladi. Baribir o'chirasizmi?")))) return;
  try { await q(sb.from("employees").delete().eq("id", id)); S.employees = S.employees.filter(e => e.id !== id); closeModal(); toast(t("O'chirildi")); rerenderView(); }
  catch (e) { toast(errMsg(e)); }
}

// Xodim kartochkasi
async function openEmployee(id, month) {
  const e = empById(id); if (!e) return;
  month = month || (S.view === "mark" ? S.date.slice(0, 7) : today().slice(0, 7));
  openModal(modalHead(esc(e.full_name), `${esc(e.tabel)} · ${esc(e.position || "")}`) + `<div class="spinner"></div>`, true);
  try {
    const from = month + "-01", to = month + "-" + String(monthDays(month)).padStart(2, "0");
    const yFrom = month.slice(0, 4) + "-01-01";
    const [att, yearAtt, lv, aw, un] = await Promise.all([
      q(sb.from("attendance").select("date,status,late_hours,note").eq("employee_id", id).gte("date", from).lte("date", to)),
      q(sb.from("attendance").select("status").eq("employee_id", id).gte("date", yFrom).lte("date", to)),
      q(sb.from("leaves").select("*").eq("employee_id", id).order("date_from", { ascending: false }).limit(10)),
      myRole() === "viewer" ? [] : q(sb.from("employee_awards").select("*").eq("employee_id", id).order("award_date", { ascending: false })).catch(() => []),
      myRole() === "viewer" ? [] : q(sb.from("employee_uniforms").select("*").eq("employee_id", id).order("issue_date", { ascending: false })).catch(() => [])
    ]);
    const map = Object.fromEntries(att.map(a => [a.date, a]));
    const cnt = {}; yearAtt.forEach(a => cnt[a.status] = (cnt[a.status] || 0) + 1);
    const mCnt = {}; att.forEach(a => mCnt[a.status] = (mCnt[a.status] || 0) + 1);
    const pres = att.filter(a => S.reasonMap[a.status] && !S.reasonMap[a.status].is_absence).length;
    const yPres = yearAtt.filter(a => S.reasonMap[a.status] && !S.reasonMap[a.status].is_absence).length;
    const lateH = att.reduce((s, a) => s + (Number(a.late_hours) || 0), 0);
    const first = (weekday(from) + 6) % 7;
    const wd = S.lang === "ru" ? ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"] : ["Du", "Se", "Ch", "Pa", "Ju", "Sh", "Ya"];
    let cal = wd.map(w => `<div class="hd">${w}</div>`).join("") + "<div></div>".repeat(first);
    for (let d = 1; d <= monthDays(month); d++) {
      const ds = month + "-" + String(d).padStart(2, "0"); const a = map[ds];
      cal += a ? `<div class="d has" style="background:${rColor(a.status)}" title="${esc(rName(a.status))}${a.note ? " — " + esc(a.note) : ""}"><b>${d}</b><span style="color:#fff;font-weight:700">${a.status === "K" ? "✓" : esc(a.status)}</span></div>`
        : `<div class="d"><b>${d}</b></div>`;
    }
    const sec = secById(e.section_id);
    document.querySelector(".modal").innerHTML = modalHead(esc(e.full_name) + awardBadge(e, true), `${esc(e.tabel)}${e.position ? " · " + esc(e.position) : ""}`) + `
      <div class="grid g2">
        <div>
          <div class="row" style="justify-content:space-between;margin-bottom:8px">
            <button class="btn sm" onclick="A.openEmployee(${id},'${shiftMonth(month, -1)}')">‹</button><b>${monthName(month)}</b>
            <button class="btn sm" onclick="A.openEmployee(${id},'${shiftMonth(month, 1)}')">›</button></div>
          <div class="cal">${cal}</div>
          <div class="row small" style="margin-top:10px;gap:6px">${Object.entries(mCnt).map(([c, n]) => `<span class="chip" style="background:${rColor(c)}22;color:${rColor(c)}">${esc(c === "K" ? t("Keldi") : c)}: ${n}</span>`).join("")}</div>
        </div>
        <div>
          <div class="kpis" style="grid-template-columns:1fr 1fr 1fr">
            <div class="kpi ok"><div class="v">${pres}</div><div class="l">${t("Ishlagan kun (oy)")}</div></div>
            <div class="kpi warn"><div class="v">${mCnt.VAQT || 0}</div><div class="l">${t("Kechikish")}${lateH ? ` · ${lateH} ${t("soat")}` : ""}</div></div>
            <div class="kpi brand"><div class="v">${pct(yPres, yearAtt.length)}%</div><div class="l">${t("Yillik davomat")}</div></div>
          </div>
          <table style="margin-bottom:12px"><tbody>
            <tr><td class="muted">${t("Uchastka")}</td><td>${esc(secLabel(sec))}</td></tr>
            <tr><td class="muted">${t("Usta")}</td><td>${esc(sec ? profName(sec.usta_id) : "")}</td></tr>
            <tr><td class="muted">${t("Smena")}</td><td>${esc(e.shift)}</td></tr>
            <tr><td class="muted">${t("Telefon")}</td><td>${e.phone ? `<a href="tel:${esc(e.phone)}">${esc(e.phone)}</a>` : "—"}</td></tr>
            <tr><td class="muted">${t("Ishga kirgan")}</td><td>${disp(e.hire_date) || "—"}</td></tr>
            <tr><td class="muted">${t("Tug'ilgan sana")}</td><td>${disp(e.birth_date) || "—"}</td></tr>
            ${e.notes ? `<tr><td class="muted">${t("Izoh")}</td><td style="white-space:normal">${esc(e.notes)}</td></tr>` : ""}
          </tbody></table>
          <h3 style="margin-bottom:6px">${t("Yil boshidan")}</h3>
          <div class="row small" style="gap:6px;margin-bottom:12px">${Object.entries(cnt).sort((a, b) => b[1] - a[1]).map(([c, n]) => `<span class="chip" style="background:${rColor(c)}22;color:${rColor(c)}">${esc(rName(c))}: ${n}</span>`).join("") || `<span class="muted">${t("Ma'lumot yo'q")}</span>`}</div>
          ${lv.length ? `<h3 style="margin-bottom:6px">${t("Ta'tillar")}</h3>${lv.map(l => `<div class="small" style="padding:3px 0"><span class="code" style="background:${rColor(l.reason_code)}">${esc(l.reason_code)}</span> ${disp(l.date_from)} – ${disp(l.date_to)} ${esc(l.note || "")}</div>`).join("")}` : ""}
        </div>
      </div>
      ${empExtras(id, aw, un)}
      <div class="row" style="margin-top:14px">
            ${canLeaves() ? `<button class="btn" onclick="A.editLeave(null,${id})">🏖️ ${t("Ta'til / kasallik kiritish")}</button>` : ""}
            ${isAdmin() ? `<button class="btn" onclick="A.editEmployee(${id})">✏️ ${t("Tahrirlash")}</button>` : ""}
      </div>`;
  } catch (err) { toast(errMsg(err)); }
}

// ---------------------------------------------------------------- taqdirlash va uniforma
function empExtras(id, aw, un) {
  const td = today(), adm = isAdmin();
  const del = (fn, x) => adm ? `<button class="btn sm danger" title="${t("O'chirish")}" onclick="A.${fn}(${x.id},${id})">✕</button>` : "";
  return `<div class="grid g2" style="margin-top:16px">
    <div class="extra">
      <div class="row" style="justify-content:space-between"><h3>${t("Taqdirlashlar")}</h3>${adm ? `<button class="btn sm" onclick="A.editAward(${id})">+ ${t("Qo'shish")}</button>` : ""}</div>
      ${aw.length ? aw.map(a => `<div class="extra-row"><span class="award"><i class="${a.awarded_by === "kasaba" ? "m-u" : "m-k"}">${MEDAL}</i></span>
        <div style="flex:1"><b>${esc(a.award_type)}</b><div class="small muted">${disp(a.award_date)} · ${t(AWARD_BY[a.awarded_by])}${a.order_no ? " · " + t("buyruq") + " № " + esc(a.order_no) : ""}</div>${a.note ? `<div class="small">${esc(a.note)}</div>` : ""}</div>${del("deleteAward", a)}</div>`).join("")
        : `<div class="small muted">${t("Taqdirlanmagan")}</div>`}
    </div>
    <div class="extra">
      <div class="row" style="justify-content:space-between"><h3>${t("Uniforma")}</h3>${adm ? `<button class="btn sm" onclick="A.editUniform(${id})">+ ${t("Qo'shish")}</button>` : ""}</div>
      ${un.length ? un.map(u => `<div class="extra-row"><div style="flex:1"><b>${esc(u.item)}</b>${u.size ? ` <span class="chip grey">${esc(u.size)}</span>` : ""}${u.qty > 1 ? ` <span class="small muted">× ${u.qty}</span>` : ""}
        <div class="small muted">${t("Berilgan")}: ${disp(u.issue_date)}${u.next_date ? ` · ${t("Keyingisi")}: <span style="${u.next_date <= td ? "color:var(--bad);font-weight:600" : ""}">${disp(u.next_date)}</span>` : ""}</div>${u.note ? `<div class="small">${esc(u.note)}</div>` : ""}</div>${del("deleteUniform", u)}</div>`).join("")
        : `<div class="small muted">${t("Uniforma berilmagan")}</div>`}
    </div></div>`;
}
const AWARD_TYPES = ["Faxriy yorliq", "Tashakkurnoma", "Pul mukofoti", "Esdalik sovg'asi", "Ko'krak nishoni", "Yo'llanma"];
const UNIFORM_ITEMS = ["Maxsus kiyim (kombinezon)", "Yozgi ish kiyimi", "Qishki kurtka", "Maxsus poyabzal", "Himoya kaskasi", "Qo'lqop", "Himoya ko'zoynagi"];
function editAward(empId) {
  const e = empById(empId);
  openModal(modalHead(t("Taqdirlash qo'shish"), esc(e.full_name)) + `<form onsubmit="event.preventDefault();A.saveAward(${empId})">
    <div class="grid g2" style="gap:0 12px">
      <div class="field"><label>${t("Kim tomonidan")}</label><select class="input" id="aw-by"><option value="korxona">${t("Korxona")}</option><option value="kasaba">${t("Kasaba uyushma qo'mitasi")}</option></select></div>
      <div class="field"><label>${t("Sana")}</label><input class="input" type="date" id="aw-date" value="${today()}" max="${today()}" required></div>
    </div>
    <div class="field"><label>${t("Taqdirlash turi")}</label><input class="input" id="aw-type" list="aw-types" required maxlength="120" placeholder="${t("Ro'yxatdan tanlang yoki yozing")}">
      <datalist id="aw-types">${AWARD_TYPES.map(x => `<option value="${esc(t(x))}">`).join("")}</datalist></div>
    <div class="field"><label>${t("Buyruq / qaror raqami")}</label><input class="input" id="aw-order" maxlength="40"></div>
    <div class="field"><label>${t("Izoh")}</label><input class="input" id="aw-note" maxlength="300" placeholder="${t("masalan: yil yakunlari bo'yicha")}"></div>
    <button class="btn primary block">${t("Saqlash")}</button></form>`);
}
async function saveAward(empId) {
  const g = k => document.getElementById(k).value.trim();
  const row = { employee_id: empId, awarded_by: g("aw-by"), award_date: g("aw-date"), award_type: g("aw-type"), order_no: g("aw-order") || null, note: g("aw-note") || null };
  try { await q(sb.from("employee_awards").insert(row)); await loadAwards(); toast("✅ " + t("Saqlandi")); openEmployee(empId); if (S.view === "employees") rerenderView(); }
  catch (e) { toast(errMsg(e)); }
}
async function deleteAward(id, empId) {
  if (!(await ask(t("O'chirilsinmi?")))) return;
  try { await q(sb.from("employee_awards").delete().eq("id", id)); await loadAwards(); openEmployee(empId); if (S.view === "employees") rerenderView(); } catch (e) { toast(errMsg(e)); }
}
function editUniform(empId) {
  const e = empById(empId);
  openModal(modalHead(t("Uniforma berilishi"), esc(e.full_name)) + `<form onsubmit="event.preventDefault();A.saveUniform(${empId})">
    <div class="field"><label>${t("Nima berildi")}</label><input class="input" id="un-item" list="un-items" required maxlength="120" placeholder="${t("Ro'yxatdan tanlang yoki yozing")}">
      <datalist id="un-items">${UNIFORM_ITEMS.map(x => `<option value="${esc(t(x))}">`).join("")}</datalist></div>
    <div class="grid g2" style="gap:0 12px">
      <div class="field"><label>${t("Berilgan sana")}</label><input class="input" type="date" id="un-date" value="${today()}" max="${today()}" required></div>
      <div class="field"><label>${t("Keyingi berish sanasi")}</label><input class="input" type="date" id="un-next"></div>
      <div class="field"><label>${t("O'lcham")}</label><input class="input" id="un-size" maxlength="20" placeholder="52-54 / 42"></div>
      <div class="field"><label>${t("Soni")}</label><input class="input" type="number" id="un-qty" value="1" min="1" max="99"></div>
    </div>
    <div class="field"><label>${t("Izoh")}</label><input class="input" id="un-note" maxlength="300"></div>
    <button class="btn primary block">${t("Saqlash")}</button></form>`);
}
async function saveUniform(empId) {
  const g = k => document.getElementById(k).value.trim();
  const row = { employee_id: empId, item: g("un-item"), issue_date: g("un-date"), next_date: g("un-next") || null, size: g("un-size") || null, qty: Number(g("un-qty")) || 1, note: g("un-note") || null };
  if (row.next_date && row.next_date < row.issue_date) { toast(t("Keyingi berish sanasi berilgan sanadan keyin bo'lishi kerak")); return; }
  try { await q(sb.from("employee_uniforms").insert(row)); toast("✅ " + t("Saqlandi")); openEmployee(empId); }
  catch (e) { toast(errMsg(e)); }
}
async function deleteUniform(id, empId) {
  if (!(await ask(t("O'chirilsinmi?")))) return;
  try { await q(sb.from("employee_uniforms").delete().eq("id", id)); openEmployee(empId); } catch (e) { toast(errMsg(e)); }
}

// =====================================================================
//  OYLIK TABEL + EXCEL
// =====================================================================
function tabelEmployees() {
  const f = S.tabel; const base = isStaff() ? S.sections : visibleSections();
  const secIds = new Set(base.filter(s => (!f.dept || String(s.department_id) === f.dept) && (!f.section || String(s.id) === f.section)).map(s => s.id));
  return S.employees.filter(e => secIds.has(e.section_id) && (e.active || (S.tabel.data && S.tabel.data.byEmp[e.id])))
    .sort((a, b) => secLabel(secById(a.section_id)).localeCompare(secLabel(secById(b.section_id))) || a.full_name.localeCompare(b.full_name));
}
async function loadTabel() {
  S.tabel.data = null; rerenderView();
  const m = S.tabel.month, from = m + "-01", to = m + "-" + String(monthDays(m)).padStart(2, "0");
  try {
    const rows = await fetchAll(() => sb.from("attendance").select("employee_id,date,status,late_hours").gte("date", from).lte("date", to).order("id"));
    const byEmp = {}; rows.forEach(r => { (byEmp[r.employee_id] = byEmp[r.employee_id] || {})[r.date] = r; });
    S.tabel.data = { byEmp };
  } catch (e) { S.tabel.data = { error: errMsg(e) }; }
  rerenderView();
}
function tabelMatrix() {
  const m = S.tabel.month, n = monthDays(m), emps = tabelEmployees(), byEmp = (S.tabel.data && S.tabel.data.byEmp) || {};
  const codes = S.reasons.filter(r => r.code !== "K").map(r => r.code);
  return emps.map(e => {
    const days = []; const c = {}; let worked = 0, lateH = 0;
    for (let d = 1; d <= n; d++) {
      const ds = m + "-" + String(d).padStart(2, "0"); const a = (byEmp[e.id] || {})[ds];
      days.push(a ? a.status : "");
      if (a) { c[a.status] = (c[a.status] || 0) + 1; const rs = S.reasonMap[a.status]; if (rs && !rs.is_absence) worked++; lateH += Number(a.late_hours) || 0; }
    }
    return { e, days, c, worked, lateH, codes };
  });
}
function renderTabel() {
  const f = S.tabel, m = f.month, n = monthDays(m);
  const base = isStaff() ? S.sections : visibleSections();
  const head = `<div class="page-head"><div><h1>${t("Oylik tabel")}</h1><div class="sub">${monthName(m)}</div></div>
    <div class="row"><button class="btn sm" onclick="A.tabelMonth(-1)">‹</button><input type="month" class="input" style="width:auto" value="${m}" onchange="A.tabelSetMonth(this.value)"><button class="btn sm" onclick="A.tabelMonth(1)">›</button>
    <button class="btn primary" onclick="A.exportTabel()" ${f.data && !f.data.error ? "" : "disabled"}>📊 Excel</button></div></div>
    <div class="card"><div class="row">
      ${isStaff() ? `<select class="input" style="width:auto" onchange="A.tabelFilter('dept',this.value)"><option value="">${t("Barcha bo'limlar")}</option>${S.departments.map(d => `<option value="${d.id}"${String(d.id) === f.dept ? " selected" : ""}>${esc(d.name)}</option>`).join("")}</select>` : ""}
      <select class="input" style="width:auto" onchange="A.tabelFilter('section',this.value)"><option value="">${t("Barcha uchastkalar")}</option>${base.filter(s => !f.dept || String(s.department_id) === f.dept).map(s => `<option value="${s.id}"${String(s.id) === f.section ? " selected" : ""}>${esc(secLabel(s))}</option>`).join("")}</select>
      <span class="muted small">${S.reasons.map(r => `<span class="code" style="background:${esc(r.color)}">${esc(r.code === "K" ? "✓" : r.code)}</span> ${esc(rName(r.code))}`).slice(0, 6).join(" &nbsp; ")} …</span>
    </div></div>`;
  if (!f.data) return head + `<div class="spinner"></div>`;
  if (f.data.error) return head + `<div class="card empty">${esc(f.data.error)}</div>`;
  const mx = tabelMatrix();
  if (!mx.length) return head + `<div class="card empty">${t("Xodim topilmadi")}</div>`;
  const dayHead = Array.from({ length: n }, (_, i) => { const ds = m + "-" + String(i + 1).padStart(2, "0"); return `<th class="${ds === today() ? "today" : weekday(ds) === 0 ? "we" : ""}">${i + 1}</th>`; }).join("");
  return head + `<div class="table-wrap" style="max-height:70vh"><table class="tabel"><thead><tr><th class="name">${t("F.I.Sh.")}</th><th>${t("Tabel")}</th>${dayHead}<th>${t("Ish kuni")}</th><th>⏱</th><th>${t("Kelmagan")}</th></tr></thead><tbody>
  ${mx.map(r => `<tr><td class="name"><a href="javascript:void(0)" onclick="A.openEmployee(${r.e.id},'${m}')" style="color:inherit;text-decoration:none"><b>${esc(r.e.full_name)}</b></a></td><td class="muted">${esc(r.e.tabel)}</td>
    ${r.days.map((c, i) => { const ds = m + "-" + String(i + 1).padStart(2, "0"); return `<td class="${ds === today() ? "today" : weekday(ds) === 0 ? "we" : ""}">${c ? `<span class="code" style="background:${rColor(c)}">${c === "K" ? "✓" : c === "VAQT" ? "⏱" : esc(c)}</span>` : ""}</td>`; }).join("")}
    <td><b>${r.worked}</b></td><td>${r.c.VAQT || ""}</td><td style="color:var(--bad);font-weight:700">${Object.entries(r.c).filter(([c]) => S.reasonMap[c] && S.reasonMap[c].is_absence).reduce((s, [, v]) => s + v, 0) || ""}</td></tr>`).join("")}
  </tbody></table></div>`;
}
function tabelMonth(n) { S.tabel.month = shiftMonth(S.tabel.month, n); loadTabel(); }
function tabelSetMonth(v) { if (v) { S.tabel.month = v; loadTabel(); } }
function tabelFilter(k, v) { S.tabel[k] = v; if (k === "dept") S.tabel.section = ""; rerenderView(); }
function loadScript(src) { return new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); }); }
async function ensureXLSX() { if (!window.XLSX) await loadScript("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js"); return window.XLSX; }
async function exportTabel() {
  if (TG) {   // Telegram ichida fayl yuklab bo'lmaydi — ilovani brauzerda ochamiz
    if (await ask(t("Telegram ichida Excel faylni yuklab bo'lmaydi. Ilovani brauzerda ochasizmi? U yerda login va parolni bir marta kiritasiz."))) { try { TG.openLink(location.href.split("#")[0]); } catch (e) { } }
    return;
  }
  let X; try { X = await ensureXLSX(); } catch (e) { toast(t("Excel kutubxonasi yuklanmadi")); return; }
  const m = S.tabel.month, n = monthDays(m), mx = tabelMatrix();
  const absCodes = S.reasons.filter(r => r.is_absence).map(r => r.code);
  const header = ["№", t("Tabel"), t("F.I.Sh."), t("Lavozim"), t("Bo'lim"), t("Uchastka"), t("Smena"),
    ...Array.from({ length: n }, (_, i) => String(i + 1)), t("Ish kuni"), t("Kechikish"), t("Kechikish soati"), ...absCodes, t("Jami kelmagan")];
  const rows = mx.map((r, i) => {
    const s = secById(r.e.section_id), d = s && depById(s.department_id);
    const absTotal = absCodes.reduce((a, c) => a + (r.c[c] || 0), 0);
    return [i + 1, r.e.tabel, r.e.full_name, r.e.position || "", d ? d.name : "", s ? s.name : "", r.e.shift,
      ...r.days.map(c => c === "K" ? "8" : c === "VAQT" ? "8K" : c), r.worked, r.c.VAQT || 0, r.lateH || 0, ...absCodes.map(c => r.c[c] || 0), absTotal];
  });
  const legend = [[], [t("Belgilar") + ":"], ["8", t("Keldi")], ["8K", t("Kechikib keldi")], ...S.reasons.filter(r => r.is_absence).map(r => [r.code, rName(r.code)])];
  const title = [[`${t("Davomat tabeli")} — ${monthName(m)}`], []];
  const ws = X.utils.aoa_to_sheet([...title, header, ...rows, ...legend]);
  ws["!cols"] = [{ wch: 4 }, { wch: 8 }, { wch: 30 }, { wch: 16 }, { wch: 10 }, { wch: 14 }, { wch: 6 }, ...Array(n).fill({ wch: 4 }), { wch: 8 }, { wch: 9 }, { wch: 9 }, ...absCodes.map(() => ({ wch: 6 })), { wch: 10 }];
  ws["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 10 } }];
  ws["!freeze"] = { xSplit: 3, ySplit: 3 };
  const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, "Tabel");
  // Kunlik jamlanma varag'i
  const daily = [[t("Sana"), t("Belgilangan"), t("Keldi"), t("Kechikdi"), t("Kelmadi"), t("Davomat %")]];
  for (let d = 1; d <= n; d++) {
    let mk = 0, pr = 0, lt = 0, ab = 0;
    mx.forEach(r => { const c = r.days[d - 1]; if (!c) return; mk++; const rs = S.reasonMap[c]; if (!rs) return; if (rs.is_late) lt++; if (rs.is_absence) ab++; else pr++; });
    if (mk) daily.push([disp(m + "-" + String(d).padStart(2, "0")), mk, pr, lt, ab, pct(pr, mk)]);
  }
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(daily), t("Kunlik"));
  const sec = S.tabel.section ? secById(S.tabel.section) : null;
  X.writeFile(wb, `tabel_${m}${sec ? "_" + sec.name.replace(/[^\w-]+/g, "_") : ""}.xlsx`);
  toast("📊 " + t("Excel fayl yuklab olindi"));
}

// =====================================================================
//  TA'TILLAR
// =====================================================================
async function loadLeaves() {
  S.leaves.list = null; rerenderView();
  try { S.leaves.list = await q(sb.from("leaves").select("*").gte("date_to", addDays(today(), -60)).order("date_from", { ascending: false })); }
  catch (e) { S.leaves.list = []; toast(errMsg(e)); }
  rerenderView();
}
function renderLeaves() {
  const L = S.leaves.list; const td = today();
  const head = `<div class="page-head"><div><h1>${t("Ta'til va kasalliklar")}</h1><div class="sub">${t("Oldindan kiritilgan kunlar ustaning ro'yxatida avtomatik belgilanadi")}</div></div>
    ${canLeaves() ? `<button class="btn primary" onclick="A.editLeave(null)">+ ${t("Qo'shish")}</button>` : ""}</div>`;
  if (!L) return head + `<div class="spinner"></div>`;
  if (!L.length) return head + `<div class="card empty">${t("Hozircha yozuv yo'q")}</div>`;
  return head + `<div class="table-wrap"><table><thead><tr><th>${t("Xodim")}</th><th>${t("Sabab")}</th><th>${t("Muddat")}</th><th>${t("Kun")}</th><th>${t("Izoh")}</th><th></th></tr></thead><tbody>
    ${L.map(l => { const e = empById(l.employee_id); const now = l.date_from <= td && l.date_to >= td; const days = Math.round((new Date(l.date_to) - new Date(l.date_from)) / 864e5) + 1;
      return `<tr><td><b>${esc(e ? e.full_name : "#" + l.employee_id)}</b> <span class="muted small">${esc(e ? e.tabel : "")}</span></td>
      <td><span class="code" style="background:${rColor(l.reason_code)}">${esc(l.reason_code)}</span> ${esc(rName(l.reason_code))}</td>
      <td>${disp(l.date_from)} – ${disp(l.date_to)} ${now ? `<span class="chip ok">${t("hozir")}</span>` : l.date_to < td ? `<span class="chip grey">${t("tugagan")}</span>` : ""}</td>
      <td>${days}</td><td>${esc(l.note || "")}</td>
      <td>${canLeaves() ? `<button class="btn sm danger" onclick="A.deleteLeave(${l.id})">✕</button>` : ""}</td></tr>`; }).join("")}
  </tbody></table></div>`;
}
function editLeave(_id, empId) {
  const emps = (isStaff() ? S.employees : S.employees.filter(e => visibleSections().some(s => s.id === e.section_id))).filter(e => e.active);
  const reasons = S.reasons.filter(r => r.is_absence && r.active);
  openModal(modalHead(t("Ta'til / kasallik kiritish")) + `
    <form onsubmit="event.preventDefault();A.saveLeave()">
    <div class="field"><label>${t("Xodim")}</label>
      <input class="input" list="lv-emps" id="lv-emp" placeholder="${t("Ism yoki tabel")}" value="${empId ? esc(empById(empId).tabel + " — " + empById(empId).full_name) : ""}" required>
      <datalist id="lv-emps">${emps.map(e => `<option value="${esc(e.tabel + " — " + e.full_name)}">`).join("")}</datalist></div>
    <div class="field"><label>${t("Sabab")}</label><select class="input" id="lv-reason">${reasons.map(r => `<option value="${esc(r.code)}"${r.code === "TO" ? " selected" : ""}>${esc(r.code)} — ${esc(rName(r.code))}</option>`).join("")}</select></div>
    <div class="grid g2" style="gap:0 12px">
      <div class="field"><label>${t("Boshlanishi")}</label><input class="input" type="date" id="lv-from" value="${today()}" required></div>
      <div class="field"><label>${t("Tugashi")}</label><input class="input" type="date" id="lv-to" value="${today()}" required></div>
    </div>
    <div class="field"><label>${t("Izoh")}</label><input class="input" id="lv-note" maxlength="200" placeholder="${t("masalan: buyruq raqami")}"></div>
    <button class="btn primary block">${t("Saqlash")}</button></form>`);
}
async function saveLeave() {
  const val = document.getElementById("lv-emp").value; const tab = val.split(" — ")[0].trim();
  const e = S.employees.find(x => x.tabel === tab); if (!e) { toast(t("Xodim topilmadi")); return; }
  const row = { employee_id: e.id, reason_code: document.getElementById("lv-reason").value, date_from: document.getElementById("lv-from").value,
    date_to: document.getElementById("lv-to").value, note: document.getElementById("lv-note").value.trim() || null };
  if (row.date_to < row.date_from) { toast(t("Tugash sanasi boshlanishdan oldin bo'lishi mumkin emas")); return; }
  try { await q(sb.from("leaves").insert(row)); closeModal(); toast("✅ " + t("Saqlandi")); if (S.view === "leaves") loadLeaves(); if (S.view === "mark") loadDay(); }
  catch (err) { toast(errMsg(err)); }
}
async function deleteLeave(id) {
  if (!(await ask(t("O'chirilsinmi?")))) return;
  try { await q(sb.from("leaves").delete().eq("id", id)); loadLeaves(); } catch (e) { toast(errMsg(e)); }
}

// =====================================================================
//  SMENA GRAFIGI
// =====================================================================
async function loadCalendar() {
  S.cal.data = null; rerenderView();
  const m = S.cal.month;
  try {
    const rows = await q(sb.from("shift_calendar").select("*").gte("date", m + "-01").lte("date", m + "-" + String(monthDays(m)).padStart(2, "0")));
    S.cal.data = {}; rows.forEach(r => S.cal.data[r.date + "|" + (r.grafik || "3") + "|" + r.shift] = r.shift_time);
  } catch (e) { S.cal.data = {}; toast(errMsg(e)); }
  rerenderView();
}
const CAL_ROWS = [["3", "A"], ["3", "B"], ["3", "D"], ["2", "A"], ["2", "B"]];
const SUN = '<svg class="ico" viewBox="0 0 24 24" style="width:14px;height:14px"><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/></svg>';
const MOON = '<svg class="ico" viewBox="0 0 24 24" style="width:14px;height:14px"><path d="M19 14.5A7.5 7.5 0 019.5 5a7.5 7.5 0 109.5 9.5z"/></svg>';
const CAL_STYLE = { kunduzgi: [SUN, "#fdf3cf", "#8a5a00"], tungi: [MOON, "#dbe4ef", "#22406b"], dam: ["—", "#eef0ef", "#a3aca8"] };
function renderCalendar() {
  const m = S.cal.month, n = monthDays(m);
  const head = `<div class="page-head"><div><h1>${t("Smena grafigi")}</h1><div class="sub">${t("Qaysi smena qaysi kuni ishlashi. Davomat oynasida dam olayotganlar yashiriladi.")}</div></div>
    <div class="row"><button class="btn sm" onclick="A.calMonth(-1)">‹</button><b style="min-width:120px;text-align:center">${monthName(m)}</b><button class="btn sm" onclick="A.calMonth(1)">›</button>
    ${isAdmin() ? `<button class="btn" onclick="A.buildNextMonth('${shiftMonth(m, 1)}')">${t("Keyingi oy grafigini tuzish")}</button><button class="btn primary" onclick="A.patternForm()">${t("Naqsh bilan to'ldirish")}</button>` : ""}</div></div>`;
  if (!S.cal.data) return head + `<div class="spinner"></div>`;
  const days = Array.from({ length: n }, (_, i) => m + "-" + String(i + 1).padStart(2, "0"));
  return head + `<div class="table-wrap"><table class="tabel"><thead><tr><th class="name" style="min-width:70px">${t("Smena")}</th>${days.map(d => `<th class="${d === today() ? "today" : weekday(d) === 0 ? "we" : ""}">${Number(d.slice(8))}</th>`).join("")}</tr></thead><tbody>
    ${CAL_ROWS.map(([g, sh], i) => (i === 0 || CAL_ROWS[i - 1][0] !== g ? `<tr><td class="name" colspan="${days.length + 1}" style="background:#f5f7f6"><b>${t(g === "3" ? "3 smenali grafik (UB, PPS1, Cleaning, Tarozibonlar)" : "2 smenali grafik (UA, PPS2)")}</b></td></tr>` : "") + `<tr><td class="name"><b>${sh}</b> <span class="muted small">${g === "3" ? "3" : "2"}</span></td>${days.map(d => { const v = S.cal.data[d + "|" + g + "|" + sh]; const st = v ? CAL_STYLE[v] : null;
      return `<td><div class="shiftcell" style="background:${st ? st[1] : "transparent"};color:${st ? st[2] : "#c4cbc7"}" ${isAdmin() ? `onclick="A.calCycle('${d}','${g}','${sh}')"` : ""}>${st ? st[0] : "·"}</div></td>`; }).join("")}</tr>`).join("")}
  </tbody></table></div>
  <div class="row small muted" style="margin-top:10px">${SUN} ${t("Kunduzgi")} &nbsp; ${MOON} ${t("Tungi")} &nbsp; — ${t("Dam")} &nbsp; · ${t("belgilanmagan (hamma ko'rinadi)")}${isAdmin() ? " &nbsp; | " + t("Katakni bosib o'zgartiring") : ""}</div>`;
}
function calMonth(n) { S.cal.month = shiftMonth(S.cal.month, n); loadCalendar(); }
async function calCycle(d, g, sh) {
  const key = d + "|" + g + "|" + sh;
  const order = [undefined, "kunduzgi", "tungi", "dam"]; const cur = S.cal.data[key];
  const next = order[(order.indexOf(cur) + 1) % order.length];
  try {
    if (next) await q(sb.from("shift_calendar").upsert({ grafik: g, date: d, shift: sh, shift_time: next }, { onConflict: "grafik,date,shift" }));
    else await q(sb.from("shift_calendar").delete().eq("grafik", g).eq("date", d).eq("shift", sh));
    if (next) S.cal.data[key] = next; else delete S.cal.data[key];
    rerenderView();
  } catch (e) { toast(errMsg(e)); }
}
async function buildNextMonth(ym) {
  try {
    const st = (await q(sb.rpc("calendar_month_status", { p_month: ym + "-01" }))) || [];
    const has = st.some(r => r.days > 0);
    let overwrite = false;
    if (has) {
      if (!(await ask(`${monthName(ym)}: ${t("bu oy uchun grafik qisman yoki to'liq bor. Oldingi oy davomi bilan qayta yozilsinmi? (Bekor qilsangiz — faqat bo'sh kunlar to'ldiriladi)")}`))) overwrite = false;
      else overwrite = true;
    } else if (!(await ask(`${monthName(ym)}: ${t("oldingi kunlardagi aylanish davom ettirilib grafik tuziladi. Davom etasizmi?")}`))) return;
    const n = await q(sb.rpc("continue_shift_calendar", { p_month: ym + "-01", p_overwrite: overwrite }));
    toast(`✅ ${monthName(ym)}: ${t("grafik tuzildi")} (${n})`, 4000);
    S.cal.month = ym; go("calendar");
  } catch (e) { toast(/continue_shift_calendar|calendar_month_status/.test(e.message) ? t("Avval 05_keyingi_oy_grafigi.sql ni ishga tushiring") : errMsg(e), 6000); }
}
function patternForm() {
  const m = S.cal.month;
  openModal(modalHead(t("Naqsh bilan to'ldirish"), t("K = kunduzgi, T = tungi, D = dam. Masalan: KKTTDD — 2 kun kunduzgi, 2 kun tungi, 2 kun dam.")) + `
    <form onsubmit="event.preventDefault();A.applyPattern()">
    <div class="grid g2" style="gap:0 12px">
      <div class="field"><label>${t("Smena")}</label><select class="input" id="pt-shift">${CAL_ROWS.map(([g, sh]) => `<option value="${g}|${sh}">${sh} — ${t(g === "3" ? "3 smenali" : "2 smenali")}</option>`).join("")}</select></div>
      <div class="field"><label>${t("Naqsh")}</label><input class="input" id="pt-pat" value="KKTTDD" pattern="[KTDktd]+" required style="text-transform:uppercase;letter-spacing:2px;font-weight:700"></div>
      <div class="field"><label>${t("Naqshning 1-kuni qaysi sana")}</label><input class="input" type="date" id="pt-start" value="${m}-01" required></div>
      <div class="field"><label>&nbsp;</label><div class="muted small">${t("Shu sanada naqshning birinchi harfi bo'ladi")}</div></div>
      <div class="field"><label>${t("Qaysi sanadan")}</label><input class="input" type="date" id="pt-from" value="${m}-01" required></div>
      <div class="field"><label>${t("Qaysi sanagacha")}</label><input class="input" type="date" id="pt-to" value="${shiftMonth(m, 2)}-${String(monthDays(shiftMonth(m, 2))).padStart(2, "0")}" required></div>
    </div>
    <button class="btn primary block">${t("To'ldirish")}</button></form>`);
}
async function applyPattern() {
  const g = id => document.getElementById(id).value;
  try {
    const n = await q(sb.rpc("fill_shift_pattern", { p_grafik: g("pt-shift").split("|")[0], p_shift: g("pt-shift").split("|")[1], p_start: g("pt-start"), p_pattern: g("pt-pat").toUpperCase(), p_from: g("pt-from"), p_to: g("pt-to") }));
    closeModal(); toast(`✅ ${n} ${t("kun to'ldirildi")}`); loadCalendar();
  } catch (e) { toast(errMsg(e), 4000); }
}

// =====================================================================
//  TUZILMA: BO'LIMLAR VA UCHASTKALAR
// =====================================================================
function renderStructure() {
  const ustas = S.profiles.filter(p => p.active && p.role === "usta");
  return `<div class="page-head"><div><h1>${t("Tuzilma")}</h1><div class="sub">${t("Bo'limlar, uchastkalar va ularga biriktirilgan ustalar")}</div></div>
    <div class="row"><button class="btn" onclick="A.editDept(null)">+ ${t("Bo'lim")}</button><button class="btn primary" onclick="A.editSection(null)">+ ${t("Uchastka")}</button></div></div>
  ${!ustas.length ? `<div class="banner info">💡 ${t("Ustalarni avval Foydalanuvchilar bo'limida yarating, so'ng ularni uchastkaga biriktiring.")}</div>` : ""}
  ${S.departments.map(d => { const secs = S.sections.filter(s => s.department_id === d.id);
    return `<div class="card"><div class="card-head"><h2>🏭 ${esc(d.name)}</h2><button class="btn sm" onclick="A.editDept(${d.id})">✏️</button></div>
    ${secs.length ? `<div class="table-wrap"><table><thead><tr><th>${t("Uchastka")}</th><th>${t("Usta")}</th><th class="num">${t("Xodimlar")}</th><th class="num">${t("Ish o'rni")}</th><th class="num">${t("Vakant")}</th><th></th></tr></thead><tbody>
    ${secs.map(s => { const n = S.employees.filter(e => e.active && e.section_id === s.id).length;
      return `<tr class="click" onclick="A.editSection(${s.id})"><td><b>${esc(s.name)}</b>${s.active ? "" : ` <span class="chip grey">${t("nofaol")}</span>`}</td>
      <td>${s.usta_id ? esc(profName(s.usta_id)) : `<span class="chip warn">${t("biriktirilmagan")}</span>`}</td><td class="num">${n}</td><td class="num">${s.slots}</td>
      <td class="num">${Math.max(0, s.slots - n)}</td><td class="num">✏️</td></tr>`; }).join("")}</tbody></table></div>` : `<div class="muted">${t("Uchastka yo'q")}</div>`}</div>`; }).join("")
    || `<div class="card empty">${t("Avval bo'lim qo'shing (masalan: UB, PPS1)")}</div>`}`;
}
function editDept(id) {
  const d = id ? depById(id) : { name: "", sort: S.departments.length };
  openModal(modalHead(id ? t("Bo'limni tahrirlash") : t("Yangi bo'lim")) + `<form onsubmit="event.preventDefault();A.saveDept(${id || "null"})">
    <div class="field"><label>${t("Nomi")}</label><input class="input" id="dp-name" value="${esc(d.name)}" required maxlength="60"></div>
    <div class="field"><label>${t("Tartib raqami")}</label><input class="input" type="number" id="dp-sort" value="${d.sort}"></div>
    <div class="row" style="justify-content:space-between">${id ? `<button type="button" class="btn danger" onclick="A.deleteRow('departments',${id})">${t("O'chirish")}</button>` : "<span></span>"}<button class="btn primary">${t("Saqlash")}</button></div></form>`);
}
async function saveDept(id) {
  const row = { name: document.getElementById("dp-name").value.trim(), sort: Number(document.getElementById("dp-sort").value) || 0 };
  try { id ? await q(sb.from("departments").update(row).eq("id", id)) : await q(sb.from("departments").insert(row)); await loadBase(); closeModal(); rerenderView(); toast("✅ " + t("Saqlandi")); }
  catch (e) { toast(errMsg(e)); }
}
function editSection(id) {
  const s = id ? secById(id) : { name: "", department_id: S.departments[0] && S.departments[0].id, usta_id: null, slots: 0, active: true };
  const ustas = S.profiles.filter(p => p.active && (p.role === "usta" || p.id === s.usta_id));
  openModal(modalHead(id ? t("Uchastkani tahrirlash") : t("Yangi uchastka")) + `<form onsubmit="event.preventDefault();A.saveSection(${id || "null"})">
    <div class="field"><label>${t("Bo'lim")}</label><select class="input" id="sc-dep" required>${S.departments.map(d => `<option value="${d.id}"${d.id === s.department_id ? " selected" : ""}>${esc(d.name)}</option>`).join("")}</select></div>
    <div class="field"><label>${t("Uchastka nomi")}</label><input class="input" id="sc-name" value="${esc(s.name)}" required maxlength="60"></div>
    <div class="field"><label>${t("Usta")}</label><select class="input" id="sc-usta"><option value="">— ${t("biriktirilmagan")} —</option>${ustas.map(p => `<option value="${p.id}"${p.id === s.usta_id ? " selected" : ""}>${esc(p.full_name || p.username)} (${esc(p.username)})</option>`).join("")}</select></div>
    <div class="grid g2" style="gap:0 12px">
      <div class="field"><label>${t("Ish o'rinlari soni (shtat)")}</label><input class="input" type="number" min="0" id="sc-slots" value="${s.slots}"></div>
      <div class="field"><label>${t("Smena grafigi")}</label><select class="input" id="sc-grafik">${[["3", "3 smenali"], ["2", "2 smenali"], ["1", "1 smenali (C)"]].map(([v, l]) => `<option value="${v}"${v === (s.grafik || "3") ? " selected" : ""}>${t(l)}</option>`).join("")}</select></div>
    </div>
    <label class="row" style="margin-bottom:14px"><input type="checkbox" id="sc-active"${s.active ? " checked" : ""}> ${t("Faol")}</label>
    <div class="row" style="justify-content:space-between">${id ? `<button type="button" class="btn danger" onclick="A.deleteRow('sections',${id})">${t("O'chirish")}</button>` : "<span></span>"}<button class="btn primary">${t("Saqlash")}</button></div></form>`);
}
async function saveSection(id) {
  const g = k => document.getElementById(k).value;
  const row = { department_id: Number(g("sc-dep")), name: g("sc-name").trim(), usta_id: g("sc-usta") || null, slots: Number(g("sc-slots")) || 0, grafik: g("sc-grafik"), active: document.getElementById("sc-active").checked };
  try { id ? await q(sb.from("sections").update(row).eq("id", id)) : await q(sb.from("sections").insert(row)); await loadBase(); closeModal(); rerenderView(); toast("✅ " + t("Saqlandi")); }
  catch (e) { toast(errMsg(e)); }
}
async function deleteRow(table, id) {
  if (!(await ask(t("O'chirilsinmi?")))) return;
  try { await q(sb.from(table).delete().eq("id", id)); await loadBase(); closeModal(); rerenderView(); toast(t("O'chirildi")); }
  catch (e) { toast(/foreign key|violates/i.test(e.message) ? t("Avval unga bog'langan uchastka yoki xodimlarni ko'chiring") : errMsg(e), 4500); }
}

// =====================================================================
//  FOYDALANUVCHILAR
// =====================================================================
function userScope(p) {
  if (p.role === "admin" || p.role === "bolim_boshligi") return t("Hamma bo'limlar");
  if (p.role === "tabelchi") return t("Hamma bo'limlar (tabel)");
  if (p.role === "viewer") return t("Tasdiqlangan davomat");
  if (p.role === "muhandis") return t("Ofis xodimlari, Tarozibonlar (navbatchilik)");
  const ids = ASSIGN_ROLES.includes(p.role) ? (S.profSecs || []).filter(x => x.profile_id === p.id).map(x => x.section_id) : S.sections.filter(s => s.usta_id === p.id).map(s => s.id);
  return ids.map(id => esc(secLabel(secById(id)))).join(", ") || "—";
}
function renderUsers() {
  const roleChip = (r, sh) => `<span class="chip ${ROLE_CHIP[r] || "brand"}">${t(ROLE_LABEL[r] || r)}${SHIFT_ROLES.includes(r) && sh ? " · " + esc(sh) : ""}</span>`;
  return `<div class="page-head"><div><h1>${t("Foydalanuvchilar")}</h1><div class="sub">${t("Har bir rol nimani ko'radi va o'zgartiradi — quyida.")}</div></div>
    <button class="btn primary" onclick="A.newUser()">+ ${t("Foydalanuvchi")}</button></div>
  <div class="card small muted" style="line-height:1.6">${ROLES.map(r => `<div><b>${t(ROLE_LABEL[r])}</b> — ${t(ROLE_HELP[r])}</div>`).join("")}</div>
  <div class="table-wrap"><table><thead><tr><th>${t("F.I.Sh.")}</th><th>${t("Login")}</th><th>${t("Rol")}</th><th>${t("Uchastkalari")}</th><th>${t("Telefon")}</th><th></th></tr></thead><tbody>
  ${S.profiles.map(p => `<tr class="click" onclick="A.editUser('${p.id}')"><td><b>${esc(p.full_name || "—")}</b>${p.tg_chat_id ? ` <span class="tg-dot" title="${t("Telegram ulangan")}">${icon("tg")}</span>` : ""}${p.active ? "" : ` <span class="chip grey">${t("bloklangan")}</span>`}</td><td class="muted">${esc(p.username)}</td>
    <td>${roleChip(p.role, p.shift)}</td><td class="small" style="white-space:normal;max-width:440px">${userScope(p)}</td><td>${esc(p.phone || "")}</td><td>✏️</td></tr>`).join("")}
  </tbody></table></div>`;
}
const ROLE_HELP = {
  admin: "hamma narsani boshqaradi",
  bolim_boshligi: "hamma bo'limlarni ko'radi va hisobot oladi, o'zgartirmaydi",
  bolinma_boshligi: "biriktirilgan uchastkalarni ko'radi va hisobot oladi, o'zgartirmaydi",
  smena_ustasi: "biriktirilgan smena va uchastkalarda belgilaydi, topshiradi va tasdiqlaydi",
  usta: "o'z uchastkasini belgilaydi va topshiradi",
  muhandis: "navbatchilikda o'zi bilan bir vaqtda ishlayotgan ofis xodimlari va tarozibonlarni belgilaydi",
  tabelchi: "hamma bo'limlarning oylik tabelini ko'radi va Excelga oladi",
  viewer: "faqat tasdiqlangan davomatni sana va smena bo'yicha ko'radi"
};
// Rol tanlanganda smena va uchastkalar maydonlarini ko'rsatish
function roleFields(pre) {
  const r = document.getElementById(pre + "-role").value;
  document.getElementById(pre + "-shift-f").classList.toggle("hidden", !SHIFT_ROLES.includes(r));
  document.getElementById(pre + "-secs-f").classList.toggle("hidden", !ASSIGN_ROLES.includes(r));
}
// Smena ustasi uchun: smena tanlanganda shu smenaning uchastkalarini belgilab berish
function pickShiftSecs(pre) {
  const sh = document.getElementById(pre + "-shift").value;
  if (!sh || document.getElementById(pre + "-role").value !== "smena_ustasi") return;
  document.querySelectorAll(`#${pre}-secs-f input[type=checkbox]`).forEach(c => { const s = secById(c.value); c.checked = !!s && new RegExp("^" + sh + " smena").test(s.name); });
}
function secPicker(pre, selected) {
  const sel = new Set(selected || []);
  const groups = S.departments.map(d => [d, S.sections.filter(s => s.active && s.department_id === d.id).sort((a, b) => a.name.localeCompare(b.name))]).filter(g => g[1].length);
  return `<div class="field ${pre}-secs" id="${pre}-secs-f"><label>${t("Biriktirilgan uchastkalar")}</label>
    <div class="secpick">${groups.map(([d, ss]) => `<div class="secpick-g"><div class="secpick-h">${esc(d.name)}</div>${ss.map(s => `<label><input type="checkbox" value="${s.id}"${sel.has(s.id) ? " checked" : ""}> ${esc(s.name)}</label>`).join("")}</div>`).join("")}</div></div>`;
}
function pickedSecs(pre) { return [...document.querySelectorAll(`#${pre}-secs-f input:checked`)].map(c => Number(c.value)); }
async function saveProfSecs(id, role, ids) {
  await q(sb.from("profile_sections").delete().eq("profile_id", id));
  if (ASSIGN_ROLES.includes(role) && ids.length) await q(sb.from("profile_sections").insert(ids.map(section_id => ({ profile_id: id, section_id }))));
}
function roleOptions(cur) { return ROLES.map(r => `<option value="${r}"${r === cur ? " selected" : ""}>${t(ROLE_LABEL[r])}</option>`).join(""); }
function genPass() { const a = "abcdefghjkmnpqrstuvwxyz23456789"; let s = ""; const r = crypto.getRandomValues(new Uint32Array(10)); r.forEach(x => s += a[x % a.length]); return s; }
function newUser() {
  openModal(modalHead(t("Yangi foydalanuvchi")) + `<form onsubmit="event.preventDefault();A.createUser()">
    <div class="field"><label>${t("F.I.Sh.")}</label><input class="input" id="us-name" required maxlength="80"></div>
    <div class="grid g2" style="gap:0 12px">
      <div class="field"><label>${t("Login")} (${t("lotin harflarda")})</label><input class="input" id="us-login" required pattern="[a-zA-Z0-9_.\\-]{3,32}" autocapitalize="none" placeholder="usta_ub1"></div>
      <div class="field"><label>${t("Parol")}</label><input class="input" id="us-pass" required minlength="8" value="${genPass()}"></div>
      <div class="field"><label>${t("Rol")}</label><select class="input" id="us-role" onchange="A.roleFields('us');A.pickShiftSecs('us')">${roleOptions("usta")}</select></div>
      <div class="field"><label>${t("Telefon")}</label><input class="input" id="us-phone" maxlength="30"></div>
      <div class="field hidden" id="us-shift-f"><label>${t("Smena")}</label><select class="input" id="us-shift" onchange="A.pickShiftSecs('us')"><option>A</option><option>B</option><option>D</option></select></div>
    </div>
    ${secPicker("us", [])}
    <div class="muted small" style="margin-bottom:12px">${t("Login va parolni foydalanuvchiga shaxsan bering. Parolni keyin o'zgartirish mumkin.")}</div>
    <button class="btn primary block" id="us-btn">${t("Yaratish")}</button></form>`);
  roleFields("us");
}
async function callAdmin(body) {
  const { data, error } = await sb.functions.invoke("admin-users", { body });
  if (error) {
    let msg = error.message;
    try { const j = await error.context.json(); if (j.error) msg = j.error; } catch (e) { }
    if (/Failed to send|not found|404/i.test(msg)) msg = t("admin-users funksiyasi o'rnatilmagan (README'ga qarang)");
    throw new Error(msg);
  }
  if (data && data.error) throw new Error(data.error);
  return data;
}
async function createUser() {
  const g = k => document.getElementById(k).value.trim();
  const btn = document.getElementById("us-btn"); btn.disabled = true;
  try {
    const role = g("us-role");
    const secs = pickedSecs("us");
    if (ASSIGN_ROLES.includes(role) && !secs.length) { btn.disabled = false; toast(t("Kamida bitta uchastkani belgilang")); return; }
    // admin-users funksiyasi faqat admin/usta/viewer yaratadi — qolganlari usta sifatida yaratilib, keyin rol beriladi
    const res = await callAdmin({ action: "create", username: g("us-login").toLowerCase(), password: g("us-pass"), full_name: g("us-name"), role: ["admin", "usta", "viewer"].includes(role) ? role : "usta", phone: g("us-phone") });
    if (res && res.id) {
      if (!["admin", "usta", "viewer"].includes(role)) await q(sb.from("profiles").update({ role, shift: SHIFT_ROLES.includes(role) ? g("us-shift") : null }).eq("id", res.id));
      if (ASSIGN_ROLES.includes(role)) await saveProfSecs(res.id, role, secs);
    }
    const login = g("us-login").toLowerCase(), pass = g("us-pass");
    await loadBase(); rerenderView();
    openModal(modalHead("✅ " + t("Foydalanuvchi yaratildi")) + `<div class="card" style="background:#f5f7f6"><div>${t("Login")}: <b>${esc(login)}</b></div><div>${t("Parol")}: <b>${esc(pass)}</b></div></div>
      <div class="muted small" style="margin-bottom:12px">${t("Bu ma'lumotni foydalanuvchiga bering. Oyna yopilgach parol qayta ko'rsatilmaydi.")}</div>
      <button class="btn primary block" onclick="A.closeModal()">OK</button>`);
  } catch (e) { btn.disabled = false; toast(errMsg(e), 5000); }
}
function editUser(id) {
  const p = S.profiles.find(x => x.id === id); const self = id === S.profile.id;
  openModal(modalHead(esc(p.full_name || p.username), esc(p.username)) + `<form onsubmit="event.preventDefault();A.saveUser('${id}')">
    <div class="field"><label>${t("F.I.Sh.")}</label><input class="input" id="eu-name" value="${esc(p.full_name)}" maxlength="80"></div>
    <div class="grid g2" style="gap:0 12px">
      <div class="field"><label>${t("Rol")}</label><select class="input" id="eu-role" ${self ? "disabled" : ""} onchange="A.roleFields('eu')">${roleOptions(p.role)}</select></div>
      <div class="field"><label>${t("Telefon")}</label><input class="input" id="eu-phone" value="${esc(p.phone || "")}" maxlength="30"></div>
      <div class="field" id="eu-shift-f"><label>${t("Smena")}</label><select class="input" id="eu-shift" ${self ? "disabled" : ""} onchange="A.pickShiftSecs('eu')"><option value="">—</option>${["A", "B", "D"].map(x => `<option${x === p.shift ? " selected" : ""}>${x}</option>`).join("")}</select></div>
    </div>
    ${self ? `<div class="hidden" id="eu-secs-f"></div>` : secPicker("eu", (S.profSecs || []).filter(x => x.profile_id === p.id).map(x => x.section_id))}
    <label class="row" style="margin-bottom:14px"><input type="checkbox" id="eu-active"${p.active ? " checked" : ""} ${self ? "disabled" : ""}> ${t("Faol (tizimga kira oladi)")}</label>
    <button class="btn primary block">${t("Saqlash")}</button></form>
    <hr style="border:none;border-top:1px solid var(--line);margin:16px 0">
    <div class="field"><label>${t("Yangi parol")}</label><div class="row"><input class="input" id="eu-pass" style="flex:1" value="${genPass()}" minlength="8"><button class="btn" onclick="A.resetPass('${id}')">${t("Parolni o'zgartirish")}</button></div></div>
    ${!self ? `<button class="btn danger block" onclick="A.deleteUser('${id}')">${t("Foydalanuvchini o'chirish")}</button>` : ""}`);
  roleFields("eu");
}
async function saveUser(id) {
  const row = { full_name: document.getElementById("eu-name").value.trim(), phone: document.getElementById("eu-phone").value.trim() || null };
  const other = id !== S.profile.id; let secs = [];
  if (other) {
    row.role = document.getElementById("eu-role").value; row.active = document.getElementById("eu-active").checked;
    row.shift = SHIFT_ROLES.includes(row.role) ? (document.getElementById("eu-shift").value || null) : null;
    if (SHIFT_ROLES.includes(row.role) && !row.shift) { toast(t("Smenani tanlang")); return; }
    secs = pickedSecs("eu");
    if (ASSIGN_ROLES.includes(row.role) && !secs.length) { toast(t("Kamida bitta uchastkani belgilang")); return; }
  }
  try {
    await q(sb.from("profiles").update(row).eq("id", id));
    if (other) await saveProfSecs(id, row.role, secs);
    await loadBase(); closeModal(); rerenderView(); toast("✅ " + t("Saqlandi"));
  }
  catch (e) { toast(errMsg(e)); }
}
async function resetPass(id) {
  const pw = document.getElementById("eu-pass").value.trim();
  try { await callAdmin({ action: "set_password", user_id: id, password: pw }); toast(`✅ ${t("Yangi parol")}: ${pw}`, 8000); }
  catch (e) { toast(errMsg(e), 5000); }
}
async function deleteUser(id) {
  if (!(await ask(t("Foydalanuvchi butunlay o'chiriladi. Davomat yozuvlari saqlanib qoladi. Davom etasizmi?")))) return;
  try { await callAdmin({ action: "delete", user_id: id }); await loadBase(); closeModal(); rerenderView(); toast(t("O'chirildi")); }
  catch (e) { toast(errMsg(e), 5000); }
}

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
  const tbl = { attendance: t("Davomat"), employees: t("Xodim"), sections: t("Uchastka"), departments: t("Bo'lim"), leaves: t("Ta'til"), day_reports: t("Kunlik hisobot"), profiles: t("Foydalanuvchi"), settings: t("Sozlama"), reasons: t("Sabab") }[a.table_name] || a.table_name;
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
}
function renderSettings() {
  const st = S.settings;
  const head = `<div class="page-head"><div><h1>${t("Sozlamalar")}</h1></div></div>`;
  if (!st) return head + `<div class="spinner"></div>`;
  const tgReady = st._token !== null;
  return head + `
  <div class="grid g2">
  <div class="card"><h2 style="margin-bottom:12px">🏢 ${t("Umumiy")}</h2>
    <div class="field"><label>${t("Korxona nomi (hisobotlarda)")}</label><input class="input" id="st-company" value="${esc(st.company_name || "")}"></div>
    <div class="field"><label>${t("Necha kun ketma-ket sababsiz kelmasa ogohlantirilsin")}</label><input class="input" type="number" min="1" max="30" id="st-streak" value="${esc(st.streak_days || 3)}"></div>
    <button class="btn primary" onclick="A.saveSettings()">${t("Saqlash")}</button>
  </div>
  <div class="card"><h2 style="margin-bottom:6px">✈️ Telegram</h2>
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
      <div class="field"><label>${t("Guruhga eslatma vaqti")}</label><input class="input" type="time" id="st-remind" value="${esc(st.reminder_time || "")}"></div>
      <div class="field"><label>${t("Kunduzgi smena eslatmasi (shaxsan)")}</label><input class="input" type="time" id="st-remind-day" value="${esc(st.remind_day_time || "")}"></div>
      <div class="field"><label>${t("Tungi smena eslatmasi (shaxsan)")}</label><input class="input" type="time" id="st-remind-night" value="${esc(st.remind_night_time || "")}"></div>
    </div>
    <div class="muted small" style="margin:-4px 0 12px">${t("Vaqtni bo'sh qoldirsangiz, o'sha xabar yuborilmaydi.")}</div>
    <div class="row"><button class="btn primary" onclick="A.saveTelegram()">${t("Saqlash")}</button><button class="btn" onclick="A.testReport()">📨 ${t("Hozir hisobot yuborish")}</button></div>
  </div>
  </div>
  ${tgLogCard(st)}
  <div class="card"><h2 style="margin-bottom:12px">🏷️ ${t("Sabab kodlari")}</h2>
    <div class="table-wrap"><table><thead><tr><th>${t("Kod")}</th><th>${t("Nomi (uz)")}</th><th>${t("Nomi (ru)")}</th><th>${t("Rang")}</th><th>${t("Kelmaganlik")}</th><th>${t("Faol")}</th></tr></thead><tbody>
    ${S.reasons.map(r => `<tr><td><span class="code" style="background:${esc(r.color)}">${esc(r.code)}</span></td>
      <td><input class="input" value="${esc(r.name_uz)}" onchange="A.updReason(${jsq(r.code)},'name_uz',this.value)"></td>
      <td><input class="input" value="${esc(r.name_ru)}" onchange="A.updReason(${jsq(r.code)},'name_ru',this.value)"></td>
      <td><input type="color" value="${esc(r.color)}" onchange="A.updReason(${jsq(r.code)},'color',this.value)"></td>
      <td>${r.code === "K" || r.code === "VAQT" ? "—" : `<input type="checkbox"${r.is_absence ? " checked" : ""} onchange="A.updReason(${jsq(r.code)},'is_absence',this.checked)">`}</td>
      <td>${r.code === "K" ? "—" : `<input type="checkbox"${r.active ? " checked" : ""} onchange="A.updReason(${jsq(r.code)},'active',this.checked)">`}</td></tr>`).join("")}
    </tbody></table></div>
    <button class="btn" style="margin-top:10px" onclick="A.newReason()">+ ${t("Yangi kod")}</button>
  </div>`;
}
function tgLogCard(st) {
  const L = st._log;
  if (!L) return "";
  const kinds = { guruh: "Guruh", hisobot: "Hisobot", eslatma: "Eslatma", topshirildi: "Topshirildi", tasdiqlandi: "Tasdiqlandi", sinov: "Sinov", ulanish: "Ulanish" };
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
async function saveSettings() {
  try { await setSetting("company_name", document.getElementById("st-company").value.trim()); await setSetting("streak_days", document.getElementById("st-streak").value); toast("✅ " + t("Saqlandi")); }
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
    await setSetting("reminder_time", document.getElementById("st-remind").value);
    await setSetting("remind_day_time", document.getElementById("st-remind-day").value);
    await setSetting("remind_night_time", document.getElementById("st-remind-night").value);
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

// =====================================================================
//  ISHGA TUSHIRISH
// =====================================================================
window.A = {
  go, setLang, login, logout, openMenu, closeModal, flushQueue,
  tgPanel, tgLink, tgNotify, tgTest, tgUnlink, loadSettings, roleFields, pickShiftSecs, readyFilter, editAward, saveAward, deleteAward, editUniform, saveUniform, deleteUniform, setDate, setSection, setShiftTime, toggleAll, allPresent, restPresentSubmit, earlyForm, saveEarly, deleteEarly, pick, setStatus, clearStatus, saveDay, approve,
  loadDash, dashDate, openSectionDay,
  empFilter, editEmployee, saveEmployee, deleteEmployee, openEmployee, importEmployees, readImport, runImport,
  tabelMonth, tabelSetMonth, tabelFilter, exportTabel,
  editLeave, saveLeave, deleteLeave,
  calMonth, calCycle, patternForm, applyPattern, buildNextMonth,
  editDept, saveDept, editSection, saveSection, deleteRow,
  newUser, createUser, editUser, saveUser, resetPass, deleteUser,
  loadAudit, saveSettings, saveToken, findChat, saveTelegram, testReport, updReason, newReason
};
document.documentElement.lang = S.lang;
window.addEventListener("beforeunload", e => { if (S.view === "mark" && S.day.dirty) { e.preventDefault(); e.returnValue = ""; } });
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => { });

let _lastUid, _authInit = false;
tgInit();
sb.auth.onAuthStateChange((event, session) => {
  S.session = session;
  const uid = session ? session.user.id : null;
  if (_authInit && uid === _lastUid) return;   // token yangilanishi va h.k. — qayta yuklash shart emas
  _authInit = true; _lastUid = uid;
  if (!session) { S.profile = null; S.ready = true; render(); return; }
  setTimeout(afterLogin, 0);   // supabase-js tavsiyasi: callback ichida kutmaslik
});
