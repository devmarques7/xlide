export const COVER_LABELS: Record<"pt" | "en" | "nl", Record<string, string>>;
export function coverSvg(o: { title: string; client?: string | null; parts?: { deck?: boolean; map?: boolean; mood?: boolean }; until?: string | null; lang?: string; font?: string; image?: string | null; mode?: "corner" | "side" | "full" }): string;
export function coverDate(iso: string | null | undefined, lang?: string): string | null;
