/* DAVOMAT 2027 — Kirish, tizim holati, asosiy ma'lumotlarni yuklash.
   Fayllar index.html'da tartib bilan yuklanadi: core → kirish → davomat → bosh → xodimlar → tabel → tatil_grafik → tuzilma → sozlamalar → main. */
"use strict";
// =====================================================================
//  KIRISH
// =====================================================================
function renderLogin() {
  return `<div class="login-wrap">
    <div class="login-art">
      <div class="brand">${LOGO}Davomat 2027<span class="org">1-Ta'minot</span></div>
      <figure class="ek"><img src="img/elektrokara.webp" alt="${t("Elektrokara")}" width="1070" height="686" decoding="async"><figcaption>1-Ta'minot · ${t("elektrokara parki")}</figcaption></figure>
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
      <div style="text-align:center;margin-top:12px"><a href="javascript:void(0)" class="small" onclick="A.forgotPass()">${t("Parolni unutdingizmi?")}</a></div>
    </div>
    ${isMobile() ? installSlot() : ""}
    <div>${langSwitch()}</div>
  </div></div></div>`;
}
async function forgotPass() {
  const u = (document.getElementById("lg-u").value || "").trim().toLowerCase();
  const el = document.getElementById("lg-err");
  if (!u) { el.textContent = t("Avval loginingizni kiriting, keyin «Parolni unutdingizmi?» ni bosing."); return; }
  try { await q(sb.rpc("request_password_reset", { p_username: u.split("@")[0] })); } catch (e) { }
  el.style.color = "var(--ok)";
  el.textContent = t("So'rov yuborildi. Administrator yangi parol berib, sizga aytadi.");
}
async function login() {
  const u = document.getElementById("lg-u").value.trim().toLowerCase();
  const p = document.getElementById("lg-p").value;
  const btn = document.getElementById("lg-btn"); btn.disabled = true;
  const email = u.includes("@") ? u : `${u}@${C.LOGIN_DOMAIN}`;
  const { error } = await sb.auth.signInWithPassword({ email, password: p });
  btn.disabled = false;
  if (error) {
    if (/Invalid login/i.test(error.message)) sb.rpc("log_login_failure", { p_username: u.split("@")[0] }).then(() => { }, () => { });   // kuzatuv uchun (xavfsizlik ogohlantirishi)
    document.getElementById("lg-err").textContent = /Invalid login/i.test(error.message) ? t("Login yoki parol noto'g'ri") : errMsg(error);
  }
}
async function logout() { closeModal(); await sb.auth.signOut(); }

