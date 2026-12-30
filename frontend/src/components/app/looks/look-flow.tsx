"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Check, ImagePlus, Loader2, Pencil, Play, Square, X } from "lucide-react";
import { toast } from "sonner";

import { FlowRunPanel, type FlowProgress } from "@/components/app/flow-run-panel";
import { useFlowConnection } from "@/hooks/use-flow-connection";
import { FLOW_CHOICES, LOWER_PRIORITY, defaultFlowCategory, effectiveFlowId, saveFlowCategory, visibleFlowChoices } from "@/lib/flow-models";
import { pushFlowPackage } from "@/lib/flow-push";
import { fileToDataUrl, loadModels } from "@/lib/influencer-models";
import { LOOK_POSES, buildLookPackage, lookFilePrefix, lookPersonas, productNameFromFile, resolvePersonaId, type LookPersona } from "@/lib/look-prompts";
import { describeLook, describePerson, looksApi, productImageData, productImageUrl, type LookProduct } from "@/lib/looks-api";
import { takeKind, takeTag, withTake, type TakeKind } from "@/lib/take-kinds";
import { card, chip, field, label, primary, quiet } from "./ui";

export const MAX_FLOW_POSES = 6;
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
const SHOWN = 11; // com o botão de adicionar, duas fileiras no computador
const CHOICE_KEY = "cg-looks-influencer";
type QueueState = "fila" | "enviando" | "gerando" | "pronto" | "erro";
/** O pacote chega na extensão, mas quem abre o projeto e começa é a pessoa, na aba do Flow: sem esse aviso parecia travado. */
export const FLOW_NEXT = "Pacote enviado. Agora, na aba do Flow: clique em “Novo projeto” (se não achar o botão, abra “Projetos”) e depois em “Começar”, no painel do ClipGringa. Os vídeos só começam depois disso.";
type QueueItem = { product: LookProduct; state: QueueState; note: string; runId: string };
const STATE_TEXT: Record<QueueState, string> = { fila: "Na fila", enviando: "Enviando ao Flow", gerando: "Gerando no Flow", pronto: "Pronto", erro: "Parou" };
const NO_EXTENSION = "Não encontrei a extensão do Flow neste navegador. Ligue a extensão em Conectar ao Flow e envie de novo.";
type Choice = { id: string; name: string; look: string; photo: string };

function savedChoice(): Choice {
  try { const value = JSON.parse(window.localStorage.getItem(CHOICE_KEY) || "null") as Partial<Choice> | null; return { id: String(value?.id || ""), name: String(value?.name || ""), look: String(value?.look || ""), photo: typeof value?.photo === "string" ? value.photo : "" }; } catch { return { id: "", name: "", look: "", photo: "" }; }
}

/**
 * Fluxo de look em lote, feito para ser o caminho mais curto: a pessoa solta (ou cola) a foto do produto aqui mesmo, a
 * influencer e as poses já vêm escolhidas (as da última vez), e falta só apertar "Enviar ao Flow". Cada produto vira um
 * envio ao Flow, um depois do outro. A foto solta aqui fica guardada na Vitrine, com a roupa lida pela IA em segundo plano.
 */
