import { useEffect, useState, useSyncExternalStore } from "react";
import { parseVideo } from "../../shared/board.js";

/*
 * Link cards (asset) that hold a video: the link is a video itself, or a page that
 * embeds one (newsroom, matéria, campanha). Pages are looked up once through
 * /api/video and remembered in this browser.
 */

const KEY = "xlide.linkVideos";
/** url → video link, or "" when the page has no video. */
let cache: Record<string, string> = {};
try {
  cache = JSON.parse(localStorage.getItem(KEY) || "{}");
} catch {
  cache = {};
}
const inflight = new Set<string>();
const subs = new Set<() => void>();
let version = 0;

const save = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    /* ignore */
  }
};

const isWeb = (u?: string) => !!u && /^https?:\/\//i.test(u.trim());

function lookup(url: string) {
  if (url in cache || inflight.has(url)) return;
  inflight.add(url);
  fetch(`/api/video?url=${encodeURIComponent(url)}`)
    .then((r) => (r.ok ? r.json() : { video: null }))
    .then((d: { video?: string | null }) => {
      cache[url] = d?.video && parseVideo(d.video) ? d.video : "";
      save();
    })
    .catch(() => {
      /* offline: try again next session */
    })
    .finally(() => {
      inflight.delete(url);
      version++;
      subs.forEach((f) => f());
    });
}

/** The video a link points to, if known now (no lookup). */
export function linkVideo(url?: string): string | undefined {
  if (!url) return undefined;
  if (parseVideo(url)) return url;
  return cache[url] || undefined;
}

/** The video behind a link card; looks the page up the first time. */
export function useLinkVideo(url?: string): string | undefined {
  const [, bump] = useState(0);
  useEffect(() => {
    if (!isWeb(url) || parseVideo(url)) return;
    const f = () => bump((v) => v + 1);
    subs.add(f);
    lookup(url!.trim());
    return () => {
      subs.delete(f);
    };
  }, [url]);
  return linkVideo(url?.trim());
}

/** Changes whenever a lookup finishes (lets lists of videos recompute). */
export function useLinkVideoVersion() {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => version,
  );
}

/** Wide (16:9) or tall (9:16) frame for a video link. */
export function isWideVideo(url?: string) {
  const info = parseVideo(url);
  if (!info) return false;
  if (info.provider === "vimeo") return true;
  return info.provider === "youtube" && !/\/shorts\//i.test(url ?? "");
}
