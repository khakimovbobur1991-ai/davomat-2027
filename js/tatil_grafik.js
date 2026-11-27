/* DAVOMAT 2027 — Ta'tillar va smena grafigi.
   Fayllar index.html'da tartib bilan yuklanadi: core → kirish → davomat → bosh → xodimlar → tabel → tatil_grafik → tuzilma → sozlamalar → main. */
"use strict";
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
    const [rows, pub] = await Promise.all([
      q(sb.from("shift_calendar").select("*").gte("date", m + "-01").lte("date", m + "-" + String(monthDays(m)).padStart(2, "0"))),
      q(sb.rpc("calendar_published_at", { p_month: m + "-01" })).catch(() => null)]);
    S.cal.data = {}; rows.forEach(r => S.cal.data[r.date + "|" + (r.grafik || "3") + "|" + r.shift] = r.shift_time);
    S.cal.published = pub || null;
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
    ${canEditCal() ? `<button class="btn" onclick="A.buildNextMonth('${shiftMonth(m, 1)}')">${t("Keyingi oy grafigini tuzish")}</button><button class="btn primary" onclick="A.patternForm()">${t("Naqsh bilan to'ldirish")}</button>` : ""}</div></div>`;
  if (!S.cal.data) return head + `<div class="spinner"></div>`;
  const days = Array.from({ length: n }, (_, i) => m + "-" + String(i + 1).padStart(2, "0"));
  const filled = CAL_ROWS.reduce((a, [g, sh]) => a + days.filter(d => S.cal.data[d + "|" + g + "|" + sh]).length, 0), need = CAL_ROWS.length * n;
  const pubBar = !canEditCal() ? (S.cal.published ? `<div class="card row small" style="justify-content:space-between"><span>✅ <b>${t("Grafik tayyor")}</b></span><span class="muted">${esc(S.cal.published)}</span></div>` : "")
    : `<div class="card row" style="justify-content:space-between;${filled < need ? "border-color:#efd9a8;background:var(--signal-soft)" : ""}">
      <span>${filled < need ? `<b>${t("Grafik to'liq emas")}</b> <span class="muted small">${filled}/${need} ${t("katak to'ldirilgan")}</span>`
        : S.cal.published ? `✅ <b>${t("Grafik e'lon qilingan")}</b> <span class="muted small">${esc(S.cal.published)}</span>` : `<b>${t("Grafik to'liq. Hammaga xabar yuboring.")}</b>`}</span>
      <button class="btn ${filled < need || S.cal.published ? "" : "primary"}" ${filled < need ? "disabled" : ""} onclick="A.publishCalendar('${m}')">📢 ${t(S.cal.published ? "Qayta xabar yuborish" : "Grafik tayyor — hammaga xabar yuborish")}</button></div>`;
  return head + pubBar + `<div class="table-wrap"><table class="tabel"><thead><tr><th class="name" style="min-width:70px">${t("Smena")}</th>${days.map(d => `<th class="${d === today() ? "today" : weekday(d) === 0 ? "we" : ""}">${Number(d.slice(8))}</th>`).join("")}</tr></thead><tbody>
    ${CAL_ROWS.map(([g, sh], i) => (i === 0 || CAL_ROWS[i - 1][0] !== g ? `<tr><td class="name" colspan="${days.length + 1}" style="background:#f5f7f6"><b>${t(g === "3" ? "3 smenali grafik (UB, PPS1, Cleaning, Tarozibonlar)" : "2 smenali grafik (UA, PPS2)")}</b></td></tr>` : "") + `<tr><td class="name"><b>${sh}</b> <span class="muted small">${g === "3" ? "3" : "2"}</span></td>${days.map(d => { const v = S.cal.data[d + "|" + g + "|" + sh]; const st = v ? CAL_STYLE[v] : null;
      return `<td><div class="shiftcell" style="background:${st ? st[1] : "transparent"};color:${st ? st[2] : "#c4cbc7"}" ${canEditCal() ? `onclick="A.calCycle('${d}','${g}','${sh}')"` : ""}>${st ? st[0] : "·"}</div></td>`; }).join("")}</tr>`).join("")}
  </tbody></table></div>
  <div class="row small muted" style="margin-top:10px">${SUN} ${t("Kunduzgi")} &nbsp; ${MOON} ${t("Tungi")} &nbsp; — ${t("Dam")} &nbsp; · ${t("belgilanmagan (hamma ko'rinadi)")}${canEditCal() ? " &nbsp; | " + t("Katakni bosib o'zgartiring") : ""}</div>`;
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
async function publishCalendar(ym) {
  if (!(await ask(`${monthName(ym)}: ${t("grafik tayyor deb e'lon qilinsinmi? Telegram'ni ulagan barcha foydalanuvchilarga xabar boradi.")}`))) return;
  try {
    const n = await q(sb.rpc("publish_calendar", { p_month: ym + "-01" }));
    toast(`📢 ${t("Xabar yuborildi")}: ${n || 0}`, 4000); loadCalendar();
  } catch (e) { toast(/publish_calendar/.test(e.message) ? t("Avval 13_soat_absentizm_grafik.sql ni ishga tushiring") : errMsg(e), 6000); }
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
