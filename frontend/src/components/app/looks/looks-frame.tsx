"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BookOpen } from "lucide-react";
import { toast } from "sonner";

import { PageHeader } from "@/components/app/page-header";
import { tutorialDone } from "@/components/app/setup-tutorial";
import { useSession } from "@/lib/auth-client";
import { loadModels } from "@/lib/influencer-models";
import { LOOK_PAGES, lookPageFor, type LookPageId } from "@/lib/look-pages";
import { LOOK_POSES, lookPersonas } from "@/lib/look-prompts";
import { looksApi, rememberLooksAccess, type LookAccess, type LookAudience, type LookItem, type LookProduct } from "@/lib/looks-api";
import { OPEN_SUGGESTION_EVENT } from "@/lib/suggestion";
import { LOOK_PAGE_ICONS } from "./icons";
import { LookFlow, MAX_FLOW_POSES } from "./look-flow";
import { LOOKS_GUIDE_KEY, LooksGuide, looksGuideSeen } from "./looks-guide";
import { card, chip, primary, quiet } from "./ui";

type LooksValue = {
  products: LookProduct[] | null; limit: number; reloadProducts: () => void;
  items: LookItem[] | null; galleryError: string; reloadGallery: () => void;
  poses: string[]; togglePose: (id: string) => void; influencers: string[];
  /** Marca o produto no fluxo e abre a página do Fluxo (o botão "Gerar look" da Vitrine). */
  pickForFlow: (productId: string) => void;
  /** Tela cheia para o trabalho no celular: esconde o cabeçalho, o aviso e os links quando um lote de postagem está aberto. */
  setFocus: (on: boolean) => void;
};
const POSES_KEY = "cg-looks-poses";
const POLICY_KEY = "cg-looks-politica-de-imagens";
const DEFAULT_POSES = ["espelho-zoom", "giro"];
const LooksContext = createContext<LooksValue | null>(null);

/** O que as páginas do Looks dividem: a vitrine, a galeria e as poses marcadas para o fluxo. */
export function useLooks(): LooksValue {
  const value = useContext(LooksContext);
  if (!value) throw new Error("useLooks fora das páginas do Looks");
  return value;
}

/**
 * Moldura das páginas do Looks com IA (teste): cada parte (Fluxo, Vitrine, Prompts, Galeria) é uma página com item
 * próprio no menu. A moldura confere quem pode usar, guarda o que as páginas dividem e mantém o Fluxo montado, para a
 * fila de envios continuar andando enquanto a pessoa visita as outras páginas.
 */
