/* DAVOMAT 2027 — Parol, «Mening tabelim» (xodim), so'rovlar (ta'til, smena almashtirish), e'tibor paneli.
   Fayllar index.html'da tartib bilan yuklanadi: core → kirish → davomat → bosh → xodimlar → tabel → hisobot → vazifalar → profil → tatil_grafik → tuzilma → sozlamalar → main. */
"use strict";
// =====================================================================
//  PAROLNI O'ZGARTIRISH
// =====================================================================
const MIN_PW = 8;
function openLocked(html) {   // yopib bo'lmaydigan oyna (majburiy parol almashtirish)
  document.getElementById("modal-root").innerHTML = `<div class="overlay"><div class="modal">${html}</div></div>`;
}
function pwForm(forced) {
  const head = forced
    ? `<div class="modal-head"><div><h2>🔑 ${t("Yangi parol o'rnating")}</h2><div class="muted small">${t("Xavfsizlik uchun administrator bergan parolni o'zingizniki bilan almashtiring.")}</div></div></div>`
    : modalHead(t("Parolni o'zgartirish"));
  const html = head + `<form onsubmit="event.preventDefault();A.pwSave(${forced ? "true" : "false"})">
    <div class="field"><label>${t("Hozirgi parol")}</label><input class="input" id="pw-old" type="password" autocomplete="current-password" required></div>
    <div class="field"><label>${t("Yangi parol")} (${MIN_PW}+ ${t("belgi")})</label><input class="input" id="pw-new" type="password" autocomplete="new-password" minlength="${MIN_PW}" required></div>
    <div class="field"><label>${t("Yangi parolni takrorlang")}</label><input class="input" id="pw-new2" type="password" autocomplete="new-password" minlength="${MIN_PW}" required></div>
    <div id="pw-err" class="small" style="color:var(--bad);font-weight:600;margin-bottom:10px"></div>
    <button class="btn primary block" id="pw-btn">${t("Saqlash")}</button>
    ${forced ? `<button type="button" class="btn block" style="margin-top:8px" onclick="A.logout()">${t("Chiqish")}</button>` : ""}</form>`;
  forced ? openLocked(html) : openModal(html);
}
async function pwSave(forced) {
  const g = k => document.getElementById(k).value, err = m => { document.getElementById("pw-err").textContent = m; };
  const oldP = g("pw-old"), n1 = g("pw-new"), n2 = g("pw-new2");
  if (n1.length < MIN_PW) return err(t("Parol kamida") + " " + MIN_PW + " " + t("belgi bo'lsin"));
  if (n1 !== n2) return err(t("Parollar bir xil emas"));
  if (n1 === oldP) return err(t("Yangi parol eskisidan farq qilsin"));
  if (/^(12345678|password|qwerty12|11111111)/i.test(n1)) return err(t("Parol juda oddiy"));
  const btn = document.getElementById("pw-btn"); btn.disabled = true;
  try {
    const email = S.session.user.email;
    const chk = await sb.auth.signInWithPassword({ email, password: oldP });
    if (chk.error) { btn.disabled = false; return err(t("Hozirgi parol noto'g'ri")); }
    const up = await sb.auth.updateUser({ password: n1 });
    if (up.error) { btn.disabled = false; return err(errMsg(up.error)); }
    try { await q(sb.rpc("password_changed")); } catch (e) { }
    S.profile.pw_changed_at = new Date().toISOString();
    closeModal(); toast("✅ " + t("Parol o'zgartirildi"), 3500);
    if (forced) afterPwForced();
  } catch (e) { btn.disabled = false; err(errMsg(e)); }
}
function afterPwForced() { loadView(); }

