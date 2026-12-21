import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { LogoGlyph } from "@/components/logo";
import { StageField } from "@/components/stage-field";
import { PinPad } from "@/components/pin-pad";
import { FontSizeControl, LanguageMenu, ThemeToggle } from "@/components/prefs-controls";
import { unlock } from "@/lib/auth";
import { usePrefs } from "@/lib/prefs";
import type { TKey } from "@/lib/i18n";
import { ensureMember, finishCodeLogin, inviteInfo, isNoInviteError, pendingInvite, rememberInvite, signInWithEmail, signInWithGoogle, signOut, supabase, supabaseEnabled, type InviteInfo } from "@/lib/supabase";

export default function Login() {
  const { t } = usePrefs();
  const navigate = useNavigate();
  const loc = useLocation();
  const from = (loc.state as { from?: string } | null)?.from ?? new URLSearchParams(loc.search).get("from") ?? "/";
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  // Sistema fechado: o link do convite traz ?convite=<token>; ele atravessa a ida e a volta do Google.
  const params = new URLSearchParams(loc.search + "&" + location.hash.slice(1));
  const inviteToken = params.get("convite") || pendingInvite();
  const [invite, setInvite] = useState<InviteInfo | null | "unknown">(null);
  const [denied, setDenied] = useState<string | null>(null); // logado, mas fora da equipe
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    if (!inviteToken) return;
    rememberInvite(inviteToken);
    inviteInfo(inviteToken).then((i) => {
      setInvite(i ?? "unknown");
      if (i?.email) setEmail((e) => e || i.email);
    }).catch(() => setInvite("unknown"));
  }, [inviteToken]);
  // O Google volta com erro quando o banco recusa criar a conta (e-mail sem convite).
  useEffect(() => {
    const desc = params.get("error_description") || params.get("error");
    if (desc) setErr(isNoInviteError(desc) ? t("login.noInvite") : desc);
    // Safari/iOS: voltou com ?code= mas o supabase-js não trocou pela sessão (verifier perdido) — tenta de novo e explica
    const code = params.get("code");
    if (!desc && code) void finishCodeLogin(code).then((m) => { if (m) setErr(/verifier|flow state/i.test(m) ? t("login.codeLost") : m); }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Com sessão: confere se a pessoa é da equipe (ou entra pelo convite) e segue para onde ia.
  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    // o XLIDE v2 (/v2/…) é HTML à parte, fora do roteador
    const go = () => (from.startsWith("/v2") ? location.replace(from) : navigate(from, { replace: true }));
    const check = async (mail?: string) => {
      // convidado de um link de compartilhamento (/c/…): não precisa ser da equipe
      if (from.startsWith("/c/")) return go();
      setChecking(true);
      const ok = await ensureMember(inviteToken).catch(() => false);
      if (!alive) return;
      setChecking(false);
      if (ok) { rememberInvite(null); go(); }
      else setDenied(mail || "");
    };
    supabase.auth.getSession().then(({ data }) => data.session && check(data.session.user.email));
    const { data } = supabase.auth.onAuthStateChange((e, session) => { if (session && e === "SIGNED_IN") check(session.user.email); });
    return () => { alive = false; data.subscription.unsubscribe(); };
  }, [from, navigate, inviteToken]);

  const body = (
    <>
          {supabaseEnabled && denied !== null ? (
            <div className="grid w-full gap-3" role="alert">
              <p className="text-sm">{t("login.noAccess", { email: denied })}</p>
              <p className="text-xs text-muted-foreground">{t("login.noInvite")}</p>
              <button type="button" onClick={() => { void signOut().then(() => { setDenied(null); setErr(""); }); }} className="h-11 border border-foreground px-4 text-sm font-semibold">{t("login.otherAccount")}</button>
            </div>
          ) : supabaseEnabled && checking ? (
            <p className="text-sm text-muted-foreground" role="status">{t("login.checking")}</p>
          ) : supabaseEnabled ? (
            <div className="grid w-full gap-3">
              {invite === "unknown" ? (
                <p className="border border-border p-3 text-xs">{t("login.inviteUnknown")}</p>
              ) : invite ? (
                <div className="grid gap-1 border border-foreground p-3 text-left">
                  <span className="label-xs text-muted-foreground">{t("login.inviteFor", { email: invite.email })}</span>
                  <p className="text-xs">
                    {invite.status === "valid" ? t("login.inviteRole", { role: t(`role.${invite.role}` as TKey) })
                      : invite.status === "used" ? t("login.inviteUsed")
                      : invite.status === "expired" ? t("login.inviteExpired") : t("login.inviteRevoked")}
                  </p>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">{t("login.closed")}</p>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => { setBusy(true); setErr(""); signInWithGoogle(from).catch((e) => { setErr(isNoInviteError(e) ? t("login.noInvite") : String(e?.message ?? e)); setBusy(false); }); }}
                className="flex h-12 items-center justify-center gap-3 border border-foreground bg-foreground px-4 text-sm font-semibold text-background disabled:opacity-60"
              >
                <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.9-3c-1.1.7-2.4 1.2-4 1.2-3.1 0-5.7-2.1-6.6-4.9H1.4v3.1A12 12 0 0 0 12 24z"/><path fill="#FBBC05" d="M5.4 14.4a7.2 7.2 0 0 1 0-4.7V6.6H1.4a12 12 0 0 0 0 10.9z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.4 6.6l4 3.1C6.3 6.9 8.9 4.8 12 4.8z"/></svg>
                {busy ? t("login.googleBusy") : t("login.google")}
              </button>
              <p className="text-xs text-muted-foreground">{t("login.googleHint")}</p>
              <span className="label-xs text-muted-foreground">{t("login.or")}</span>
              {sent ? (
                <p className="text-xs" role="status">{t("login.emailSent")}</p>
              ) : (
                <form
                  className="grid gap-2"
                  onSubmit={(e) => { e.preventDefault(); if (!email.includes("@")) return; setBusy(true); setErr(""); signInWithEmail(email.trim(), from).then(() => setSent(true)).catch((x) => setErr(isNoInviteError(x) ? t("login.noInvite") : String(x?.message ?? x))).finally(() => setBusy(false)); }}
                >
                  <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t("login.email")} autoComplete="email" className="h-11 border border-border bg-background px-3 text-sm outline-none focus:border-foreground" />
                  <button type="submit" disabled={busy} className="h-11 border border-foreground px-4 text-sm font-semibold disabled:opacity-60">{t("login.emailSend")}</button>
                </form>
              )}
              {err && <p className="text-xs text-destructive" role="alert">{err}</p>}
            </div>
          ) : (
            <PinPad
              hint={t("login.hint")}
              onSubmit={(code) => {
                const ok = unlock(code);
                if (ok) setTimeout(() => navigate(from, { replace: true }), 350);
                return ok;
              }}
            />
          )}
    </>
  );

  /* Referências: a capa com a foto/campo e a marca no centro (desktop, à esquerda) e, no celular,
     o fundo em cima com uma folha de baixo para entrar. O fundo é o mesmo da entrada do app. */
  return (
    <div className="relative min-h-dvh bg-background lg:grid lg:grid-cols-[1.25fr_1fr]">
      <section className="relative h-[44dvh] min-h-64 overflow-hidden text-[#f2efe8] lg:sticky lg:top-0 lg:h-dvh">
        <StageField />
        <div className="absolute inset-0 grid place-items-center">
          <div className="flex animate-fade-up flex-col items-center gap-4">
            <LogoGlyph className="size-14 lg:size-20" title="XLIDE" />
            <span className="text-xs font-semibold tracking-[0.42em] lg:text-sm">XLIDE</span>
          </div>
        </div>
        <div className="absolute inset-x-5 top-5 hidden items-center justify-between font-mono text-[11px] tracking-[0.08em] uppercase opacity-70 lg:flex">
          <span>xlide.app</span>
          <span>EN · PT · NL</span>
        </div>
        <div className="absolute inset-x-5 bottom-5 hidden items-center justify-between font-mono text-[11px] tracking-[0.08em] uppercase opacity-70 lg:flex">
          <span>Web · Remote · QR</span>
          <span>©{new Date().getFullYear()}</span>
        </div>
      </section>

      {/* celular: folha que sobe por cima do fundo; desktop: coluna editorial */}
      <main className="relative z-10 -mt-6 flex min-h-[calc(56dvh+1.5rem)] flex-col border-t border-border bg-background lg:mt-0 lg:min-h-dvh lg:border-t-0">
        <span aria-hidden className="mx-auto mt-2.5 h-1 w-10 bg-muted-foreground/30 lg:hidden" />
        <div className="flex items-center justify-between gap-2 px-5 pt-3 lg:px-10 lg:pt-8">
          <span className="label-xs text-muted-foreground">{t("login.kicker")}</span>
          <div className="flex items-center gap-1">
            <FontSizeControl compact />
            <LanguageMenu />
            <ThemeToggle />
          </div>
        </div>
        <div className="px-5 pt-6 lg:px-10 lg:pt-10">
          <h1 className="display text-[clamp(2.6rem,6.5vw,6.5rem)] leading-[0.92]">{t("login.headline")}</h1>
          <p className="mt-4 max-w-sm text-sm text-muted-foreground">{t("app.tagline")}</p>
        </div>
        <div className="flex flex-1 flex-col justify-end px-5 py-8 lg:px-10 lg:py-10">
          <div className="w-full max-w-sm">{body}</div>
        </div>
        <div className="flex items-center justify-between border-t border-border px-5 py-4 font-mono text-[11px] tracking-[0.08em] text-muted-foreground uppercase lg:px-10">
          <span>XLIDE</span>
          <span>v1 · 2026</span>
        </div>
      </main>
    </div>
  );
}
