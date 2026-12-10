/* DAVOMAT 2027 — Tuzilma va foydalanuvchilar.
   Fayllar index.html'da tartib bilan yuklanadi: core → kirish → davomat → bosh → xodimlar → tabel → tatil_grafik → tuzilma → sozlamalar → main. */
"use strict";
// =====================================================================
//  TUZILMA: BO'LIMLAR VA UCHASTKALAR
// =====================================================================
function renderStructure() {
  const ustas = S.profiles.filter(p => p.active && p.role === "usta");
  return `<div class="page-head"><div><h1>${t("Tuzilma")}</h1><div class="sub">${t("Bo'limlar, uchastkalar va ularga biriktirilgan ustalar")}</div></div>
    <div class="row"><button class="btn" onclick="A.editDept(null)">+ ${t("Bo'lim")}</button><button class="btn primary" onclick="A.editSection(null)">+ ${t("Uchastka")}</button></div></div>
  ${!ustas.length ? `<div class="banner info">💡 ${t("Ustalarni avval Foydalanuvchilar bo'limida yarating, so'ng ularni uchastkaga biriktiring.")}</div>` : ""}
  ${S.departments.map(d => { const secs = S.sections.filter(s => s.department_id === d.id);
    return `<div class="card"><div class="card-head"><h2>🏭 ${esc(d.name)}</h2><button class="btn sm" onclick="A.editDept(${d.id})">✏️</button></div>
    ${secs.length ? `<div class="table-wrap"><table><thead><tr><th>${t("Uchastka")}</th><th>${t("Usta")}</th><th class="num">${t("Xodimlar")}</th><th class="num">${t("Ish o'rni")}</th><th class="num">${t("Vakant")}</th><th></th></tr></thead><tbody>
    ${secs.map(s => { const n = S.employees.filter(e => e.active && e.section_id === s.id).length;
      return `<tr class="click" onclick="A.editSection(${s.id})"><td><b>${esc(s.name)}</b>${s.active ? "" : ` <span class="chip grey">${t("nofaol")}</span>`}</td>
      <td>${s.usta_id ? esc(profName(s.usta_id)) : `<span class="chip warn">${t("biriktirilmagan")}</span>`}</td><td class="num">${n}</td><td class="num">${s.slots}</td>
      <td class="num">${Math.max(0, s.slots - n)}</td><td class="num">✏️</td></tr>`; }).join("")}</tbody></table></div>` : `<div class="muted">${t("Uchastka yo'q")}</div>`}</div>`; }).join("")
    || `<div class="card empty">${t("Avval bo'lim qo'shing (masalan: UB, PPS1)")}</div>`}`;
}
function editDept(id) {
  const d = id ? depById(id) : { name: "", sort: S.departments.length };
  openModal(modalHead(id ? t("Bo'limni tahrirlash") : t("Yangi bo'lim")) + `<form onsubmit="event.preventDefault();A.saveDept(${id || "null"})">
    <div class="field"><label>${t("Nomi")}</label><input class="input" id="dp-name" value="${esc(d.name)}" required maxlength="60"></div>
    <div class="field"><label>${t("Tartib raqami")}</label><input class="input" type="number" id="dp-sort" value="${d.sort}"></div>
    <div class="row" style="justify-content:space-between">${id ? `<button type="button" class="btn danger" onclick="A.deleteRow('departments',${id})">${t("O'chirish")}</button>` : "<span></span>"}<button class="btn primary">${t("Saqlash")}</button></div></form>`);
}
async function saveDept(id) {
  const row = { name: document.getElementById("dp-name").value.trim(), sort: Number(document.getElementById("dp-sort").value) || 0 };
  try { id ? await q(sb.from("departments").update(row).eq("id", id)) : await q(sb.from("departments").insert(row)); await loadBase(); closeModal(); rerenderView(); toast("✅ " + t("Saqlandi")); }
  catch (e) { toast(errMsg(e)); }
}
function editSection(id) {
  const s = id ? secById(id) : { name: "", department_id: S.departments[0] && S.departments[0].id, usta_id: null, slots: 0, active: true };
  const ustas = S.profiles.filter(p => p.active && (p.role === "usta" || p.id === s.usta_id));
  openModal(modalHead(id ? t("Uchastkani tahrirlash") : t("Yangi uchastka")) + `<form onsubmit="event.preventDefault();A.saveSection(${id || "null"})">
    <div class="field"><label>${t("Bo'lim")}</label><select class="input" id="sc-dep" required>${S.departments.map(d => `<option value="${d.id}"${d.id === s.department_id ? " selected" : ""}>${esc(d.name)}</option>`).join("")}</select></div>
    <div class="field"><label>${t("Uchastka nomi")}</label><input class="input" id="sc-name" value="${esc(s.name)}" required maxlength="60"></div>
    <div class="field"><label>${t("Usta")}</label><select class="input" id="sc-usta"><option value="">— ${t("biriktirilmagan")} —</option>${ustas.map(p => `<option value="${p.id}"${p.id === s.usta_id ? " selected" : ""}>${esc(p.full_name || p.username)} (${esc(p.username)})</option>`).join("")}</select></div>
    <div class="grid g2" style="gap:0 12px">
      <div class="field"><label>${t("Ish o'rinlari soni (shtat)")}</label><input class="input" type="number" min="0" id="sc-slots" value="${s.slots}"></div>
      <div class="field"><label>${t("Smena grafigi")}</label><select class="input" id="sc-grafik">${[["3", "3 smenali"], ["2", "2 smenali"], ["1", "1 smenali (C)"]].map(([v, l]) => `<option value="${v}"${v === (s.grafik || "3") ? " selected" : ""}>${t(l)}</option>`).join("")}</select></div>
    </div>
    <label class="row" style="margin-bottom:14px"><input type="checkbox" id="sc-active"${s.active ? " checked" : ""}> ${t("Faol")}</label>
    <div class="row" style="justify-content:space-between">${id ? `<button type="button" class="btn danger" onclick="A.deleteRow('sections',${id})">${t("O'chirish")}</button>` : "<span></span>"}<button class="btn primary">${t("Saqlash")}</button></div></form>`);
}
async function saveSection(id) {
  const g = k => document.getElementById(k).value;
  const row = { department_id: Number(g("sc-dep")), name: g("sc-name").trim(), usta_id: g("sc-usta") || null, slots: Number(g("sc-slots")) || 0, grafik: g("sc-grafik"), active: document.getElementById("sc-active").checked };
  try { id ? await q(sb.from("sections").update(row).eq("id", id)) : await q(sb.from("sections").insert(row)); await loadBase(); closeModal(); rerenderView(); toast("✅ " + t("Saqlandi")); }
  catch (e) { toast(errMsg(e)); }
}
async function deleteRow(table, id) {
  if (!(await ask(t("O'chirilsinmi?")))) return;
  try { await q(sb.from(table).delete().eq("id", id)); await loadBase(); closeModal(); rerenderView(); toast(t("O'chirildi")); }
  catch (e) { toast(/foreign key|violates/i.test(e.message) ? t("Avval unga bog'langan uchastka yoki xodimlarni ko'chiring") : errMsg(e), 4500); }
}