// =====================================================================
//  MENING TABELIM (xodim)
// =====================================================================
S.my = { month: today().slice(0, 7), emp: null, days: null, leaves: null, reqs: null, bal: null, error: "" };
function daysBetween(a, b) { return Math.round((new Date(b + "T00:00:00Z") - new Date(a + "T00:00:00Z")) / 864e5) + 1; }
function balHtml(b) {
  if (!b) return "";
  const lowCls = b.remaining <= 3 ? "warn" : "ok";
  return `<span class="chip ${lowCls}">🏖️ ${t("Ta'til qoldig'i")}: <b>${b.remaining}</b> / ${b.quota} ${t("kun")}</span>${b.pending ? ` <span class="muted small">(${b.pending} ${t("kun kutilmoqda")})</span>` : ""}`;
}
async function loadMy() {
  const M = S.my; M.days = null; M.error = ""; rerenderView();
  try {
    const [emp, days, leaves, reqs] = await Promise.all([
      q(sb.rpc("my_employee")), q(sb.rpc("my_month", { p_month: M.month + "-01" })),
      q(sb.rpc("my_leaves")), q(sb.rpc("my_requests"))
    ]);
    M.emp = (emp || [])[0] || null; M.days = days || []; M.leaves = leaves || []; M.reqs = reqs || [];
    M.bal = null;
    if (M.emp) { try { M.bal = ((await q(sb.rpc("leave_balances", { p_employees: [M.emp.id] }))) || [])[0] || null; } catch (e) { } }
  } catch (e) { M.days = []; M.leaves = []; M.reqs = []; M.error = /my_employee|schema cache/i.test(String(e.message || e)) ? t("Avval 17_xavfsizlik_zaxira_sorovlar.sql ni ishga tushiring") : errMsg(e); }
  rerenderView();
}
function myMonth(d) { S.my.month = shiftMonth(S.my.month, d); loadMy(); }
const REQ_ST = { pending: ["Kutilmoqda", "warn"], approved: ["Tasdiqlandi", "ok"], rejected: ["Rad etildi", "bad"], cancelled: ["Bekor qilindi", "grey"] };
function reqRange(r) { return disp(r.date_from) + (r.date_to !== r.date_from ? " – " + disp(r.date_to) : ""); }
function renderMy() {
  const M = S.my;
  const head = `<div class="page-head"><div><h1>${t("Mening tabelim")}</h1><div class="sub">${M.emp ? esc(M.emp.full_name) + " · " + esc(M.emp.tabel) + " · " + esc(M.emp.section_name || "") : ""}</div></div>
    <button class="btn primary" onclick="A.reqForm()">+ ${t("So'rov yuborish")}</button></div>`;
  if (M.days === null) return head + `<div class="spinner"></div>`;
  if (M.error) return head + `<div class="card empty">${esc(M.error)}</div>`;
  if (!M.emp) return head + `<div class="card empty">${t("Sizga xodim ma'lumoti biriktirilmagan. Administratorga murojaat qiling.")}</div>`;
  let pres = 0, late = 0, abs = 0, hrs = 0;
  const wh = Number((S.settings && S.settings.work_hours) || 11);
  M.days.forEach(d => { const rs = S.reasonMap[d.status]; if (!rs) return; if (rs.is_absence) abs++; else { pres++; hrs += Math.max(0, wh - (rs.is_late ? Number(d.late_hours || 0) : 0)); } if (rs.is_late) late++; });
  const mon = `<div class="row" style="justify-content:space-between;margin-bottom:12px"><button class="btn" onclick="A.myMonth(-1)">‹</button><b>${monthName(M.month)}</b><button class="btn" onclick="A.myMonth(1)"${M.month >= today().slice(0, 7) ? " disabled" : ""}>›</button></div>`;
  const kp = `<div class="kpis"><div class="kpi ok"><div class="v">${pres}</div><div class="l">${t("Keldi")}</div></div><div class="kpi warn"><div class="v">${late}</div><div class="l">${t("Kechikdi")}</div></div>
    <div class="kpi bad"><div class="v">${abs}</div><div class="l">${t("Kelmadi")}</div></div><div class="kpi brand"><div class="v">${Math.round(hrs)}</div><div class="l">${t("Ishlagan soat")}</div></div></div>`;
  const dayList = M.days.length ? `<div class="emp-list">${M.days.map(d => { const rs = S.reasonMap[d.status]; return `<div class="emp${rs && rs.is_late ? " late" : rs && rs.is_absence ? " absent" : ""}">
      <span class="tab">${disp(d.date).slice(0, 5)}</span><span class="nm">${["Yak", "Dush", "Sesh", "Chor", "Pay", "Jum", "Shan"][weekday(d.date)]}${d.is_help ? ` <span class="chip warn">🆘 ${t("yordam")}</span>` : ""}${d.shift_time === "tungi" ? ` <span class="chip brand">🌙</span>` : ""}</span>
      <span class="pill" style="background:${rColor(d.status)}">${esc(d.status === "K" ? "✓ " + t("Keldi") : d.status === "VAQT" ? "⏱ " + (d.late_hours || "") + " " + t("soat") : rName(d.status))}</span></div>`; }).join("")}</div>`
    : `<div class="empty">${t("Bu oy uchun tasdiqlangan davomat yo'q")}</div>`;
  const lv = (M.leaves || []).length ? M.leaves.map(l => `<div class="row" style="justify-content:space-between;padding:7px 0;border-top:1px solid var(--line-soft)"><span><span class="code" style="background:${rColor(l.reason_code)}">${esc(l.reason_code)}</span> ${esc(rName(l.reason_code))}</span><span class="muted small">${disp(l.date_from)} – ${disp(l.date_to)}</span></div>`).join("")
    : `<div class="muted small">${t("Hozircha yozuv yo'q")}</div>`;
  const rq = (M.reqs || []).length ? M.reqs.map(r => `<div style="padding:9px 0;border-top:1px solid var(--line-soft)">
      <div class="row" style="justify-content:space-between"><b>${r.kind === "tatil" ? "🏖️ " + t("Ta'til") + " · " + esc(rName(r.reason_code)) : "🔄 " + t("Smena almashtirish") + (r.with_name ? " · " + esc(r.with_name) : "")}</b><span class="chip ${REQ_ST[r.status][1]}">${t(REQ_ST[r.status][0])}</span></div>
      <div class="muted small">${reqRange(r)}${r.note ? " · " + esc(r.note) : ""}</div>
      ${r.decided_name && r.status !== "pending" && r.status !== "cancelled" ? `<div class="small">👤 ${esc(r.decided_name)}${r.decision_note ? " — " + esc(r.decision_note) : ""}</div>` : ""}
      ${r.status === "pending" ? `<button class="btn sm danger" style="margin-top:6px" onclick="A.reqCancel(${r.id})">${t("Bekor qilish")}</button>` : ""}</div>`).join("")
    : `<div class="muted small">${t("So'rov yuborilmagan")}</div>`;
  return head + `<div class="card">${mon}${kp}<div style="margin-top:12px">${dayList}</div>
    <div class="muted small" style="margin-top:8px">${t("Faqat tasdiqlangan kunlar ko'rinadi.")}</div></div>
    <div class="grid g2"><div class="card"><h2 style="margin-bottom:8px">🏖️ ${t("Ta'tillarim")}</h2>${M.bal ? `<div style="margin-bottom:8px">${balHtml(M.bal)}</div>` : ""}${lv}</div><div class="card"><h2 style="margin-bottom:8px">📨 ${t("So'rovlarim")}</h2>${rq}</div></div>`;
}
async function reqForm() {
  let cands = [];
  try { cands = (await q(sb.rpc("swap_candidates"))) || []; } catch (e) { }
  S.my.cands = cands;
  const reasons = S.reasons.filter(r => r.is_absence && !r.is_unplanned && r.active);
  openModal(modalHead(t("So'rov yuborish")) + `<form onsubmit="event.preventDefault();A.reqSend()">
    ${S.my.bal ? `<div style="margin-bottom:12px">${balHtml(S.my.bal)}</div>` : ""}
    <div class="field"><label>${t("Turi")}</label><select class="input" id="rq-kind" onchange="A.reqKind()"><option value="tatil">🏖️ ${t("Ta'til / dam olish")}</option><option value="almashtirish">🔄 ${t("Smena almashtirish")}</option></select></div>
    <div class="grid g2" style="gap:0 12px">
      <div class="field"><label id="rq-l1">${t("Boshlanishi")}</label><input class="input" type="date" id="rq-from" min="${today()}" value="${addDays(today(), 1)}" required></div>
      <div class="field" id="rq-to-f"><label>${t("Tugashi")}</label><input class="input" type="date" id="rq-to" min="${today()}" value="${addDays(today(), 1)}"></div>
    </div>
    <div class="field" id="rq-reason-f"><label>${t("Sabab")}</label><select class="input" id="rq-reason">${reasons.map(r => `<option value="${esc(r.code)}">${esc(r.code)} — ${esc(rName(r.code))}</option>`).join("")}</select></div>
    <div class="field hidden" id="rq-with-f"><label>${t("Kim bilan almashasiz")}</label><select class="input" id="rq-with"><option value="">—</option>${cands.map(c => `<option value="${c.id}">${esc(c.full_name)} (${esc(c.tabel)}, ${esc(c.shift)})</option>`).join("")}</select></div>
    <div class="field"><label>${t("Izoh (ixtiyoriy)")}</label><input class="input" id="rq-note" maxlength="300" placeholder="${t("masalan: oilaviy sabab")}"></div>
    <button class="btn primary block">${t("Yuborish")}</button></form>`);
}
function reqKind() {
  const sw = document.getElementById("rq-kind").value === "almashtirish";
  document.getElementById("rq-to-f").classList.toggle("hidden", sw);
  document.getElementById("rq-reason-f").classList.toggle("hidden", sw);
  document.getElementById("rq-with-f").classList.toggle("hidden", !sw);
  document.getElementById("rq-l1").textContent = sw ? t("Sana") : t("Boshlanishi");
}
async function reqSend() {
  const g = k => document.getElementById(k).value, kind = g("rq-kind");
  const from = g("rq-from"), to = kind === "tatil" ? g("rq-to") : from;
  if (to < from) { toast(t("Tugash sanasi boshlanishdan oldin bo'lishi mumkin emas")); return; }
  if (kind === "almashtirish" && !g("rq-with")) { toast(t("Kim bilan almashishni tanlang")); return; }
  try {
    await q(sb.rpc("create_request", { p_kind: kind, p_from: from, p_to: to, p_reason: kind === "tatil" ? g("rq-reason") : null, p_with: kind === "almashtirish" ? Number(g("rq-with")) : null, p_note: g("rq-note").trim() || null }));
    closeModal(); toast("📨 " + t("So'rov yuborildi")); loadMy();
  } catch (e) { toast(errMsg(e), 4500); }
}
async function reqCancel(id) {
  if (!(await ask(t("So'rov bekor qilinsinmi?")))) return;
  try { await q(sb.rpc("cancel_request", { p_id: id })); loadMy(); } catch (e) { toast(errMsg(e)); }
}

