import { Pause, Play } from "lucide-react";
import { type KeyboardEvent as RKeyboardEvent, type PointerEvent as RPointerEvent, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { uploadImage } from "@/lib/images";
import { usePrefs } from "@/lib/prefs";
import type { CanvasEl } from "@/lib/types";
import { cn } from "@/lib/utils";

/*
 * Cut & cover of a video element, in the edit dock:
 *  - a filmstrip with two handles (in / out): the slide plays — and loops — only that stretch;
 *  - a playhead to pick any frame, and "Use this frame as cover": that frame becomes the element's
 *    photo (src), which is what the PDF, print, the site's still mode and the thumbnails show.
 * Times are seconds of the file (clipIn, clipOut, coverAt on the element).
 */

const STRIP = 10; // frames in the filmstrip
const MIN_LEN = 0.2; // shortest cut, in seconds
const STEP = 1 / 30; // arrow keys move one frame (at 30 fps)

const fmt = (s: number) => {
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r.toFixed(1).padStart(4, "0")}`;
};

type Grab = "in" | "out" | "head";

export function VideoTrim({ el, onPatch }: { el: CanvasEl; onPatch: (patch: Partial<CanvasEl>) => void }) {
  const { t } = usePrefs();
  const vid = useRef<HTMLVideoElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const grab = useRef<Grab | null>(null);
  const [dur, setDur] = useState(0);
  const [a, setA] = useState(el.clipIn ?? 0);
  const [b, setB] = useState<number | null>(el.clipOut ?? null);
  const [at, setAt] = useState(el.coverAt ?? el.clipIn ?? 0);
  const [playing, setPlaying] = useState(false);
  const [strip, setStrip] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  // a host that does not send CORS: the video plays, but its frames cannot be read (no strip, no cover)
  const [open, setOpen] = useState(false);
  const end = b ?? dur;

  // another element, another video, or a change from elsewhere (undo, MCP): start from the saved values
  useEffect(() => {
    setA(el.clipIn ?? 0);
    setB(el.clipOut ?? null);
  }, [el.id, el.video, el.clipIn, el.clipOut]);
  useEffect(() => {
    setAt(el.coverAt ?? el.clipIn ?? 0);
    setOpen(false);
    setStrip([]);
    setDur(0);
  }, [el.id, el.video]); // eslint-disable-line react-hooks/exhaustive-deps

  /* filmstrip: a second, hidden player seeks to STRIP points and draws each one small */
  useEffect(() => {
    if (!el.video || !dur || open) return;
    let stop = false;
    const v = document.createElement("video");
    v.muted = true;
    v.preload = "auto";
    v.playsInline = true;
    v.crossOrigin = "anonymous";
    const c = document.createElement("canvas");
    const out: string[] = [];
    let i = 0;
    const next = () => {
      if (stop || i >= STRIP) return v.removeAttribute("src");
      v.currentTime = Math.min(dur - 0.05, ((i + 0.5) / STRIP) * dur);
    };
    v.onloadeddata = () => {
      const h = 64;
      c.height = h;
      c.width = Math.round((h * (v.videoWidth || 16)) / (v.videoHeight || 9));
      next();
    };
    v.onseeked = () => {
      if (stop) return;
      try {
        c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
        out.push(c.toDataURL("image/jpeg", 0.6));
        setStrip([...out]);
      } catch {
        return setOpen(true);
      }
      i++;
      next();
    };
    v.onerror = () => setOpen(true);
    v.src = el.video;
    return () => {
      stop = true;
      v.removeAttribute("src");
      v.load();
    };
  }, [el.video, dur, open]);

  const seek = (s: number) => {
    const v = vid.current;
    const x = Math.max(0, Math.min(dur || 0, s));
    setAt(x);
    if (v && Math.abs(v.currentTime - x) > 0.01) v.currentTime = x;
  };

  /* playing the cut in the preview: from the playhead (or the in point) to the out point */
  useEffect(() => {
    const v = vid.current;
    if (!v || !playing) return;
    let raf = 0;
    const loop = () => {
      setAt(v.currentTime);
      if (v.currentTime >= end - 0.01 || v.ended) {
        v.pause();
        setPlaying(false);
        return;
      }
      raf = requestAnimationFrame(loop);
    };
    if (v.currentTime < a || v.currentTime >= end - 0.05) v.currentTime = a;
    v.play().then(() => (raf = requestAnimationFrame(loop))).catch(() => setPlaying(false));
    return () => {
      cancelAnimationFrame(raf);
      v.pause();
    };
  }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps

  const timeAt = (clientX: number) => {
    const r = bar.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * dur;
  };
  const pct = (s: number) => (dur ? `${(s / dur) * 100}%` : "0%");

  const move = (g: Grab, s: number) => {
    if (g === "in") {
      const x = Math.min(s, end - MIN_LEN);
      setA(Math.max(0, x));
      seek(Math.max(0, x));
    } else if (g === "out") {
      const x = Math.max(s, a + MIN_LEN);
      setB(Math.min(dur, x));
      seek(Math.min(dur, x) - 0.03);
    } else seek(s);
  };
  const commit = (na = a, nb = b) =>
    onPatch({ clipIn: na > 0.04 ? +na.toFixed(3) : undefined, clipOut: nb != null && nb < dur - 0.04 ? +nb.toFixed(3) : undefined });

  const down = (e: RPointerEvent<HTMLDivElement>) => {
    if (!dur) return;
    setPlaying(false);
    const s = timeAt(e.clientX);
    const px = (x: number) => (x / dur) * bar.current!.getBoundingClientRect().width;
    const near = (x: number) => Math.abs(px(s) - px(x)) <= 10;
    // the handle that is closest wins; anywhere else moves the playhead
    const g: Grab = near(a) && (!near(end) || Math.abs(s - a) <= Math.abs(s - end)) ? "in" : near(end) ? "out" : "head";
    grab.current = g;
    e.currentTarget.setPointerCapture(e.pointerId);
    move(g, s);
  };
  const drag = (e: RPointerEvent<HTMLDivElement>) => grab.current && move(grab.current, timeAt(e.clientX));
  const up = () => {
    if (grab.current && grab.current !== "head") commit();
    grab.current = null;
  };

  const key = (e: RKeyboardEvent) => {
    const d = (e.shiftKey ? 1 : STEP) * (e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0);
    if (d) (e.preventDefault(), setPlaying(false), seek(at + d));
    else if (e.key === " ") (e.preventDefault(), setPlaying((p) => !p));
    else if (e.key.toLowerCase() === "i") (e.preventDefault(), setA(Math.min(at, end - MIN_LEN)), commit(Math.min(at, end - MIN_LEN), b));
    else if (e.key.toLowerCase() === "o") (e.preventDefault(), setB(Math.max(at, a + MIN_LEN)), commit(a, Math.max(at, a + MIN_LEN)));
  };

  /* the frame under the playhead becomes the cover */
  const setCover = async () => {
    const v = vid.current;
    if (!v || open) return void toast.error(t("cv.coverTainted"));
    setPlaying(false);
    setBusy(true);
    try {
      const w = v.videoWidth || 1920;
      const h = v.videoHeight || 1080;
      const k = Math.min(1, 1920 / Math.max(w, h));
      const c = document.createElement("canvas");
      c.width = Math.round(w * k);
      c.height = Math.round(h * k);
      c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.9));
      if (!blob) throw new Error("frame");
      const { url } = await uploadImage(new File([blob], "cover.jpg", { type: "image/jpeg" }));
      onPatch({ src: url, coverAt: +v.currentTime.toFixed(3) });
      toast.success(t("cv.coverDone"));
    } catch (err) {
      toast.error((err as Error)?.name === "SecurityError" ? t("cv.coverTainted") : t("cv.coverFailed"));
    } finally {
      setBusy(false);
    }
  };

  const cut = a > 0.04 || (b != null && b < dur - 0.04);

  return (
    <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-stretch">
      {/* preview of the frame under the playhead */}
      <div className="relative h-28 shrink-0 overflow-hidden bg-black sm:w-48">
        <video
          ref={vid}
          key={el.video + (open ? "#o" : "")}
          src={el.video}
          crossOrigin={open ? undefined : "anonymous"}
          muted
          playsInline
          preload="auto"
          className="size-full object-contain"
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (isFinite(d)) setDur(d);
            e.currentTarget.currentTime = at;
          }}
          onError={() => !open && setOpen(true)}
        />
        <button
          type="button"
          onClick={() => setPlaying((p) => !p)}
          disabled={!dur}
          className="absolute bottom-1.5 left-1.5 grid size-7 place-items-center bg-black/70 text-white disabled:opacity-40 [&_svg]:size-3.5"
          aria-label={playing ? t("cv.trimPause") : t("cv.trimPlay")}
          title={playing ? t("cv.trimPause") : t("cv.trimPlay")}
        >
          {playing ? <Pause /> : <Play />}
        </button>
      </div>

      <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
        {/* filmstrip + cut + playhead */}
        <div
          ref={bar}
          role="slider"
          tabIndex={0}
          aria-label={t("cv.trim")}
          aria-valuemin={0}
          aria-valuemax={dur}
          aria-valuenow={at}
          aria-valuetext={fmt(at)}
          onPointerDown={down}
          onPointerMove={drag}
          onPointerUp={up}
          onPointerCancel={up}
          onKeyDown={key}
          className="relative h-14 cursor-pointer touch-none select-none overflow-hidden bg-neutral-900 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div className="absolute inset-0 flex">
            {Array.from({ length: STRIP }, (_, i) => (
              <div key={i} className="h-full flex-1 bg-cover bg-center" style={strip[i] ? { backgroundImage: `url(${strip[i]})` } : undefined} />
            ))}
          </div>
          {/* outside the cut: dimmed */}
          <div className="absolute inset-y-0 left-0 bg-black/65" style={{ width: pct(a) }} />
          <div className="absolute inset-y-0 right-0 bg-black/65" style={{ left: pct(end) }} />
          {/* the cut's frame */}
          <div className="pointer-events-none absolute inset-y-0 border-y-2 border-[#FF4D1F]" style={{ left: pct(a), right: dur ? `${100 - (end / dur) * 100}%` : 0 }} />
          {(["in", "out"] as const).map((h) => (
            <div
              key={h}
              className={cn("pointer-events-none absolute inset-y-0 w-2.5 bg-[#FF4D1F]", h === "in" ? "-translate-x-0" : "-translate-x-full")}
              style={{ left: pct(h === "in" ? a : end) }}
            >
              <span className="absolute inset-y-4 left-1/2 w-px -translate-x-1/2 bg-black/50" />
            </div>
          ))}
          {/* the cover's frame */}
          {el.coverAt != null && dur > 0 && (
            <span className="pointer-events-none absolute top-0 size-2.5 -translate-x-1/2 rotate-45 bg-white ring-1 ring-black" style={{ left: pct(el.coverAt), top: -5 }} title={t("cv.coverMark")} />
          )}
          {/* playhead */}
          <div className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_0_1px_rgba(0,0,0,.5)]" style={{ left: pct(at) }} />
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
          <span className="tabular-nums text-muted-foreground">
            {t("cv.trimIn")} <span className="text-foreground">{fmt(a)}</span> · {t("cv.trimOut")} <span className="text-foreground">{fmt(end)}</span> · {t("cv.trimLen")}{" "}
            <span className="text-foreground">{fmt(Math.max(0, end - a))}</span>
          </span>
          <span className="tabular-nums">▸ {fmt(at)}</span>
          <span className="flex-1" />
          {cut && (
            <button type="button" className="whitespace-nowrap hover:underline" onClick={() => (setA(0), setB(null), onPatch({ clipIn: undefined, clipOut: undefined }))}>
              {t("cv.trimReset")}
            </button>
          )}
          <button
            type="button"
            onClick={setCover}
            disabled={busy || !dur || open}
            title={open ? t("cv.coverTainted") : undefined}
            className="whitespace-nowrap bg-foreground px-3 py-1.5 font-medium text-background disabled:opacity-40"
          >
            {busy ? t("cv.coverSaving") : t("cv.coverSet")}
          </button>
        </div>
        <p className="text-[11px] text-muted-foreground">{open ? t("cv.coverTainted") : t("cv.trimHint")}</p>
      </div>
    </div>
  );
}
