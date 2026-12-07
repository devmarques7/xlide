import { ChevronDown } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { usePrefs } from "@/lib/prefs";
import { cn } from "@/lib/utils";

/*
 * "Edit Mode" dock — the editing controls live under the slide, in the style of a
 * type-specimen tester: a row per subject (label on the left, controls in one line,
 * thin rules between rows), hairline sliders with a round knob, plain text choices
 * (active = ink, others = muted) and, on every row, a "More info" fold for the rest.
 */

/** Which rows are unfolded, remembered in this browser. */
function useFold(id: string, initial = false) {
  const key = "xlide.dock." + id;
  const [open, setOpen] = useState(() => {
    const v = localStorage.getItem(key);
    return v == null ? initial : v === "1";
  });
  return [open, (v: boolean) => (setOpen(v), localStorage.setItem(key, v ? "1" : "0"))] as const;
}

export function DockRow({ id, label, children, more, aside, initialOpen }: {
  id: string;
  label: ReactNode;
  children?: ReactNode;
  /** Extra controls, shown under "More info". */
  more?: ReactNode;
  /** Right-aligned actions (Apply to all · Reset). */
  aside?: ReactNode;
  initialOpen?: boolean;
}) {
  const { t } = usePrefs();
  const [open, setOpen] = useFold(id, initialOpen);
  return (
    <section className="border-t border-foreground/80 first:border-t-0">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3">
        <h3 className="w-28 shrink-0 text-[0.95rem] font-semibold tracking-tight">{label}</h3>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-6 gap-y-2">{children}</div>
        {aside && <div className="flex items-center gap-4 text-xs font-medium">{aside}</div>}
        {more && (
          <button type="button" onClick={() => setOpen(!open)} className="label-xs flex items-center gap-1 text-muted-foreground hover:text-foreground" aria-expanded={open}>
            {t("dock.more")} <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
          </button>
        )}
      </div>
      {more && open && <div className="flex flex-wrap items-center gap-x-8 gap-y-3 border-t border-dashed border-border py-3 pl-0 sm:pl-34">{more}</div>}
    </section>
  );
}

/** "Leading 0.6 ───────o" — previews while dragging, commits once on release. */
export function DockSlider({ label, value, min, max, step = 0.01, format, onLive, onCommit, className }: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  format?: (v: number) => string;
  onLive: (v: number) => void;
  onCommit: () => void;
  className?: string;
}) {
  return (
    <label className={cn("flex min-w-44 flex-1 items-center gap-3 text-xs", className)}>
      <span className="shrink-0 whitespace-nowrap">
        {label} <span className="tabular-nums">{format ? format(value) : value}</span>
      </span>
      <input
        type="range"
        className="xs-range min-w-16 flex-1"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onLive(Number(e.target.value))}
        onPointerUp={onCommit}
        onKeyUp={onCommit}
        onBlur={onCommit}
        aria-label={label}
      />
    </label>
  );
}

