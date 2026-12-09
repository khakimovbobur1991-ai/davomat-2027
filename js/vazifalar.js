/* DAVOMAT 2027 — Vazifalar: bo'lim va bo'linma boshliqlari o'zidan quyidagilarga vazifa buyuradi.
   Fayllar index.html'da tartib bilan yuklanadi: core → kirish → davomat → bosh → xodimlar → tabel → hisobot → vazifalar → tatil_grafik → tuzilma → sozlamalar → main. */
"use strict";
// =====================================================================
//  VAZIFALAR
// =====================================================================
const TASK_CREATORS = ["bolim_boshligi", "bolinma_boshligi"];   // vazifa buyuradiganlar
const TASK_ROLES = [...WORK_ROLES, "tabelchi"];                          // vazifalar sahifasini ko'radiganlar
const TASK_PRIO = { oddiy: ["Oddiy", "grey"], muhim: ["Muhim", "warn"], shoshilinch: ["Shoshilinch", "bad"] };
S.tasks = { tab: "mine", filter: "open", mine: null, given: null, targets: null, q: "", sel: new Set(), error: "", edit: null };
S.taskCounts = null; S.reqCount = 0;
function canAssign() { return TASK_CREATORS.includes(myRole()); }

// ---------- sonlar: menyudagi belgi va bosh banner
async function loadTaskCounts() {
  if (!S.session || !S.profile || !TASK_ROLES.includes(myRole())) return;
  try { const r = await q(sb.rpc("task_counts")); S.taskCounts = Array.isArray(r) ? r[0] : r; } catch (e) { S.taskCounts = null; }
  if (REQ_DECIDERS.includes(myRole())) { try { S.reqCount = Number(await q(sb.rpc("pending_request_count"))) || 0; } catch (e) { S.reqCount = 0; } }
  paintTaskBadge();
}
function navBadgeHtml(v) {
  if (v === "tasks") return taskBadgeHtml();
  if (v === "requests") return `<span class="nbadge warn" data-rb${S.reqCount ? "" : " hidden"}>${S.reqCount || ""}</span>`;
  return "";
}
function taskBadgeHtml() {
  const c = S.taskCounts, n = c ? c.mine_open : 0;
  return `<span class="nbadge${c && c.mine_overdue ? " bad" : ""}" data-tb${n ? "" : " hidden"}>${n || ""}</span>`;
}
function taskBannerHtml() {
  const c = S.taskCounts || {}; if (S.view === "tasks") return "";
  if (S.reqCount && S.view !== "requests" && !c.mine_overdue && !c.mine_new) return `<div class="banner info"><span>📨 ${S.reqCount} ${t("ta so'rov javob kutmoqda")}</span><button class="btn sm" onclick="A.go('requests')">${t("Ko'rish")}</button></div>`;
  let msg = "";
  if (c.mine_overdue) msg = `⏰ ${c.mine_overdue} ${t("ta vazifaning muddati o'tgan")}`;
  else if (c.mine_new) msg = `📌 ${c.mine_new} ${t("ta yangi vazifa")}`;
  else if (c.given_overdue) msg = `🚨 ${t("Siz buyurgan")} ${c.given_overdue} ${t("ta vazifa kechikmoqda")}`;
  if (!msg) return "";
  return `<div class="banner ${c.mine_overdue || (!c.mine_new && c.given_overdue) ? "warn" : "info"}"><span>${msg}</span><button class="btn sm" onclick="A.go('tasks')">${t("Ko'rish")}</button></div>`;
}
function paintTaskBadge() {
  const c = S.taskCounts, n = c ? c.mine_open : 0;
  document.querySelectorAll("[data-tb]").forEach(el => { el.textContent = n || ""; el.hidden = !n; el.classList.toggle("bad", !!(c && c.mine_overdue)); });
  document.querySelectorAll("[data-rb]").forEach(el => { el.textContent = S.reqCount || ""; el.hidden = !S.reqCount; });
  const b = document.getElementById("task-banner"); if (b) b.innerHTML = taskBannerHtml();
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  const now = Date.now(); if (now - (loadTaskCounts._t || 0) < 60000) return;
  loadTaskCounts._t = now; loadTaskCounts();
});