export function LookFlow({ products, poses, active = true, pickRequest = null, onTogglePose, onProductsChanged, onOpenShowcase, onOpenGallery, onResults }: {
  products: LookProduct[] | null; poses: string[]; active?: boolean; pickRequest?: { id: string; n: number } | null;
  onTogglePose: (id: string) => void; onProductsChanged: () => Promise<void> | void; onOpenShowcase: () => void; onOpenGallery: () => void; onResults: () => void;
}) {
  const { state: flowState, account } = useFlowConnection(true, false);

  // Influencer: a da última vez; na primeira, a primeira de Meus modelos ou a primeira pronta. Nunca começa vazio.
  const [personas, setPersonas] = useState<LookPersona[]>(() => lookPersonas([]));
  const [personaId, setPersonaId] = useState(() => lookPersonas([])[0]?.id ?? "outra");
  const [custom, setCustom] = useState({ name: "", look: "", photo: "" });
  const [readingPersona, setReadingPersona] = useState(false);
  const avatarInput = useRef<HTMLInputElement>(null);
  const customRef = useRef(custom);
  customRef.current = custom;
  useEffect(() => {
    const list = lookPersonas(loadModels());
    const saved = savedChoice();
    setPersonas(list);
    setCustom({ name: saved.name, look: saved.look, photo: saved.photo });
    setPersonaId(saved.id === "outra" && saved.look.trim() ? "outra" : resolvePersonaId(saved.id, list) ?? list[0]?.id ?? "outra");
  }, []);
  const remember = (id: string, values = custom) => { try { window.localStorage.setItem(CHOICE_KEY, JSON.stringify({ id, ...values })); } catch { /* só não lembra */ } };
  const choose = (id: string) => { setPersonaId(id); remember(id); };
  const describe = (values: { name: string; look: string; photo: string }) => { setCustom(values); customRef.current = values; remember("outra", values); };
  // Foto do avatar: a pessoa pode subir a própria foto; ela fica guardada neste navegador e a IA escreve "Como ela é".
  const addAvatar = async (file: File) => {
    if (!IMAGE_TYPES.includes(file.type)) { toast.error("Envie a foto do avatar em PNG, JPG ou WebP."); return; }
    try {
      const photo = await fileToDataUrl(file, 512);
      describe({ ...customRef.current, photo });
      setPersonaId("outra");
      remember("outra", { ...customRef.current, photo });
      setReadingPersona(true);
      try {
        const look = await describePerson(file);
        if (look) describe({ ...customRef.current, look });
      } catch { /* sem leitura: a pessoa escreve em "Como ela é" */ }
    } catch { toast.error("Não consegui abrir a foto do avatar."); }
    setReadingPersona(false);
  };
  const persona: LookPersona | null = personaId === "outra"
    ? (custom.look.trim() ? { id: "outra", name: custom.name.trim() || "Influencer", look: custom.look.trim(), setting: "", group: "Outra", photo: custom.photo || undefined } : null)
    : personas.find((item) => item.id === personaId) ?? null;

  // Produtos: os da vitrine, mais as fotos soltas, coladas ou escolhidas aqui (que entram na vitrine e já ficam marcadas).
  const [picked, setPicked] = useState<string[]>([]);
  const [tag, setTag] = useState("");
  const [all, setAll] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [uploads, setUploads] = useState<{ key: string; url: string }[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const reading = useRef<Record<string, Promise<void> | undefined>>({});
  const looks = useRef<Record<string, string>>({});
  const tags = useMemo(() => [...new Set((products ?? []).map((item) => item.influencer).filter(Boolean))].sort(), [products]);
  const visible = (products ?? []).filter((item) => !tag || item.influencer === tag);
  const shown = all ? visible : visible.filter((item, index) => index < SHOWN || picked.includes(item.id));
  const toggleProduct = (id: string) => setPicked((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  // O X do cartão apaga a foto (pedido do dono em 29/12). Ela sai da Vitrine também, por isso pede confirmação.
  const [removing, setRemoving] = useState("");
  const [deleting, setDeleting] = useState("");
  async function removeProduct(product: LookProduct) {
    setDeleting(product.id);
    try {
      await looksApi.deleteProduct(product.id);
      setPicked((current) => current.filter((id) => id !== product.id));
      setRemoving("");
      toast.success("Foto apagada");
      await onProductsChanged();
    } catch (e) { toast.error((e as Error).message); }
    setDeleting("");
  }
  useEffect(() => { if (pickRequest) setPicked((current) => current.includes(pickRequest.id) ? current : [...current, pickRequest.id]); }, [pickRequest]);
  // Vitrine com um produto só: ele já vem marcado (não há o que escolher).
  const loaded = products !== null;
  const only = products?.length === 1 ? products[0].id : "";
  useEffect(() => { if (loaded && only) setPicked((current) => (current.length ? current : [only])); }, [loaded, only]);

  const addPhotos = useCallback(async (files: File[]) => {
    const images = files.filter((file) => IMAGE_TYPES.includes(file.type));
    if (!images.length) { toast.error("Envie as fotos em PNG, JPG ou WebP."); return; }
    const pending = images.map((file, index) => ({ key: `${Date.now()}-${index}`, url: URL.createObjectURL(file), file }));
    setUploads((current) => [...current, ...pending.map(({ key, url }) => ({ key, url }))]);
    for (const item of pending) {
      try {
        const { product } = await looksApi.addProduct({ image: item.file, name: productNameFromFile(item.file.name), code: "", link: "", influencer: "", look: "" });
        setPicked((current) => current.includes(product.id) ? current : [...current, product.id]);
        await onProductsChanged();
        // A descrição da roupa é lida em segundo plano: ajuda quando o Flow não aproveita a foto de referência.
        // Se a leitura falhar (sem chave de IA, por exemplo), a foto vai como referência do mesmo jeito.
        reading.current[product.id] = describeLook(item.file).then(async (look) => {
          if (!look) return;
          looks.current[product.id] = look;
          await looksApi.updateProduct(product.id, { look });
          await onProductsChanged();
        }).catch(() => undefined);
      } catch (error) { toast.error((error as Error).message); }
      URL.revokeObjectURL(item.url);
      setUploads((current) => current.filter((entry) => entry.key !== item.key));
    }
  }, [onProductsChanged]);

  // Ctrl+V com a foto copiada entra direto, enquanto esta página é a que está na tela.
  useEffect(() => {
    if (!active) return;
    const onPaste = (event: ClipboardEvent) => {
      const files = [...(event.clipboardData?.files ?? [])].filter((file) => IMAGE_TYPES.includes(file.type));
      if (files.length) { event.preventDefault(); void addPhotos(files); }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [active, addPhotos]);

  const [model, setModel] = useState(LOWER_PRIORITY.id);
  useEffect(() => { setModel(defaultFlowCategory(true)); }, []);
  const chosen = FLOW_CHOICES.find((item) => item.id === effectiveFlowId(model, account.plan)) ?? FLOW_CHOICES[1];
  const chosenPoses = LOOK_POSES.filter((pose) => poses.includes(pose.id));
  const chosenProducts = (products ?? []).filter((item) => picked.includes(item.id));
  const videos = chosenProducts.length * chosenPoses.length;

  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [auto, setAuto] = useState(false);
  const current = useRef<{ runId: string; raw: string; label: string } | null>(null);
  const sending = useRef(false);
  const patch = (productId: string, fields: Partial<QueueItem>) => setQueue((items) => items.map((item) => item.product.id === productId ? { ...item, ...fields } : item));
  const busy = queue.some((item) => item.state === "enviando" || item.state === "gerando");

  const sendNext = useCallback(async (items: QueueItem[]) => {
    const next = items.find((item) => item.state === "fila");
    if (!next || !persona || sending.current) { if (!next) setAuto(false); return; }
    sending.current = true;
    patch(next.product.id, { state: "enviando", note: "" });
    try {
      // Foto que acabou de entrar: espera um pouco a leitura da roupa, para a descrição ir junto no prompt.
      if (!next.product.look && reading.current[next.product.id]) await Promise.race([reading.current[next.product.id], new Promise((resolve) => window.setTimeout(resolve, 8000))]);
      const product = next.product.look ? next.product : { ...next.product, look: looks.current[next.product.id] ?? "" };
      const run = await looksApi.startRun(product.id, persona.name, chosenPoses.map((pose) => pose.name));
      const raw = buildLookPackage({
        runId: run.id, persona, product, poses: chosenPoses, model: chosen,
        lowerPriority: chosen.id === LOWER_PRIORITY.id, productImage: await productImageData(next.product.id),
      });
      const ok = await pushFlowPackage(raw, run.package);
      if (!ok) { patch(next.product.id, { state: "erro", note: NO_EXTENSION }); setAuto(false); return; }
      current.current = { runId: run.id, raw, label: run.package };
      patch(next.product.id, { state: "gerando", runId: run.id, note: FLOW_NEXT });
    } catch (error) {
      patch(next.product.id, { state: "erro", note: (error as Error).message });
      setAuto(false);
    } finally { sending.current = false; }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [persona, chosen, poses]);

  function start() {
    if (!persona || !chosenProducts.length || !chosenPoses.length) return;
    const items = chosenProducts.map((product) => ({ product, state: "fila" as const, note: "", runId: "" }));
    setQueue(items);
    setAuto(true);
    void sendNext(items);
  }

  // A extensão publica o andamento: quando o envio atual termina, marca o produto e manda o próximo da fila.
  const queueRef = useRef(queue); queueRef.current = queue;
  const autoRef = useRef(auto); autoRef.current = auto;
  useEffect(() => {
    const onProgress = (event: MessageEvent) => {
      if (event.source !== window || event.data?.source !== "clipgringa-flow" || event.data?.type !== "progress" || !event.data.data) return;
      const run = current.current;
      const progress = event.data.data as FlowProgress;
      if (!run || !Array.isArray(progress.jobs)) return;
      const mine = progress.jobs.filter((job) => String(job.file || "").startsWith(lookFilePrefix(run.runId)));
      if (!mine.length) return;
      const item = queueRef.current.find((entry) => entry.runId === run.runId);
      if (!item || item.state !== "gerando") return;
      const done = mine.filter((job) => job.done).length;
      const failed = mine.filter((job) => job.error && !job.done).length;
      if (!progress.running && done + failed === 0 && !progress.startedAt) { patch(item.product.id, { note: FLOW_NEXT }); return; }   // ninguém clicou em Começar ainda
      if (progress.running || done + failed < mine.length) {
        patch(item.product.id, { note: `${done} de ${mine.length} ${mine.length === 1 ? "vídeo pronto" : "vídeos prontos"}. O próximo produto só vai quando este terminar.` });
        return;
      }
      const state: QueueState = done > 0 ? "pronto" : "erro";
      const note = failed ? `${done} de ${mine.length} ${mine.length === 1 ? "vídeo" : "vídeos"}. ${failed} ${failed === 1 ? "cena falhou" : "cenas falharam"} no Flow.` : `${done} ${done === 1 ? "vídeo pronto" : "vídeos prontos"}. Veja na Galeria.`;
      const items = queueRef.current.map((entry) => entry.product.id === item.product.id ? { ...entry, state, note } : entry);
      setQueue(items);
      onResults();
      if (autoRef.current) window.setTimeout(() => { void sendNext(items); }, 2500);
    };
    window.addEventListener("message", onProgress);
    return () => window.removeEventListener("message", onProgress);
  }, [sendNext, onResults]);

  // Mais um take de uma cena: manda um pacote de uma cena só, no mesmo envio (o resultado continua ligado ao produto).
  const retakes = useRef<Record<string, number>>({});
  const retake = (_vbase: number, sbase: number, kind: TakeKind = "same") => {
    const run = current.current;
    if (!run) return;
    const pkg = JSON.parse(run.raw) as { videos: { scenes: { label: string; imagePrompt: string; videoPrompt: string; file: string; src: number }[] }[] };
    const scene = pkg.videos[0]?.scenes[sbase];
    if (!scene) return;
    const n = (retakes.current[`${run.runId}-${sbase}`] ?? 1) + 1;
    retakes.current[`${run.runId}-${sbase}`] = n;
    pkg.videos[0].scenes = [{ ...scene, label: `${scene.label} · take ${n}${kind === "same" ? "" : ` · ${takeKind(kind).label.toLowerCase()}`}`, imagePrompt: withTake(scene.imagePrompt, kind), videoPrompt: withTake(scene.videoPrompt, kind), file: scene.file.replace(/\.mp4$/, `${takeTag(n, kind)}.mp4`) }];
    void pushFlowPackage(JSON.stringify(pkg, null, 2), run.label);
  };

  const missing = products !== null && products.length === 0 && !uploads.length ? "Adicione a foto de um produto para começar."
    : !chosenProducts.length ? (uploads.length ? "Guardando a foto…" : "Marque pelo menos um produto.")
    : !persona ? "Descreva a influencer." : !chosenPoses.length ? "Marque pelo menos uma pose." : "";
  const drop = (event: React.DragEvent) => { event.preventDefault(); setDragging(false); void addPhotos([...(event.dataTransfer.files ?? [])]); };

  return (
    <section className="space-y-4" data-testid="looks-flow">
      {flowState === "no-extension" || flowState === "logged-out" ? (
        <div className="flex flex-wrap items-center gap-3 rounded-[14px] border border-[#F5B454]/30 bg-[#F5B454]/10 p-4 text-sm text-white/85">
          <p className="min-w-0 flex-1">{flowState === "no-extension" ? "Antes de enviar, ligue a extensão do Flow neste navegador." : "Antes de enviar, entre na sua conta do Google Flow."} As imagens e os vídeos são criados lá.</p>
          <Link href="/conectar-flow" className={quiet}>Conectar ao Flow</Link>
        </div>
      ) : null}

      <div className={`${card} grid gap-4 p-5 ${dragging ? "border-white/50" : ""}`} data-testid="looks-step-product"
        onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={drop}>
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <StepTitle n={1} done={chosenProducts.length > 0}>Foto do produto</StepTitle>
            <p className="mt-1 text-sm text-white/60">Solte as fotos aqui, cole com Ctrl+V ou escolha do computador. Elas ficam guardadas na Vitrine para as próximas vezes.</p>
          </div>
          {visible.length > 1 ? (
            <button type="button" onClick={() => setPicked(picked.length >= visible.length ? [] : visible.map((item) => item.id))} className={quiet}>
              {picked.length >= visible.length ? "Limpar" : `Selecionar todos (${visible.length})`}
            </button>
          ) : null}
        </div>
        <input ref={fileInput} type="file" multiple accept={IMAGE_TYPES.join(",")} className="sr-only" aria-label="Fotos dos produtos" tabIndex={-1}
          onChange={(event) => { void addPhotos([...(event.target.files ?? [])]); event.target.value = ""; }} />
        {products === null ? <p className="text-sm text-white/60">Carregando a vitrine…</p> : products.length === 0 && !uploads.length ? (
          <button type="button" onClick={() => fileInput.current?.click()} data-testid="looks-drop"
            className="grid min-h-44 place-items-center rounded-[14px] border border-dashed border-white/25 bg-black/20 p-6 text-center">
            <span className="grid justify-items-center gap-2">
              <ImagePlus className="size-7 text-white/60" aria-hidden />
              <span className="text-sm font-medium text-white">Escolher as fotos dos produtos</span>
              <span className="text-xs text-white/55">ou solte aqui, ou cole com Ctrl+V. PNG, JPG ou WebP, uma foto por produto.</span>
            </span>
          </button>
        ) : (
          <>
            {tags.length > 0 ? (
              <div className="flex flex-wrap gap-1" role="group" aria-label="Influencer do produto">
                <button type="button" aria-pressed={!tag} onClick={() => setTag("")} className={chip(!tag)}>Todas</button>
                {tags.map((name) => <button key={name} type="button" aria-pressed={tag === name} onClick={() => setTag(name)} className={chip(tag === name)}>{name}</button>)}
              </div>
            ) : null}
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
              <button type="button" onClick={() => fileInput.current?.click()} data-testid="looks-add-photo"
                className="grid aspect-[3/4] place-items-center rounded-[12px] border border-dashed border-white/25 bg-black/20 p-2 text-center text-xs text-white/70">
                <span className="grid justify-items-center gap-1.5"><ImagePlus className="size-5" aria-hidden />Adicionar fotos</span>
              </button>
              {uploads.map((item) => (
                <div key={item.key} className="relative overflow-hidden rounded-[12px] border border-white/10" data-testid="looks-uploading">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={item.url} alt="" className="aspect-[3/4] w-full bg-black/40 object-cover opacity-50" />
                  <span className="flex items-center gap-1 px-2 py-1.5 text-[11px] text-white/70"><Loader2 className="size-3 animate-spin" aria-hidden />Guardando</span>
                </div>
              ))}
              {shown.map((product) => {
                const on = picked.includes(product.id);
                // Foto que está na fila de envio não pode ser apagada no meio do caminho.
                const inQueue = queue.some((item) => item.product.id === product.id && (item.state === "fila" || item.state === "enviando" || item.state === "gerando"));
                return (
                  <div key={product.id} className="relative" data-testid="looks-pick-card">
                    <button type="button" onClick={() => toggleProduct(product.id)} aria-pressed={on} aria-label={`${on ? "Tirar" : "Usar"} ${product.name}`} data-testid="looks-pick"
                      className={`relative block w-full overflow-hidden rounded-[12px] border text-left ${on ? "border-white/60" : "border-white/10"}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={productImageUrl(product.id)} alt="" loading="lazy" className={`aspect-[3/4] w-full bg-black/40 object-cover ${on ? "" : "opacity-70"}`} />
                      <span className="block truncate px-2 py-1.5 text-[11px] text-white/80">{product.name}</span>
                      {on ? <span className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-white text-black"><Check className="size-3.5" /></span> : null}
                    </button>
                    {inQueue ? null : removing === product.id ? (
                      <div className="absolute inset-0 grid content-center gap-1.5 rounded-[12px] bg-black/85 p-2 text-center" role="group" aria-label={`Apagar a foto ${product.name}?`}>
                        <p className="text-xs leading-snug text-white">Apagar esta foto? Ela sai da Vitrine também.</p>
                        <button type="button" onClick={() => void removeProduct(product)} disabled={deleting === product.id} className="inline-flex min-h-9 items-center justify-center rounded-full border border-[#E5484D]/60 px-3 text-xs text-[#FF8A8E] disabled:opacity-50">{deleting === product.id ? "Apagando..." : "Apagar"}</button>
                        <button type="button" onClick={() => setRemoving("")} disabled={deleting === product.id} className="inline-flex min-h-9 items-center justify-center rounded-full border border-white/20 px-3 text-xs text-white/85">Manter</button>
                      </div>
                    ) : (
                      <button type="button" onClick={() => setRemoving(product.id)} aria-label={`Apagar a foto ${product.name}`}
                        className="absolute left-1.5 top-1.5 grid size-8 place-items-center rounded-full bg-black/70 text-white before:absolute before:-inset-1 before:content-['']"><X className="size-4" /></button>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              {visible.length > shown.length ? <button type="button" onClick={() => setAll(true)} className="text-white/70 underline-offset-2 hover:underline">Mostrar todos ({visible.length})</button> : null}
              <button type="button" onClick={onOpenShowcase} className="text-white/70 underline-offset-2 hover:underline">Dar nome e ID na Vitrine</button>
            </div>
          </>
        )}
      </div>

      <div className={`${card} grid gap-4 p-5`} data-testid="looks-step-persona">
        <div>
          <StepTitle n={2} done={Boolean(persona)}>Influencer</StepTitle>
          <p className="mt-1 text-sm text-white/60">Quem veste os looks. Fica lembrada para a próxima vez. Pode subir a sua foto também. <Link href="/influencer" className="underline underline-offset-2">Criar a minha</Link></p>
        </div>
        {(["Meus modelos", "Prontas"] as const).map((groupName) => {
          const list = personas.filter((item) => item.group === groupName);
          if (!list.length) return null;
          const isReady = groupName === "Prontas";
          return (
            <div key={groupName} className="grid gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-white/45">{groupName}</p>
              <div role="radiogroup" aria-label={isReady ? "Influencer" : `Influencer — ${groupName}`} className="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-8">
                {list.map((item) => {
                  const on = personaId === item.id;
                  return (
                    <button key={item.id} type="button" role="radio" aria-checked={on} onClick={() => choose(item.id)} className={`relative overflow-hidden rounded-[12px] border text-left ${on ? "border-white/60" : "border-white/10"}`}>
                      {item.photo
                        // eslint-disable-next-line @next/next/no-img-element
                        ? <img src={item.photo} alt="" loading="lazy" className={`aspect-square w-full bg-black/40 object-cover ${on ? "" : "opacity-70"}`} />
                        : <span aria-hidden className="grid aspect-square w-full place-items-center bg-white/5 text-lg text-white/60">{item.name.slice(0, 1).toUpperCase()}</span>}
                      <span className="block truncate px-2 py-1.5 text-[11px] text-white/80">{item.name}</span>
                      {on ? <span className="absolute right-1.5 top-1.5 grid size-5 place-items-center rounded-full bg-white text-black"><Check className="size-3" /></span> : null}
                    </button>
                  );
                })}
                {isReady ? (
                  <button type="button" role="radio" aria-checked={personaId === "outra"} onClick={() => choose("outra")} className={`relative overflow-hidden rounded-[12px] border text-left ${personaId === "outra" ? "border-white/60" : "border-white/10"}`}>
                    {custom.photo
                      // eslint-disable-next-line @next/next/no-img-element
                      ? <img src={custom.photo} alt="" className="aspect-square w-full bg-black/40 object-cover" />
                      : <span aria-hidden className="grid aspect-square w-full place-items-center bg-white/5 text-white/60"><Pencil className="size-5" /></span>}
                    <span className="block truncate px-2 py-1.5 text-[11px] text-white/80">{custom.name.trim() || "Outra"}</span>
                    {personaId === "outra" ? <span className="absolute right-1.5 top-1.5 grid size-5 place-items-center rounded-full bg-white text-black"><Check className="size-3" /></span> : null}
                  </button>
                ) : null}
              </div>
            </div>
          );
        })}
        {personaId === "outra" ? (
          <div className="grid gap-3 rounded-[14px] border border-white/10 bg-black/20 p-3 sm:grid-cols-[112px_1fr]" data-testid="looks-persona-outra">
            <input ref={avatarInput} type="file" accept={IMAGE_TYPES.join(",")} className="sr-only" aria-label="Foto do avatar" tabIndex={-1}
              onChange={(event) => { const file = event.target.files?.[0]; if (file) void addAvatar(file); event.target.value = ""; }} />
            <div className="grid content-start gap-2">
              {custom.photo ? (
                <div className="relative overflow-hidden rounded-[14px] border border-white/10">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={custom.photo} alt="Foto do avatar" className="aspect-square w-full bg-black/40 object-cover" />
                  <button type="button" aria-label="Tirar a foto do avatar" title="Tirar a foto" onClick={() => describe({ ...custom, photo: "" })} className="absolute right-1 top-1 grid size-6 place-items-center rounded-full bg-black/70 text-white"><X className="size-3.5" /></button>
                </div>
              ) : (
                <button type="button" onClick={() => avatarInput.current?.click()} data-testid="looks-avatar-add"
                  className="grid aspect-square place-items-center rounded-[14px] border border-dashed border-white/25 bg-black/20 p-2 text-center text-[11px] text-white/70">
                  <span className="grid justify-items-center gap-1"><ImagePlus className="size-5" aria-hidden />Enviar foto</span>
                </button>
              )}
              <button type="button" onClick={() => avatarInput.current?.click()} className={`${quiet} min-h-8 px-2 text-xs`}>{custom.photo ? "Trocar foto" : "Escolher do computador"}</button>
            </div>
            <div className="grid content-start gap-2">
              <div className="grid gap-1"><label htmlFor="look-persona-name" className={label}>Nome</label><input id="look-persona-name" value={custom.name} onChange={(event) => describe({ ...custom, name: event.target.value })} maxLength={40} className={field} /></div>
              <div className="grid gap-1">
                <label htmlFor="look-persona-look" className={label}>Como ela é</label>
                <textarea id="look-persona-look" value={custom.look} onChange={(event) => describe({ ...custom, look: event.target.value })} rows={2} maxLength={400} placeholder="Ex.: mulher brasileira, 27 anos, cabelo ruivo comprido, pele clara, olhos verdes" className={field} />
              </div>
              <p className="flex items-start gap-1.5 text-xs leading-relaxed text-white/50" data-testid="looks-avatar-hint">
                {readingPersona ? <><Loader2 className="mt-0.5 size-3 shrink-0 animate-spin" aria-hidden /> Lendo a foto e escrevendo como ela é…</> : custom.photo ? "A foto fica guardada como o rosto do avatar, e o texto acima é o que vai no prompt. Você pode mudar o texto." : "Enviar uma foto preenche “Como ela é” sozinho. PNG, JPG ou WebP."}
              </p>
            </div>
          </div>
        ) : null}
      </div>

      <div className={`${card} grid gap-4 p-5`} data-testid="looks-step-poses">
        <div>
          <StepTitle n={3} done={chosenPoses.length > 0}>Poses</StepTitle>
          <p className="mt-1 text-sm text-white/60">Cada pose marcada vira um vídeo de 8 segundos por produto. Até {MAX_FLOW_POSES}.</p>
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Poses">
          {LOOK_POSES.map((pose) => {
            const on = poses.includes(pose.id);
            return <button key={pose.id} type="button" aria-pressed={on} disabled={!on && poses.length >= MAX_FLOW_POSES} title={pose.hint} onClick={() => onTogglePose(pose.id)} className={`${chip(on)} disabled:opacity-40`}>{pose.name}</button>;
          })}
        </div>
      </div>

      {/* No computador a barra de envio acompanha a rolagem: depois da foto, o botão já está à mão. A folga à direita é dos botões flutuantes do app. */}
      <div className={`${card} grid gap-3 p-4 md:sticky md:bottom-4 md:z-10 md:pr-44`} data-testid="looks-send">
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={start} disabled={Boolean(missing) || busy} className={primary}><Play className="size-4" /> Enviar ao Flow</button>
          {auto && queue.some((item) => item.state === "fila") ? <button type="button" onClick={() => setAuto(false)} className={quiet}><Square className="size-3.5" /> Parar depois deste</button> : null}
          {!auto && !busy && queue.some((item) => item.state === "fila") ? <button type="button" onClick={() => { setAuto(true); void sendNext(queue); }} className={quiet}>Continuar a fila</button> : null}
          <p className="min-w-0 flex-1 basis-56 text-sm text-white/70" data-testid="looks-summary">
            {missing || `${chosenProducts.length} ${chosenProducts.length === 1 ? "produto" : "produtos"} com ${chosenPoses.length} ${chosenPoses.length === 1 ? "pose" : "poses"}: ${videos} ${videos === 1 ? "vídeo" : "vídeos"}, cerca de ${videos * chosen.credits} créditos de vídeo no seu Flow.`}
          </p>
          {!missing && typeof account.credits === "number" && account.credits < videos * chosen.credits ? (
            <p role="status" data-testid="looks-low-credits" className="basis-full rounded-[12px] border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-sm text-amber-200">
              A sua conta do Flow mostra {account.credits} {account.credits === 1 ? "crédito" : "créditos"} e este envio pede cerca de {videos * chosen.credits}. Com pouco crédito o Flow pode recusar ou demorar bem mais. Confira os créditos no Flow antes de enviar.
            </p>
          ) : null}
          <select aria-label="Modelo do Flow" value={chosen.id} onChange={(event) => { setModel(event.target.value); saveFlowCategory(event.target.value); }} disabled={busy} className={`${field} sm:max-w-[250px]`}>
            {visibleFlowChoices(account.plan).map((item) => <option key={item.id} value={item.id}>{item.name} ({item.credits} créditos por vídeo)</option>)}
          </select>
        </div>
      </div>
      <p className="text-xs leading-relaxed text-white/50">Deixe esta aba aberta enquanto a fila roda. Ao postar, marque o vídeo como conteúdo gerado por IA: o TikTok e a Shopee exigem. Use imagens de terceiros (fotos de pessoas, marcas ou bancos de imagens) só com autorização: cada conta responde pelos atos das suas contas e é contra a política do ClipGringa usá-las sem autorização.</p>

      {queue.length > 0 ? (
        <div className={`${card} p-5`} data-testid="looks-queue">
          <h2 className="text-sm font-semibold text-white">Fila</h2>
          <ul className="mt-3 divide-y divide-white/10">
            {queue.map((item) => (
              <li key={item.product.id} className="flex items-start gap-3 py-3" data-testid="looks-queue-item">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={productImageUrl(item.product.id)} alt="" className="h-14 w-10 shrink-0 rounded-[8px] bg-black/40 object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-white">{item.product.name}</p>
                  <p className={`text-xs ${item.state === "erro" ? "text-[#FF8A8E]" : item.state === "pronto" ? "text-[#4CC38A]" : "text-white/60"}`}>
                    {item.state === "enviando" || (item.state === "gerando" && item.note !== FLOW_NEXT) ? <Loader2 className="mr-1 inline size-3 animate-spin" /> : null}{item.state === "gerando" && item.note === FLOW_NEXT ? "Esperando o seu clique no Flow" : STATE_TEXT[item.state]}
                  </p>
                  {item.note ? <p className="mt-0.5 text-xs leading-relaxed text-white/60">{item.note}</p> : null}
                </div>
                {item.state === "pronto" ? <button type="button" onClick={onOpenGallery} className={`${quiet} shrink-0`}>Ver na Galeria</button> : null}
                {item.state === "erro" && item.note === NO_EXTENSION ? <Link href="/conectar-flow" className={`${quiet} shrink-0`}>Conectar ao Flow</Link> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {queue.some((item) => item.state === "gerando" || item.state === "pronto") ? <FlowRunPanel onRetake={retake} /> : null}
    </section>
  );
}

function StepTitle({ n, done, children }: { n: number; done: boolean; children: React.ReactNode }) {
  return (
    <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
      <span aria-hidden className={`grid size-6 shrink-0 place-items-center rounded-full text-xs tabular-nums ${done ? "bg-[#4CC38A]/15 text-[#4CC38A]" : "bg-white/10 text-white/70"}`}>{done ? <Check className="size-3.5" /> : n}</span>
      {n}. {children}
    </h2>
  );
}
