// UI tutun testi: node tests/ui/smoke.js  (avval server.js ishlayotgan bo'lsin va baza 01..17 bilan tayyor)
const { chromium, open } = require("./lib.js");
(async () => {
  const b = await chromium.launch(); let fail = 0;
  const ok = (c, m) => { console.log((c ? "✓ " : "✗ ") + m); if (!c) fail++; };
  const errs = []; 
  const a = await open(b, "admin", 1280, 800, 1); a.on("pageerror", e => errs.push(String(e)));
  for (const v of ["dash", "mark", "tasks", "requests", "staff", "settings", "users"]) { await a.evaluate(x => A.go(x), v); await a.waitForTimeout(700); }
  ok(!errs.length, "sahifalarda JS xatosi yo'q " + errs.join(";"));
  await a.evaluate(() => A.go("dash")); await a.waitForTimeout(800);
  ok(await a.locator(':text("Diqqat talab qiladi"), :text("Hammasi joyida")').count() > 0, "e'tibor paneli ko'rinadi");
  await a.evaluate(() => { A.go("reports"); }); await a.waitForTimeout(800);
  await a.evaluate(() => A.repTab("trend")); await a.waitForTimeout(1500);
  ok(await a.locator("svg[role=img]").count() > 0 || await a.locator(':text("Ma\'lumot yo\'q")').count() > 0, "Dinamika tabi ochiladi");
  ok(!errs.length, "Dinamikada JS xatosi yo'q " + errs.join(";"));
  await b.close(); process.exit(fail ? 1 : 0);
})();
