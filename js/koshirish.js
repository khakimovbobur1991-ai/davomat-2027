// Xodimni boshqa uchastka / smenaga ko'chirish: so'rov, ko'p bosqichli tasdiqlash
S.tr = { list: null, targets: null, error: "" };
const TR_ROLES = ["admin", "smena_ustasi", "bolinma_boshligi"];
const TR_STEP = { qabul_usta: "Qabul qiluvchi smena ustasi", chiqish_bolinma: "Chiqayotgan uchastka bo'linma boshlig'i", qabul_bolinma: "Qabul qiluvchi uchastka bo'linma boshlig'i", admin: "Administrator" };
const TR_ST = { pending: ["Kutilmoqda", "warn"], approved: ["Tasdiqlandi", "ok"], rejected: ["Rad etildi", "bad"], cancelled: ["Bekor qilindi", ""] };
const TR_SHIFTS = { "3": ["A", "B", "D"], "2": ["A", "B"], "1": ["C"] };

async function loadTransfers() {
  if (!TR_ROLES.includes(myRole())) { S.tr.list = []; return; }
  try { S.tr.list = (await q(sb.rpc("transfer_list", { p_all: S.reqs.all }))) || []; S.tr.error = ""; }
  catch (e) { S.tr.list = []; S.tr.error = /transfer_list|schema cache/i.test(String(e.message || e)) ? t("Avval 20_xodim_kochirish.sql ni ishga tushiring") : errMsg(e); }
}
function trCardsHtml() {
  const L = S.tr.list || [];
  if (S.tr.error) return `<div class="banner warn" style="margin-bottom:12px">${esc(S.tr.error)}</div>`;
  if (!L.length) return "";
  return `<h2 style="margin:6px 0 10px">🔀 ${t("Xodimni ko'chirish")}</h2>` + L.map(r => `<div class="card task${r.status === "pending" ? "" : " fin"}">
    <div class="task-top"><span class="chip ${TR_ST[r.status][1]}">${t(TR_ST[r.status][0])}</span><span class="chip brand">🔀 ${t("Ko'chirish")}</span><span class="muted small" style="margin-left:auto">${stamp(r.created_at)}</span></div>
    <div class="task-title">${esc(r.full_name)} <span class="muted small">${esc(r.tabel)}</span></div>
    <div class="small">➡️ ${esc(r.from_name || "—")} <b>(${esc(r.from_shift || "—")})</b></div>
    <div class="small">⬅️ ${esc(r.to_name)} <b>(${esc(r.to_shift)})</b></div>
    <div class="muted small">✍️ ${esc(r.requested_name || "")}</div>
    ${r.note ? `<div class="task-body">${esc(r.note)}</div>` : ""}
    <div class="row small" style="gap:6px;margin-top:8px;flex-wrap:wrap">${(r.steps || []).map(s => `<span class="chip ${s.status === "approved" ? "ok" : s.status === "rejected" ? "bad" : "warn"}">${s.status === "approved" ? "✓" : s.status === "rejected" ? "✗" : "⏳"} ${t(TR_STEP[s.step] || s.step)}${s.by ? " · " + esc(s.by) : ""}</span>`).join("")}</div>
    ${r.status === "pending" && r.can_decide ? `<div class="row" style="margin-top:12px"><button class="btn primary" onclick="A.trDecideForm(${r.id},true)">✅ ${t("Tasdiqlash")}</button><button class="btn danger" onclick="A.trDecideForm(${r.id},false)">❌ ${t("Rad etish")}</button></div>` : ""}
    ${r.status === "pending" && r.mine ? `<button class="btn sm" style="margin-top:10px" onclick="A.trCancel(${r.id})">${t("So'rovni bekor qilish")}</button>` : ""}
    ${r.status !== "pending" && r.decision_note ? `<div class="small muted">💬 ${esc(r.decision_note)}</div>` : ""}</div>`).join("");
}
function trDecideForm(id, ok) {
  openModal(modalHead(ok ? t("Ko'chirishni tasdiqlash") : t("Ko'chirishni rad etish")) + `
    <div class="field"><label>${t("Izoh (ixtiyoriy)")}</label><input class="input" id="tr-note" maxlength="300"></div>
    <button class="btn ${ok ? "primary" : "danger"} block" onclick="A.trDecide(${id},${ok})">${ok ? "✅ " + t("Tasdiqlash") : "❌ " + t("Rad etish")}</button>`);
}
async function trDecide(id, ok) {
  try { await q(sb.rpc("decide_transfer", { p_id: id, p_approve: ok, p_note: (document.getElementById("tr-note").value || "").trim() || null })); closeModal(); toast("✅ " + t("Saqlandi")); await refreshEmployees(); loadRequests(); }
  catch (e) { toast(errMsg(e), 4500); }
}
async function trCancel(id) {
  if (!(await ask(t("Ko'chirish so'rovi bekor qilinsinmi?")))) return;
  try { await q(sb.rpc("cancel_transfer", { p_id: id })); toast(t("Bekor qilindi")); loadRequests(); } catch (e) { toast(errMsg(e), 4500); }
}
// Tasdiqlash natijasida xodim ko'chgan bo'lishi mumkin: ro'yxatni yangilaymiz
async function refreshEmployees() {
  try { await loadBase(); } catch (e) { }
}

