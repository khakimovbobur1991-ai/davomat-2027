/* DAVOMAT 2027 — Davomat belgilash, erta ketish, kuzatuvchi ko'rinishi.
   Fayllar index.html'da tartib bilan yuklanadi: core → kirish → davomat → bosh → xodimlar → tabel → tatil_grafik → tuzilma → sozlamalar → main. */
"use strict";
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
    const [att, lv, rep, cal, early, helpers, swaps] = await Promise.all([
      ids.length ? q(sb.from("attendance").select("*").eq("date", S.date).in("employee_id", ids)) : [],
      ids.length ? q(sb.from("leaves").select("*").lte("date_from", S.date).gte("date_to", S.date).in("employee_id", ids)) : [],
      q(sb.from("day_reports").select("*").eq("section_id", S.sectionId).eq("date", S.date).maybeSingle()),
      q(sb.from("shift_calendar").select("*").eq("date", S.date)),
      ids.length ? q(sb.from("early_leaves").select("*").eq("date", S.date).in("employee_id", ids)).catch(() => []) : [],
      q(sb.rpc("day_helpers", { p_section: S.sectionId, p_date: S.date })).catch(() => []),
      q(sb.rpc("day_swaps", { p_date: S.date })).catch(() => [])
    ]);
    S.day.helpers = helpers || [];
    S.day.swaps = Object.fromEntries((swaps || []).map(x => [x.employee_id, x]));
    S.day.early = Object.fromEntries((early || []).map(x => [x.employee_id, x]));
    const rows = {};
    att.forEach(a => rows[a.employee_id] = { status: a.status, late_hours: a.late_hours, note: a.note || "", shift_time: a.shift_time, updated_at: a.updated_at, help: a.is_help });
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
  const sw = (S.day.swaps || {})[e.id];
  if (sw) return sw.duty !== "dam";   // tasdiqlangan smena almashtirish grafikdan ustun
  if (isMuhandis()) return true;
  const cal = S.day.calendar || {};
  if (!Object.keys(cal).length || e.shift === "K" || e.shift === "C") return true;
  return cal[e.shift] ? cal[e.shift] !== "dam" : true;
}
// Damdagi smenadan yordamga chiqqan: boshqa uchastkaning shu kuni dam olayotgan xodimi bizga yordamga chiqdi.
// Yozuv maxsus funksiyalar orqali o'tadi (xodimning o'z uchastkasi huquqlariga tegilmaydi).
function isHelp(e, r) { return !!(r && r.help); }
async function helpForm() {
  openModal(modalHead("🆘 " + t("Yordamga chiqqan xodim"), `${disp(S.date)} · ${t("shu bo'limning boshqa smenalarida bugun dam olayotganlar")}`) + `<div class="spinner"></div>`);
  try {
    S.day.helpCands = await q(sb.rpc("help_candidates", { p_section: S.sectionId, p_date: S.date }));
  } catch (e) {
    const m = String(e.message || e);
    openModal(modalHead("🆘 " + t("Yordamga chiqqan xodim"), "") + `<div class="empty">${/help_candidates|schema cache/i.test(m) ? t("Avval 15_yordamga_chiqish.sql ni ishga tushiring") : esc(errMsg(e))}</div>`); return;
  }
  const list = S.day.helpCands;
  openModal(modalHead("🆘 " + t("Yordamga chiqqan xodim"), `${disp(S.date)} · ${t("shu bo'limning boshqa smenalarida bugun dam olayotganlar")}`) + (list.length ? `
    <input class="input" id="help-q" placeholder="${t("Ism yoki tabel raqami")}" oninput="A.helpFilter(this.value)" style="margin-bottom:10px">
    <div id="help-list" class="emp-list" style="max-height:50vh;overflow:auto">${helpItems(list, "")}</div>
    <div class="muted small" style="margin-top:10px">${t("Tanlangan xodim «Keldi» deb belgilanadi va shu uchastkaning yordamchilari ro'yxatiga qo'shiladi. Kechikkan bo'lsa, keyin uni bosib kechikish soatini kiriting.")}</div>`
    : `<div class="empty">${t("Hozir yordamga chiqarish mumkin bo'lgan xodim yo'q: boshqa smenalar shu kuni ishda yoki smena grafigi kiritilmagan.")}</div>`));
}
function helpItems(list, qv) {
  const k = String(qv || "").toLowerCase().trim();
  const rows = list.filter(e => !k || e.full_name.toLowerCase().includes(k) || String(e.tabel).toLowerCase().includes(k));
  return rows.length ? rows.map(e => `<div class="emp" onclick="A.addHelper(${e.employee_id})"><span class="sh">${esc(e.shift)}</span><span class="tab">${esc(e.tabel)}</span><span class="nm">${esc(e.full_name)} <span class="muted small">· ${esc(e.section_name)}</span></span><span class="chip grey">${t("dam")}</span></div>`).join("") : `<div class="empty">${t("Xodim topilmadi")}</div>`;
}
function helpFilter(v) { const el = document.getElementById("help-list"); if (el) el.innerHTML = helpItems(S.day.helpCands || [], v); }
async function addHelper(empId, late, note) {
  try {
    await q(sb.rpc("set_help", { p_section: S.sectionId, p_date: S.date, p_employee: empId, p_shift_time: S.shiftTime || "kunduzgi", p_late: late || null, p_note: note || null }));
    haptic("success"); closeModal(); toast("🆘 " + t("Yordamga chiqqan qo'shildi")); loadDay();
  } catch (e) { toast(errMsg(e), 4000); }
}
function helperForm(empId) {
  const h = (S.day.helpers || []).find(x => x.employee_id === empId); if (!h) return;
  openModal(modalHead("🆘 " + esc(h.full_name), `${esc(h.tabel)} · ${esc(h.section_name)}`) + `
    <div class="grid g2">
      <div class="field"><label>⏱ ${t("Kechikish (soat)")}</label><input class="input" id="hp-late" type="number" min="0" max="24" step="0.5" value="${h.late_hours || ""}" placeholder="${t("faqat kechikkanda")}"></div>
      <div class="field"><label>${t("Izoh")}</label><input class="input" id="hp-note" value="${esc(h.note || "")}" maxlength="200"></div>
    </div>
    <div class="row" style="justify-content:space-between">
      <button class="btn danger" onclick="A.removeHelper(${empId})">${t("Olib tashlash")}</button>
      <button class="btn primary" onclick="A.saveHelper(${empId})">${t("Saqlash")}</button>
    </div>`);
}
function saveHelper(empId) {
  const l = document.getElementById("hp-late").value, n = document.getElementById("hp-note").value.trim();
  addHelper(empId, l === "" ? null : Math.max(0, Math.min(24, parseFloat(l))), n);
}
async function removeHelper(empId) {
  try { await q(sb.rpc("remove_help", { p_section: S.sectionId, p_date: S.date, p_employee: empId })); closeModal(); toast(t("O'chirildi")); loadDay(); }
  catch (e) { toast(errMsg(e), 4000); }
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
  emps.forEach(e => { const r = S.day.rows[e.id]; if (!r) { if (isWorkingToday(e)) unmarked++; return; } const rs = S.reasonMap[r.status]; if (!rs) return; if (rs.is_late) late++; if (rs.is_absence) abs++; else pres++; });
  const marked = emps.filter(e => S.day.rows[e.id]).length;
  const vac = Math.max(0, (sec ? sec.slots : 0) - all.length);
  const rep = S.day.report;
  const repBar = rep && rep.status === "approved"
    ? `<div class="status-bar" style="background:var(--ok-soft);color:var(--ok)">${t("Tasdiqlangan")}${profName(rep.approved_by) ? " — " + esc(profName(rep.approved_by)) : ""}
        ${canApprove() ? `<button class="btn sm" onclick="A.approve(false)">${t("Tasdiqni bekor qilish")}</button>` : ""}</div>`
    : rep ? `<div class="status-bar" style="background:var(--brand-soft);color:var(--brand-2)">${t("Topshirilgan")} ${rep.submitted_at ? new Date(rep.submitted_at).toLocaleTimeString(S.lang, { hour: "2-digit", minute: "2-digit" }) : ""}
        ${canApprove() ? `<button class="btn sm ok" onclick="A.approve(true)">✓ ${t("Tasdiqlash")}</button>` : ""}</div>`
      : `<div class="status-bar" style="background:var(--warn-soft);color:#7a4a00">${t("Hali topshirilmagan")}</div>`;

  const qv = (S.day.q || "").trim().toLowerCase();
  const shown = qv ? emps.filter(e => e.full_name.toLowerCase().includes(qv) || String(e.tabel).toLowerCase().includes(qv)) : emps;
  const list = S.day.loading ? `<div class="spinner"></div>` : !emps.length ? `<div class="empty">${t("Bu uchastkada xodim yo'q")}</div>` : !shown.length ? `<div class="empty">${t("Topilmadi")}</div>` :
    `<div class="emp-list">${shown.map(e => {
      const r = S.day.rows[e.id]; const rs = r && S.reasonMap[r.status];
      const cls = !r ? " unmarked" : rs && rs.is_late ? " late" : rs && rs.is_absence ? " absent" : "";
      const lv = S.day.leaves[e.id];
      return `<div class="emp${cls}" onclick="${ro ? `A.openEmployee(${e.id})` : `A.pick(${e.id})`}">
        <span class="sh">${esc(e.shift)}</span><span class="tab">${esc(e.tabel)}</span>
        <span class="nm">${esc(e.full_name)}${lv ? ` <span class="chip brand">🏖️ ${t("reja")}</span>` : ""}${isHelp(e, r) ? ` <span class="chip warn">🆘 ${t("yordam")}</span>` : ""}${(S.day.swaps || {})[e.id] ? ` <span class="chip brand" title="${esc((S.day.swaps[e.id].with_name || "") )}">🔄 ${t("almashgan")}</span>` : ""}${r && r.note ? ` <span class="muted small">· ${esc(r.note)}</span>` : ""}</span>
        ${(S.day.early || {})[e.id] ? `<span class="chip warn el-chip" title="${esc(S.day.early[e.id].reason)}">🚪 ${esc(String(S.day.early[e.id].left_at).slice(0, 5))}${S.day.early[e.id].hours ? ` · −${S.day.early[e.id].hours}${t("s")}` : ""}</span>` : ""}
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
    ${(S.day.helpers || []).length ? `<div class="kpi warn"><div class="v">${S.day.helpers.length}</div><div class="l">🆘 ${t("Yordamga")}</div></div>` : ""}
    ${boardBar(pres - late, late, abs, unmarked)}
  </div>
  ${!ro && unmarked && !(rep && rep.status === "approved") ? `<div class="banner info quick-hint">⚡ ${t("Faqat kelmagan va kechikkanlarni bosib belgilang. Qolganlarni pastdagi tugma bir bosishda «Keldi» qiladi.")}</div>` : ""}
  <div class="card">
    <div class="card-head">
      <h2>${t("Xodimlar")} ${unmarked ? `<span class="chip warn">${unmarked} ${t("belgilanmagan")}</span>` : ""}</h2>
      <div class="row">
        ${hidden ? `<button class="btn sm" onclick="A.toggleAll()">${t("Dam olayotganlarni ko'rsatish")} (${hidden})</button>` : S.showAll ? `<button class="btn sm" onclick="A.toggleAll()">${t("Faqat bugun ishdagilar")}</button>` : ""}
        ${canEarly() ? `<button class="btn sm" onclick="A.earlyForm()">🚪 ${t("Erta ketdi")}</button>` : ""}
        ${!ro && !isMuhandis() ? `<button class="btn sm" onclick="A.helpForm()">🆘 ${t("Yordamga chiqqan")}</button>` : ""}
        ${!ro && unmarked && !(rep && rep.status === "approved") ? `<button class="btn sm" onclick="A.copyYesterday()" title="${t("Kecha kelmagan deb belgilanganlarni (kasallik, ta'til...) bugunga ko'chirish")}">↺ ${t("Kechagidek")}</button>` : ""}
        ${!ro && unmarked ? `<button class="btn sm" onclick="A.allPresent()">✓ ${t("Qolganlar keldi")} (${unmarked})</button>` : ""}
      </div>
    </div>
    ${emps.length > 7 ? `<input class="input" id="mk-q" style="margin-bottom:10px" placeholder="🔍 ${t("Ism yoki tabel")}" value="${esc(S.day.q || "")}" oninput="A.markSearch(this.value)">` : ""}
    ${list}
  </div>
  ${(S.day.helpers || []).length ? `<div class="card"><div class="card-head"><h2>🆘 ${t("Yordamga chiqqanlar")} <span class="chip brand">${S.day.helpers.length}</span></h2></div>
    <div class="emp-list">${S.day.helpers.map(h => `<div class="emp${h.status === "VAQT" ? " late" : ""}" onclick="${ro ? "" : `A.helperForm(${h.employee_id})`}">
      <span class="sh">${esc(h.shift)}</span><span class="tab">${esc(h.tabel)}</span><span class="nm">${esc(h.full_name)} <span class="muted small">· ${esc(h.section_name)}</span>${h.note ? ` <span class="muted small">· ${esc(h.note)}</span>` : ""}</span>
      <span class="pill" style="background:${rColor(h.status)}">${h.status === "VAQT" ? "⏱ " + (h.late_hours ? h.late_hours + " " + t("soat") : t("Kechikdi")) : "✓ " + t("Keldi")}</span></div>`).join("")}</div></div>` : ""}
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
  let P = 0, L = 0, Ab = 0, N = 0, U = 0;
  groups.forEach(g => g.emps.forEach(([e, a]) => { const rs = S.reasonMap[a.status]; N++; if (rs && rs.is_unplanned) U++; if (rs && rs.is_absence) Ab++; else { P++; if (rs && rs.is_late) L++; } }));
  return head + `<div class="kpis">
      <div class="kpi"><div class="v">${N}</div><div class="l">${t("Jami xodimlar")}</div></div>
      <div class="kpi ok"><div class="v">${P}</div><div class="l">${t("Keldi")}</div></div>
      <div class="kpi warn"><div class="v">${L}</div><div class="l">${t("Kechikdi")}</div></div>
      <div class="kpi bad"><div class="v">${Ab}</div><div class="l">${t("Kelmadi")}</div></div>
      <div class="kpi brand"><div class="v">${pct(P, N)}%</div><div class="l">${t("Davomat")}</div></div>
      <div class="kpi" title="${t("Absentizm = rejasiz yo'qliklar / (kelganlar + rejasiz yo'qliklar).")}"><div class="v">${pct(U, P + U)}%</div><div class="l">${t("Absentizm")}</div></div>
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
      <div class="field"><label>${t("Ketgan vaqti")}</label><input class="input" id="el-time" type="time" value="${ex ? String(ex.left_at).slice(0, 5) : nowHM()}" oninput="A.earlyCalc()"></div>
      <div class="field"><label>${t("Ishlanmagan soat")}</label><input class="input" id="el-hours" type="number" min="0" max="24" step="0.5" value="${ex && ex.hours != null ? ex.hours : ""}" placeholder="${t("avtomatik")}"></div>
    </div>
    <div class="field"><label>${t("Sabab")}</label><input class="input" id="el-reason" maxlength="200" value="${esc(ex ? ex.reason : "")}" placeholder="${t("masalan: oilaviy sabab")}"></div>
    <div class="row" style="flex-wrap:wrap;gap:6px;margin:-4px 0 12px">${EARLY_REASONS.map(r => `<button class="chip-btn" onclick="document.getElementById('el-reason').value=${jsq(t(r))}">${esc(t(r))}</button>`).join("")}</div>
    <div class="field"><label>${t("Izoh")}</label><input class="input" id="el-note" maxlength="300" value="${esc(ex && ex.note || "")}" placeholder="${t("kim ruxsat berdi va h.k.")}"></div>
    <div class="muted small" style="margin-bottom:12px">📨 ${t("Saqlangach, tegishli smena ustasiga Telegram orqali xabar boradi.")}</div>
    <div class="row" style="justify-content:space-between">
      ${ex ? `<button class="btn danger" onclick="A.deleteEarly(${ex.id})">${t("O'chirish")}</button>` : "<span></span>"}
      <button class="btn primary" onclick="A.saveEarly()">${t("Saqlash")}</button>
    </div>`);
  if (!e) { const sel = document.getElementById("el-emp"); sel.onchange = () => { const v = +sel.value; if (v && (S.day.early || {})[v]) earlyForm(v); }; }
  document.getElementById("el-hours").dataset.auto = ex && ex.hours != null ? "0" : "1";
  document.getElementById("el-hours").oninput = function () { this.dataset.auto = "0"; };
  loadShiftEnds().then(earlyCalc);
}
async function loadShiftEnds() {
  if (!S.shiftEnds) { try { S.shiftEnds = await q(sb.rpc("shift_end_times")); } catch (e) { S.shiftEnds = { kunduzgi: "20:00", tungi: "08:00" }; } }
  return S.shiftEnds;
}
// Ishlanmagan soat = smena tugashi − ketgan vaqt (tungi smenada yarim tundan o'tishi hisobga olinadi)
function earlyCalc() {
  const h = document.getElementById("el-hours"), tm = document.getElementById("el-time");
  if (!h || !tm || h.dataset.auto !== "1" || !tm.value || !S.shiftEnds) return;
  const end = S.shiftEnds[S.shiftTime === "tungi" ? "tungi" : "kunduzgi"] || "20:00";
  const mins = s => { const [a, b] = s.split(":").map(Number); return a * 60 + b; };
  let d = mins(end) - mins(tm.value); if (d < 0) d += 1440;
  h.value = d > 0 && d < 1440 ? Math.round(d / 30) / 2 : "";
}
async function saveEarly() {
  const emp = +document.getElementById("el-emp").value;
  const left_at = document.getElementById("el-time").value;
  const reason = document.getElementById("el-reason").value.trim();
  const note = document.getElementById("el-note").value.trim() || null;
  const hv = document.getElementById("el-hours").value; const hours = hv === "" ? null : Math.max(0, Math.min(24, parseFloat(hv)));
  if (!emp) return toast(t("Xodimni tanlang"));
  if (!left_at) return toast(t("Ketgan vaqtini kiriting"));
  if (!reason) return toast(t("Sababini kiriting"));
  try {
    const row = await q(sb.from("early_leaves").upsert(Object.assign({ employee_id: emp, date: S.date, left_at, reason, note }, S.noEarlyHours ? {} : { hours }), { onConflict: "employee_id,date" }).select().single());
    S.day.early = S.day.early || {}; S.day.early[emp] = row;
    haptic("success"); closeModal(); toast("🚪 " + t("Saqlandi")); rerenderView();
  } catch (e) {
    // 12-SQL hali ishga tushirilmagan bo'lsa, hours ustuni yo'q — soatsiz qayta urinamiz
    if (!S.noEarlyHours && /hours/.test(errMsg(e))) { S.noEarlyHours = true; return saveEarly(); }
    toast(errMsg(e), 4000);
  }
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
  const all = dayEmployees().filter(e => isWorkingToday(e) || S.day.rows[e.id]);
  let n = 0;
  all.forEach(e => { if (!S.day.rows[e.id]) { S.day.rows[e.id] = { status: "K", late_hours: null, note: "" }; n++; } });
  if (n) S.day.dirty = true;
  return n;
}
function allPresent() { markRestPresent(); haptic("success"); rerenderView(); }
// Bir bosishda: belgilanmaganlar «Keldi» bo'ladi va kun topshiriladi
async function restPresentSubmit() {
  const all = dayEmployees().filter(e => isWorkingToday(e) || S.day.rows[e.id]);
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
    return { date, employee_id: e.id, status: r.status, late_hours: r.status === "VAQT" ? r.late_hours : null, note: r.note || null, shift_time: ((S.day.swaps || {})[e.id] && S.day.swaps[e.id].duty !== "dam") ? S.day.swaps[e.id].duty : S.shiftTime };
  });
  if (submit) {
    const visible = emps.filter(e => isWorkingToday(e) || S.day.rows[e.id]);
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
      // Har bir yozuv uchun serverdagi asl holat (updated_at) saqlanadi — keyin boshqa birov o'zgartirgan bo'lsa, ustidan yozmaymiz
      const base = Object.fromEntries(rows.map(r => [r.employee_id, (S.day.original[r.employee_id] || {}).updated_at || null]));
      const qu = queue(); if (rows.length) qu.push({ type: "upsert", rows, base }); if (submit) qu.push({ type: "submit", section: sec, date });
      setQueue(qu); S.day.dirty = false; toast("📴 " + t("Internet yo'q — telefonda saqlandi, keyin yuboriladi"), 4000); render();
    } else toast(errMsg(e), 4000);
  }
}
async function approve(yes) {
  try { await q(sb.rpc("approve_day", { p_section: S.sectionId, p_date: S.date, p_approve: yes })); toast(yes ? t("Tasdiqlandi") : t("Tasdiq bekor qilindi")); loadDay(); }
  catch (e) { toast(errMsg(e)); }
}

