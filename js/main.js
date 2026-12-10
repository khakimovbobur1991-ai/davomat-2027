/* DAVOMAT 2027 — Ishga tushirish (oxirgi yuklanadi).
   Fayllar index.html'da tartib bilan yuklanadi: core → kirish → davomat → bosh → xodimlar → tabel → tatil_grafik → tuzilma → sozlamalar → main. */
"use strict";
// =====================================================================
//  ISHGA TUSHIRISH
// =====================================================================
window.A = {
  go, setLang, login, logout, openMenu, closeModal, flushQueue,
  pwForm, pwSave, loadMy, myMonth, reqForm, reqKind, reqSend, reqCancel, loadRequests, reqAll, reqDecideForm, reqDecide, reqRevert, taskThread, taskComment, taskFilePick, taskFileOpen, taskFileDel, markSearch, copyYesterday, loadTrend, installApp, trForm, trShifts, trSend, trDecideForm, trDecide, trCancel, stTab, testMonthly, backupServer, backupDownload, tgPanel, tgKind, tgLink, loadTasks, taskTab, taskFilter, taskForm, taskQuickDue, taskToggle, taskPickFilter, taskPickAll, taskSave, taskDoneForm, taskDone, taskReopen, taskCancel, tgNotify, tgTest, tgUnlink, loadSettings, roleFields, pickShiftSecs, readyFilter, editAward, saveAward, deleteAward, editUniform, saveUniform, deleteUniform, setDate, setSection, setShiftTime, toggleAll, allPresent, restPresentSubmit, earlyForm, helpForm, helpFilter, addHelper, helperForm, saveHelper, removeHelper, saveEarly, deleteEarly, earlyCalc, forgotPass, pwDone, backupNow, pick, setStatus, clearStatus, saveDay, approve,
  loadDash, dashDate, openSectionDay,
  empFilter, editEmployee, saveEmployee, deleteEmployee, openEmployee, importEmployees, readImport, runImport,
  tabelMonth, tabelSetMonth, tabelFilter, exportTabel,
  repPreset, repRange, repFilter, repTab, repSearch, exportReport,
  editLeave, saveLeave, deleteLeave,
  calMonth, calCycle, patternForm, applyPattern, buildNextMonth, publishCalendar,
  editDept, saveDept, editSection, saveSection, deleteRow,
  newUser, createUser, editUser, saveUser, resetPass, deleteUser,
  loadAudit, saveSettings, saveToken, findChat, saveTelegram, testReport, testShiftReport, updReason, newReason
};
document.documentElement.lang = S.lang;
window.addEventListener("beforeunload", e => { if (S.view === "mark" && S.day.dirty) { e.preventDefault(); e.returnValue = ""; } });
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => { });

let _lastUid, _authInit = false;
tgInit();
sb.auth.onAuthStateChange((event, session) => {
  S.session = session;
  const uid = session ? session.user.id : null;
  if (_authInit && uid === _lastUid) return;   // token yangilanishi va h.k. — qayta yuklash shart emas
  _authInit = true; _lastUid = uid;
  if (!session) { S.profile = null; S.ready = true; render(); return; }
  setTimeout(afterLogin, 0);   // supabase-js tavsiyasi: callback ichida kutmaslik
});
