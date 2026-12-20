"use client";

import { useCallback, useEffect, useState } from "react";

import { useSession } from "@/lib/auth-client";
import { loadModels } from "@/lib/influencer-models";
import { lookPersonas } from "@/lib/look-prompts";
import { looksApi, type LookItem, type LookProduct } from "@/lib/looks-api";
import { LookFlow, MAX_FLOW_POSES } from "./look-flow";
import { LookGallery } from "./look-gallery";
import { PromptGallery } from "./prompt-gallery";
import { Showcase } from "./showcase";
import { card, chip } from "./ui";

type Tab = "fluxo" | "vitrine" | "prompts" | "galeria";
const TABS: { id: Tab; name: string }[] = [{ id: "fluxo", name: "Fluxo" }, { id: "vitrine", name: "Vitrine" }, { id: "prompts", name: "Prompts" }, { id: "galeria", name: "Galeria" }];

/** Looks com IA (teste): vitrine de produtos, poses prontas, fluxo em lote no Flow e galeria. Por enquanto só o administrador usa. */
export function LooksStudio() {
  const { data: session, isPending } = useSession();
  const admin = Boolean((session?.user as { is_admin?: boolean } | undefined)?.is_admin);
  const [tab, setTab] = useState<Tab>("fluxo");
  const [products, setProducts] = useState<LookProduct[] | null>(null);
  const [limit, setLimit] = useState(400);
  const [items, setItems] = useState<LookItem[] | null>(null);
  const [error, setError] = useState("");
  const [galleryError, setGalleryError] = useState("");
  const [poses, setPoses] = useState<string[]>(["espelho-zoom", "giro"]);
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => { setNames(lookPersonas(loadModels()).map((item) => item.name)); }, []);

  const loadProducts = useCallback(async () => {
    try { const data = await looksApi.products(); setProducts(data.products); setLimit(data.limit); setError(""); } catch (e) { setError((e as Error).message); setProducts((current) => current ?? []); }
  }, []);
  const loadGallery = useCallback(async () => {
    try { setItems((await looksApi.gallery()).items); setGalleryError(""); } catch (e) { setGalleryError((e as Error).message); }
  }, []);
  useEffect(() => { if (admin) { void loadProducts(); void loadGallery(); } }, [admin, loadProducts, loadGallery]);
  // A galeria se atualiza sozinha: os resultados chegam enquanto o Flow ainda está gerando.
  useEffect(() => {
    if (!admin || tab !== "galeria") return;
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void loadGallery(); }, 15000);
    return () => window.clearInterval(timer);
  }, [admin, tab, loadGallery]);

  const togglePose = (id: string) => setPoses((current) => current.includes(id) ? current.filter((item) => item !== id) : current.length >= MAX_FLOW_POSES ? current : [...current, id]);

  if (isPending) return <div className={`${card} h-40 animate-pulse`} aria-label="Carregando" />;
  if (!admin) return <p className={`${card} p-5 text-sm leading-relaxed text-white/80`} data-testid="looks-closed">Esta tela está em teste: por enquanto só o administrador usa.</p>;

  return (
    <div className="space-y-5" data-testid="looks-studio">
      <p className="rounded-[14px] border border-[#F5B454]/30 bg-[#F5B454]/10 p-4 text-sm leading-relaxed text-white/85">
        Tela em teste, visível só para o administrador. As imagens e os vídeos são criados na sua conta do Google Flow, pela extensão do ClipGringa.
      </p>
      <div className="flex flex-wrap gap-1" role="tablist" aria-label="Partes da tela">
        {TABS.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => setTab(item.id)} className={chip(tab === item.id)}>
            {item.name}{item.id === "vitrine" && products ? <span aria-hidden className="ml-1.5 text-white/50">{products.length}</span> : null}
            {item.id === "galeria" && items ? <span aria-hidden className="ml-1.5 text-white/50">{items.filter((entry) => entry.review !== "rejected").length}</span> : null}
          </button>
        ))}
      </div>
      {error ? <p className="rounded-[14px] border border-[#E5484D]/30 bg-[#E5484D]/10 p-4 text-sm text-white/85">Não consegui carregar a vitrine: {error}</p> : null}
      <div hidden={tab !== "fluxo"}><LookFlow products={products} poses={poses} onTogglePose={togglePose} onOpenShowcase={() => setTab("vitrine")} onResults={() => void loadGallery()} /></div>
      {tab === "vitrine" ? <Showcase products={products} limit={limit} influencers={names} onChanged={() => void loadProducts()} /> : null}
      {tab === "prompts" ? <PromptGallery selected={poses} onToggle={togglePose} /> : null}
      {tab === "galeria" ? <LookGallery items={items} error={galleryError} onChanged={() => void loadGallery()} onOpenFlow={() => setTab("fluxo")} /> : null}
    </div>
  );
}
