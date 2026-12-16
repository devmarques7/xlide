import { useEffect, useRef, useState } from "react";
import type { Locale } from "./types";
import { uid } from "./utils";
import { supabase } from "./supabase";
import type { RealtimeChannel } from "@supabase/supabase-js";

export type Role = "presenter" | "remote" | "viewer";

export type SyncMessage =
  | { t: "state"; index: number; lang: Locale; total: number }
  | { t: "cmd"; action: "next" | "prev" | "goto" | "lang"; index?: number; lang?: Locale }
  | { t: "hello"; role: Role }
  | { t: "presence"; presenter: number; remote: number; viewer: number }
  /** Boards: where the host is looking, so people who follow see the same thing. */
  | { t: "board"; mode: "map" | "mood" | "kanban" | "deck"; focus: string | null; cx: number; cy: number; span: number; player: string | null; collapsed?: string[]; dim?: boolean };

type Envelope = SyncMessage & { _id?: string; _role?: Role };

/* Um canal Realtime por sala na página inteira. O supabase-js devolve o mesmo canal para o mesmo nome,
   e registrar callbacks depois do subscribe() quebra ("cannot add presence callbacks … after subscribe()").
   Isso acontecia no link do cliente com o mapa e o moodboard montados juntos. Agora quem chega depois
   reaproveita o canal e recebe tudo por aqui. */
interface RtUser { deliver: (m: Envelope) => void; status: (s: string) => void; role: Role }
const rtRooms = new Map<string, { ch: RealtimeChannel; users: Set<RtUser>; subscribed: boolean }>();
function joinRealtime(room: string, client: string, user: RtUser) {
  let r = rtRooms.get(room);
  if (!r) {
    const ch = supabase!.channel(`xlide-sync:${room}`, { config: { broadcast: { self: false }, presence: { key: client } } });
    const entry = { ch, users: new Set<RtUser>(), subscribed: false };
    r = entry;
    rtRooms.set(room, entry);
    ch.on("broadcast", { event: "m" }, ({ payload }) => payload && entry.users.forEach((u) => u.deliver(payload as Envelope)));
    ch.on("presence", { event: "sync" }, () => {
      const p = { t: "presence" as const, presenter: 0, remote: 0, viewer: 0 };
      for (const metas of Object.values(ch.presenceState<{ role: Role }>())) {
        const role = metas[0]?.role;
        if (role && role in p) p[role]++;
      }
      entry.users.forEach((u) => u.deliver(p));
    });
    ch.subscribe(async (st) => {
      if (st === "SUBSCRIBED" && !entry.subscribed) {
        entry.subscribed = true;
        const first = [...entry.users][0];
        await ch.track({ role: first?.role ?? "viewer" });
      }
      if (st === "CHANNEL_ERROR" || st === "TIMED_OUT") {
        if (!entry.subscribed && rtRooms.get(room) === entry) { rtRooms.delete(room); supabase!.removeChannel(ch); }
      }
      entry.users.forEach((u) => u.status(st));
    });
  } else if (r.subscribed) {
    queueMicrotask(() => user.status("SUBSCRIBED"));
  }
  r.users.add(user);
  const entry = r;
  return {
    ch: entry.ch,
    leave: () => {
      entry.users.delete(user);
      if (!entry.users.size && rtRooms.get(room) === entry) { rtRooms.delete(room); supabase!.removeChannel(entry.ch); }
    },
  };
}

export type SyncStatus = "connecting" | "live" | "local";

/**
 * Live channel for one presentation or board. Order: Supabase Realtime (broadcast +
 * presence, no server function and no Redis) → WebSocket relay of the local server →
 * HTTP polling (only when there is no Supabase). BroadcastChannel keeps tabs in the
 * same browser in sync even without the server.
 */