// ---------- ro'yxatni yuklash
async function loadTasks() {
  S.tasks.mine = null; S.tasks.given = null; S.tasks.error = ""; rerenderView();
  try {
    const [m, g] = await Promise.all([
      q(sb.rpc("task_list", { p_scope: "mine" })),
      canAssign() ? q(sb.rpc("task_list", { p_scope: "given" })) : Promise.resolve([])
    ]);
    S.tasks.mine = m || []; S.tasks.given = g || [];
    if (!canAssign() && S.tasks.tab === "given") S.tasks.tab = "mine";
    if (S.tasks.mine.some(x => x.my_status === "new")) q(sb.rpc("task_mark_seen")).then(loadTaskCounts).catch(() => { });
    S.tasks.extra = {};
    const ids = [...new Set([...S.tasks.mine, ...S.tasks.given].map(x => x.id))];
    if (ids.length) { try { (await q(sb.rpc("task_extra", { p_ids: ids }))).forEach(x => S.tasks.extra[x.task_id] = x); } catch (e) { } }
  } catch (e) {
    S.tasks.mine = []; S.tasks.given = [];
    S.tasks.error = /task_list|schema cache|does not exist/i.test(String(e.message || e)) ? t("Avval 16_vazifalar_telegram.sql ni ishga tushiring") : errMsg(e);
  }
  rerenderView(); loadTaskCounts();
}
function taskTab(v) { S.tasks.tab = v; S.tasks.filter = "open"; rerenderView(); }
function taskFilter(v) { S.tasks.filter = v; rerenderView(); }

// ---------- muddat
function taskDeadline(tk) { return new Date(`${tk.due_date}T${(tk.due_time || "23:59").slice(0, 5)}:00+05:00`); }
function taskDue(tk, finished) {
  const hhmm = tk.due_time ? " " + tk.due_time.slice(0, 5) : "";
  const base = disp(tk.due_date) + hhmm;
  if (finished) return { cls: "grey", text: base };
  const diff = taskDeadline(tk) - Date.now(), day = 864e5;
  if (diff < 0) {
    const d = Math.floor(-diff / day), h = Math.max(1, Math.floor(-diff / 36e5));
    return { cls: "bad", od: true, text: `${base} · ${t("muddati o'tgan")}: ${d >= 1 ? d + " " + t("kun") : h + " " + t("soat")}` };
  }
  if (tk.due_date === today()) return { cls: "warn", text: `${t("Bugun")}${hhmm || " " + t("kun oxirigacha")}` };
  if (tk.due_date === addDays(today(), 1)) return { cls: "warn", text: `${t("Ertaga")}${hhmm}` };
  const left = Math.ceil((new Date(tk.due_date + "T00:00:00+05:00") - new Date(today() + "T00:00:00+05:00")) / day);
  return { cls: "ok", text: `${base} · ${left} ${t("kun qoldi")}` };
}
function stamp(ts) {
  if (!ts) return "";
  const d = new Date(new Date(ts).getTime() + 5 * 36e5), z = n => String(n).padStart(2, "0");   // Toshkent vaqti (UTC+5)
  return `${z(d.getUTCDate())}.${z(d.getUTCMonth() + 1)} ${z(d.getUTCHours())}:${z(d.getUTCMinutes())}`;
}
function prioChip(p) { const x = TASK_PRIO[p]; return p === "oddiy" || !x ? "" : `<span class="chip ${x[1]}">${p === "shoshilinch" ? "🔴" : "🟠"} ${t(x[0])}</span>`; }