// ---------- qidiruv va «kechagidek»
function markSearch(v) {
  S.day.q = v; rerenderView();
  const el = document.getElementById("mk-q"); if (el) { el.focus(); try { el.setSelectionRange(v.length, v.length); } catch (e) { } }
}
// Kecha kelmagan (kasallik, komandirovka va h.k.) deb belgilangan, bugun hali belgilanmagan xodimlarga o'sha holatni qo'yadi (saqlash tugmasi bosilgunча o'zgarmaydi)
async function copyYesterday() {
  const prev = addDays(S.date, -1), emps = dayEmployees().filter(e => isWorkingToday(e) && !S.day.rows[e.id]);
  if (!emps.length) return;
  try {
    const rows = await q(sb.from("attendance").select("employee_id,status,note").eq("date", prev).in("employee_id", emps.map(e => e.id)));
    let n = 0;
    rows.forEach(r => { const rs = S.reasonMap[r.status]; if (rs && rs.is_absence && !S.day.rows[r.employee_id]) { S.day.rows[r.employee_id] = { status: r.status, late_hours: null, note: r.note || "" }; n++; } });
    if (n) { S.day.dirty = true; rerenderView(); }
    toast(n ? `↺ ${n} ${t("ta xodimga kechagi holat qo'yildi. Tekshirib, saqlang.")}` : t("Kecha kelmagan deb belgilangan xodim yo'q"), 4000);
  } catch (e) { toast(errMsg(e)); }
}
