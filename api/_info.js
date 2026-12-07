import { backend, hasRedis, noStore, redis } from "./_redis.js";
import { hasSupabase, supabaseHealth } from "./_supabase.js";

/** Health check: tells the app (and you) whether live sync can work here. */
export default async function handler(_req, res) {
  noStore(res);
  let ok = false;
  let error;
  // With Supabase, live sync runs on Supabase Realtime: no reason to open a Redis connection here.
  if (hasSupabase) return res.json({ name: "XLIDE", lan: [], port: 443, platform: "vercel", storage: "supabase", realtime: "supabase", supabase: await supabaseHealth() });
  if (hasRedis) {
    try {
      const [pong] = await redis(["PING"]);
      ok = pong === "PONG";
    } catch (e) {
      error = String(e?.message ?? e);
    }
  }
  res.json({ name: "XLIDE", lan: [], port: 443, platform: "vercel", storage: backend, realtime: ok ? "poll" : "none", supabase: await supabaseHealth(), error });
}