// ---------- sahifa
function renderTasks() {
  const T = S.tasks;
  const head = `<div class="page-head"><div><h1>${t("Vazifalar")}</h1><div class="sub">${canAssign() ? t("O'zingizdan quyidagi xodimlarga vazifa buyuring va bajarilishini kuzating") : t("Sizga buyurilgan vazifalar")}</div></div>
    ${canAssign() ? `<button class="btn primary" onclick="A.taskForm(null)">+ ${t("Vazifa buyurish")}</button>` : ""}</div>`;
  if (T.mine === null) return head + `<div class="spinner"></div>`;
  if (T.error) return head + `<div class="card empty">${esc(T.error)}</div>`;
  const given = T.tab === "given" && canAssign();
  const c = S.taskCounts;
  const tabs = canAssign() ? `<div class="tabs"><button class="${!given ? "on" : ""}" onclick="A.taskTab('mine')">${t("Menga")}${c && c.mine_open ? ` <span class="chip ${c.mine_overdue ? "bad" : "brand"}">${c.mine_open}</span>` : ""}</button>
    <button class="${given ? "on" : ""}" onclick="A.taskTab('given')">${t("Men buyurgan")}${c && c.given_overdue ? ` <span class="chip bad">${c.given_overdue}</span>` : ""}</button></div>` : "";
  const all = given ? T.given : T.mine;
  const isDone = x => given ? (!x.cancelled && x.assignees.length > 0 && x.assignees.every(a => a.status === "done")) : x.my_status === "done";
  const isOpen = x => !x.cancelled && !isDone(x);
  const list = all.filter(x => T.filter === "open" ? isOpen(x) : T.filter === "done" ? isDone(x) : true);
  const cnt = { open: all.filter(isOpen).length, done: all.filter(isDone).length, all: all.length };
  const seg = `<div class="seg" style="margin-bottom:14px">${[["open", "Faol"], ["done", "Bajarilgan"], ["all", "Hammasi"]].map(([k, l]) =>
    `<button class="${T.filter === k ? "on" : ""}" onclick="A.taskFilter('${k}')">${t(l)} ${cnt[k]}</button>`).join("")}</div>`;
  const body = list.length ? list.map(x => given ? taskCardGiven(x) : taskCardMine(x)).join("")
    : `<div class="card empty">${given ? t("Hozircha vazifa buyurmagansiz") : t("Sizga buyurilgan vazifa yo'q")}</div>`;
  return head + tabs + seg + body;
}
function taskCardMine(x) {
  const done = x.my_status === "done", due = taskDue(x, done || x.cancelled);
  return `<div class="card task${due.od ? " od" : ""}${done || x.cancelled ? " fin" : ""}">
    <div class="task-top">${prioChip(x.priority)}${x.my_status === "new" ? `<span class="chip brand">${t("Yangi")}</span>` : ""}${x.cancelled ? `<span class="chip grey">🚫 ${t("Bekor qilingan")}</span>` : ""}<span class="chip ${due.cls}">⏳ ${esc(due.text)}</span></div>
    <div class="task-title">${esc(x.title)}</div>
    ${x.body ? `<div class="task-body">${esc(x.body)}</div>` : ""}
    <div class="muted small">👤 ${esc(x.creator_name || "—")} · ${stamp(x.created_at)}</div>
    ${threadBtn(x.id)}
    ${done ? `<div class="task-note">✅ ${t("Bajarildi")} ${stamp(x.my_done_at)}${x.my_note ? ` — ${esc(x.my_note)}` : ""}</div>` : ""}
    ${x.cancelled ? "" : `<div class="row" style="margin-top:12px">${done
      ? `<button class="btn sm" onclick="A.taskReopen(${x.id})">↩ ${t("Qayta ochish")}</button>`
      : `<button class="btn primary" onclick="A.taskDoneForm(${x.id})">✅ ${t("Bajardim")}</button>`}</div>`}
  </div>`;
}
function taskCardGiven(x) {
  const n = x.assignees.length, d = x.assignees.filter(a => a.status === "done").length;
  const fin = x.cancelled || (n > 0 && d === n), due = taskDue(x, fin);
  const st = a => a.status === "done" ? `<span class="chip ok">✓ ${stamp(a.done_at)}</span>` : a.status === "seen" ? `<span class="chip warn">👁 ${t("ko'rdi")}</span>` : `<span class="chip grey">● ${t("ko'rmadi")}</span>`;
  return `<div class="card task${due.od ? " od" : ""}${fin ? " fin" : ""}">
    <div class="task-top">${prioChip(x.priority)}${x.cancelled ? `<span class="chip grey">🚫 ${t("Bekor qilingan")}</span>` : `<span class="chip ${d === n && n ? "ok" : "brand"}">${d}/${n} ${t("bajardi")}</span>`}<span class="chip ${due.cls}">⏳ ${esc(due.text)}</span></div>
    <div class="task-title">${esc(x.title)}</div>
    ${x.body ? `<div class="task-body">${esc(x.body)}</div>` : ""}
    ${threadBtn(x.id)}
    <div class="asg">${x.assignees.map(a => `<div class="asg-row"><span>${esc(a.name)}</span>${st(a)}${a.note ? `<div class="muted small asg-note">💬 ${esc(a.note)}</div>` : ""}</div>`).join("")}</div>
    ${x.cancelled ? "" : `<div class="row" style="margin-top:12px"><button class="btn sm" onclick="A.taskForm(${x.id})">✏️ ${t("Tahrirlash")}</button><button class="btn sm danger" onclick="A.taskCancel(${x.id})">🚫 ${t("Bekor qilish")}</button></div>`}
  </div>`;
}

