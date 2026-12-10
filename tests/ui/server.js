// Test server: serves the app and a fake Supabase backend that runs real SQL (with RLS) on local Postgres via psql.
const http = require("http"), fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "../..");
const PGH = process.env.PGHOST || "/tmp/pg", PGP = process.env.PGPORT || "5544", PGD = process.env.PGDATABASE || "t1";
const USERS = { // username -> uid
  admin: "00000000-0000-0000-0000-00000000000a", usta1: "00000000-0000-0000-0000-000000000001",
  usta2: "00000000-0000-0000-0000-000000000002", kadr: "00000000-0000-0000-0000-000000000003", muh: "00000000-0000-0000-0000-00000000000b", bb: "00000000-0000-0000-0000-00000000000c", bn: "00000000-0000-0000-0000-00000000000d", su: "00000000-0000-0000-0000-00000000000e", tb: "00000000-0000-0000-0000-00000000000f"
};
const lit = v => v === null || v === undefined ? "null" : typeof v === "boolean" || typeof v === "number" ? String(v) : "'" + String(v).replace(/'/g, "''") + "'";
const ident = s => { if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new Error("bad ident " + s); return '"' + s + '"'; };
function run(uid, sql) {
  const full = `begin; set local role authenticated; select '@@' || set_config('request.jwt.claim.sub', coalesce(${lit(uid)},''), true);\n${sql};\ncommit;`;
  try {
    const out = execFileSync("psql", ["-h", PGH, "-p", PGP, "-U", "postgres", "-d", PGD, "-tAq", "-v", "ON_ERROR_STOP=1", "-c", full], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    const rest = out.slice(out.indexOf("@@")).split("\n").slice(1).join("\n").trim();
    return { data: rest ? JSON.parse(rest) : null };
  } catch (e) { return { error: { message: (e.stderr || e.message).replace(/^.*ERROR:\s*/s, "").split("\n")[0] } }; }
}
function where(filters) {
  return filters.map(([op, col, val]) => {
    const c = ident(col);
    if (op === "eq") return `${c} = ${lit(val)}`;
    if (op === "gte") return `${c} >= ${lit(val)}`;
    if (op === "lte") return `${c} <= ${lit(val)}`;
    if (op === "in") return val.length ? `${c} in (${val.map(lit).join(",")})` : "false";
    if (op === "is") return `${c} is ${val === null ? "null" : val ? "true" : "false"}`;
  }).join(" and ") || "true";
}
function handle(uid, b) {
  if (b.kind === "rpc") {
    const args = Object.entries(b.args || {}).map(([k, v]) => `${ident(k)} => ${Array.isArray(v) ? "array[" + v.map(lit).join(",") + "]" + (v.length && v.every(x => /^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(x)) ? "::uuid[]" : "") : lit(v)}`).join(", ");
    const SETS = ["day_summary", "trend", "reason_stats", "absence_streaks", "telegram_updates_result", "my_section_ids", "telegram_status", "period_report", "period_daily", "help_candidates", "day_helpers", "task_targets", "task_list", "task_counts", "my_employee", "my_month", "my_leaves", "my_requests", "swap_candidates", "pending_requests", "task_comments", "task_files", "task_file", "task_extra", "list_backups", "day_swaps", "leave_balances", "trend_report", "transfer_list", "transfer_targets"];
    if (SETS.includes(b.name)) return run(uid, `select coalesce(json_agg(x),'[]') from public.${ident(b.name)}(${args}) x`);
    return run(uid, `select json_build_array(public.${ident(b.name)}(${args}))->0`);
  }
  const T = `public.${ident(b.table)}`, W = where(b.filters || []);
  const ord = (b.order || []).map(([c, asc]) => `${ident(c)} ${asc ? "asc" : "desc"}`).join(", ");
  const tail = `${ord ? " order by " + ord : ""}${b.limit != null ? " limit " + b.limit : ""}${b.offset ? " offset " + b.offset : ""}`;
  let sql;
  const rowsJson = r => lit(JSON.stringify(Array.isArray(r) ? r : [r]));
  if (b.op === "select") sql = `select coalesce(json_agg(x),'[]') from (select * from ${T} where ${W}${tail}) x`;
  else if (b.op === "insert") sql = `with x as (insert into ${T} select * from json_populate_recordset(null::${T}, ${rowsJson(b.values)}) returning *) select coalesce(json_agg(x),'[]') from x`;
  else if (b.op === "upsert") {
    const rows = Array.isArray(b.values) ? b.values : [b.values]; const cols = Object.keys(rows[0]);
    const conf = (b.onConflict || (b.table === "shift_calendar" ? "date,shift" : b.table === "settings" ? "key" : "id")).split(",").map(ident).join(",");
    sql = `with x as (insert into ${T} (${cols.map(ident).join(",")}) select ${cols.map(ident).join(",")} from json_populate_recordset(null::${T}, ${rowsJson(rows)})
      on conflict (${conf}) do update set ${cols.map(c => `${ident(c)} = excluded.${ident(c)}`).join(", ")} returning *) select coalesce(json_agg(x),'[]') from x`;
  }
  else if (b.op === "update") sql = `with x as (update ${T} set ${Object.entries(b.values).map(([k, v]) => `${ident(k)} = ${lit(v)}`).join(", ")} where ${W} returning *) select coalesce(json_agg(x),'[]') from x`;
  else if (b.op === "delete") sql = `with x as (delete from ${T} where ${W} returning *) select coalesce(json_agg(x),'[]') from x`;
  // auto-generated identity columns: drop "id" null from insert by using defaults
  if (b.op === "insert") {
    const rows = Array.isArray(b.values) ? b.values : [b.values]; const cols = Object.keys(rows[0]);
    sql = `with x as (insert into ${T} (${cols.map(ident).join(",")}) select ${cols.map(ident).join(",")} from json_populate_recordset(null::${T}, ${rowsJson(rows)}) returning *) select coalesce(json_agg(x),'[]') from x`;
  }
  const r = run(uid, sql); if (r.error) return r;
  let data = r.data || [];
  if (b.op !== "select" && b.op !== "delete" && b.op !== "upsert" && b.op !== "update" && !b.returning) data = null;
  if ((b.op === "update" || b.op === "delete") && data.length === 0 && b.single) return { error: { message: "no rows (RLS?)" } };
  if (b.single) { if (!data.length) return b.maybe ? { data: null } : { error: { message: "JSON object requested, multiple (or no) rows returned" } }; data = data[0]; }
  return { data };
}
http.createServer((req, res) => {
  if (req.url.startsWith("/__api")) {
    let body = ""; req.on("data", c => body += c); req.on("end", () => {
      const b = JSON.parse(body); const uid = USERS[b.user] || null;
      let out; try { out = handle(uid, b); } catch (e) { out = { error: { message: String(e.message) } }; }
      res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(out || { data: null }));
    }); return;
  }
  let p = req.url.split("?")[0]; if (p === "/") p = "/index.html";
  const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.statusCode = 404; return res.end("nf"); }
  const ext = path.extname(f); res.setHeader("Content-Type", { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" }[ext] || "text/plain");
  res.end(fs.readFileSync(f));
}).listen(Number(process.env.UI_PORT || 8099), () => console.log("listening"));
