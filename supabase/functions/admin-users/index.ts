// DAVOMAT 2027 — foydalanuvchilarni boshqarish (faqat admin)
// Supabase > Edge Functions > Deploy a new function > Via Editor
// Nomi: admin-users. "Verify JWT" (Enforce JWT verification) o'chirilgan bo'lsin — tekshiruv shu kodning ichida.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const DOMAIN = "davomat.local";
const USERNAME_RE = /^[a-z0-9_.-]{3,32}$/;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST kerak" }, 405);

  const URL = Deno.env.get("SUPABASE_URL")!;
  const pick = (jsonName: string, legacy: string) => {
    let k = "";
    try { k = JSON.parse(Deno.env.get(jsonName) || "{}").default || ""; } catch { /* */ }
    return k || Deno.env.get(legacy) || "";
  };
  // Yangi loyihalarda kalitlar SUPABASE_SECRET_KEYS / SUPABASE_PUBLISHABLE_KEYS ichida
  const SECRET = pick("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY");
  const PUBLIC = pick("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY");
  const admin = createClient(URL, SECRET, { auth: { persistSession: false, autoRefreshToken: false } });

  // Chaqiruvchini tekshirish — uning o'z sessiyasi bilan (maxfiy kalitga bog'liq emas)
  const authHeader = req.headers.get("Authorization") || "";
  const jwt = authHeader.replace(/^Bearer\s+/i, "");
  if (!jwt) return json({ error: "Kirish talab qilinadi" }, 401);
  const asUser = createClient(URL, PUBLIC || SECRET, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: who, error: whoErr } = await asUser.auth.getUser(jwt);
  if (whoErr || !who?.user) return json({ error: "Sessiya yaroqsiz: " + (whoErr?.message || "") }, 401);
  const { data: me, error: meErr } = await asUser.from("profiles").select("role, active").eq("id", who.user.id).maybeSingle();
  if (meErr) return json({ error: "Profilni o'qib bo'lmadi: " + meErr.message }, 500);
  if (!me || me.role !== "admin" || !me.active) return json({ error: "Faqat admin uchun" }, 403);
  if (!SECRET) return json({ error: "Funksiyada maxfiy kalit topilmadi (SUPABASE_SECRET_KEYS)" }, 500);

  let body: Record<string, string>;
  try { body = await req.json(); } catch { return json({ error: "Noto'g'ri so'rov" }, 400); }

  try {
    switch (body.action) {
      case "create": {
        const username = String(body.username || "").trim().toLowerCase();
        const password = String(body.password || "");
        const role = ["admin", "usta", "viewer"].includes(body.role) ? body.role : "usta";
        if (!USERNAME_RE.test(username)) return json({ error: "Login 3–32 belgi: lotin harf, raqam, _ . -" }, 400);
        if (password.length < 8) return json({ error: "Parol kamida 8 belgi bo'lsin" }, 400);
        const { data, error } = await admin.auth.admin.createUser({
          email: `${username}@${DOMAIN}`,
          password,
          email_confirm: true,
          user_metadata: { full_name: body.full_name || "", role },
        });
        if (error) return json({ error: error.message.includes("already") ? "Bu login band" : error.message }, 400);
        await admin.from("profiles").update({ full_name: body.full_name || "", role, phone: body.phone || null })
          .eq("id", data.user.id);
        return json({ ok: true, id: data.user.id });
      }
      case "set_password": {
        if (String(body.password || "").length < 8) return json({ error: "Parol kamida 8 belgi bo'lsin" }, 400);
        const { error } = await admin.auth.admin.updateUserById(body.user_id, { password: body.password });
        if (error) return json({ error: error.message }, 400);
        return json({ ok: true });
      }
      case "delete": {
        if (body.user_id === who.user.id) return json({ error: "O'zingizni o'chira olmaysiz" }, 400);
        const { error } = await admin.auth.admin.deleteUser(body.user_id);
        if (error) return json({ error: error.message }, 400);
        return json({ ok: true });
      }
      default:
        return json({ error: "Noma'lum amal" }, 400);
    }
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
