/* DAVOMAT 2027 — Ilova yadrosi: holat, yordamchilar, Telegram Mini App, oflayn navbat, render.
   Fayllar index.html'da tartib bilan yuklanadi: core → kirish → davomat → bosh → xodimlar → tabel → tatil_grafik → tuzilma → sozlamalar → main. */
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
  rep: { preset: "month", from: today().slice(0, 7) + "-01", to: today(), dept: "", section: "", shift: "", tab: "summary", q: "", data: null },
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
function canEditCal() { return ["admin", "muhandis"].includes(S.profile ? S.profile.role : ""); }   // smena grafigini kiritadi
const ROLE_LABEL = { admin: "Administrator", bolim_boshligi: "Bo'lim boshlig'i", bolinma_boshligi: "Bo'linma boshlig'i", smena_ustasi: "Smena ustasi", usta: "Usta", muhandis: "Muhandis", tabelchi: "Tabelchi", viewer: "Kuzatuvchi", xodim: "Xodim" };
const ROLES = Object.keys(ROLE_LABEL);
const ROLE_CHIP = { admin: "bad", bolim_boshligi: "ok", bolinma_boshligi: "ok", smena_ustasi: "brand", usta: "brand", muhandis: "warn", tabelchi: "ok", viewer: "grey", xodim: "grey" };
const SHIFT_ROLES = ["muhandis", "smena_ustasi"];       // smena (A/B/D) biriktiriladi
const ASSIGN_ROLES = ["bolinma_boshligi", "smena_ustasi"]; // uchastkalar biriktiriladi
function myRole() { return S.profile ? S.profile.role : ""; }
function isStaff() { return ["admin", "bolim_boshligi", "tabelchi"].includes(myRole()); }
function isReadOnlyRole() { return ["viewer", "bolim_boshligi", "bolinma_boshligi", "tabelchi"].includes(myRole()); }
const WORK_ROLES = ["admin", "bolim_boshligi", "bolinma_boshligi", "smena_ustasi", "usta", "muhandis"];
function defaultView() { const r = myRole(); return r === "xodim" ? "my" : r === "viewer" ? "ready" : r === "tabelchi" ? "tabel" : ["admin", "bolim_boshligi", "bolinma_boshligi"].includes(r) ? "dash" : "mark"; }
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
let _flushing = false;
async function flushQueue() {
  let qu = queue(); if (!qu.length || !S.session || _flushing) return;
  _flushing = true;
  const left = [], conflicts = [], rejected = [];
  const same = (a, b) => a.status === b.status && Number(a.late_hours || 0) === Number(b.late_hours || 0) && (a.note || "") === (b.note || "");
  try {
    for (const job of qu) {
      try {
        if (job.type === "upsert") {
          let rows = job.rows;
          if (job.base) {   // to'qnashuvni tekshirish: shu orada serverda boshqa birov o'zgartirganmi?
            const date = rows[0] && rows[0].date;
            const srv = await q(sb.from("attendance").select("employee_id,status,late_hours,note,updated_at").eq("date", date).in("employee_id", rows.map(r => r.employee_id)));
            const byId = Object.fromEntries(srv.map(x => [x.employee_id, x]));
            rows = rows.filter(r => {
              const cur = byId[r.employee_id], was = job.base[r.employee_id] || null;
              if (!cur || cur.updated_at === was || same(cur, r)) return true;
              conflicts.push({ r, cur }); return false;
            });
          }
          if (rows.length) await q(sb.from("attendance").upsert(rows, { onConflict: "employee_id,date" }));
        }
        if (job.type === "submit") await q(sb.rpc("submit_day", { p_section: job.section, p_date: job.date }));
      } catch (e) {
        if (/Failed to fetch|NetworkError|network/i.test(String(e.message || e))) left.push(job);
        else rejected.push({ job, err: errMsg(e) });
      }
    }
  } finally { _flushing = false; }
  setQueue(left);
  if (qu.length !== left.length) {
    if (conflicts.length || rejected.length) showQueueProblems(conflicts, rejected);
    else toast(t("Navbatdagi ma'lumotlar yuborildi"));
    if (S.view === "mark") loadDay();
  }
  render();
}
function showQueueProblems(conflicts, rejected) {
  const nm = id => { const e = empById(id); return e ? esc(e.full_name) : "#" + id; };
  const st = r => esc(r.status === "K" ? t("Keldi") : rName(r.status)) + (r.late_hours ? ` (${r.late_hours} ${t("soat")})` : "");
  openModal(modalHead("⚠️ " + t("Internetsiz kiritilgan ma'lumotlar"), t("Qolganlari muvaffaqiyatli yuborildi.")) + `
    ${conflicts.length ? `<p class="small">${t("Siz internetsiz ishlagan vaqtda quyidagi xodimlarni boshqa foydalanuvchi o'zgartirgan. Ularning belgisi saqlab qolindi, siznikini qo'llamadik. Kerak bo'lsa, qayta belgilang:")}</p>
      <div class="table-wrap"><table><thead><tr><th>${t("Xodim")}</th><th>${t("Sizniki")}</th><th>${t("Serverda")}</th></tr></thead><tbody>
      ${conflicts.map(c => `<tr><td>${nm(c.r.employee_id)}</td><td>${st(c.r)}</td><td><b>${st(c.cur)}</b></td></tr>`).join("")}</tbody></table></div>` : ""}
    ${rejected.length ? `<p class="small" style="color:var(--bad)">${t("Server quyidagilarni qabul qilmadi")}:</p><ul class="small">${rejected.map(x => `<li>${x.job.type === "submit" ? t("Kunni topshirish") + " " + disp(x.job.date) : t("Davomat yozuvlari") + " " + disp((x.job.rows[0] || {}).date)}: ${esc(x.err)}</li>`).join("")}</ul>` : ""}
    <div class="row" style="justify-content:flex-end"><button class="btn primary" onclick="A.closeModal()">${t("Tushunarli")}</button></div>`);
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
  reports: '<path d="M4 20h16"/><rect x="5.5" y="11" width="3.2" height="7" rx=".6"/><rect x="10.4" y="6" width="3.2" height="12" rx=".6"/><rect x="15.3" y="13.5" width="3.2" height="4.5" rx=".6"/><path d="M12 2.8l.8 1.6 1.7.2-1.2 1.2.3 1.7-1.6-.8-1.6.8.3-1.7-1.2-1.2 1.7-.2z"/>',
  my: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4M9 15l2 2 4-4"/>',
  requests: '<path d="M4 6h16v12H4z"/><path d="M4 7l8 6 8-6"/>',
  tasks: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M8.5 12.5l2 2 4-4.2M8.5 18h7"/>',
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
    ["tasks", "📌", "Vazifalar", TASK_ROLES],
    ["requests", "📨", "So'rovlar", REQ_DECIDERS],
    ["my", "🗓️", "Mening tabelim", ["xodim"]],
    ["employees", "👥", "Xodimlar", WORK_ROLES],
    ["tabel", "📅", "Oylik tabel", [...WORK_ROLES, "tabelchi"]],
    ["reports", "🏆", "Hisobotlar", REPORT_ROLES],
    ["leaves", "🏖️", "Ta'tillar", WORK_ROLES],
    ["calendar", "🔄", "Smena grafigi", [...WORK_ROLES, "tabelchi", "viewer"]],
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
      ${items.map(([v, ic, l]) => `<button class="nav-item${S.view === v ? " active" : ""}" onclick="A.go('${v}')"><span class="ic">${icon(v)}</span>${t(l)}${navBadgeHtml(v)}</button>`).join("")}
      <div class="spacer"></div>
      <div class="me"><b>${esc(S.profile.full_name || S.profile.username)}</b>${roleName}
        <button class="tg-link${S.profile.tg_chat_id ? " on" : ""}" onclick="A.tgPanel()">${icon("tg")} ${S.profile.tg_chat_id ? t("Telegram ulangan") : t("Telegram'ni ulash")}</button>
        <button class="tg-link" onclick="A.pwForm(false)">🔑 ${t("Parolni o'zgartirish")}</button>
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
        ${adminBanners()}
        <div id="task-banner">${taskBannerHtml()}</div>
        <div id="view">${renderView()}</div>
      </div>
    </div>
    <nav class="bottom-nav">
      ${mobileItems.map(([v, ic, l]) => `<button class="${S.view === v ? "active" : ""}" onclick="A.go('${v}')"><span class="ic">${icon(v)}</span>${t(l)}${navBadgeHtml(v)}</button>`).join("")}
      ${items.length > 4 ? `<button onclick="A.openMenu()"><span class="ic">${icon("menu")}</span>${t("Yana")}</button>` : ""}
    </nav>
  </div>`;
}
function rerenderView() { const el = document.getElementById("view"); if (el) el.innerHTML = renderView(); else render(); tgSync(); }

function openMenu() {
  const items = navItems();
  openModal(modalHead(esc(S.profile.full_name || S.profile.username)) +
    `<div class="grid" style="grid-template-columns:1fr 1fr;gap:8px">${items.map(([v, ic, l]) =>
      `<button class="btn" style="justify-content:flex-start;padding:12px" onclick="A.go('${v}')">${icon(v)} ${t(l)}${navBadgeHtml(v)}</button>`).join("")}</div>
     <button class="btn block" style="margin-top:14px;justify-content:flex-start;padding:12px" onclick="A.tgPanel()">${icon("tg")} ${t("Telegram bildirishnomalari")}${S.profile.tg_chat_id ? ` <span class="chip ok" style="margin-left:auto">${t("ulangan")}</span>` : ""}</button>
     <button class="btn block" style="margin-top:8px;justify-content:flex-start;padding:12px" onclick="A.pwForm(false)">🔑 ${t("Parolni o'zgartirish")}</button>
     ${installSlot()}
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
  xodim: "So'rovlaringiz (ta'til, smena almashtirish) tasdiqlanganda yoki rad etilganda xabar.",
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
      ${tgKindsHtml(p)}
      <div class="row"><button class="btn" onclick="A.tgTest()">🔔 ${t("Sinov xabari")}</button><button class="btn danger" onclick="A.tgUnlink()">${t("Uzish")}</button></div>`
    : TG ? `<button class="btn primary block" onclick="A.tgLink()">${icon("tg")} ${t("Shu Telegram'ni ulash")}</button>`
    : `<ol class="steps">
        <li>${bot ? `<a class="btn sm" href="https://t.me/${esc(bot)}" target="_blank" rel="noopener">${icon("tg")} @${esc(bot)}</a> — ` : ""}${t("Telegram'da botni oching va START ni bosing.")}</li>
        <li>${t("Bot ichidagi pastki chap \"Davomat\" tugmasini bosing va login-parolingiz bilan kiring.")}</li>
        <li>${t("Ilova Telegram'ni avtomatik ulaydi va bot sizga \"bildirishnomalar ulandi\" deb yozadi.")}</li>
      </ol>${!bot ? `<div class="muted small">${t("Bot nomini administrator Sozlamalarda kiritadi.")}</div>` : ""}`}`);
}
// Xabar turlari: foydalanuvchi qaysilarini olishni o'zi tanlaydi
const TG_KINDS = [
  ["hisobot", "Kunlik va smena hisobotlari"],
  ["eslatma", "Davomat topshirish eslatmalari"],
  ["jarayon", "Kun topshirildi / tasdiqlandi, erta ketish, grafik e'loni"],
  ["vazifa", "Vazifalar: yangi vazifa, muddat, eslatma"]
];
function tgKindsHtml(p) {
  const mute = p.tg_mute || [];
  const kinds = TG_KINDS.filter(([k]) => k !== "vazifa" || TASK_ROLES.includes(p.role));
  return `<div class="field" style="margin-bottom:14px"><label>${t("Qaysi xabarlarni olasiz")}</label>
    ${kinds.map(([k, l]) => `<label class="row" style="font-weight:500;margin-bottom:6px"><input type="checkbox"${mute.includes(k) ? "" : " checked"} onchange="A.tgKind('${k}',this.checked)"> ${t(l)}</label>`).join("")}</div>`;
}
async function tgKind(kind, on) {
  const cur = new Set(S.profile.tg_mute || []); on ? cur.delete(kind) : cur.add(kind);
  try { await q(sb.rpc("set_tg_mute", { p_mute: [...cur] })); S.profile.tg_mute = [...cur]; toast("✅ " + t("Saqlandi")); }
  catch (e) { toast(/set_tg_mute|schema cache/i.test(String(e.message)) ? t("Avval 16_vazifalar_telegram.sql ni ishga tushiring") : errMsg(e), 4500); tgPanel(); }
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
    case "tasks": return renderTasks();
    case "requests": return renderRequests();
    case "my": return renderMy();
    case "ready": return renderReady();
    case "employees": return renderEmployees();
    case "tabel": return renderTabel();
    case "leaves": return renderLeaves();
    case "calendar": return renderCalendar();
    case "reports": return renderReports();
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
    case "tasks": return loadTasks();
    case "requests": return loadRequests();
    case "my": return loadMy();
    case "ready": return loadReady();
    case "tabel": return loadTabel();
    case "leaves": return loadLeaves();
    case "calendar": return loadCalendar();
    case "reports": { if (S.rep.preset) { const [a, b] = repPresetRange(S.rep.preset); S.rep.from = a; S.rep.to = b; } return loadReports(); }
    case "audit": return loadAudit();
    case "settings": return loadSettings();
  }
}
