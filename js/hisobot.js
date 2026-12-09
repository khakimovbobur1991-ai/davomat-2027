/* DAVOMAT 2027 — Hisobotlar: istalgan davr bo'yicha jamlanma va xodimlar reytingi.
   Fayllar index.html'da tartib bilan yuklanadi: core → kirish → davomat → bosh → xodimlar → tabel → hisobot → tatil_grafik → tuzilma → sozlamalar → main. */
"use strict";
// =====================================================================
//  HISOBOTLAR (rahbarlar uchun)
// =====================================================================
const REPORT_ROLES = ["admin", "bolim_boshligi", "bolinma_boshligi", "smena_ustasi", "muhandis", "tabelchi"];
const REP_REFRESH_MS = 60000;      // reyting har daqiqada yangilanadi
let _repTimer = null;

function repPresetRange(p) {
  const td = today(), ym = td.slice(0, 7);
  const wd = (weekday(td) + 6) % 7;   // dushanba = 0
  switch (p) {
    case "today": return [td, td];
    case "yesterday": return [addDays(td, -1), addDays(td, -1)];
    case "week": return [addDays(td, -wd), td];
    case "month": return [ym + "-01", td];
    case "lastmonth": { const m = shiftMonth(ym, -1); return [m + "-01", m + "-" + String(monthDays(m)).padStart(2, "0")]; }
    case "quarter": { const q0 = Math.floor((Number(ym.slice(5)) - 1) / 3) * 3 + 1; return [ym.slice(0, 4) + "-" + String(q0).padStart(2, "0") + "-01", td]; }
    case "year": return [td.slice(0, 4) + "-01-01", td];
    case "d30": return [addDays(td, -29), td];
  }
  return [S.rep.from, S.rep.to];
}
const REP_PRESETS = [["today", "Bugun"], ["yesterday", "Kecha"], ["week", "Shu hafta"], ["month", "Shu oy"], ["lastmonth", "O'tgan oy"], ["d30", "30 kun"], ["quarter", "Chorak"], ["year", "Yil boshidan"]];

function repSecIds() {
  const f = S.rep; const base = isStaff() ? S.sections : visibleSections();
  if (!f.dept && !f.section) return null;
  return base.filter(s => (!f.dept || String(s.department_id) === f.dept) && (!f.section || String(s.id) === f.section)).map(s => s.id);
}
async function loadReports(silent) {
  const f = S.rep;
  if (!silent) { f.data = null; rerenderView(); }
  try {
    const secs = repSecIds();
    const [rows, daily] = await Promise.all([
      q(sb.rpc("period_report", { p_from: f.from, p_to: f.to })),
      q(sb.rpc("period_daily", { p_from: f.from, p_to: f.to, p_sections: secs, p_shift: f.shift || null }))
    ]);
    f.data = { rows: rows || [], daily: daily || [], at: new Date(), key: f.from + "|" + f.to };
  } catch (e) {
    if (silent && f.data && !f.data.error) return;   // fon yangilanishida xato bo'lsa — eski ma'lumot qoladi
    f.data = { error: /period_report|period_daily/.test(e.message || "") ? t("Avval 14_davr_hisobot_reyting.sql ni ishga tushiring") : errMsg(e) };
  }
  if (S.view === "reports") rerenderView();
  repSchedule();
}
// Reyting ochiq turganda har daqiqada jimgina yangilanadi
function repSchedule() {
  clearTimeout(_repTimer);
  if (S.view !== "reports" || S.rep.tab !== "rating") return;
  _repTimer = setTimeout(() => {
    if (S.view !== "reports" || S.rep.tab !== "rating") return;
    if (document.hidden || document.querySelector(".overlay")) return repSchedule();
    const [a, b] = S.rep.preset ? repPresetRange(S.rep.preset) : [S.rep.from, S.rep.to];
    S.rep.from = a; S.rep.to = b;               // "bugun" kabi davrlar yarim tunda o'zi suriladi
    loadReports(true);
  }, REP_REFRESH_MS);
}
function repPreset(p) { const [a, b] = repPresetRange(p); S.rep.preset = p; S.rep.from = a; S.rep.to = b; loadReports(); }
function repRange() {
  const a = document.getElementById("rp-from").value, b = document.getElementById("rp-to").value;
  if (!a || !b) return;
  if (a > b) { toast(t("Boshlanish sanasi tugash sanasidan oldin bo'lsin")); return; }
  S.rep.preset = ""; S.rep.from = a; S.rep.to = b; loadReports();
}
function repFilter(k, v) { S.rep[k] = v; if (k === "dept") S.rep.section = ""; loadReports(); }
function repTab(v) { S.rep.tab = v; rerenderView(); repSchedule(); }
function repSearch(v) {
  S.rep.q = v; const box = document.getElementById("rp-list"); if (box) box.innerHTML = repRatingRows();
}