export function LooksFrame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "/looks";
  const router = useRouter();
  const page = lookPageFor(pathname);
  const { data: session } = useSession();
  const userId = session?.user?.id;

  const [access, setAccess] = useState<LookAccess | null>(null);
  const [accessError, setAccessError] = useState("");
  // A política de imagens: entra marcada até o efeito ler o aceite guardado desta conta neste navegador.
  const [policyOk, setPolicyOk] = useState(true);
  useEffect(() => {
    if (!userId) return;
    try { setPolicyOk(window.localStorage.getItem(`${POLICY_KEY}:${userId}`) === "1"); } catch { setPolicyOk(false); }
  }, [userId]);
  const acceptPolicy = () => {
    setPolicyOk(true);
    try { window.localStorage.setItem(`${POLICY_KEY}:${userId}`, "1"); } catch { /* aceito só nesta visita */ }
  };
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    looksApi.status().then((value) => { if (alive) { setAccess(value); setAccessError(""); rememberLooksAccess(value); } })
      .catch((e: Error) => { if (alive) setAccessError(e.message); });
    return () => { alive = false; };
  }, [userId]);
  const allowed = Boolean(access?.can_view);
  // O passo a passo abre sozinho na primeira visita (depois do tutorial de entrada da conta) e volta pelo botão "Como usar".
  const [guide, setGuide] = useState(false);
  const isAdmin = Boolean(access?.admin);
  useEffect(() => { if (allowed && !looksGuideSeen() && (isAdmin || tutorialDone())) setGuide(true); }, [allowed, isAdmin]);
  const closeGuide = () => {
    setGuide(false);
    try { window.localStorage.setItem(LOOKS_GUIDE_KEY, "1"); } catch { /* só não lembra */ }
  };

  const [products, setProducts] = useState<LookProduct[] | null>(null);
  const [limit, setLimit] = useState(100);
  const [items, setItems] = useState<LookItem[] | null>(null);
  const [error, setError] = useState("");
  const [galleryError, setGalleryError] = useState("");
  // As poses da última vez ficam lembradas neste navegador: quem volta só solta a foto e envia.
  const [poses, setPoses] = useState<string[]>(DEFAULT_POSES);
  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(POSES_KEY) || "null") as unknown;
      const valid = Array.isArray(saved) ? saved.filter((id): id is string => LOOK_POSES.some((pose) => pose.id === id)).slice(0, MAX_FLOW_POSES) : [];
      if (valid.length) setPoses(valid);
    } catch { /* fica com as duas de partida */ }
  }, []);
  const [pickRequest, setPickRequest] = useState<{ id: string; n: number } | null>(null);
  const [influencers, setInfluencers] = useState<string[]>([]);
  useEffect(() => { setInfluencers(lookPersonas(loadModels()).map((item) => item.name)); }, []);

  const reloadProducts = useCallback(async () => {
    try { const data = await looksApi.products(); setProducts(data.products); setLimit(data.limit); setError(""); } catch (e) { setError((e as Error).message); setProducts((current) => current ?? []); }
  }, []);
  const reloadGallery = useCallback(async () => {
    try { setItems((await looksApi.gallery()).items); setGalleryError(""); } catch (e) { setGalleryError((e as Error).message); }
  }, []);
  const onGallery = page.id === "galeria";
  useEffect(() => { if (allowed) void reloadProducts(); }, [allowed, reloadProducts]);
  // Fora da Galeria, uma leitura só (para o contador do celular); na Galeria, o efeito de baixo cuida.
  useEffect(() => { if (allowed && !onGallery) void reloadGallery(); }, [allowed, onGallery, reloadGallery]);
  // A galeria se atualiza ao abrir e depois sozinha: os resultados chegam enquanto o Flow ainda está gerando.
  useEffect(() => {
    if (!allowed || page.id !== "galeria") return;
    void reloadGallery();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void reloadGallery(); }, 15000);
    return () => window.clearInterval(timer);
  }, [allowed, page.id, reloadGallery]);

  const togglePose = useCallback((id: string) => setPoses((current) => {
    const next = current.includes(id) ? current.filter((item) => item !== id) : current.length >= MAX_FLOW_POSES ? current : [...current, id];
    try { window.localStorage.setItem(POSES_KEY, JSON.stringify(next)); } catch { /* só não lembra */ }
    return next;
  }), []);
  const pickForFlow = useCallback((productId: string) => { setPickRequest((current) => ({ id: productId, n: (current?.n ?? 0) + 1 })); router.push("/looks"); }, [router]);
  // No celular, com um lote aberto, a fila de postagem fica no alto da tela: o que é do topo da página sai da frente.
  const [focus, setFocus] = useState(false);
  useEffect(() => { if (page.id !== "postagem") setFocus(false); }, [page.id]);
  const onPhone = focus ? "max-sm:hidden" : "";
  const value = useMemo<LooksValue>(() => ({
    products, limit, reloadProducts: () => void reloadProducts(), items, galleryError, reloadGallery: () => void reloadGallery(), poses, togglePose, influencers, pickForFlow, setFocus,
  }), [products, limit, reloadProducts, items, galleryError, reloadGallery, poses, togglePose, influencers, pickForFlow]);

  const count = (id: LookPageId) => id === "vitrine" && products ? products.length : id === "galeria" && items ? items.filter((entry) => entry.review !== "rejected").length : null;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 p-4 sm:p-8">
      <PageHeader icon={LOOK_PAGE_ICONS[page.id]} title={`${page.title} (EM CONSTRUÇÃO)`} description={page.text} className={onPhone}
        action={allowed ? <button type="button" onClick={() => setGuide(true)} className={quiet}><BookOpen className="size-4" /> Como usar o Looks</button> : undefined} />
      {accessError ? <p className="rounded-[14px] border border-[#E5484D]/30 bg-[#E5484D]/10 p-4 text-sm text-white/85">Não consegui conferir o acesso agora: {accessError}</p>
        : !access ? <div className={`${card} h-40 animate-pulse`} aria-label="Carregando" />
        : !allowed ? <p className={`${card} p-5 text-sm leading-relaxed text-white/80`} data-testid="looks-closed">Esta tela está em teste: por enquanto só o administrador usa.</p>
        : (
          <LooksContext.Provider value={value}>
            <div className="space-y-5" data-testid="looks-studio">
              {!policyOk ? <PolicyNotice onAccept={acceptPolicy} /> : null}
              <div className={onPhone}><TestNotice access={access} onChanged={setAccess} /></div>
              <LooksGuide open={guide} onClose={closeGuide} onGo={(href) => router.push(href)} />
              {/* No celular o menu lateral não aparece: as páginas do Looks ficam aqui. */}
              <nav aria-label="Páginas do Looks com IA" className={`flex flex-wrap gap-1 md:hidden ${onPhone}`}>
                {LOOK_PAGES.map((item) => (
                  <Link key={item.id} href={item.href} aria-current={item.id === page.id ? "page" : undefined} className={`${chip(item.id === page.id)} inline-flex items-center`}>
                    {item.name}{count(item.id) !== null ? <span aria-hidden className="ml-1.5 text-white/50">{count(item.id)}</span> : null}
                  </Link>
                ))}
              </nav>
              {error ? <p className="rounded-[14px] border border-[#E5484D]/30 bg-[#E5484D]/10 p-4 text-sm text-white/85">Não consegui carregar a vitrine: {error}</p> : null}
              <div hidden={page.id !== "fluxo"}>
                <LookFlow products={products} poses={poses} active={page.id === "fluxo"} pickRequest={pickRequest} onTogglePose={togglePose} onProductsChanged={reloadProducts}
                  onOpenShowcase={() => router.push("/looks/vitrine")} onOpenGallery={() => router.push("/looks/galeria")} onResults={() => void reloadGallery()} />
              </div>
              {children}
            </div>
          </LooksContext.Provider>
        )}
    </div>
  );
}