export function useSync(room: string | undefined, role: Role, onMessage: (m: SyncMessage) => void) {
  const [status, setStatus] = useState<SyncStatus>("connecting");
  const [presence, setPresence] = useState({ presenter: 0, remote: 0, viewer: 0 });
  const handler = useRef(onMessage);
  handler.current = onMessage;
  const sendRef = useRef<(m: SyncMessage) => void>(() => {});

  useEffect(() => {
    if (!room) return;
    const seen = new Set<string>();
    const deliver = (m: Envelope) => {
      // Viewers only watch: they never move the deck or the board.
      if (m._role === "viewer" && (m.t === "state" || m.t === "cmd" || m.t === "board")) return;
      if (m._id) {
        if (seen.has(m._id)) return;
        seen.add(m._id);
        // Forget the oldest ids only (clearing all could replay recent commands).
        if (seen.size > 600) for (const id of [...seen].slice(0, 200)) seen.delete(id);
      }
      if (m.t === "presence") setPresence({ presenter: m.presenter, remote: m.remote, viewer: m.viewer });
      handler.current(m);
    };

    const bc = "BroadcastChannel" in window ? new BroadcastChannel(`xlide:${room}`) : null;
    if (bc) bc.onmessage = (e) => deliver(e.data);

    const client = uid("c_");
    let ws: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout>;
    let pollTimer: ReturnType<typeof setTimeout>;
    let closed = false;
    let attempts = 0;
    let everOpened = false;
    let mode: "rt" | "ws" | "poll" | "none" = "ws";
    let rt: RealtimeChannel | null = null;
    let leaveRt: (() => void) | null = null;
    let after = 0;
    let pollFails = 0;

    /* HTTP polling relay (Vercel serverless has no WebSockets). */
    const poll = async (first = false) => {
      if (closed) return;
      try {
        // Ask with an overlap margin: messages can land slightly out of order,
        // and duplicates are dropped by their id in deliver().
        const since = first ? 0 : Math.max(0, after - 20);
        const res = await fetch(`/api/sync/${encodeURIComponent(room)}?after=${since}&client=${client}&role=${role}`, { cache: "no-store" });
        if (res.status === 503 || res.status === 404 || !res.headers.get("content-type")?.includes("json")) {
          mode = "none";
          setStatus("local");
          return;
        }
        const data = await res.json();
        pollFails = 0;
        setStatus("live");
        if (first) {
          // Join: take the current slide, but don't replay old commands.
          for (const m of data.messages ?? []) if (m._id) seen.add(m._id);
          if (data.state) deliver({ ...data.state, _id: `join-${data.state._id ?? data.state._seq}` });
        } else {
          for (const m of data.messages ?? []) deliver({ ...m, _id: m._id ?? `m${m._seq}` });
        }
        if (data.presence) deliver(data.presence);
        after = Math.max(after, data.seq ?? 0);
        if (first) send({ t: "hello", role });
      } catch {
        if (++pollFails > 3) setStatus("local");
      }
      pollTimer = setTimeout(() => poll(), document.hidden ? 4000 : 900);
    };

    const startPolling = () => {
      if (mode === "poll" || closed) return;
      mode = "poll";
      ws?.close();
      poll(true);
    };

    /* Supabase Realtime: one shared socket per browser, nothing runs on Vercel. */
    const startRealtime = () => {
      mode = "rt";
      let joined = false;
      const j = joinRealtime(room, client, {
        role,
        deliver,
        status: (s) => {
          if (closed) return;
          if (s === "SUBSCRIBED") {
            setStatus("live");
            if (!joined) send({ t: "hello", role });
            joined = true;
          } else if (!joined && (s === "CHANNEL_ERROR" || s === "TIMED_OUT")) {
            // Realtime refused (e.g. private channels only): fall back to the old path.
            leaveRt?.();
            leaveRt = null;
            rt = null;
            mode = "ws";
            connect();
          } else setStatus("local");
        },
      });
      rt = j.ch;
      leaveRt = j.leave;
    };

    const connect = () => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      try {
        ws = new WebSocket(`${proto}://${location.host}/ws`);
      } catch {
        startPolling();
        return;
      }
      const openTimeout = setTimeout(() => !everOpened && startPolling(), 2500);
      ws.onopen = () => {
        clearTimeout(openTimeout);
        everOpened = true;
        attempts = 0;
        setStatus("live");
        ws!.send(JSON.stringify({ t: "join", room, role }));
        send({ t: "hello", role });
      };
      ws.onmessage = (e) => {
        try {
          deliver(JSON.parse(e.data));
        } catch {
          /* ignore */
        }
      };
      ws.onclose = () => {
        clearTimeout(openTimeout);
        if (closed || mode !== "ws") return;
        if (!everOpened) return startPolling();
        setStatus("local");
        retry = setTimeout(connect, Math.min(10000, 1000 * 2 ** attempts++));
      };
    };

    const send = (m: SyncMessage) => {
      const env: Envelope = { ...m, _id: uid(), _role: role };
      seen.add(env._id!);
      bc?.postMessage(env);
      if (mode === "rt" && rt) void rt.send({ type: "broadcast", event: "m", payload: env });
      if (mode === "ws" && ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(env));
      if (mode === "poll") {
        fetch(`/api/sync/${encodeURIComponent(room)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...env, _client: client, _role: role }),
        }).catch(() => {});
      }
    };
    sendRef.current = send;

    const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
    if (supabase && !local) startRealtime();
    else connect();
    bc?.postMessage({ t: "hello", role, _id: uid() });

    return () => {
      closed = true;
      clearTimeout(retry);
      clearTimeout(pollTimer);
      ws?.close();
      leaveRt?.();
      bc?.close();
    };
  }, [room, role]);

  return { status, presence, send: (m: SyncMessage) => sendRef.current(m) };
}

/** Public base URL for links/QR codes. Swaps localhost for the LAN address. */
export function usePublicOrigin() {
  const [origin, setOrigin] = useState(location.origin);
  const [isLocal, setIsLocal] = useState(false);
  useEffect(() => {
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
    setIsLocal(local);
    if (!local) return;
    fetch("/api/info")
      .then((r) => r.json())
      .then((info: { lan: string[]; port: number }) => {
        if (info.lan?.[0]) setOrigin(`${location.protocol}//${info.lan[0]}:${location.port || info.port}`);
      })
      .catch(() => {});
  }, []);
  return { origin, isLocal };
}

/** Absolute link to an app route, respecting hash routing on static hosts. */
export function appUrl(origin: string, path: string) {
  if (import.meta.env.VITE_HASH_ROUTER) return `${location.href.split("#")[0]}#${path}`;
  return `${origin}${path}`;
}
