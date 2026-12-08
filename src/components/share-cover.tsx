import { useMemo } from "react";
import { coverDate, coverSvg } from "../../shared/share-cover.js";
import { cn } from "@/lib/utils";

/** A capa do link do cliente: a mesma arte da prévia no WhatsApp (o PNG do servidor), aqui em SVG com as fontes do app. */
export function ShareCover({ title, client, parts, expires, lang, className }: {
  title: string; client?: string | null; parts: { deck?: boolean; map?: boolean; mood?: boolean }; expires?: string | null; lang: string; className?: string;
}) {
  const l = lang === "en" || lang === "nl" ? lang : "pt";
  const svg = useMemo(
    () => coverSvg({ title, client, parts, until: coverDate(expires, l), lang: l, font: "'BDO Grotesk', Inter, 'Helvetica Neue', Arial, sans-serif" }),
    [title, client, parts.deck, parts.map, parts.mood, expires, l], // eslint-disable-line react-hooks/exhaustive-deps
  );
  return <div className={cn("w-full [&>svg]:block [&>svg]:h-auto [&>svg]:w-full", className)} style={{ aspectRatio: "1200 / 630" }} dangerouslySetInnerHTML={{ __html: svg }} />;
}