// ---------- ijrochi: bajardim
function taskDoneForm(id) {
  const x = S.tasks.mine.find(v => v.id === id); if (!x) return;
  openModal(modalHead(t("Vazifani bajardim"), esc(x.title)) + `
    <div class="field"><label>${t("Izoh (ixtiyoriy)")}</label><textarea class="input" id="td-note" rows="3" maxlength="1000" placeholder="${t("Nima qilindi, nima topildi...")}"></textarea></div>
    <button class="btn primary block" onclick="A.taskDone(${id})">✅ ${t("Bajardim")}</button>`);
}
async function taskDone(id) {
  const note = (document.getElementById("td-note") || {}).value || "";
  try { await q(sb.rpc("task_set_status", { p_task: id, p_status: "done", p_note: note.trim() || null })); closeModal(); toast("✅ " + t("Bajarildi")); haptic("success"); loadTasks(); }
  catch (e) { toast(errMsg(e), 4000); }
}
async function taskReopen(id) {
  try { await q(sb.rpc("task_set_status", { p_task: id, p_status: "open" })); loadTasks(); } catch (e) { toast(errMsg(e)); }
}
async function taskCancel(id) {
  if (!(await ask(t("Vazifa bekor qilinsinmi? Ijrochilarga xabar boradi.")))) return;
  try { await q(sb.rpc("cancel_task", { p_task: id })); toast(t("Bekor qilindi")); loadTasks(); } catch (e) { toast(errMsg(e)); }
}

