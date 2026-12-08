import { useMemo } from "react";
import { coverDate, coverSvg } from "../../shared/share-cover.js";
import { cn } from "@/lib/utils";

/** A capa do link do cliente: a mesma arte da prévia no WhatsApp (o PNG do servidor), aqui em SVG com as fontes do app. */
export function ShareCover({ title, client, parts, expires, lang, image, mode, className }: {
  title: string; client?: string | null; parts: { deck?: boolean; map?: boolean; mood?: boolean }; expires?: string | null; lang: string; image?: string | null; mode?: string | null; className?: string;
}) {
  const l = lang === "en" || lang === "nl" ? lang : "pt";
  const svg = useMemo(
    () => coverSvg({ title, client, parts, until: coverDate(expires, l), lang: l, font: "'BDO Grotesk', Inter, 'Helvetica Neue', Arial, sans-serif", image, mode: mode === "full" || mode === "side" ? mode : "corner" }),
    [title, client, parts.deck, parts.map, parts.mood, expires, l, image, mode], // eslint-disable-line react-hooks/exhaustive-deps
  );
  return <div className={cn("w-full [&>svg]:block [&>svg]:h-auto [&>svg]:w-full", className)} style={{ aspectRatio: "1200 / 630" }} dangerouslySetInnerHTML={{ __html: svg }} />;
}
