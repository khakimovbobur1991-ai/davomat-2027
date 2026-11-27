/* DAVOMAT 2027 — Oylik tabel va Excel.
   Fayllar index.html'da tartib bilan yuklanadi: core → kirish → davomat → bosh → xodimlar → tabel → tatil_grafik → tuzilma → sozlamalar → main. */
"use strict";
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
    const [rows, early] = await Promise.all([
      fetchAll(() => sb.from("attendance").select("employee_id,date,status,late_hours").gte("date", from).lte("date", to).order("id")),
      fetchAll(() => sb.from("early_leaves").select("*").gte("date", from).lte("date", to).order("id")).catch(() => [])
    ]);
    const byEmp = {}; rows.forEach(r => { (byEmp[r.employee_id] = byEmp[r.employee_id] || {})[r.date] = r; });
    const earlyBy = {}; early.forEach(r => { (earlyBy[r.employee_id] = earlyBy[r.employee_id] || {})[r.date] = r; });
    S.tabel.data = { byEmp, earlyBy };
  } catch (e) { S.tabel.data = { error: errMsg(e) }; }
  rerenderView();
}
function tabelMatrix() {
  const m = S.tabel.month, n = monthDays(m), emps = tabelEmployees(), byEmp = (S.tabel.data && S.tabel.data.byEmp) || {};
  const codes = S.reasons.filter(r => r.code !== "K").map(r => r.code);
  return emps.map(e => {
    const days = []; const c = {}; let worked = 0, lateH = 0, earlyN = 0, earlyH = 0;
    const eb = ((S.tabel.data && S.tabel.data.earlyBy) || {})[e.id] || {};
    Object.values(eb).forEach(x => { earlyN++; earlyH += Number(x.hours) || 0; });
    for (let d = 1; d <= n; d++) {
      const ds = m + "-" + String(d).padStart(2, "0"); const a = (byEmp[e.id] || {})[ds];
      days.push(a ? a.status : "");
      if (a) { c[a.status] = (c[a.status] || 0) + 1; const rs = S.reasonMap[a.status]; if (rs && !rs.is_absence) worked++; lateH += Number(a.late_hours) || 0; }
    }
    return { e, days, c, worked, lateH, codes, earlyN, earlyH, eb };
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
  return head + `<div class="table-wrap" style="max-height:70vh"><table class="tabel"><thead><tr><th class="name">${t("F.I.Sh.")}</th><th>${t("Tabel")}</th>${dayHead}<th>${t("Ish kuni")}</th><th>⏱</th><th title="${t("Erta ketish")}">🚪</th><th>${t("Kelmagan")}</th></tr></thead><tbody>
  ${mx.map(r => `<tr><td class="name"><a href="javascript:void(0)" onclick="A.openEmployee(${r.e.id},'${m}')" style="color:inherit;text-decoration:none"><b>${esc(r.e.full_name)}</b></a></td><td class="muted">${esc(r.e.tabel)}</td>
    ${r.days.map((c, i) => { const ds = m + "-" + String(i + 1).padStart(2, "0"); const el = r.eb[ds]; return `<td class="${ds === today() ? "today" : weekday(ds) === 0 ? "we" : ""}"${el ? ` title="🚪 ${esc(String(el.left_at).slice(0, 5))} · ${esc(el.reason)}"` : ""}>${c ? `<span class="code${el ? " early" : ""}" style="background:${rColor(c)}">${c === "K" ? "✓" : c === "VAQT" ? "⏱" : esc(c)}</span>` : ""}</td>`; }).join("")}
    <td><b>${r.worked}</b></td><td>${r.c.VAQT || ""}</td><td>${r.earlyN ? `${r.earlyN}${r.earlyH ? `<span class="muted small"> / ${r.earlyH}${t("s")}</span>` : ""}` : ""}</td><td style="color:var(--bad);font-weight:700">${Object.entries(r.c).filter(([c]) => S.reasonMap[c] && S.reasonMap[c].is_absence).reduce((s, [, v]) => s + v, 0) || ""}</td></tr>`).join("")}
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
    ...Array.from({ length: n }, (_, i) => String(i + 1)), t("Ish kuni"), t("Kechikish"), t("Kechikish soati"), t("Erta ketish"), t("Erta ketish soati"), ...absCodes, t("Jami kelmagan")];
  const rows = mx.map((r, i) => {
    const s = secById(r.e.section_id), d = s && depById(s.department_id);
    const absTotal = absCodes.reduce((a, c) => a + (r.c[c] || 0), 0);
    return [i + 1, r.e.tabel, r.e.full_name, r.e.position || "", d ? d.name : "", s ? s.name : "", r.e.shift,
      ...r.days.map(c => c === "K" ? "8" : c === "VAQT" ? "8K" : c), r.worked, r.c.VAQT || 0, r.lateH || 0, r.earlyN || 0, r.earlyH || 0, ...absCodes.map(c => r.c[c] || 0), absTotal];
  });
  const legend = [[], [t("Belgilar") + ":"], ["8", t("Keldi")], ["8K", t("Kechikib keldi")], ...S.reasons.filter(r => r.is_absence).map(r => [r.code, rName(r.code)])];
  const title = [[`${t("Davomat tabeli")} — ${monthName(m)}`], []];
  const ws = X.utils.aoa_to_sheet([...title, header, ...rows, ...legend]);
  ws["!cols"] = [{ wch: 4 }, { wch: 8 }, { wch: 30 }, { wch: 16 }, { wch: 10 }, { wch: 14 }, { wch: 6 }, ...Array(n).fill({ wch: 4 }), { wch: 8 }, { wch: 9 }, { wch: 9 }, { wch: 9 }, { wch: 9 }, ...absCodes.map(() => ({ wch: 6 })), { wch: 10 }];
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