// ---- so'rov yuborish (smena ustasi)
async function trForm(empId) {
  const e = S.employees.find(x => x.id === empId); if (!e) return;
  try { S.tr.targets = S.tr.targets || (await q(sb.rpc("transfer_targets"))) || []; }
  catch (err) { toast(/transfer_targets|schema cache/i.test(String(err.message || err)) ? t("Avval 20_xodim_kochirish.sql ni ishga tushiring") : errMsg(err), 5000); return; }
  const opts = S.tr.targets.map(s => `<option value="${s.id}" data-g="${esc(s.grafik)}"${s.id === e.section_id ? " disabled" : ""}>${esc(s.label)}</option>`).join("");
  openModal(modalHead(t("Xodimni ko'chirish")) + `
    <div class="muted small" style="margin-bottom:10px"><b>${esc(e.full_name)}</b> · ${esc(e.tabel)}<br>${t("Hozir")}: ${esc(secLabel(secById(e.section_id)))} (${esc(e.shift)})</div>
    <div class="field"><label>${t("Qaysi uchastkaga")}</label><select class="input" id="tr-sec" onchange="A.trShifts()"><option value="">—</option>${opts}</select></div>
    <div class="field"><label>${t("Smena")}</label><select class="input" id="tr-shift"></select></div>
    <div class="field"><label>${t("Sabab / izoh")}</label><input class="input" id="tr-nt" maxlength="300"></div>
    <div class="banner info" style="margin-bottom:12px">${t("So'rov qabul qiluvchi smena ustasi va tegishli bo'linma boshliqlari tasdiqlagandan keyin amalga oshadi.")}</div>
    <button class="btn primary block" onclick="A.trSend(${empId})">${t("So'rov yuborish")}</button>`);
  trShifts();
}
function trShifts() {
  const sel = document.getElementById("tr-sec"), sh = document.getElementById("tr-shift"); if (!sel || !sh) return;
  const g = (sel.selectedOptions[0] || {}).dataset ? sel.selectedOptions[0].dataset.g : "3";
  sh.innerHTML = (TR_SHIFTS[g] || TR_SHIFTS["3"]).map(x => `<option>${x}</option>`).join("");
}
async function trSend(empId) {
  const sec = Number(document.getElementById("tr-sec").value); if (!sec) { toast(t("Uchastkani tanlang")); return; }
  try {
    await q(sb.rpc("create_transfer", { p_employee: empId, p_to_section: sec, p_to_shift: document.getElementById("tr-shift").value, p_note: (document.getElementById("tr-nt").value || "").trim() || null }));
    closeModal(); toast("✅ " + t("So'rov yuborildi")); if (S.view === "requests") loadRequests(); else go("requests");
  } catch (e) { toast(errMsg(e), 4500); }
}