// ---------- vazifa buyurish / tahrirlash
async function taskForm(id) {
  const tk = id ? S.tasks.given.find(v => v.id === id) : null;
  if (!tk) {
    if (!S.tasks.targets) {
      try { S.tasks.targets = await q(sb.rpc("task_targets")); } catch (e) { toast(S.tasks.error || errMsg(e), 4500); return; }
    }
    if (!S.tasks.targets.length) { toast(t("O'zingizdan quyida biriktirilgan xodim topilmadi. Administrator uchastkalarni biriktirishi kerak."), 5000); return; }
    S.tasks.sel = new Set(); S.tasks.q = "";
  }
  const td = today();
  openModal(modalHead(tk ? t("Vazifani tahrirlash") : t("Yangi vazifa")) + `
    <form onsubmit="event.preventDefault();A.taskSave(${tk ? tk.id : "null"})">
    <div class="field"><label>${t("Vazifa")}</label><input class="input" id="tk-title" maxlength="200" required placeholder="${t("Qisqa nomi: nima qilish kerak")}" value="${esc(tk ? tk.title : "")}"></div>
    <div class="field"><label>${t("Batafsil (ixtiyoriy)")}</label><textarea class="input" id="tk-body" rows="3" maxlength="2000" placeholder="${t("Izoh, talablar, joy...")}">${esc(tk ? tk.body || "" : "")}</textarea></div>
    <div class="grid g2" style="gap:0 12px">
      <div class="field"><label>${t("Muddat (sana)")}</label><input class="input" type="date" id="tk-date" min="${tk && tk.due_date < td ? tk.due_date : td}" value="${tk ? tk.due_date : addDays(td, 1)}" required></div>
      <div class="field"><label>${t("Soat (ixtiyoriy)")}</label><input class="input" type="time" id="tk-time" value="${tk && tk.due_time ? tk.due_time.slice(0, 5) : ""}"></div>
    </div>
    <div class="row" style="margin:-4px 0 13px;gap:6px">${[[0, "Bugun"], [1, "Ertaga"], [3, "3 kun"], [7, "1 hafta"]].map(([n, l]) => `<button type="button" class="chip-btn" onclick="A.taskQuickDue(${n})">${t(l)}</button>`).join("")}</div>
    <div class="field"><label>${t("Muhimlik")}</label><select class="input" id="tk-prio">${Object.entries(TASK_PRIO).map(([k, v]) => `<option value="${k}"${(tk ? tk.priority : "oddiy") === k ? " selected" : ""}>${t(v[0])}</option>`).join("")}</select></div>
    ${tk ? `<div class="field"><label>${t("Ijrochilar")}</label><div class="muted small">${tk.assignees.map(a => esc(a.name)).join(", ")}</div></div>`
      : `<div class="field"><label>${t("Ijrochilar")} <span id="tk-cnt" class="chip brand">0</span></label>
        <input class="input" placeholder="🔍 ${t("Ism, rol yoki uchastka")}" oninput="A.taskPickFilter(this.value)">
        <div class="row" style="margin-top:6px"><button type="button" class="btn sm" onclick="A.taskPickAll(true)">${t("Ko'rinayotganlarni tanlash")}</button><button type="button" class="btn sm" onclick="A.taskPickAll(false)">${t("Tozalash")}</button></div>
        <div id="tk-list" class="pick-list">${taskPickHtml()}</div></div>`}
    <button class="btn primary block">${tk ? t("Saqlash") : "📌 " + t("Vazifa buyurish")}</button></form>`, true);
  taskCountPaint();
}
function taskQuickDue(n) { const el = document.getElementById("tk-date"); if (el) el.value = addDays(today(), n); }
function taskPickRows() {
  const qq = S.tasks.q.trim().toLowerCase();
  return S.tasks.targets.filter(p => !qq || [p.full_name, t(ROLE_LABEL[p.role] || p.role), p.sections || ""].join(" ").toLowerCase().includes(qq));
}
function taskPickHtml() {
  const rows = taskPickRows(); if (!rows.length) return `<div class="muted small" style="padding:10px">${t("Topilmadi")}</div>`;
  let last = "";
  return rows.map(p => {
    const hdr = p.role !== last ? `<div class="pick-h">${esc(t(ROLE_LABEL[p.role] || p.role))}</div>` : ""; last = p.role;
    return hdr + `<label class="pick-row"><input type="checkbox"${S.tasks.sel.has(p.id) ? " checked" : ""} onchange="A.taskToggle(${jsq(p.id)})">
      <span><b>${esc(p.full_name)}</b>${p.shift ? ` <span class="chip brand">${esc(p.shift)}</span>` : ""}<br><span class="muted small">${esc(p.sections || "—")}</span></span>
      ${p.tg ? "" : `<span class="muted small" title="${t("Telegram ulanmagan — xabar bormaydi, ilovada ko'rinadi")}">✈️✕</span>`}</label>`;
  }).join("");
}
function taskCountPaint() { const el = document.getElementById("tk-cnt"); if (el) el.textContent = S.tasks.sel.size; }
function taskToggle(id) { const s = S.tasks.sel; s.has(id) ? s.delete(id) : s.add(id); taskCountPaint(); }
function taskPickFilter(v) { S.tasks.q = v; const el = document.getElementById("tk-list"); if (el) el.innerHTML = taskPickHtml(); }
function taskPickAll(on) {
  taskPickRows().forEach(p => on ? S.tasks.sel.add(p.id) : S.tasks.sel.delete(p.id));
  const el = document.getElementById("tk-list"); if (el) el.innerHTML = taskPickHtml(); taskCountPaint();
}
async function taskSave(id) {
  const g = k => document.getElementById(k).value;
  const title = g("tk-title").trim(); if (!title) { toast(t("Vazifa matnini kiriting")); return; }
  const p = { p_title: title, p_body: g("tk-body").trim() || null, p_due: g("tk-date"), p_due_time: g("tk-time") || null, p_priority: g("tk-prio") };
  try {
    if (id) await q(sb.rpc("update_task", { p_task: id, ...p }));
    else {
      if (!S.tasks.sel.size) { toast(t("Kamida bitta ijrochini tanlang")); return; }
      await q(sb.rpc("create_task", { ...p, p_assignees: [...S.tasks.sel] }));
    }
    closeModal(); S.tasks.tab = "given"; S.tasks.filter = "open";
    toast("✅ " + (id ? t("Saqlandi") : t("Vazifa buyurildi") + " (" + S.tasks.sel.size + ")"), 3200);
    if (S.view !== "tasks") go("tasks"); else loadTasks();
  } catch (e) { toast(errMsg(e), 4500); }
}

