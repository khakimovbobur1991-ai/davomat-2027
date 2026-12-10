/* DAVOMAT 2027 — Xodimlar, taqdirlash va uniforma.
   Fayllar index.html'da tartib bilan yuklanadi: core → kirish → davomat → bosh → xodimlar → tabel → tatil_grafik → tuzilma → sozlamalar → main. */
"use strict";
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
function hasLeaveQuota() { return S.employees.some(x => "leave_quota" in x); }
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
      ${hasLeaveQuota() && isAdmin() ? `<div class="field"><label>${t("Yillik ta'til kunlari")}</label><input class="input" type="number" min="0" max="365" id="ef-quota" value="${e.leave_quota ?? ""}" placeholder="${esc((S.settings && S.settings.annual_leave_days) || "21")} (${t("umumiy")})"></div>` : ""}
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
  if (document.getElementById("ef-quota")) row.leave_quota = v("ef-quota") === "" ? null : Number(v("ef-quota"));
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
            ${myRole() === "smena_ustasi" ? `<button class="btn" onclick="A.trForm(${id})">🔀 ${t("Ko'chirish")}</button>` : ""}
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