// =====================================================================
//  FOYDALANUVCHILAR
// =====================================================================
function userScope(p) {
  if (p.role === "admin" || p.role === "bolim_boshligi") return t("Hamma bo'limlar");
  if (p.role === "tabelchi") return t("Hamma bo'limlar (tabel)");
  if (p.role === "viewer") return t("Tasdiqlangan davomat");
  if (p.role === "muhandis") return t("Ofis xodimlari, Tarozibonlar (navbatchilik)");
  if (p.role === "xodim") { const e = empById(p.employee_id); return e ? esc(e.tabel + " — " + e.full_name) : t("Xodim biriktirilmagan"); }
  const ids = ASSIGN_ROLES.includes(p.role) ? (S.profSecs || []).filter(x => x.profile_id === p.id).map(x => x.section_id) : S.sections.filter(s => s.usta_id === p.id).map(s => s.id);
  return ids.map(id => esc(secLabel(secById(id)))).join(", ") || "—";
}
function renderUsers() {
  const roleChip = (r, sh) => `<span class="chip ${ROLE_CHIP[r] || "brand"}">${t(ROLE_LABEL[r] || r)}${SHIFT_ROLES.includes(r) && sh ? " · " + esc(sh) : ""}</span>`;
  return `<div class="page-head"><div><h1>${t("Foydalanuvchilar")}</h1><div class="sub">${t("Har bir rol nimani ko'radi va o'zgartiradi — quyida.")}</div></div>
    <button class="btn primary" onclick="A.newUser()">+ ${t("Foydalanuvchi")}</button></div>
  ${pwRequestsCard()}${securityCard()}
  <div class="card small muted" style="line-height:1.6">${ROLES.map(r => `<div><b>${t(ROLE_LABEL[r])}</b> — ${t(ROLE_HELP[r])}</div>`).join("")}</div>
  <div class="table-wrap"><table><thead><tr><th>${t("F.I.Sh.")}</th><th>${t("Login")}</th><th>${t("Rol")}</th><th>${t("Uchastkalari")}</th><th>${t("Telefon")}</th><th>${t("Oxirgi kirish")}</th><th></th></tr></thead><tbody>
  ${S.profiles.map(p => `<tr class="click" onclick="A.editUser('${p.id}')"><td><b>${esc(p.full_name || "—")}</b>${p.tg_chat_id ? ` <span class="tg-dot" title="${t("Telegram ulangan")}">${icon("tg")}</span>` : ""}${p.active ? "" : ` <span class="chip grey">${t("bloklangan")}</span>`}</td><td class="muted">${esc(p.username)}</td>
    <td>${roleChip(p.role, p.shift)}</td><td class="small" style="white-space:normal;max-width:440px">${userScope(p)}</td><td>${esc(p.phone || "")}</td><td class="small muted">${p.last_login_at ? stamp(p.last_login_at) : "—"}</td><td>✏️</td></tr>`).join("")}
  </tbody></table></div>`;
}
function pwRequestsCard() {
  const list = (S.health && S.health.pwReq) || [];
  if (!list.length) return "";
  return `<div class="card"><h2 style="margin-bottom:10px">🔑 ${t("Parolni tiklash so'rovlari")}</h2>
    ${list.map(r => { const p = S.profiles.find(x => x.id === r.profile_id) || {}; return `<div class="row" style="justify-content:space-between;padding:8px 0;border-top:1px solid var(--line-soft)">
      <div><b>${esc(p.full_name || p.username || "—")}</b> <span class="muted small">${esc(p.username || "")} · ${new Date(r.created_at).toLocaleString(S.lang === "ru" ? "ru-RU" : "uz-UZ", { timeZone: C.TIMEZONE })}</span></div>
      <div class="row"><button class="btn sm primary" onclick="A.editUser('${r.profile_id}')">${t("Yangi parol berish")}</button><button class="btn sm" onclick="A.pwDone(${r.id})">✓ ${t("Bajarildi")}</button></div></div>`; }).join("")}
    <div class="muted small" style="margin-top:6px">${t("Yangi parolni xodimga shaxsan yoki telefonda ayting.")}</div></div>`;
}
async function pwDone(id) {
  try { await q(sb.from("password_requests").update({ handled_at: new Date().toISOString(), handled_by: S.profile.id }).eq("id", id)); await adminHealth(); }
  catch (e) { toast(errMsg(e)); }
}
const ROLE_HELP = {
  admin: "hamma narsani boshqaradi",
  bolim_boshligi: "hamma bo'limlarni ko'radi va hisobot oladi, o'zgartirmaydi",
  bolinma_boshligi: "biriktirilgan uchastkalarni ko'radi va hisobot oladi, o'zgartirmaydi",
  smena_ustasi: "biriktirilgan smena va uchastkalarda belgilaydi, topshiradi va tasdiqlaydi",
  usta: "o'z uchastkasini belgilaydi va topshiradi",
  muhandis: "navbatchilikda o'zi bilan bir vaqtda ishlayotgan ofis xodimlari va tarozibonlarni belgilaydi",
  tabelchi: "hamma bo'limlarning oylik tabelini ko'radi va Excelga oladi",
  viewer: "faqat tasdiqlangan davomatni sana va smena bo'yicha ko'radi",
  xodim: "faqat o'z davomati, tabeli va ta'tillarini ko'radi; ta'til va smena almashtirish so'rovi yuboradi"
};
// Rol tanlanganda smena va uchastkalar maydonlarini ko'rsatish
function roleFields(pre) {
  const r = document.getElementById(pre + "-role").value;
  document.getElementById(pre + "-shift-f").classList.toggle("hidden", !SHIFT_ROLES.includes(r));
  document.getElementById(pre + "-secs-f").classList.toggle("hidden", !ASSIGN_ROLES.includes(r));
  const ef = document.getElementById(pre + "-emp-f"); if (ef) ef.classList.toggle("hidden", r !== "xodim");
}
// Xodim roli uchun: ro'yxatdan xodim tanlash (tabel — F.I.Sh.)
function empPicker(pre, cur) {
  const e = cur ? empById(cur) : null;
  return `<div class="field hidden" id="${pre}-emp-f"><label>${t("Qaysi xodim")}</label>
    <input class="input" list="${pre}-emps" id="${pre}-emp" placeholder="${t("Ism yoki tabel")}" value="${e ? esc(e.tabel + " — " + e.full_name) : ""}">
    <datalist id="${pre}-emps">${S.employees.filter(x => x.active).map(x => `<option value="${esc(x.tabel + " — " + x.full_name)}">`).join("")}</datalist></div>`;
}
function pickedEmp(pre) { const v = (document.getElementById(pre + "-emp") || {}).value || ""; const e = S.employees.find(x => x.tabel === v.split(" — ")[0].trim()); return e ? e.id : null; }
// Smena ustasi uchun: smena tanlanganda shu smenaning uchastkalarini belgilab berish
function pickShiftSecs(pre) {
  const sh = document.getElementById(pre + "-shift").value;
  if (!sh || document.getElementById(pre + "-role").value !== "smena_ustasi") return;
  document.querySelectorAll(`#${pre}-secs-f input[type=checkbox]`).forEach(c => { const s = secById(c.value); c.checked = !!s && new RegExp("^" + sh + " smena").test(s.name); });
}
function secPicker(pre, selected) {
  const sel = new Set(selected || []);
  const groups = S.departments.map(d => [d, S.sections.filter(s => s.active && s.department_id === d.id).sort((a, b) => a.name.localeCompare(b.name))]).filter(g => g[1].length);
  return `<div class="field ${pre}-secs" id="${pre}-secs-f"><label>${t("Biriktirilgan uchastkalar")}</label>
    <div class="secpick">${groups.map(([d, ss]) => `<div class="secpick-g"><div class="secpick-h">${esc(d.name)}</div>${ss.map(s => `<label><input type="checkbox" value="${s.id}"${sel.has(s.id) ? " checked" : ""}> ${esc(s.name)}</label>`).join("")}</div>`).join("")}</div></div>`;
}
function pickedSecs(pre) { return [...document.querySelectorAll(`#${pre}-secs-f input:checked`)].map(c => Number(c.value)); }
async function saveProfSecs(id, role, ids) {
  await q(sb.from("profile_sections").delete().eq("profile_id", id));
  if (ASSIGN_ROLES.includes(role) && ids.length) await q(sb.from("profile_sections").insert(ids.map(section_id => ({ profile_id: id, section_id }))));
}
function roleOptions(cur) { return ROLES.map(r => `<option value="${r}"${r === cur ? " selected" : ""}>${t(ROLE_LABEL[r])}</option>`).join(""); }
function genPass() { const a = "abcdefghjkmnpqrstuvwxyz23456789"; let s = ""; const r = crypto.getRandomValues(new Uint32Array(10)); r.forEach(x => s += a[x % a.length]); return s; }
function newUser() {
  openModal(modalHead(t("Yangi foydalanuvchi")) + `<form onsubmit="event.preventDefault();A.createUser()">
    <div class="field"><label>${t("F.I.Sh.")}</label><input class="input" id="us-name" required maxlength="80"></div>
    <div class="grid g2" style="gap:0 12px">
      <div class="field"><label>${t("Login")} (${t("lotin harflarda")})</label><input class="input" id="us-login" required pattern="[a-zA-Z0-9_.\\-]{3,32}" autocapitalize="none" placeholder="usta_ub1"></div>
      <div class="field"><label>${t("Parol")}</label><input class="input" id="us-pass" required minlength="8" value="${genPass()}"></div>
      <div class="field"><label>${t("Rol")}</label><select class="input" id="us-role" onchange="A.roleFields('us');A.pickShiftSecs('us')">${roleOptions("usta")}</select></div>
      <div class="field"><label>${t("Telefon")}</label><input class="input" id="us-phone" maxlength="30"></div>
      <div class="field hidden" id="us-shift-f"><label>${t("Smena")}</label><select class="input" id="us-shift" onchange="A.pickShiftSecs('us')"><option>A</option><option>B</option><option>D</option></select></div>
    </div>
    ${empPicker("us", null)}
    ${secPicker("us", [])}
    <div class="muted small" style="margin-bottom:12px">${t("Login va parolni foydalanuvchiga shaxsan bering. Parolni keyin o'zgartirish mumkin.")}</div>
    <button class="btn primary block" id="us-btn">${t("Yaratish")}</button></form>`);
  roleFields("us");
}
async function callAdmin(body) {
  const { data, error } = await sb.functions.invoke("admin-users", { body });
  if (error) {
    let msg = error.message;
    try { const j = await error.context.json(); if (j.error) msg = j.error; } catch (e) { }
    if (/Failed to send|not found|404/i.test(msg)) msg = t("admin-users funksiyasi o'rnatilmagan (README'ga qarang)");
    throw new Error(msg);
  }
  if (data && data.error) throw new Error(data.error);
  return data;
}
async function createUser() {
  const g = k => document.getElementById(k).value.trim();
  const btn = document.getElementById("us-btn"); btn.disabled = true;
  try {
    const role = g("us-role");
    const secs = pickedSecs("us"), empId = role === "xodim" ? pickedEmp("us") : null;
    if (ASSIGN_ROLES.includes(role) && !secs.length) { btn.disabled = false; toast(t("Kamida bitta uchastkani belgilang")); return; }
    if (role === "xodim" && !empId) { btn.disabled = false; toast(t("Ro'yxatdan xodimni tanlang")); return; }
    // admin-users funksiyasi faqat admin/usta/viewer yaratadi — qolganlari usta sifatida yaratilib, keyin rol beriladi
    const res = await callAdmin({ action: "create", username: g("us-login").toLowerCase(), password: g("us-pass"), full_name: g("us-name"), role: ["admin", "usta", "viewer"].includes(role) ? role : "usta", phone: g("us-phone") });
    if (res && res.id) {
      if (!["admin", "usta", "viewer"].includes(role)) await q(sb.from("profiles").update({ role, shift: SHIFT_ROLES.includes(role) ? g("us-shift") : null, employee_id: empId }).eq("id", res.id));
      if (ASSIGN_ROLES.includes(role)) await saveProfSecs(res.id, role, secs);
    }
    const login = g("us-login").toLowerCase(), pass = g("us-pass");
    await loadBase(); rerenderView();
    openModal(modalHead("✅ " + t("Foydalanuvchi yaratildi")) + `<div class="card" style="background:#f5f7f6"><div>${t("Login")}: <b>${esc(login)}</b></div><div>${t("Parol")}: <b>${esc(pass)}</b></div></div>
      <div class="muted small" style="margin-bottom:12px">${t("Bu ma'lumotni foydalanuvchiga bering. Oyna yopilgach parol qayta ko'rsatilmaydi.")}</div>
      <button class="btn primary block" onclick="A.closeModal()">OK</button>`);
  } catch (e) { btn.disabled = false; toast(errMsg(e), 5000); }
}
function editUser(id) {
  const p = S.profiles.find(x => x.id === id); const self = id === S.profile.id;
  openModal(modalHead(esc(p.full_name || p.username), esc(p.username)) + `<form onsubmit="event.preventDefault();A.saveUser('${id}')">
    <div class="field"><label>${t("F.I.Sh.")}</label><input class="input" id="eu-name" value="${esc(p.full_name)}" maxlength="80"></div>
    <div class="grid g2" style="gap:0 12px">
      <div class="field"><label>${t("Rol")}</label><select class="input" id="eu-role" ${self ? "disabled" : ""} onchange="A.roleFields('eu')">${roleOptions(p.role)}</select></div>
      <div class="field"><label>${t("Telefon")}</label><input class="input" id="eu-phone" value="${esc(p.phone || "")}" maxlength="30"></div>
      <div class="field" id="eu-shift-f"><label>${t("Smena")}</label><select class="input" id="eu-shift" ${self ? "disabled" : ""} onchange="A.pickShiftSecs('eu')"><option value="">—</option>${["A", "B", "D"].map(x => `<option${x === p.shift ? " selected" : ""}>${x}</option>`).join("")}</select></div>
    </div>
    ${empPicker("eu", p.employee_id)}
    ${self ? `<div class="hidden" id="eu-secs-f"></div>` : secPicker("eu", (S.profSecs || []).filter(x => x.profile_id === p.id).map(x => x.section_id))}
    <label class="row" style="margin-bottom:14px"><input type="checkbox" id="eu-active"${p.active ? " checked" : ""} ${self ? "disabled" : ""}> ${t("Faol (tizimga kira oladi)")}</label>
    <button class="btn primary block">${t("Saqlash")}</button></form>
    <hr style="border:none;border-top:1px solid var(--line);margin:16px 0">
    <div class="field"><label>${t("Yangi parol")}</label><div class="row"><input class="input" id="eu-pass" style="flex:1" value="${genPass()}" minlength="8"><button class="btn" onclick="A.resetPass('${id}')">${t("Parolni o'zgartirish")}</button></div></div>
    ${!self ? `<button class="btn danger block" onclick="A.deleteUser('${id}')">${t("Foydalanuvchini o'chirish")}</button>` : ""}`);
  roleFields("eu");
}
async function saveUser(id) {
  const row = { full_name: document.getElementById("eu-name").value.trim(), phone: document.getElementById("eu-phone").value.trim() || null };
  const other = id !== S.profile.id; let secs = [];
  if (other) {
    row.role = document.getElementById("eu-role").value; row.active = document.getElementById("eu-active").checked;
    row.shift = SHIFT_ROLES.includes(row.role) ? (document.getElementById("eu-shift").value || null) : null;
    if (SHIFT_ROLES.includes(row.role) && !row.shift) { toast(t("Smenani tanlang")); return; }
    secs = pickedSecs("eu");
    row.employee_id = row.role === "xodim" ? pickedEmp("eu") : null;
    if (row.role === "xodim" && !row.employee_id) { toast(t("Ro'yxatdan xodimni tanlang")); return; }
    if (ASSIGN_ROLES.includes(row.role) && !secs.length) { toast(t("Kamida bitta uchastkani belgilang")); return; }
  }
  try {
    await q(sb.from("profiles").update(row).eq("id", id));
    if (other) await saveProfSecs(id, row.role, secs);
    await loadBase(); closeModal(); rerenderView(); toast("✅ " + t("Saqlandi"));
  }
  catch (e) { toast(errMsg(e)); }
}
async function resetPass(id) {
  const pw = document.getElementById("eu-pass").value.trim();
  try {
    await callAdmin({ action: "set_password", user_id: id, password: pw }); toast(`✅ ${t("Yangi parol")}: ${pw}`, 8000);
    try { await q(sb.rpc("require_pw_change", { p_profile: id })); } catch (e) { }   // foydalanuvchi birinchi kirishda o'zi almashtiradi
    const open = ((S.health && S.health.pwReq) || []).filter(r => r.profile_id === id);
    if (open.length) { try { await q(sb.from("password_requests").update({ handled_at: new Date().toISOString(), handled_by: S.profile.id }).in("id", open.map(r => r.id))); } catch (e) { } adminHealth(); }
  }
  catch (e) { toast(errMsg(e), 5000); }
}
async function deleteUser(id) {
  if (!(await ask(t("Foydalanuvchi butunlay o'chiriladi. Davomat yozuvlari saqlanib qoladi. Davom etasizmi?")))) return;
  try { await callAdmin({ action: "delete", user_id: id }); await loadBase(); closeModal(); rerenderView(); toast(t("O'chirildi")); }
  catch (e) { toast(errMsg(e), 5000); }
}