// =====================================================================
//  SO'ROVLAR (tasdiqlovchi: admin, smena ustasi, usta)
// =====================================================================
S.reqs = { list: null, all: false, error: "" };
const REQ_DECIDERS = ["admin", "usta", "smena_ustasi", "bolinma_boshligi"];
async function loadRequests() {
  S.reqs.list = null; S.reqs.error = ""; rerenderView();
  try {
    S.reqs.list = (await q(sb.rpc("pending_requests", { p_all: S.reqs.all }))) || [];
    await loadTransfers();
    S.reqs.bal = {};
    const ids = [...new Set(S.reqs.list.filter(r => r.kind === "tatil" && r.status === "pending").map(r => r.employee_id))];
    if (ids.length) { try { (await q(sb.rpc("leave_balances", { p_employees: ids }))).forEach(b => S.reqs.bal[b.employee_id] = b); } catch (e) { } }
  }
  catch (e) { S.reqs.list = []; S.reqs.error = /pending_requests|schema cache/i.test(String(e.message || e)) ? t("Avval 17_xavfsizlik_zaxira_sorovlar.sql ni ishga tushiring") : errMsg(e); }
  rerenderView(); loadTaskCounts();
}
function reqAll(v) { S.reqs.all = v; loadRequests(); }
function renderRequests() {
  const R = S.reqs;
  const head = `<div class="page-head"><div><h1>${t("So'rovlar")}</h1><div class="sub">${t("Xodimlarning ta'til va smena almashtirish so'rovlari")}</div></div>
    <div class="seg"><button class="${!R.all ? "on" : ""}" onclick="A.reqAll(false)">${t("Kutilayotgan")}</button><button class="${R.all ? "on" : ""}" onclick="A.reqAll(true)">${t("Hammasi")}</button></div></div>`;
  if (R.list === null) return head + `<div class="spinner"></div>`;
  if (R.error) return head + `<div class="card empty">${esc(R.error)}</div>`;
  const trHtml = trCardsHtml();
  if (!R.list.length) return head + trHtml + (S.tr.list && S.tr.list.length ? "" : `<div class="card empty">${t("Kutilayotgan so'rov yo'q")}</div>`);
  return head + trHtml + (trHtml ? `<h2 style="margin:16px 0 10px">📨 ${t("Xodimlarning so'rovlari")}</h2>` : "") + R.list.map(r => `<div class="card task${r.status === "pending" ? "" : " fin"}">
    <div class="task-top"><span class="chip ${REQ_ST[r.status][1]}">${t(REQ_ST[r.status][0])}</span><span class="chip brand">${r.kind === "tatil" ? "🏖️ " + t("Ta'til") + " · " + esc(rName(r.reason_code)) : "🔄 " + t("Smena almashtirish")}</span></div>
    <div class="task-title">${esc(r.full_name)} <span class="muted small">${esc(r.tabel)} · ${esc(r.section_name || "")}</span></div>
    <div>📅 ${reqRange(r)}${r.with_name ? ` · 🔁 ${esc(r.with_name)}` : ""}</div>
    ${r.note ? `<div class="task-body">${esc(r.note)}</div>` : ""}
    ${reqBalHtml(r)}
    ${r.status === "approved" && r.kind === "almashtirish" && r.date_from >= today() ? `<button class="btn sm" style="margin-top:8px" onclick="A.reqRevert(${r.id})">↩️ ${t("Almashtirishni qaytarish")}</button>` : ""}
    ${r.status === "pending" ? `<div class="row" style="margin-top:12px"><button class="btn primary" onclick="A.reqDecideForm(${r.id},true)">✅ ${t("Tasdiqlash")}</button><button class="btn danger" onclick="A.reqDecideForm(${r.id},false)">❌ ${t("Rad etish")}</button></div>`
      : `<div class="small muted">👤 ${esc(r.decided_name || "")}${r.decision_note ? " — " + esc(r.decision_note) : ""}</div>`}</div>`).join("");
}
function reqBalHtml(r) {
  const b = (S.reqs.bal || {})[r.employee_id];
  if (!b || r.kind !== "tatil" || r.status !== "pending" || !(S.reasonMap[r.reason_code] || {}).is_annual) return "";
  const need = daysBetween(r.date_from, r.date_to), over = need > b.remaining;
  return `<div class="small" style="margin-top:6px">${balHtml(b)} · ${t("so'ralgan")}: ${need} ${t("kun")}${over ? ` <span class="chip bad">⚠️ ${t("qoldiqdan oshadi")}</span>` : ""}</div>`;
}
async function reqRevert(id) {
  if (!(await ask(t("Almashtirish bekor qilinsinmi? Smena grafikka qaytadi.")))) return;
  try { await q(sb.rpc("revert_request", { p_id: id })); toast("↩️ " + t("Qaytarildi")); loadRequests(); } catch (e) { toast(errMsg(e), 4500); }
}
function reqDecideForm(id, ok) {
  openModal(modalHead(ok ? t("So'rovni tasdiqlash") : t("So'rovni rad etish")) + `
    ${ok ? `<div class="banner info" style="margin-bottom:12px">${t("Ta'til so'rovi tasdiqlansa, «Ta'tillar» ro'yxatiga o'zi yoziladi. Smena almashtirish uchun grafikni o'zingiz yangilaysiz.")}</div>` : ""}
    <div class="field"><label>${t("Izoh (ixtiyoriy)")}</label><input class="input" id="rd-note" maxlength="300"></div>
    <button class="btn ${ok ? "primary" : "danger"} block" onclick="A.reqDecide(${id},${ok})">${ok ? "✅ " + t("Tasdiqlash") : "❌ " + t("Rad etish")}</button>`);
}
async function reqDecide(id, ok) {
  try { await q(sb.rpc("decide_request", { p_id: id, p_approve: ok, p_note: (document.getElementById("rd-note").value || "").trim() || null })); closeModal(); toast("✅ " + t("Saqlandi")); loadRequests(); }
  catch (e) { toast(errMsg(e), 4500); }
}