// ---------- izohlar va fayllar
function threadBtn(id) {
  const e = (S.tasks.extra || {})[id] || { comments: 0, files: 0 };
  return `<div style="margin-top:8px"><button class="btn sm" onclick="A.taskThread(${id})">💬 ${e.comments}${e.files ? " · 📎 " + e.files : ""} <span class="muted">${t("Izoh va fayllar")}</span></button></div>`;
}
const FILE_MAX_RAW = 480 * 1024;
async function taskThread(id) {
  const tk = [...(S.tasks.mine || []), ...(S.tasks.given || [])].find(x => x.id === id); if (!tk) return;
  S.tasks.thread = id;
  openModal(modalHead(t("Izoh va fayllar"), esc(tk.title)) + `<div id="th-body"><div class="spinner"></div></div>`, true);
  await taskThreadPaint();
}
async function taskThreadPaint() {
  const id = S.tasks.thread, el = document.getElementById("th-body"); if (!el) return;
  try {
    const [cm, fl] = await Promise.all([q(sb.rpc("task_comments", { p_task: id })), q(sb.rpc("task_files", { p_task: id }))]);
    const tk = [...(S.tasks.mine || []), ...(S.tasks.given || [])].find(x => x.id === id);
    const fin = tk && tk.cancelled;
    el.innerHTML = `
      ${fl.length ? `<div style="margin-bottom:12px">${fl.map(f => `<div class="row" style="justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--line-soft)">
        <a href="javascript:void(0)" onclick="A.taskFileOpen(${f.id})">${f.mime === "application/pdf" ? "📄" : "🖼️"} ${esc(f.name)}</a>
        <span class="muted small">${Math.max(1, Math.round(f.size / 1024))} KB · ${esc(f.uploader_name || "")}${f.mine || (tk && tk.created_by === S.profile.id) || isAdmin() ? ` <a href="javascript:void(0)" onclick="A.taskFileDel(${f.id})" style="color:var(--bad)">✕</a>` : ""}</span></div>`).join("")}</div>` : ""}
      <div class="thread">${cm.length ? cm.map(c => `<div class="th-msg${c.author === S.profile.id ? " me" : ""}"><div class="muted small"><b>${esc(c.author_name || "—")}</b> · ${stamp(c.created_at)}</div><div>${esc(c.body)}</div></div>`).join("") : `<div class="muted small">${t("Hali izoh yo'q")}</div>`}</div>
      ${fin ? "" : `<div class="field" style="margin-top:12px"><textarea class="input" id="th-text" rows="2" maxlength="1000" placeholder="${t("Izoh yozing...")}"></textarea></div>
      <div class="row"><button class="btn primary" onclick="A.taskComment()">${t("Yuborish")}</button>
        <label class="btn">📎 ${t("Rasm yoki PDF")}<input type="file" id="th-file" accept="image/*,application/pdf" style="display:none" onchange="A.taskFilePick(this)"></label></div>
      <div class="muted small" style="margin-top:6px">${t("Rasm avtomatik kichraytiriladi. PDF 450 KB gacha. Bir vazifaga 8 tagacha fayl.")}</div>`}`;
  } catch (e) { el.innerHTML = `<div class="empty">${esc(/task_comments|schema cache/i.test(String(e.message || e)) ? t("Avval 17_xavfsizlik_zaxira_sorovlar.sql ni ishga tushiring") : errMsg(e))}</div>`; }
}
async function taskComment() {
  const el = document.getElementById("th-text"); const v = (el.value || "").trim(); if (!v) return;
  try { await q(sb.rpc("add_task_comment", { p_task: S.tasks.thread, p_body: v })); await taskThreadPaint(); loadTasksExtra(); } catch (e) { toast(errMsg(e), 4000); }
}
async function loadTasksExtra() {
  const ids = [...new Set([...(S.tasks.mine || []), ...(S.tasks.given || [])].map(x => x.id))]; if (!ids.length) return;
  try { S.tasks.extra = {}; (await q(sb.rpc("task_extra", { p_ids: ids }))).forEach(x => S.tasks.extra[x.task_id] = x); rerenderViewKeepModal(); } catch (e) { }
}
function rerenderViewKeepModal() { const el = document.getElementById("view"); if (el) el.innerHTML = renderView(); }
function fileToB64(file) {   // rasmni kichraytirib JPEG qiladi; PDF o'z holicha
  return new Promise((res, rej) => {
    if (file.type === "application/pdf") {
      if (file.size > FILE_MAX_RAW) return rej(new Error(t("PDF juda katta (450 KB gacha)")));
      const r = new FileReader(); r.onload = () => res({ mime: "application/pdf", data: String(r.result).split(",")[1], name: file.name }); r.onerror = () => rej(new Error("o'qib bo'lmadi")); r.readAsDataURL(file); return;
    }
    if (!/^image\//.test(file.type)) return rej(new Error(t("Faqat rasm yoki PDF")));
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, 1280 / Math.max(img.width, img.height)), c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const ctx = c.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      let qlt = 0.75, out = c.toDataURL("image/jpeg", qlt);
      while (out.length * 0.75 > FILE_MAX_RAW && qlt > 0.3) { qlt -= 0.1; out = c.toDataURL("image/jpeg", qlt); }
      if (out.length * 0.75 > FILE_MAX_RAW) return rej(new Error(t("Rasm juda katta")));
      res({ mime: "image/jpeg", data: out.split(",")[1], name: file.name.replace(/\.[^.]+$/, "") + ".jpg" });
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error(t("Rasmni o'qib bo'lmadi"))); };
    img.src = url;
  });
}
async function taskFilePick(inp) {
  const f = inp.files && inp.files[0]; if (!f) return; inp.value = "";
  try {
    toast(t("Yuklanmoqda..."), 5000);
    const x = await fileToB64(f);
    await q(sb.rpc("add_task_file", { p_task: S.tasks.thread, p_name: x.name, p_mime: x.mime, p_data: x.data }));
    toast("✅ " + t("Fayl biriktirildi")); await taskThreadPaint(); loadTasksExtra();
  } catch (e) { toast(errMsg(e), 4500); }
}
async function taskFileOpen(id) {
  try {
    const r = (await q(sb.rpc("task_file", { p_file: id })))[0]; if (!r) return;
    if (r.mime === "application/pdf") {
      const bin = atob(r.data), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([u8], { type: r.mime })); a.download = r.name; document.body.appendChild(a); a.click(); a.remove(); return;
    }
    openModal(modalHead(esc(r.name)) + `<img src="data:${r.mime};base64,${r.data}" alt="" style="max-width:100%;border-radius:8px"><div class="row" style="margin-top:10px"><button class="btn" onclick="A.taskThread(${S.tasks.thread})">‹ ${t("Orqaga")}</button></div>`, true);
  } catch (e) { toast(errMsg(e)); }
}
async function taskFileDel(id) {
  if (!(await ask(t("Fayl o'chirilsinmi?")))) return;
  try { await q(sb.rpc("delete_task_file", { p_file: id })); await taskThreadPaint(); loadTasksExtra(); } catch (e) { toast(errMsg(e)); }
}