// Filtrlangan xodim qatorlari
function repRows() {
  const f = S.rep, D = f.data; if (!D || !D.rows) return [];
  const secs = repSecIds(), secSet = secs ? new Set(secs) : null;
  return D.rows.map(r => ({ ...r, e: S.employees.find(e => e.id === r.employee_id) }))
    .filter(r => r.e && (!secSet || secSet.has(r.section_id)) && (!f.shift || (r.e.shift === "K" ? "C" : r.e.shift) === f.shift));
}
const repAbs = (u, p) => u + p ? pct(u, u + p) : 0;
function repSum(list) {
  const s = { emp: 0, marked: 0, present: 0, late: 0, absent: 0, unplanned: 0, early: 0, hours: 0, night: 0, help: 0 };
  list.forEach(r => { if (r.marked) s.emp++; ["marked", "present", "late", "absent", "unplanned", "early", "night", "help"].forEach(k => s[k] += r[k] || 0); s.hours += Number(r.hours) || 0; });
  s.hours = Math.round(s.hours * 10) / 10; return s;
}
// Reyting tartibi: davomat % ↓, rejasiz yo'qlik ↑, kechikish ↑, erta ketish ↑, ishlagan soat ↓
function repRanked() {
  const list = repRows().filter(r => r.marked > 0).map(r => ({ ...r, p: pct(r.present, r.marked), full: r.absent === 0 && r.late === 0 && r.early === 0 }));
  list.sort((a, b) => b.p - a.p || a.unplanned - b.unplanned || a.late - b.late || a.early - b.early || b.hours - a.hours || b.present - a.present || a.e.full_name.localeCompare(b.e.full_name));
  let rank = 0, prev = null;
  list.forEach((r, i) => { const k = [r.p, r.unplanned, r.late, r.early, r.hours, r.present].join("|"); if (k !== prev) { rank = i + 1; prev = k; } r.rank = rank; });
  return list;
}