async function afterLogin() {
  try {
    const uid = S.session.user.id;
    S.profile = await q(sb.from("profiles").select("*").eq("id", uid).single());
    if (!S.profile.active) { toast(t("Hisobingiz o'chirilgan")); await sb.auth.signOut(); return; }
    sb.rpc("touch_login").then(() => { }, () => { });
    await loadBase();
    const saved = lsGet("dv_view");
    S.view = navItems().some(n => n[0] === saved) ? saved : defaultView();
    // Telegram xabaridagi tugma: ?go=tasks — to'g'ridan-to'g'ri vazifalar sahifasiga
    try { if (new URLSearchParams(location.search).get("go") === "tasks" && navItems().some(n => n[0] === "tasks")) S.view = "tasks"; } catch (e) { }
    S.ready = true; render(); loadView(); flushQueue(); adminHealth(); loadTaskCounts();
    if (S.profile.pw_changed_at === null) pwForm(true);   // administrator bergan parolni almashtirish majburiy
    // Telegram ichida ochilganda — shu Telegram'ni avtomatik ulash
    try { const u = TG && TG.initDataUnsafe && TG.initDataUnsafe.user; if (u && String(S.profile.tg_chat_id || "") !== String(u.id)) tgLink(true); } catch (e) { }
  } catch (e) {
    S.ready = true; S.profile = null; render();
    const el = document.getElementById("lg-err"); if (el) el.textContent = errMsg(e);
  }
}
// ---------- Admin uchun tizim holati: SQL fayllar, zaxira nusxa, parol so'rovlari
const REQUIRED_SQL = ["01", "02", "04", "05", "06", "07", "08", "09", "10", "11", "12", "13", "14", "15", "16", "17", "18", "19", "20"];
const SQL_FILES = { "01": "01_schema.sql", "02": "02_telegram.sql", "04": "04_smena_uchastkalar.sql", "05": "05_keyingi_oy_grafigi.sql", "06": "06_muhandis.sql", "07": "07_rollar.sql", "08": "08_tabelchi_kuzatuvchi.sql", "09": "09_taqdirlash_uniforma.sql", "10": "10_telegram_bildirishnomalar.sql", "11": "11_erta_ketish.sql", "12": "12_tizim_yangilanishi.sql", "13": "13_soat_absentizm_grafik.sql", "14": "14_davr_hisobot_reyting.sql", "15": "15_yordamga_chiqish.sql", "16": "16_vazifalar_telegram.sql", "17": "17_xavfsizlik_zaxira_sorovlar.sql", "18": "18_xabarlar_korinishi.sql", "19": "19_almashtirish_qoldiq_oylik_xavfsizlik.sql", "20": "20_xodim_kochirish.sql" };
const BACKUP_DAYS = 30;
async function adminHealth() {
  if (!isAdmin()) { S.health = null; return; }
  const h = { missing: [], backupAt: null, pwReq: [] };
  try { const done = await q(sb.rpc("applied_migrations")); h.missing = REQUIRED_SQL.filter(v => !(done || []).includes(v)); }
  catch (e) { h.missing = ["12"]; h.noJournal = true; }
  try { const r = await q(sb.from("settings").select("value").eq("key", "last_backup_at").maybeSingle()); h.backupAt = r && r.value ? r.value : null; } catch (e) { }
  try { h.pwReq = await q(sb.from("password_requests").select("*").is("handled_at", null).order("created_at", { ascending: false })); } catch (e) { h.pwReq = []; }
  if (!h.missing.includes("19")) {
    try { h.bk = await q(sb.rpc("backup_status")); } catch (e) { }
    try { h.sec = await q(sb.rpc("security_overview")); } catch (e) { }
  }
  S.health = h; render();
  // Telegram xabaridagi «Ilovani ochish» tugmasi uchun ilova manzili (bir marta, o'zi yoziladi)
  try {
    if (!h.missing.includes("16") && location.protocol === "https:" && !/localhost|127\.0\.0\.1/.test(location.hostname)) {
      const cur = await q(sb.from("settings").select("value").eq("key", "app_url").maybeSingle());
      if (cur && !cur.value) await q(sb.from("settings").upsert({ key: "app_url", value: location.origin + location.pathname.replace(/[^/]*$/, "") }));
    }
  } catch (e) { }
}
function adminBanners() {
  const h = S.health; if (!h || !isAdmin()) return "";
  let out = "";
  if (h.missing.length) out += `<div class="banner warn">🧩 <b>${t("Bazada ishga tushirilmagan SQL fayllar")}:</b> ${h.missing.map(v => `<code>${SQL_FILES[v] || v}</code>`).join(", ")}.
    ${h.noJournal ? t("Avval 12_tizim_yangilanishi.sql ni ishga tushiring — u qolganlarini o'zi aniqlaydi.") : t("Ularni Supabase → SQL Editor'da tartib bilan ishga tushiring.")}</div>`;
  const days = h.backupAt ? Math.floor((Date.now() - new Date(h.backupAt).getTime()) / 864e5) : null;
  if (days === null || days >= BACKUP_DAYS) out += `<div class="banner warn">💾 ${days === null ? t("Hali zaxira nusxa olinmagan.") : `${t("Oxirgi zaxira nusxa")} ${days} ${t("kun oldin olingan.")}`}
    <button class="btn sm" onclick="A.backupNow()">${t("Zaxira nusxa olish")}</button></div>`;
  if (h.bk && h.bk.last_external !== undefined) {
    const ed = h.bk.last_external ? Math.floor((Date.now() - new Date(h.bk.last_external).getTime()) / 864e5) : null;
    if (ed === null || ed > 10) out += `<div class="banner warn">☁️ ${ed === null ? t("Tashqi zaxira (GitHub → Telegram) hali sozlanmagan.") : `${t("Tashqi zaxira")} ${ed} ${t("kundan beri kelmagan.")}`}
      <button class="btn sm" onclick="A.go('settings');A.stTab('zaxira')">${t("Sozlash")}</button></div>`;
  }
  if (h.sec && h.sec.failed && h.sec.failed.length) out += `<div class="banner warn">🔐 ${h.sec.failed.length} ${t("ta hisobga ko'p noto'g'ri parol urinilgan")} <button class="btn sm" onclick="A.go('users')">${t("Ko'rish")}</button></div>`;
  if (h.pwReq.length) out += `<div class="banner info">🔑 ${h.pwReq.length} ${t("ta parolni tiklash so'rovi")} <button class="btn sm" onclick="A.go('users')">${t("Ko'rish")}</button></div>`;
  return out;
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
