import { ExternalLink, Maximize2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useInstagramProfileData } from "@/lib/instagram";
import { usePrefs } from "@/lib/prefs";
import { cn } from "@/lib/utils";

/** Instagram's profile embed at 400 px: header + two rows of posts fit in ~495 px. The card scales it down. */
const EMBED_W = 400;
const EMBED_H = 495;

const embedUrl = (user: string) => `https://www.instagram.com/${user}/embed/`;
const fmt = (n: number | null | undefined) =>
  n == null ? null : n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(/\.0$/, "")}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1).replace(/\.0$/, "")}k` : String(n);

/**
 * A link card for an Instagram profile: the profile's own feed (Instagram's public
 * profile embed), scaled into the card. ⤢ opens it large to scroll and open posts.
 */
export function InstagramFeedCard({ user, title, text, ring, className }: { user: string; title?: React.ReactNode; text?: React.ReactNode; ring?: string; className?: string }) {
  const { t } = usePrefs();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(240);
  const [inView, setInView] = useState(false);
  const data = useInstagramProfileData(user);
  const stats = data.state === "ok" ? data.data : null;

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.offsetWidth || 240));
    ro.observe(el);
    const io = typeof IntersectionObserver !== "undefined" ? new IntersectionObserver(([e]) => e?.isIntersecting && setInView(true), { threshold: 0.05 }) : null;
    io?.observe(el);
    if (!io) setInView(true);
    return () => {
      ro.disconnect();
      io?.disconnect();
    };
  }, []);

  const scale = w / EMBED_W;
  const stop = { onPointerDown: (e: React.PointerEvent) => e.stopPropagation() };

  return (
    <div className={cn("border border-border bg-card", ring, className)}>
      <div className="flex h-8 items-center gap-2 border-b border-border pl-2.5">
        <span className="label-xs bg-foreground px-1.5 text-[10px] text-background">instagram</span>
        <span className="min-w-0 flex-1 truncate text-xs font-medium">@{user}</span>
        <a
          {...stop}
          href={`https://www.instagram.com/${user}/`}
          target="_blank"
          rel="noreferrer"
          className="grid size-8 place-items-center hover:bg-accent"
          title={t("ig.open")}
          aria-label={t("ig.open")}
        >
          <ExternalLink className="size-3.5" />
        </a>
        <button {...stop} type="button" onClick={() => setOpen(true)} className="grid size-8 place-items-center hover:bg-accent" title={t("ig.feed")} aria-label={t("ig.feed")}>
          <Maximize2 className="size-3.5" />
        </button>
      </div>
      {/* The feed, scaled into the card. Clicks pass to the card (drag); ⤢ to browse it. */}
      <div ref={box} className="relative overflow-hidden bg-white" style={{ height: EMBED_H * scale }} onDoubleClick={() => setOpen(true)}>
        {inView && (
          <iframe
            src={embedUrl(user)}
            title={`@${user}`}
            tabIndex={-1}
            scrolling="no"
            loading="lazy"
            className="pointer-events-none absolute top-0 left-0 origin-top-left border-0 bg-white"
            style={{ width: EMBED_W, height: EMBED_H, transform: `scale(${scale})` }}
          />
        )}
      </div>
      <div className="px-2.5 py-2">
        {title && <h3 className="break-words text-sm font-medium">{title}</h3>}
        {text && <p className="mt-1 break-words text-xs text-muted-foreground">{text}</p>}
        {stats && (
          <p className="mt-0.5 text-xs text-muted-foreground">
            {[fmt(stats.followers) && `${fmt(stats.followers)} ${t("ig.followers").toLowerCase()}`, fmt(stats.posts) && `${fmt(stats.posts)} posts`].filter(Boolean).join(" · ")}
          </p>
        )}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex h-[90dvh] w-[min(560px,96vw)] max-w-none flex-col gap-0 p-0" onPointerDown={(e) => e.stopPropagation()}>
          <div className="flex h-11 items-center gap-2 border-b border-border px-3">
            <DialogTitle className="flex-1 truncate text-sm font-medium">@{user}</DialogTitle>
            <a href={`https://www.instagram.com/${user}/`} target="_blank" rel="noreferrer" className="label-xs mr-8 flex items-center gap-1.5 px-2 py-1 hover:bg-accent">
              {t("ig.open")} <ExternalLink className="size-3" />
            </a>
          </div>
          <iframe src={embedUrl(user)} title={`@${user}`} className="min-h-0 w-full flex-1 border-0 bg-white" allow="autoplay; encrypted-media; clipboard-write" />
        </DialogContent>
      </Dialog>
    </div>
  );
}
