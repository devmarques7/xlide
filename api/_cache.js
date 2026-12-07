// Small key → value cache with expiry. Supabase (table xlide_cache) when configured — plain
// HTTPS, no open connections. Redis only when there is no Supabase (legacy installs).
import { hasRedis, redis } from "./_redis.js";
import { cacheGet, cacheSet, hasSupabase } from "./_supabase.js";

/** Returns the stored string, or undefined on a miss. */
export async function getCached(key) {
  try {
    if (hasSupabase) return await cacheGet(key);
    if (hasRedis) {
      const [hit] = await redis(["GET", key]);
      return hit === null ? undefined : hit;
    }
  } catch {
    /* no cache: carry on */
  }
  return undefined;
}

export async function setCached(key, value, ttlSeconds) {
  try {
    if (hasSupabase) return await cacheSet(key, value, ttlSeconds);
    if (hasRedis) await redis(["SET", key, value, "EX", ttlSeconds]);
  } catch {
    /* ignore */
  }
}