function securityCard() {
  const s = S.health && S.health.sec; if (!s) return "";
  const failed = s.failed || [], inactive = s.inactive || [];
  if (!failed.length && !inactive.length) return "";
  return `<div class="card"><h2 style="margin-bottom:10px">🔐 ${t("Xavfsizlik")}</h2>
    ${failed.length ? `<div class="small" style="margin-bottom:6px"><b>${t("Oxirgi 7 kunda ko'p noto'g'ri parol kiritilgan hisoblar")}</b></div>
      ${failed.map(x => `<div class="row" style="justify-content:space-between;padding:6px 0;border-top:1px solid var(--line-soft)"><span><b>${esc(x.username)}</b> <span class="muted small">${stamp(x.last_at)}</span></span><span class="chip bad">${x.cnt} ${t("marta")}</span></div>`).join("")}
      <div class="muted small" style="margin:6px 0 10px">${t("Bu hisob egasi bo'lmasa, uning parolini yangilang.")}</div>` : ""}
    ${inactive.length ? `<div class="small" style="margin-bottom:6px"><b>${t("45 kundan beri kirmagan yoki hech kirmagan faol hisoblar")}</b></div>
      <div class="small muted">${inactive.map(x => esc(x.full_name || x.username)).join(", ")}</div>` : ""}
  </div>`;
}
