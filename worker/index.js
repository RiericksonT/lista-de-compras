// API da lista de compras: Cloudflare Worker + D1 (SQLite).
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,PUT,DELETE,OPTIONS',
  'access-control-allow-headers': 'content-type',
};
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, 'content-type': 'application/json' } });

let ready;
const init = (db) =>
  (ready ??= db
    .prepare(
      `CREATE TABLE IF NOT EXISTS items (
        code TEXT NOT NULL, id TEXT NOT NULL, c TEXT NOT NULL, n TEXT NOT NULL,
        done INTEGER NOT NULL DEFAULT 0, t INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (code, id))`
    )
    .run());

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const m = new URL(req.url).pathname.match(/^\/l\/([A-Za-z0-9_-]{20,64})\/items(?:\/([A-Za-z0-9]{1,20}))?$/);
    if (!m) return json({ error: 'not found' }, 404);
    const [, code, id] = m;
    await init(env.DB);

    if (req.method === 'GET' && !id) {
      const { results } = await env.DB.prepare('SELECT id,c,n,done,t FROM items WHERE code=? ORDER BY t').bind(code).all();
      return json(results.map((r) => ({ id: r.id, c: r.c, n: r.n, on: !!r.done, t: r.t })));
    }
    if (req.method === 'PUT' && id) {
      let b; try { b = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
      if (typeof b.c !== 'string' || typeof b.n !== 'string' || b.c.length > 20 || !b.n.trim() || b.n.length > 200)
        return json({ error: 'bad item' }, 400);
      const { n: total } = await env.DB.prepare('SELECT COUNT(*) AS n FROM items WHERE code=?').bind(code).first();
      if (total >= 500) return json({ error: 'lista cheia' }, 413);
      await env.DB.prepare(
        `INSERT INTO items (code,id,c,n,done,t) VALUES (?,?,?,?,?,?)
         ON CONFLICT(code,id) DO UPDATE SET c=excluded.c, n=excluded.n, done=excluded.done, t=excluded.t`
      ).bind(code, id, b.c, b.n, b.on ? 1 : 0, Number(b.t) || 0).run();
      return json({ ok: true });
    }
    if (req.method === 'DELETE') {
      if (id) await env.DB.prepare('DELETE FROM items WHERE code=? AND id=?').bind(code, id).run();
      else await env.DB.prepare('DELETE FROM items WHERE code=?').bind(code).run();
      return json({ ok: true });
    }
    return json({ error: 'method not allowed' }, 405);
  },
};
