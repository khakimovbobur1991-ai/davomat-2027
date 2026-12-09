// Minimal supabase-js replacement that talks to the test server.
(function () {
  let user = JSON.parse(localStorage.getItem("fake_user") || "null"); const listeners = [];
  const sess = () => user ? { user: { id: user.id, email: user.email } } : null;
  async function api(b) { const r = await fetch("/__api", { method: "POST", body: JSON.stringify({ ...b, user: user && user.name }) }); return r.json(); }
  function builder(table) {
    const st = { table, op: "select", filters: [], order: [] };
    const self = {
      select() { if (st.op !== "select") st.returning = true; return self; },
      insert(v) { st.op = "insert"; st.values = v; return self; }, update(v) { st.op = "update"; st.values = v; return self; },
      upsert(v, o) { st.op = "upsert"; st.values = v; st.onConflict = o && o.onConflict; return self; }, delete() { st.op = "delete"; return self; },
      eq(c, v) { st.filters.push(["eq", c, v]); return self; }, gte(c, v) { st.filters.push(["gte", c, v]); return self; },
      lte(c, v) { st.filters.push(["lte", c, v]); return self; }, in(c, v) { st.filters.push(["in", c, v]); return self; }, is(c, v) { st.filters.push(["is", c, v]); return self; },
      order(c, o) { st.order.push([c, !(o && o.ascending === false)]); return self; }, limit(n) { st.limit = n; return self; },
      range(a, b) { st.offset = a; st.limit = b - a + 1; return self; },
      single() { st.single = true; return self; }, maybeSingle() { st.single = true; st.maybe = true; return self; },
      then(ok, no) { return api(st).then(ok, no); }
    }; return self;
  }
  window.supabase = { createClient() { return {
    from: builder,
    rpc(name, args) { return { then(ok, no) { return api({ kind: "rpc", name, args }).then(ok, no); } }; },
    auth: {
      async signInWithPassword({ email, password }) {
        const name = email.split("@")[0]; const ids = { admin: "a", usta1: "1", usta2: "2", kadr: "3", muh: "b", bb: "c", bn: "d", su: "e", tb: "f" };
        if (!ids[name] || password !== "test12345") return { error: { message: "Invalid login credentials" } };
        user = { name, email, id: "00000000-0000-0000-0000-00000000000" + ids[name] }; localStorage.setItem("fake_user", JSON.stringify(user));
        listeners.forEach(f => f("SIGNED_IN", sess())); return { data: {} };
      },
      async updateUser() { return { data: {} }; },
      async signOut() { user = null; localStorage.removeItem("fake_user"); listeners.forEach(f => f("SIGNED_OUT", null)); return {}; },
      onAuthStateChange(f) { listeners.push(f); setTimeout(() => f("INITIAL_SESSION", sess()), 0); }
    },
    functions: { async invoke(n, { body }) { return { data: null, error: { message: "Failed to send a request to the Edge Function", context: { json: async () => ({}) } } }; } }
  }; } };
})();