function renderReports() {
  const f = S.rep;
  const base = isStaff() ? S.sections : visibleSections();
  const deps = S.departments.filter(d => base.some(s => s.department_id === d.id));
  const head = `<div class="page-head"><div><h1>${t("Hisobotlar")}</h1><div class="sub">${disp(f.from)}${f.to !== f.from ? " — " + disp(f.to) : ""}</div></div>
    <div class="row"><button class="btn primary" onclick="A.exportReport()" ${f.data && !f.data.error ? "" : "disabled"}>📊 Excel</button></div></div>
    <div class="card rep-ctl">
      <div class="rep-presets">${REP_PRESETS.map(([k, l]) => `<button class="btn sm${f.preset === k ? " on" : ""}" onclick="A.repPreset('${k}')">${t(l)}</button>`).join("")}</div>
      <div class="row" style="margin-top:10px">
        <label class="small muted">${t("Dan")}</label><input type="date" class="input" id="rp-from" style="width:auto" value="${f.from}" max="${today()}">
        <label class="small muted">${t("Gacha")}</label><input type="date" class="input" id="rp-to" style="width:auto" value="${f.to}">
        <button class="btn" onclick="A.repRange()">${t("Ko'rsatish")}</button>
      </div>
      <div class="row" style="margin-top:10px">
        ${deps.length > 1 ? `<select class="input" style="width:auto" onchange="A.repFilter('dept',this.value)"><option value="">${t("Barcha bo'limlar")}</option>${deps.map(d => `<option value="${d.id}"${String(d.id) === f.dept ? " selected" : ""}>${esc(d.name)}</option>`).join("")}</select>` : ""}
        <select class="input" style="width:auto" onchange="A.repFilter('section',this.value)"><option value="">${t("Barcha uchastkalar")}</option>${base.filter(s => !f.dept || String(s.department_id) === f.dept).map(s => `<option value="${s.id}"${String(s.id) === f.section ? " selected" : ""}>${esc(secLabel(s))}</option>`).join("")}</select>
        <select class="input" style="width:auto" onchange="A.repFilter('shift',this.value)"><option value="">${t("Barcha smenalar")}</option>${["A", "B", "D", "C"].map(x => `<option value="${x}"${f.shift === x ? " selected" : ""}>${x} ${t("smena")}</option>`).join("")}</select>
      </div>
    </div>
    <div class="tabs"><button class="${f.tab !== "rating" ? "on" : ""}" onclick="A.repTab('summary')">📋 ${t("Umumiy hisobot")}</button><button class="${f.tab === "rating" ? "on" : ""}" onclick="A.repTab('rating')">🏆 ${t("Xodimlar reytingi")}</button></div>`;
  if (!f.data) return head + `<div class="spinner"></div>`;
  if (f.data.error) return head + `<div class="card empty">${esc(f.data.error)}</div>`;
  return head + (f.tab === "rating" ? renderRating() : renderSummary());
}

