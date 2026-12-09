// UI tutun testi: node tests/ui/smoke.js  (avval server.js ishlayotgan bo'lsin va baza 01..17 bilan tayyor)
const { chromium, open } = require("./lib.js");
(async () => {
  const b = await chromium.launch(); let fail = 0;
  const ok = (c, m) => { console.log((c ? "✓ " : "✗ ") + m); if (!c) fail++; };
  const errs = []; 
  const a = await open(b, "admin", 1280, 800, 1); a.on("pageerror", e => errs.push(String(e)));
  for (const v of ["dash", "mark", "tasks", "requests", "staff", "settings"]) { await a.evaluate(x => A.go(x), v); await a.waitForTimeout(700); }
  ok(!errs.length, "sahifalarda JS xatosi yo'q " + errs.join(";"));
  await a.evaluate(() => A.go("dash")); await a.waitForTimeout(800);
  ok(await a.locator(':text("Diqqat talab qiladi"), :text("Hammasi joyida")').count() > 0, "e'tibor paneli ko'rinadi");
  await b.close(); process.exit(fail ? 1 : 0);
})();