/** O aviso de teste no alto de cada página. O administrador também escolhe aqui quem usa: só ele ou todos os membros. */
function TestNotice({ access, onChanged }: { access: LookAccess; onChanged: (value: LookAccess) => void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const open = access.open;

  async function set(audience: LookAudience) {
    setBusy(true);
    try {
      await looksApi.setAudience(audience);
      const next = { ...access, open: audience === "members", audience };
      onChanged(next);
      rememberLooksAccess(next, true);
      toast.success(audience === "members" ? "Looks com IA liberado para todos os membros" : "Looks com IA visível só para você");
    } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
    setAsking(false);
  }

  return (
    <div className="space-y-3 rounded-[14px] border border-[#F5B454]/30 bg-[#F5B454]/10 p-4 text-sm leading-relaxed text-white/85" data-testid="looks-notice">
      <p>
        {access.admin ? (open ? "Em construção, liberada para todos os membros." : "Em construção, visível só para você.") : "Esta função está em construção."}
        {" "}As imagens e os vídeos são criados na sua conta do Google Flow, pela extensão do ClipGringa.
        {!access.admin ? <>{" "}Se algo não sair como esperado, <button type="button" className="underline underline-offset-2" onClick={() => window.dispatchEvent(new Event(OPEN_SUGGESTION_EVENT))}>conte pra gente</button>.</> : null}
      </p>
      {access.admin ? (
        asking ? (
          <div className="flex flex-wrap items-center gap-2" data-testid="looks-release-confirm">
            <span className="min-w-0 flex-1">Liberar para todos os membros? O Looks com IA passa a aparecer no menu e na tela inicial deles.</span>
            <button type="button" disabled={busy} onClick={() => void set("members")} className={primary}>Liberar para os membros</button>
            <button type="button" disabled={busy} onClick={() => setAsking(false)} className={quiet}>Cancelar</button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Quem usa o Looks com IA">
            <span className="mr-2 text-white/70">Quem usa:</span>
            <button type="button" disabled={busy} aria-pressed={!open} onClick={() => { if (open) void set("admin"); }} className={chip(!open)}>Só eu</button>
            <button type="button" disabled={busy} aria-pressed={open} onClick={() => { if (!open) setAsking(true); }} className={chip(open)}>Todos os membros</button>
          </div>
        )
      ) : null}
    </div>
  );
}
/** Aviso de entrada do Looks: ao usar, a pessoa concorda com a política de imagens do ClipGringa. */
function PolicyNotice({ onAccept }: { onAccept: () => void }) {
  return (
    <div role="note" data-testid="looks-policy" className="flex flex-wrap items-start gap-3 rounded-[14px] border border-[#7B3FE4]/40 bg-[#7B3FE4]/10 p-4 text-sm leading-relaxed text-white/85">
      <p className="min-w-0 flex-1">
        <strong className="font-semibold text-white">Política de imagens:</strong> é contra a política do ClipGringa usar imagens de terceiros (fotos de pessoas, marcas ou bancos de imagens) sem autorização. Cada usuário é responsável pelos atos das suas contas.
      </p>
      <button type="button" onClick={onAccept} className={primary}>Li e aceito</button>
    </div>
  );
}
