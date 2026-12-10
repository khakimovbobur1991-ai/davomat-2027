// Telefonga o'rnatish (PWA): Android'da bir tugma, iPhone'da qadamma-qadam ko'rsatma.
let _installEv = null;
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); _installEv = e; try { rerenderInstall(); } catch (x) { } });
window.addEventListener("appinstalled", () => { _installEv = null; try { localStorage.setItem("davomat_installed", "1"); } catch (x) { } rerenderInstall(); });
function isInstalled() { return (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true; }
function isIOS() { return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1); }
function isMobile() { return /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent) || isIOS(); }
function rerenderInstall() { document.querySelectorAll(".inst-slot").forEach(el => { el.innerHTML = installBtnHtml(); }); }
function installBtnHtml() {
  if (isInstalled()) return "";
  return `<button class="btn block" style="margin-top:10px;justify-content:center;padding:12px" onclick="A.installApp()">📲 ${t("Telefonga o'rnatish")}</button>`;
}
function installSlot() { return `<div class="inst-slot">${installBtnHtml()}</div>`; }
async function installApp() {
  if (_installEv) {
    _installEv.prompt();
    try { await _installEv.userChoice; } catch (e) { }
    _installEv = null; rerenderInstall(); return;
  }
  const ios = isIOS();
  const steps = ios
    ? [t("Saytni Safari brauzerida oching (Telegram yoki boshqa ilova ichidagi brauzerda emas)."), t("Pastdagi «Ulashish» tugmasini bosing (kvadratdan yuqoriga chiqqan strelka)."), t("Ro'yxatni pastga suring va «Bosh ekranga qo'shish» ni tanlang."), t("«Qo'shish» ni bosing. Davomat ikonkasi telefon ekranida paydo bo'ladi.")]
    : [t("Saytni Chrome brauzerida oching (Telegram ichidagi brauzerda emas)."), t("Yuqori o'ngdagi uch nuqta ⋮ tugmasini bosing."), t("«Ilovani o'rnatish» yoki «Bosh ekranga qo'shish» ni tanlang."), t("«O'rnatish» ni bosing. Davomat ikonkasi telefon ekranida paydo bo'ladi.")];
  openModal(modalHead(t("Telefonga o'rnatish")) +
    `<div class="muted small" style="margin-bottom:10px">${t("O'rnatilgach ilova alohida ikonka bilan, to'liq ekranda ochiladi, sayt manzilini qidirish shart emas.")}</div>
     <ol style="padding-left:20px;line-height:1.7">${steps.map(s => `<li>${s}</li>`).join("")}</ol>
     <div class="muted small" style="margin-top:10px">${t("Telefon turi")}: ${ios ? "iPhone / iPad" : "Android"}</div>
     <div style="margin-top:12px"><button class="btn block" onclick="A.closeModal()">${t("Tushundim")}</button></div>`);
}