// =====================================================================
//  E'TIBOR PANELI (bosh sahifa)
// =====================================================================
function attentionHtml(D, withEmp, submitted) {
  const items = [], c = S.taskCounts || {};
  if (c.mine_overdue) items.push(["⏰", `${c.mine_overdue} ${t("ta vazifaning muddati o'tgan")}`, "tasks", "bad"]);
  if (c.given_overdue) items.push(["🚨", `${t("Siz buyurgan")} ${c.given_overdue} ${t("ta vazifa kechikmoqda")}`, "tasks", "bad"]);
  if (S.reqCount) items.push(["📨", `${S.reqCount} ${t("ta so'rov javob kutmoqda")}`, "requests", "warn"]);
  const miss = withEmp.length - submitted;
  if (miss > 0 && S.dash.date === today()) items.push(["🏭", `${miss} ${t("ta uchastka davomatni hali topshirmagan")}`, null, "warn"]);
  if (D.st && D.st.length) items.push(["🚨", `${D.st.length} ${t("ta xodim ketma-ket sababsiz kelmagan")}`, null, "bad"]);
  const sf = S.health && S.health.sec && S.health.sec.failed ? S.health.sec.failed.length : 0;
  if (sf) items.push(["🔐", `${sf} ${t("ta hisobga ko'p noto'g'ri parol urinilgan")}`, "users", "bad"]);
  const bk = S.health && S.health.bk;
  if (bk && (!bk.last_external || Date.now() - new Date(bk.last_external).getTime() > 10 * 864e5)) items.push(["☁️", t("Tashqi zaxira ishlamayapti yoki sozlanmagan"), "settings", "warn"]);
  const pw = S.health && S.health.pwReq ? S.health.pwReq.length : 0;
  if (pw) items.push(["🔑", `${pw} ${t("ta parolni tiklash so'rovi")}`, "users", "warn"]);
  if (!items.length) return `<div class="card" style="display:flex;gap:10px;align-items:center"><span style="font-size:22px">✅</span><div><b>${t("Hammasi joyida")}</b><div class="muted small">${t("Diqqat talab qiladigan narsa yo'q")}</div></div></div>`;
  return `<div class="card"><div class="card-head"><h2>🎯 ${t("Diqqat talab qiladi")}</h2></div>${items.map(([ic, tx, go, cls]) =>
    `<div class="row" style="justify-content:space-between;padding:8px 0;border-top:1px solid var(--line-soft)${go ? ";cursor:pointer" : ""}"${go ? ` onclick="A.go('${go}')"` : ""}><span>${ic} ${tx}</span>${go ? `<span class="chip ${cls}">${t("Ko'rish")}</span>` : `<span class="chip ${cls}">!</span>`}</div>`).join("")}</div>`;
}
