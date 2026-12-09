/* DAVOMAT 2027 — Bosh sahifa (dashboard).
   Fayllar index.html'da tartib bilan yuklanadi: core → kirish → davomat → bosh → xodimlar → tabel → tatil_grafik → tuzilma → sozlamalar → main. */
"use strict";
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
  const tot = sum.reduce((a, s) => ({ emp: a.emp + s.employees, mark: a.mark + s.marked, pres: a.pres + s.present, late: a.late + s.late, abs: a.abs + s.absent, slots: a.slots + s.slots, unpl: a.unpl + (s.unplanned || 0) }), { emp: 0, mark: 0, pres: 0, late: 0, abs: 0, slots: 0, unpl: 0 });
  const absz = (u, p) => u + p ? pct(u, u + p) : 0;   // absentizm: rejasiz / (kelgan + rejasiz)
  const withEmp = sum.filter(s => s.employees > 0);
  const submitted = withEmp.filter(s => s.report_status).length;
  const vac = Math.max(0, tot.slots - tot.emp);
  // bo'limlar bo'yicha
  const deps = {}; sum.forEach(s => { const k = s.department_name; deps[k] = deps[k] || { emp: 0, mark: 0, pres: 0, abs: 0, late: 0, unpl: 0 }; ["emp", "mark", "pres", "abs", "late", "unpl"].forEach((f, i) => deps[k][f] += [s.employees, s.marked, s.present, s.absent, s.late, s.unplanned || 0][i]); });
  const rsTotal = D.rs.reduce((a, x) => a + x.cnt, 0);
  return head + `
  <div class="kpis">
    <div class="kpi"><div class="v">${tot.emp}</div><div class="l">${t("Jami xodimlar")}</div></div>
    <div class="kpi ok"><div class="v">${tot.pres}</div><div class="l">${t("Keldi")}</div></div>
    <div class="kpi warn"><div class="v">${tot.late}</div><div class="l">${t("Kechikdi")}</div></div>
    <div class="kpi bad"><div class="v">${tot.abs}</div><div class="l">${t("Kelmadi")}</div></div>
    <div class="kpi brand"><div class="v">${pct(tot.pres, tot.mark)}%</div><div class="l">${t("Davomat")}</div></div>
    <div class="kpi ${absz(tot.unpl, tot.pres) >= 5 ? "bad" : ""}" title="${t("Absentizm = rejasiz yo'qliklar / (kelganlar + rejasiz yo'qliklar).")}"><div class="v">${absz(tot.unpl, tot.pres)}%</div><div class="l">${t("Absentizm")}</div></div>
    <div class="kpi"><div class="v">${submitted}/${withEmp.length}</div><div class="l">${t("Topshirgan uchastkalar")}</div></div>
    <div class="kpi"><div class="v">${vac}</div><div class="l">${t("Vakant o'rinlar")}</div></div>
    ${boardBar(tot.pres - tot.late, tot.late, tot.abs, tot.emp - tot.mark)}
  </div>
  ${attentionHtml(D, withEmp, submitted)}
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
        <div class="muted small" style="margin-top:3px">${d.pres}/${d.mark} · <span style="color:var(--bad)">${t("kelmadi")} ${d.abs}</span> · <span style="color:var(--warn)">${t("kech")} ${d.late}</span> · ${t("abs.")} ${absz(d.unpl, d.pres)}%${d.mark < d.emp ? ` · <span style="color:var(--warn)">${d.emp - d.mark} ${t("belgilanmagan")}</span>` : ""}</div></div>
        <b style="text-align:right;color:${d.mark ? pctColor(p) : "var(--soft)"}">${d.mark ? p + "%" : "—"}</b></div>`; }).join("") || `<div class="empty">${t("Ma'lumot yo'q")}</div>`}</div>
    </div>
    <div class="card"><div class="card-head"><h2>${t("Kelmaslik sabablari")}</h2><span class="muted small">${monthName(S.dash.date.slice(0, 7))}</span></div>
      <div class="bars">${D.rs.map(x => `<div class="b-row"><span><span class="code" style="background:${rColor(x.code)}">${esc(x.code)}</span> ${esc(rName(x.code))}</span>
        <div class="bar"><i style="width:${pct(x.cnt, rsTotal)}%;background:${rColor(x.code)}"></i></div><b style="text-align:right">${x.cnt}</b></div>`).join("") || `<div class="empty">${t("Ma'lumot yo'q")}</div>`}</div>
    </div>
  </div>
  <div class="card chart"><div class="card-head"><h2>${t("Davomat trendi")}</h2><span class="muted small">${t("oxirgi 30 kun")}</span></div>${trendSvg(D.tr, D.from30, S.dash.date)}</div>
  <div class="card"><div class="card-head"><h2>${t("Uchastkalar")}</h2></div>
    <div class="table-wrap"><table><thead><tr><th>${t("Uchastka")}</th><th>${t("Usta")}</th><th class="num">${t("Ro'yxat")}</th><th class="num">${t("Keldi")}</th><th class="num">${t("Kechikdi")}</th><th class="num">${t("Kelmadi")}</th><th class="num">%</th><th class="num" title="${t("Absentizm (rejasiz yo'qliklar)")}">${t("Abs.")} %</th><th class="num">${t("Vakant")}</th><th>${t("Holat")}</th></tr></thead>
    <tbody>${sum.map(s => { const p = pct(s.present, s.marked); return `<tr class="click" onclick="A.openSectionDay(${s.section_id})">
      <td><b>${esc(s.department_name)}</b> · ${esc(s.section_name)}</td><td>${esc(s.usta_name || "—")}</td>
      <td class="num">${s.employees}</td><td class="num">${s.present}</td><td class="num">${s.late}</td><td class="num">${s.absent}</td>
      <td class="num" style="color:${s.marked ? pctColor(p) : "var(--soft)"};font-weight:700">${s.marked ? p + "%" : "—"}</td>
      <td class="num" style="${s.unplanned ? "color:var(--bad);font-weight:700" : ""}">${s.marked ? absz(s.unplanned || 0, s.present) + "%" : "—"}</td>
      <td class="num">${Math.max(0, s.slots - s.employees)}</td>
      <td>${s.report_status === "approved" ? `<span class="chip ok">🔒 ${t("Tasdiqlangan")}</span>` : s.report_status ? `<span class="chip brand">${t("Topshirilgan")}</span>` : s.employees ? `<span class="chip warn">${t("Kutilmoqda")}</span>` : `<span class="chip grey">—</span>`}</td></tr>`; }).join("")}</tbody></table></div>
  </div>`;
}
function dashDate(v) { if (v) { S.dash.date = v; loadDash(); } }
function openSectionDay(id) { S.sectionId = id; S.date = S.dash.date; S.showAll = false; go("mark"); }