function renderSummary() {
  const f = S.rep, D = f.data, rows = repRows(), T = repSum(rows);
  if (!T.marked) return `<div class="card empty">${t("Bu davr bo'yicha belgilangan davomat yo'q.")}</div>`;
  // bo'limlar va uchastkalar kesimi
  const bySec = {}; rows.forEach(r => { (bySec[r.section_id] = bySec[r.section_id] || []).push(r); });
  const secRows = Object.entries(bySec).map(([id, l]) => ({ s: secById(Number(id)), ...repSum(l) })).filter(x => x.s && x.marked)
    .sort((a, b) => secLabel(a.s).localeCompare(secLabel(b.s)));
  const byDep = {}; secRows.forEach(x => { const d = depById(x.s.department_id); const k = d ? d.name : "—"; const o = byDep[k] = byDep[k] || { emp: 0, marked: 0, present: 0, late: 0, absent: 0, unplanned: 0, early: 0, hours: 0 }; Object.keys(o).forEach(c => o[c] += x[c] || 0); });
  const codes = {}; rows.forEach(r => Object.entries(r.codes || {}).forEach(([c, n]) => { if (c !== "K") codes[c] = (codes[c] || 0) + n; }));
  const codeList = Object.entries(codes).sort((a, b) => b[1] - a[1]); const codeMax = codeList.length ? codeList[0][1] : 1;
  const tr = (n, x) => `<tr><td><b>${n}</b></td><td class="num">${x.emp}</td><td class="num">${x.marked}</td><td class="num">${x.present}</td><td class="num">${x.late}</td><td class="num">${x.absent}</td><td class="num">${x.unplanned}</td>
    <td class="num" style="color:${pctColor(pct(x.present, x.marked))};font-weight:700">${pct(x.present, x.marked)}%</td><td class="num" style="${x.unplanned ? "color:var(--bad);font-weight:700" : ""}">${repAbs(x.unplanned, x.present)}%</td><td class="num">${Math.round(x.hours * 10) / 10}</td></tr>`;
  const thead = (first) => `<thead><tr><th>${first}</th><th class="num">${t("Xodim")}</th><th class="num">${t("Belgilangan")}</th><th class="num">${t("Keldi")}</th><th class="num">${t("Kechikdi")}</th><th class="num">${t("Kelmadi")}</th><th class="num">${t("Rejasiz")}</th><th class="num">${t("Davomat %")}</th><th class="num">${t("Absentizm %")}</th><th class="num">${t("Soat")}</th></tr></thead>`;
  const days = D.daily.length;
  return `<div class="kpis">
      <div class="kpi"><div class="v">${T.emp}</div><div class="l">${t("Xodimlar")}</div></div>
      <div class="kpi"><div class="v">${T.marked}</div><div class="l">${t("Belgilangan kunlar")}</div></div>
      <div class="kpi ok"><div class="v">${T.present}</div><div class="l">${t("Keldi")}</div></div>
      <div class="kpi warn"><div class="v">${T.late}</div><div class="l">${t("Kechikdi")}</div></div>
      <div class="kpi bad"><div class="v">${T.absent}</div><div class="l">${t("Kelmadi")}</div></div>
      <div class="kpi brand"><div class="v">${pct(T.present, T.marked)}%</div><div class="l">${t("Davomat")}</div></div>
      <div class="kpi ${repAbs(T.unplanned, T.present) >= 5 ? "bad" : ""}" title="${t("Absentizm = rejasiz yo'qliklar / (kelganlar + rejasiz yo'qliklar).")}"><div class="v">${repAbs(T.unplanned, T.present)}%</div><div class="l">${t("Absentizm")}</div></div>
      <div class="kpi"><div class="v">${T.hours}</div><div class="l">${t("Ishlagan soat")}</div></div>
      ${T.help ? `<div class="kpi warn" title="${t("Grafik bo'yicha dam kuni ishga chiqqan xodimlar kunlari")}"><div class="v">${T.help}</div><div class="l">🆘 ${t("Yordamga chiqqan kunlar")}</div></div>` : ""}
    </div>
    ${days > 1 ? `<div class="card chart"><div class="card-head"><h2>${t("Davomat trendi")}</h2><span class="muted small">${days} ${t("kun")}</span></div>${trendSvg(D.daily, f.from, f.to)}</div>` : ""}
    <div class="grid g2">
      <div class="card"><div class="card-head"><h2>${t("Kelmaslik sabablari")}</h2></div>
        <div class="bars">${codeList.map(([c, n]) => `<div class="b-row"><span><span class="code" style="background:${rColor(c)}">${esc(c)}</span> ${esc(rName(c))}</span>
          <div class="bar"><i style="width:${Math.round(100 * n / codeMax)}%;background:${rColor(c)}"></i></div><b style="text-align:right">${n}</b></div>`).join("") || `<div class="empty">${t("Ma'lumot yo'q")}</div>`}</div></div>
      <div class="card"><div class="card-head"><h2>${t("Eng yaxshi 5 xodim")}</h2><a href="javascript:void(0)" class="small" onclick="A.repTab('rating')">${t("Butun reyting")} →</a></div>
        ${repRanked().slice(0, 5).map(r => repTopRow(r)).join("") || `<div class="empty">${t("Ma'lumot yo'q")}</div>`}</div>
    </div>
    <div class="card"><div class="card-head"><h2>${t("Bo'limlar")}</h2></div><div class="table-wrap" style="box-shadow:none"><table>${thead(t("Bo'lim"))}<tbody>
      ${Object.entries(byDep).map(([n, x]) => tr(esc(n), x)).join("")}${Object.keys(byDep).length > 1 ? tr(t("Jami"), T) : ""}</tbody></table></div></div>
    <div class="card"><div class="card-head"><h2>${t("Uchastkalar")}</h2></div><div class="table-wrap" style="box-shadow:none"><table>${thead(t("Uchastka"))}<tbody>
      ${secRows.map(x => tr(esc(secLabel(x.s)), x)).join("")}</tbody></table></div></div>`;
}
const MEDALS = ["🥇", "🥈", "🥉"];
function repTopRow(r) {
  return `<div class="row rep-top" onclick="A.openEmployee(${r.e.id})"><span class="rk">${r.rank <= 3 ? MEDALS[r.rank - 1] : r.rank}</span>
    <span style="flex:1;min-width:0"><b>${esc(r.e.full_name)}</b><span class="muted small"> · ${esc(secLabel(secById(r.section_id)))}</span></span>
    <b style="color:${pctColor(r.p)}">${r.p}%</b></div>`;
}

function renderRating() {
  const f = S.rep, list = repRanked();
  if (!list.length) return `<div class="card empty">${t("Bu davr bo'yicha belgilangan davomat yo'q.")}</div>`;
  const full = list.filter(r => r.full).length;
  const at = f.data.at ? f.data.at.toLocaleTimeString(S.lang === "ru" ? "ru-RU" : "uz-UZ", { hour: "2-digit", minute: "2-digit", timeZone: C.TIMEZONE }) : "";
  return `<div class="card row" style="justify-content:space-between">
      <span class="small"><b>${list.length}</b> ${t("xodim")} · <span class="chip ok">⭐ ${t("To'liq davomat")}: ${full}</span></span>
      <span class="muted small">🔄 ${t("Reyting har daqiqada yangilanadi")} · ${t("oxirgi")}: ${at}</span></div>
    <div class="card"><div class="row" style="justify-content:space-between;margin-bottom:10px">
      <input class="input" style="max-width:280px" placeholder="🔍 ${t("Ism yoki tabel raqami")}" value="${esc(f.q || "")}" oninput="A.repSearch(this.value)">
      <span class="muted small hide-m">${t("Tartib: davomat %, keyin kam rejasiz yo'qlik, kam kechikish va erta ketish.")}</span></div>
      <div class="table-wrap" style="box-shadow:none"><table class="rating"><thead><tr><th class="num">#</th><th>${t("F.I.Sh.")}</th><th class="hide-m">${t("Uchastka")}</th><th class="num">${t("Keldi")}</th><th>${t("Davomat")}</th>
        <th class="num hide-m">${t("Kechikdi")}</th><th class="num hide-m">${t("Erta ketish")}</th><th class="num hide-m">${t("Rejasiz")}</th><th class="num hide-m">${t("Soat")}</th></tr></thead>
      <tbody id="rp-list">${repRatingRows(list)}</tbody></table></div></div>`;
}
function repRatingRows(list) {
  list = list || repRanked();
  const qs = (S.rep.q || "").trim().toLowerCase();
  const shown = qs ? list.filter(r => r.e.full_name.toLowerCase().includes(qs) || String(r.e.tabel).toLowerCase().includes(qs)) : list;
  if (!shown.length) return `<tr><td colspan="9" class="empty">${t("Xodim topilmadi")}</td></tr>`;
  return shown.slice(0, 1000).map(r => `<tr class="click${r.rank <= 3 ? " top" : ""}" onclick="A.openEmployee(${r.e.id})">
    <td class="num rk">${r.rank <= 3 ? MEDALS[r.rank - 1] : r.rank}</td>
    <td style="white-space:normal"><b>${esc(r.e.full_name)}</b>${r.full ? ` <span class="chip ok" title="${t("Kelmagan, kechikmagan va erta ketmagan")}">⭐ ${t("To'liq")}</span>` : ""}<div class="muted small">${esc(r.e.tabel)} · ${esc(r.e.shift)} ${t("smena")}<span class="show-m"> · ${esc(secLabel(secById(r.section_id)))}</span></div></td>
    <td class="hide-m small">${esc(secLabel(secById(r.section_id)))}</td>
    <td class="num">${r.present}/${r.marked}</td>
    <td class="rp-pct"><div class="row" style="gap:8px;flex-wrap:nowrap"><div class="bar hide-m" style="flex:1;min-width:50px"><i style="width:${r.p}%;background:${pctColor(r.p)}"></i></div><b style="color:${pctColor(r.p)};min-width:44px;text-align:right">${r.p}%</b></div></td>
    <td class="num hide-m">${r.late || ""}</td><td class="num hide-m">${r.early || ""}</td><td class="num hide-m" style="${r.unplanned ? "color:var(--bad);font-weight:700" : ""}">${r.unplanned || ""}</td><td class="num hide-m">${r.hours}</td></tr>`).join("");
}

async function exportReport() {
  if (TG) {
    if (await ask(t("Telegram ichida Excel faylni yuklab bo'lmaydi. Ilovani brauzerda ochasizmi? U yerda login va parolni bir marta kiritasiz."))) { try { TG.openLink(location.href.split("#")[0]); } catch (e) { } }
    return;
  }
  let X; try { X = await ensureXLSX(); } catch (e) { toast(t("Excel kutubxonasi yuklanmadi")); return; }
  const f = S.rep, rows = repRows(), period = `${disp(f.from)} — ${disp(f.to)}`;
  const head = [t("Xodim"), t("Belgilangan"), t("Keldi"), t("Kechikdi"), t("Kelmadi"), t("Rejasiz yo'qlik"), t("Davomat %"), t("Absentizm %"), t("Ishlagan soat")];
  const line = x => [x.emp, x.marked, x.present, x.late, x.absent, x.unplanned, pct(x.present, x.marked), repAbs(x.unplanned, x.present), Math.round(x.hours * 10) / 10];
  const bySec = {}; rows.forEach(r => { (bySec[r.section_id] = bySec[r.section_id] || []).push(r); });
  const sum = [[`${t("Davomat hisoboti")} — ${period}`], [], [t("Bo'lim"), t("Uchastka"), ...head]];
  Object.entries(bySec).map(([id, l]) => [secById(Number(id)), repSum(l)]).filter(([s, x]) => s && x.marked)
    .sort((a, b) => secLabel(a[0]).localeCompare(secLabel(b[0])))
    .forEach(([s, x]) => { const d = depById(s.department_id); sum.push([d ? d.name : "", s.name, ...line(x)]); });
  sum.push([t("Jami"), "", ...line(repSum(rows))]);
  const wb = X.utils.book_new();
  const ws1 = X.utils.aoa_to_sheet(sum); ws1["!cols"] = [{ wch: 14 }, { wch: 22 }, ...head.map(() => ({ wch: 12 }))];
  X.utils.book_append_sheet(wb, ws1, t("Umumiy"));
  const rk = [[`${t("Xodimlar reytingi")} — ${period}`], [], ["#", t("Tabel"), t("F.I.Sh."), t("Lavozim"), t("Bo'lim"), t("Uchastka"), t("Smena"), t("Belgilangan"), t("Keldi"), t("Davomat %"), t("Kechikdi"), t("Kechikish soati"), t("Erta ketish"), t("Erta ketish soati"), t("Kelmadi"), t("Rejasiz yo'qlik"), t("Tungi smenalar"), t("Ishlagan soat"), t("To'liq davomat")]];
  repRanked().forEach(r => { const s = secById(r.section_id), d = s && depById(s.department_id);
    rk.push([r.rank, r.e.tabel, r.e.full_name, r.e.position || "", d ? d.name : "", s ? s.name : "", r.e.shift, r.marked, r.present, r.p, r.late, Number(r.late_hours) || 0, r.early, Number(r.early_hours) || 0, r.absent, r.unplanned, r.night, Number(r.hours) || 0, r.full ? "✓" : ""]); });
  const ws2 = X.utils.aoa_to_sheet(rk); ws2["!cols"] = [{ wch: 5 }, { wch: 8 }, { wch: 30 }, { wch: 16 }, { wch: 12 }, { wch: 16 }, { wch: 6 }, ...Array(12).fill({ wch: 10 })];
  X.utils.book_append_sheet(wb, ws2, t("Reyting"));
  const daily = [[t("Sana"), t("Belgilangan"), t("Keldi"), t("Kechikdi"), t("Kelmadi"), t("Rejasiz yo'qlik"), t("Davomat %"), t("Absentizm %")]];
  f.data.daily.forEach(d => daily.push([disp(d.date), d.marked, d.present, d.late, d.absent, d.unplanned, pct(d.present, d.marked), repAbs(d.unplanned, d.present)]));
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(daily), t("Kunlik"));
  X.writeFile(wb, `hisobot_${f.from}_${f.to}.xlsx`);
  toast("📊 " + t("Excel fayl yuklab olindi"));
}
