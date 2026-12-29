import { useEffect, useState, type ReactNode } from "react";
import { FirstIntro } from "@/components/first-intro";
import { BrowserRouter, HashRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Toaster } from "@/components/ui/sonner";
import { isUnlocked } from "@/lib/auth";
import { ensureMember, shareAllows, supabase, supabaseEnabled } from "@/lib/supabase";
import { PrefsProvider } from "@/lib/prefs";
import { syncBoards } from "@/lib/boards";
import { DECK_CONFLICT, syncFromServer } from "@/lib/store";
import { toast } from "sonner";
import { startUpdateCheck } from "@/lib/update-check";
import { startTracking, trackPage } from "@/lib/track";
import Audit from "@/pages/Audit";
import Settings from "@/pages/Settings";
import { LOCALES, type Locale } from "@/lib/types";
import BoardPage, { BoardViewPage } from "@/pages/Board";
import Boards from "@/pages/Boards";
import Dashboard from "@/pages/Dashboard";
import Editor from "@/pages/Editor";
import Identity from "@/pages/Identity";
import Graphics from "@/pages/Graphics";
import Login from "@/pages/Login";
import Music from "@/pages/Music";
import Present from "@/pages/Present";
import Play from "@/pages/Play";
import Print from "@/pages/Print";
import Remote from "@/pages/Remote";
import Viewer from "@/pages/Viewer";
import Site from "@/pages/Site";
import ShareView from "@/pages/ShareView";
import Shares, { ShareInsights } from "@/pages/Shares";

/** O XLIDE abre na Visão geral (/v2/inicio.html). Sem o Supabase (modo local), "/" segue sendo o painel de slides. */
function Home() {
  useEffect(() => {
    if (!supabaseEnabled) return;
    const q = location.search + location.hash;
    // Volta do Google/e-mail caiu na raiz (Site URL): o cliente está trocando o ?code= pela sessão agora.
    // Sair antes disso cancelava a troca e a pessoa ficava presa no login.
    if (/[?&#](error|error_description)=/.test(q)) return void location.replace("/login" + location.search + location.hash);
    if (/[?&#](code|access_token|token_hash)=/.test(q)) {
      void supabase!.auth.getSession().then(() => location.replace("/v2/inicio.html"));
      return;
    }
    location.replace("/v2/inicio.html" + location.search);
  }, []);
  return supabaseEnabled ? null : <Dashboard />;
}

/** Static hosts without SPA rewrites (e.g. a preview) use #/ routes. */
const Router = import.meta.env.VITE_HASH_ROUTER ? HashRouter : BrowserRouter;

/** Registra a troca de página para o relatório de uso. */
function PageTracker() {
  const loc = useLocation();
  useEffect(() => trackPage(loc.pathname), [loc.pathname]);
  return null;
}

/** Com o Supabase, a sessão sozinha não basta: a pessoa precisa estar na equipe (perfil criado pelo convite). */
let memberCheck: Promise<boolean> | null = null;
function RequireCode({ children }: { children: ReactNode }) {
  const loc = useLocation();
  const [member, setMember] = useState(true);
  // cliente com link de edição (/c/…): abre só o deck ou o board do link, no editor
  const viaShare = shareAllows(loc.pathname);
  useEffect(() => {
    if (!supabaseEnabled || !isUnlocked() || viaShare) return;
    memberCheck ??= ensureMember().catch(() => true); // sem rede: deixa abrir com a cópia local
    void memberCheck.then(setMember);
  }, [viaShare]);
  if (viaShare && isUnlocked()) return children;
  if (!isUnlocked() || !member) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />;
  return children;
}

export default function App() {
  useEffect(() => {
    // o servidor tinha uma versão mais nova do deck: este navegador passou a usá-la (não grava por cima)
    const onConflict = () => toast.info("Este deck também foi alterado noutro lado. Juntámos as alterações: as tuas ficaram.");
    window.addEventListener(DECK_CONFLICT, onConflict);
    return () => window.removeEventListener(DECK_CONFLICT, onConflict);
  }, []);
  useEffect(() => {
    startTracking();
    // Num link de deck, o deck pedido vem primeiro: a lista completa (todos os decks e boards, vários MB)
    // espera uns segundos para não disputar a rede com ele.
    const deckLink = /^\/(p|present|play|print|view)\//.test(location.pathname);
    const syncAll = () => {
      syncFromServer();
      syncBoards();
    };
    const timer = deckLink ? setTimeout(syncAll, 4000) : (syncAll(), undefined);
    startUpdateCheck(() => {
      const l = document.documentElement.lang.slice(0, 2) as Locale;
      return LOCALES.includes(l) ? l : "en";
    });
    return () => clearTimeout(timer);
  }, []);
  return (
    <PrefsProvider>
      <Router>
        <PageTracker />
        <FirstIntro />
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/" element={<RequireCode><Home /></RequireCode>} />
          <Route path="/slides" element={<RequireCode><Dashboard /></RequireCode>} />
          <Route path="/boards" element={<RequireCode><Boards /></RequireCode>} />
          <Route path="/b/:id" element={<RequireCode><BoardPage /></RequireCode>} />
          {/* Acompanhar ao vivo: só a equipe. Para clientes, o link /c/… (Compartilhamentos). */}
          <Route path="/board/:id" element={<RequireCode><BoardViewPage /></RequireCode>} />
          <Route path="/identity" element={<RequireCode><Identity /></RequireCode>} />
          <Route path="/elementos" element={<RequireCode><Graphics /></RequireCode>} />
          <Route path="/p/:id" element={<RequireCode><Editor /></RequireCode>} />
          <Route path="/present/:id" element={<RequireCode><Present /></RequireCode>} />
          <Route path="/audit" element={<RequireCode><Audit /></RequireCode>} />
          <Route path="/shares" element={<RequireCode><Shares /></RequireCode>} />
          <Route path="/shares/:id" element={<RequireCode><ShareInsights /></RequireCode>} />
          <Route path="/settings" element={<RequireCode><Settings /></RequireCode>} />
          <Route path="/music" element={<RequireCode><Music /></RequireCode>} />
          <Route path="/play/:id" element={<RequireCode><Play /></RequireCode>} />
          <Route path="/print/:id" element={<RequireCode><Print /></RequireCode>} />
          <Route path="/fill/:id" element={<Print fill />} />
          {/* Remote asks for the passcode itself so a phone can pair in one step. */}
          <Route path="/remote/:id" element={<Remote />} />
          {/* Audience view is public: shared by link / QR. */}
          <Route path="/view/:id" element={<Viewer />} />
          <Route path="/c/:id" element={<ShareView />} />
          {/* Public site: the deck as a responsive page + PDF download. */}
          <Route path="/s/:id" element={<Site />} />
          <Route path="/s/:id/pdf" element={<Print site />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Router>
      <Toaster />
    </PrefsProvider>
  );
}
