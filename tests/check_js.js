// Ilova fayllarini tekshirish: sintaksis, index.html'dagi skriptlar, tarjimalar.
// Ishlatish: node tests/check_js.js
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
let fail = 0; const bad = m => { console.error("✗ " + m); fail++; };

// 1) index.html'dagi mahalliy skriptlar mavjudmi va sintaksisi to'g'rimi
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const local = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]).filter(s => !/^https?:/.test(s));
let all = "";
for (const s of local) {
  const f = path.join(root, s);
  if (!fs.existsSync(f)) { bad(`${s} topilmadi`); continue; }
  const src = fs.readFileSync(f, "utf8");
  try { new vm.Script(src, { filename: s }); } catch (e) { bad(`${s}: ${e.message}`); }
  if (s.startsWith("js/")) all += src + "\n";
}
console.log(`✓ ${local.length} ta skript tekshirildi`);

// 2) service worker keshida har bir skript bormi
const sw = fs.readFileSync(path.join(root, "sw.js"), "utf8");
for (const s of local) if (!sw.includes(`"./${s}"`)) bad(`sw.js keshida yo'q: ${s}`);

// 3) window.A ga chiqarilgan funksiyalar mavjudmi
const exp = /window\.A = \{([\s\S]*?)\};/.exec(all);
if (!exp) bad("window.A topilmadi");
else for (const n of exp[1].split(/[\s,]+/).filter(Boolean)) if (!new RegExp(`(function\\s+${n}\\b|const ${n}\\b|let ${n}\\b)`).test(all)) bad(`A.${n} aniqlanmagan`);
// onclick="A.xxx(" chaqiruvlari window.A da bormi
const names = new Set(exp ? exp[1].split(/[\s,]+/).filter(Boolean) : []);
for (const m of all.matchAll(/A\.([a-zA-Z_]+)\(/g)) if (!names.has(m[1])) bad(`A.${m[1]} chaqiriladi, lekin window.A da yo'q`);

// 4) Har bir t("...") uchun ruscha tarjima bormi
const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(root, "i18n.js"), "utf8"), ctx);
const ru = ctx.window.I18N_RU || {};
const miss = new Set();
for (const m of all.matchAll(/\bt\("((?:[^"\\]|\\.)*)"\)/g)) { const k = JSON.parse(`"${m[1]}"`); if (!(k in ru)) miss.add(k); }
if (miss.size) bad(`tarjimasi yo'q (${miss.size}): ${[...miss].slice(0, +(process.env.MISS_N||10)).join(" | ")}`);
else console.log(`✓ tarjimalar to'liq (${Object.keys(ru).length} ta)`);

if (fail) { console.error(`\n${fail} ta muammo`); process.exit(1); }
console.log("✅ JS tekshiruvlari o'tdi");