/** "Single  Double  Triple" — plain words, the active one in ink. */
export function DockPick<T extends string | number>({ options, value, onPick, label }: {
  options: { v: T; label: ReactNode; title?: string }[];
  value: T | undefined;
  onPick: (v: T) => void;
  label?: string;
}) {
  return (
    <div className="flex items-center gap-3 text-xs" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={String(o.v)}
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(o.v)}
          title={o.title}
          aria-pressed={value === o.v}
          className={cn("flex items-center transition-colors [&_svg]:size-4", value === o.v ? "text-foreground" : "text-muted-foreground/60 hover:text-foreground")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Independent on/off words ("Italic  Outline"), same look as DockPick. */
export function DockToggles({ items, label }: { items: { label: ReactNode; on: boolean; onClick: () => void; title?: string }[]; label?: string }) {
  return (
    <div className="flex items-center gap-3 text-xs" role="group" aria-label={label}>
      {items.map((o, i) => (
        <button
          key={i}
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={o.onClick}
          title={o.title}
          aria-pressed={o.on}
          className={cn("flex items-center transition-colors [&_svg]:size-4", o.on ? "text-foreground" : "text-muted-foreground/60 hover:text-foreground")}
        >
          <span className={cn("mr-1.5 inline-block size-2 rounded-full border border-current", o.on && "bg-current")} />
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** "Bold ▾" — a bare select with a caret. */
export function DockSelect({ value, onChange, options, label, className }: {
  value: string;
  onChange: (v: string) => void;
  options: { v: string; label: string; font?: string; disabled?: boolean }[];
  label: string;
  className?: string;
}) {
  return (
    <label className={cn("relative flex items-center text-xs font-medium", className)}>
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} className="max-w-48 cursor-pointer appearance-none truncate bg-transparent py-1 pr-5 outline-none">
        {options.map((o) => (
          <option key={o.v} value={o.v} disabled={o.disabled} style={o.font ? { fontFamily: o.font } : undefined}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-0 size-3.5" />
    </label>
  );
}

/** "150px ▾" — click to open: slider, exact value and common sizes. */
export function DockSize({ value, onLive, onCommit, onSet, min = 8, max = 600, unit = "px", presets = [24, 36, 48, 64, 96, 128, 160, 220, 300] }: {
  value: number;
  onLive: (v: number) => void;
  onCommit: () => void;
  onSet: (v: number) => void;
  min?: number;
  max?: number;
  unit?: string;
  presets?: number[];
}) {
  const { t } = usePrefs();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // The dock scrolls, so the pop-up is fixed to the screen, just above the "150px ▾" button.
  const [at, setAt] = useState<{ left: number; bottom: number } | null>(null);
  const toggle = (e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setAt({ left: Math.min(r.left, innerWidth - 272), bottom: innerHeight - r.top + 8 });
    setOpen(!open);
  };
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", esc);
    const shut = () => setOpen(false);
    window.addEventListener("resize", shut);
    return () => (window.removeEventListener("pointerdown", close), window.removeEventListener("keydown", esc), window.removeEventListener("resize", shut));
  }, [open]);
  return (
    <div ref={box} className="relative flex items-center gap-3">
      <button type="button" onClick={toggle} className="flex items-center gap-1 text-xs font-medium tabular-nums" aria-expanded={open} aria-label={t("cv.size")}>
        {Math.round(value)}
        {unit} <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
      </button>
      <input
        type="range"
        className="xs-range w-28"
        min={min}
        max={max}
        step={1}
        value={value}
        onChange={(e) => onLive(Number(e.target.value))}
        onPointerUp={onCommit}
        onKeyUp={onCommit}
        onBlur={onCommit}
        aria-label={t("cv.size")}
      />
      {open && at && (
        <div style={{ left: at.left, bottom: at.bottom }} className="fixed z-50 w-64 border border-foreground bg-background p-3 shadow-[0_12px_40px_-20px_rgba(0,0,0,0.5)]">
          <div className="flex items-center justify-between">
            <span className="label-xs text-muted-foreground">{t("cv.size")}</span>
            <label className="flex items-center gap-1 text-xs">
              <input
                type="number"
                min={min}
                max={2000}
                value={Math.round(value)}
                onChange={(e) => Number(e.target.value) > 0 && onSet(Number(e.target.value))}
                className="h-7 w-16 border border-border bg-background text-center tabular-nums"
                aria-label={t("cv.size")}
              />
              {unit}
            </label>
          </div>
          <input
            type="range"
            className="xs-range mt-3 w-full"
            min={min}
            max={max}
            step={1}
            value={value}
            onChange={(e) => onLive(Number(e.target.value))}
            onPointerUp={onCommit}
            onKeyUp={onCommit}
            aria-label={t("cv.size")}
          />
          <div className="mt-3 grid grid-cols-3 gap-px border border-border bg-border">
            {presets.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => (onSet(p), setOpen(false))}
                className={cn("bg-background py-1.5 text-xs tabular-nums hover:bg-muted", Math.round(value) === p && "bg-foreground text-background hover:bg-foreground")}
              >
                {p}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Small text action on the right of a row ("Apply to all", "Reset all"). */
export function DockAction({ children, onClick, disabled, title }: { children: ReactNode; onClick: () => void; disabled?: boolean; title?: string }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} title={title} className="whitespace-nowrap hover:underline disabled:opacity-40 disabled:no-underline">
      {children}
    </button>
  );
}

/** Thin divider between groups of controls in one row. */
export const DockSep = () => <span className="hidden h-4 w-px bg-border sm:block" />;
