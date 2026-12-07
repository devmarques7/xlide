// Storage for the serverless API. Supports both kinds of Redis Vercel offers:
// - Upstash (REST): KV_REST_API_URL + KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_*)
// - Redis over TCP (Vercel "Redis", Redis Cloud, any provider): REDIS_URL (or KV_URL)
// With Supabase configured, Redis is legacy only (old image fallback, polling relay for installs
// without Supabase). Then a TCP connection is opened per call and closed right away, so warm
// functions never sit on the plan's small connection limit. Remove REDIS_URL to switch it off.
import { createClient } from "redis";

const REST_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const REST_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const TCP_URL = process.env.REDIS_URL || process.env.KV_URL;

export const backend = REST_URL && REST_TOKEN ? "upstash-rest" : TCP_URL ? "redis-tcp" : "none";
export const hasRedis = backend !== "none";

const LEGACY = !!(process.env.SUPABASE_URL && (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY));

let tcp; // reused across invocations of a warm function (only without Supabase)

/** Legacy mode: one connection for this call only, closed before returning. */
async function once(pipeline) {
  const c = createClient({ url: TCP_URL, socket: { connectTimeout: 5000, reconnectStrategy: false } });
  c.on("error", () => {});
  try {
    await c.connect();
    const out = [];
    for (const cmd of pipeline) out.push(await c.sendCommand(cmd.map(String)));
    return out;
  } finally {
    await c.quit().catch(() => c.disconnect().catch(() => {}));
  }
}

async function tcpClient() {
  if (!tcp) {
    tcp = createClient({ url: TCP_URL, socket: { connectTimeout: 5000 } });
    tcp.on("error", () => {});
    await tcp.connect();
  }
  return tcp;
}

/** Run commands in order; returns one result per command (Upstash pipeline shape). */
export async function redis(...pipeline) {
  if (backend === "upstash-rest") {
    const res = await fetch(`${REST_URL}/pipeline`, {
      method: "POST",
      headers: { Authorization: `Bearer ${REST_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify(pipeline),
    });
    if (!res.ok) throw new Error(`redis ${res.status}`);
    const out = await res.json();
    return out.map((r) => r.result);
  }
  if (LEGACY) return once(pipeline);
  // A Redis plan allows a limited number of connections; when it is full (or a warm
  // connection went stale) drop ours, wait a moment and try once more.
  for (let attempt = 0; ; attempt++) {
    try {
      const c = await tcpClient();
      const out = [];
      for (const cmd of pipeline) out.push(await c.sendCommand(cmd.map(String)));
      return out;
    } catch (e) {
      const msg = String(e?.message ?? e);
      if (attempt >= 1 || !/max number of clients|closed|ECONNRESET|socket/i.test(msg)) throw e;
      try {
        await tcp?.disconnect();
      } catch {
        /* already gone */
      }
      tcp = undefined;
      await new Promise((r) => setTimeout(r, 400));
    }
  }
}

export function noStore(res) {
  res.setHeader("Cache-Control", "no-store");
}

export function needRedis(res, { supabaseOk = false } = {}) {
  if (hasRedis) return false;
  if (supabaseOk && process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) return false;
  res.status(503).json({ error: "storage_not_configured", hint: "Connect a Redis database to the Vercel project (Storage tab) and redeploy." });
  return true;
}
