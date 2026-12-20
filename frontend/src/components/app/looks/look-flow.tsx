"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Check, Loader2, Play, Square } from "lucide-react";

import { FlowRunPanel, type FlowProgress } from "@/components/app/flow-run-panel";
import { useFlowConnection } from "@/hooks/use-flow-connection";
import { FLOW_CHOICES, LOWER_PRIORITY, defaultFlowCategory, effectiveFlowId, saveFlowCategory, visibleFlowChoices } from "@/lib/flow-models";
import { pushFlowPackage } from "@/lib/flow-push";
import { loadModels } from "@/lib/influencer-models";
import { LOOK_POSES, buildLookPackage, lookFilePrefix, lookPersonas, type LookPersona } from "@/lib/look-prompts";
import { looksApi, productImageData, productImageUrl, type LookProduct } from "@/lib/looks-api";
import { takeKind, takeTag, withTake, type TakeKind } from "@/lib/take-kinds";
import { card, chip, field, label, primary, quiet } from "./ui";

export const MAX_FLOW_POSES = 6;
type QueueState = "fila" | "enviando" | "gerando" | "pronto" | "erro";
type QueueItem = { product: LookProduct; state: QueueState; note: string; runId: string };
const STATE_TEXT: Record<QueueState, string> = { fila: "Na fila", enviando: "Enviando ao Flow", gerando: "Gerando no Flow", pronto: "Pronto", erro: "Parou" };
const NO_EXTENSION = "Não encontrei a extensão do Flow neste navegador. Ligue a extensão em Conectar ao Flow e envie de novo.";

/** Fluxo de look em lote: influencer + produtos da vitrine + poses. Cada produto vira um envio ao Flow, um depois do outro. */
export function LookFlow({ products, poses, onTogglePose, onOpenShowcase, onResults }: {
  products: LookProduct[] | null; poses: string[]; onTogglePose: (id: string) => void; onOpenShowcase: () => void; onResults: () => void;
}) {
  const { state: flowState, account } = useFlowConnection(true, false);
  const [personas, setPersonas] = useState<LookPersona[]>(() => lookPersonas([]));
  useEffect(() => { setPersonas(lookPersonas(loadModels())); }, []);
  const [personaId, setPersonaId] = useState("");
  const [custom, setCustom] = useState({ name: "", look: "" });
  const persona: LookPersona | null = personaId === "outra"
    ? (custom.look.trim() ? { id: "outra", name: custom.name.trim() || "Influencer", look: custom.look.trim(), setting: "", group: "Outra" } : null)
    : personas.find((item) => item.id === personaId) ?? null;

  const [picked, setPicked] = useState<string[]>([]);
  const [tag, setTag] = useState("");
  const tags = useMemo(() => [...new Set((products ?? []).map((item) => item.influencer).filter(Boolean))].sort(), [products]);
  const visible = (products ?? []).filter((item) => !tag || item.influencer === tag);
  const toggleProduct = (id: string) => setPicked((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);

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
      const run = await looksApi.startRun(next.product.id, persona.name, chosenPoses.map((pose) => pose.name));
      const raw = buildLookPackage({
        runId: run.id, persona, product: next.product, poses: chosenPoses, model: chosen,
        lowerPriority: chosen.id === LOWER_PRIORITY.id, productImage: await productImageData(next.product.id),
      });
      const ok = await pushFlowPackage(raw, run.package);
      if (!ok) { patch(next.product.id, { state: "erro", note: NO_EXTENSION }); setAuto(false); return; }
      current.current = { runId: run.id, raw, label: run.package };
      patch(next.product.id, { state: "gerando", runId: run.id, note: "Acompanhe abaixo. O próximo produto só vai quando este terminar." });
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

  const missing = !persona ? "Escolha a influencer." : !chosenProducts.length ? "Marque pelo menos um produto." : !chosenPoses.length ? "Marque pelo menos uma pose." : "";

  return (
    <section className="space-y-4" data-testid="looks-flow">
      {flowState === "no-extension" || flowState === "logged-out" ? (
        <div className="rounded-[14px] border border-[#F5B454]/30 bg-[#F5B454]/10 p-4 text-sm text-white/85">
          {flowState === "no-extension" ? "Não encontrei a extensão do Flow neste navegador." : "O Google Flow está aberto sem login."} As imagens e os vídeos são criados na sua conta do Flow, pela extensão.{" "}
          <Link href="/conectar-flow" className="underline underline-offset-2">Conectar ao Flow</Link>
        </div>
      ) : null}

      <div className={`${card} grid gap-4 p-5`}>
        <div>
          <h2 className="text-sm font-semibold text-white">1. Influencer</h2>
          <p className="mt-1 text-sm text-white/60">Quem veste os looks. As de Meus modelos vêm do Avatar influencer.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1">
            <label htmlFor="look-persona" className={label}>Influencer</label>
            <select id="look-persona" value={personaId} onChange={(event) => setPersonaId(event.target.value)} className={field}>
              <option value="">Escolha</option>
              {(["Meus modelos", "Prontas"] as const).map((group) => {
                const list = personas.filter((item) => item.group === group);
                return list.length ? <optgroup key={group} label={group}>{list.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</optgroup> : null;
              })}
              <option value="outra">Outra (descrever)</option>
            </select>
          </div>
          {personaId === "outra" ? (
            <div className="grid gap-1"><label htmlFor="look-persona-name" className={label}>Nome</label><input id="look-persona-name" value={custom.name} onChange={(event) => setCustom({ ...custom, name: event.target.value })} maxLength={40} className={field} /></div>
          ) : null}
        </div>
        {personaId === "outra" ? (
          <div className="grid gap-1">
            <label htmlFor="look-persona-look" className={label}>Como ela é (em inglês)</label>
            <textarea id="look-persona-look" value={custom.look} onChange={(event) => setCustom({ ...custom, look: event.target.value })} rows={2} maxLength={400} placeholder="Ex.: Brazilian woman, 27, long red hair, fair skin, green eyes" className={field} />
          </div>
        ) : persona ? <p className="text-xs leading-relaxed text-white/50">{persona.look}</p> : null}
      </div>

      <div className={`${card} grid gap-4 p-5`}>
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-white">2. Produtos</h2>
            <p className="mt-1 text-sm text-white/60">Marque os looks da vitrine. Cada produto vira um envio ao Flow, com a foto dele como referência.</p>
          </div>
          {visible.length > 1 ? (
            <button type="button" onClick={() => setPicked(picked.length >= visible.length ? [] : visible.map((item) => item.id))} className={quiet}>
              {picked.length >= visible.length ? "Limpar" : `Selecionar todos (${visible.length})`}
            </button>
          ) : null}
        </div>
        {products === null ? <p className="text-sm text-white/60">Carregando a vitrine…</p> : products.length === 0 ? (
          <div>
            <p className="text-sm text-white/70">A vitrine está vazia. Guarde os produtos lá primeiro.</p>
            <button type="button" onClick={onOpenShowcase} className={`${primary} mt-3`}>Abrir a Vitrine</button>
          </div>
        ) : (
          <>
            {tags.length > 0 ? (
              <div className="flex flex-wrap gap-1" role="group" aria-label="Influencer do produto">
                <button type="button" aria-pressed={!tag} onClick={() => setTag("")} className={chip(!tag)}>Todas</button>
                {tags.map((name) => <button key={name} type="button" aria-pressed={tag === name} onClick={() => setTag(name)} className={chip(tag === name)}>{name}</button>)}
              </div>
            ) : null}
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
              {visible.map((product) => {
                const on = picked.includes(product.id);
                return (
                  <button key={product.id} type="button" onClick={() => toggleProduct(product.id)} aria-pressed={on} aria-label={`${on ? "Tirar" : "Usar"} ${product.name}`} data-testid="looks-pick"
                    className={`relative overflow-hidden rounded-[12px] border text-left ${on ? "border-white/60" : "border-white/10"}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={productImageUrl(product.id)} alt="" loading="lazy" className={`aspect-[3/4] w-full bg-black/40 object-cover ${on ? "" : "opacity-70"}`} />
                    <span className="block truncate px-2 py-1.5 text-[11px] text-white/80">{product.name}</span>
                    {on ? <span className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-white text-black"><Check className="size-3.5" /></span> : null}
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>

      <div className={`${card} grid gap-4 p-5`}>
        <div>
          <h2 className="text-sm font-semibold text-white">3. Poses</h2>
          <p className="mt-1 text-sm text-white/60">Cada pose é um vídeo de 8 segundos por produto. Até {MAX_FLOW_POSES} poses. Os textos estão em Prompts.</p>
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Poses">
          {LOOK_POSES.map((pose) => {
            const on = poses.includes(pose.id);
            return <button key={pose.id} type="button" aria-pressed={on} disabled={!on && poses.length >= MAX_FLOW_POSES} title={pose.hint} onClick={() => onTogglePose(pose.id)} className={`${chip(on)} disabled:opacity-40`}>{pose.name}</button>;
          })}
        </div>
      </div>

      <div className={`${card} grid gap-4 p-5`}>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,280px)_1fr] sm:items-end">
          <div className="grid gap-1">
            <label htmlFor="look-model" className={label}>Modelo do Flow</label>
            <select id="look-model" value={chosen.id} onChange={(event) => { setModel(event.target.value); saveFlowCategory(event.target.value); }} disabled={busy} className={field}>
              {visibleFlowChoices(account.plan).map((item) => <option key={item.id} value={item.id}>{item.name} ({item.credits} créditos por vídeo)</option>)}
            </select>
          </div>
          <p className="text-sm text-white/70" data-testid="looks-summary">
            {videos > 0
              ? `${chosenProducts.length} ${chosenProducts.length === 1 ? "produto" : "produtos"} com ${chosenPoses.length} ${chosenPoses.length === 1 ? "pose" : "poses"}: ${videos} ${videos === 1 ? "vídeo" : "vídeos"}, cerca de ${videos * chosen.credits} créditos de vídeo no seu Flow.`
              : "Escolha a influencer, os produtos e as poses para ver quantos vídeos saem."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={start} disabled={Boolean(missing) || busy} className={primary}><Play className="size-4" /> Enviar ao Flow</button>
          {auto && queue.some((item) => item.state === "fila") ? <button type="button" onClick={() => setAuto(false)} className={quiet}><Square className="size-3.5" /> Parar depois deste</button> : null}
          {!auto && !busy && queue.some((item) => item.state === "fila") ? <button type="button" onClick={() => { setAuto(true); void sendNext(queue); }} className={quiet}>Continuar a fila</button> : null}
          {missing ? <p className="text-sm text-white/50">{missing}</p> : null}
        </div>
        <p className="text-xs leading-relaxed text-white/50">Deixe esta aba aberta enquanto a fila roda. Ao postar, marque o vídeo como conteúdo gerado por IA: o TikTok e a Shopee exigem.</p>
      </div>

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
                    {item.state === "enviando" || item.state === "gerando" ? <Loader2 className="mr-1 inline size-3 animate-spin" /> : null}{STATE_TEXT[item.state]}
                  </p>
                  {item.note ? <p className="mt-0.5 text-xs leading-relaxed text-white/60">{item.note}</p> : null}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {queue.some((item) => item.state === "gerando" || item.state === "pronto") ? <FlowRunPanel onRetake={retake} /> : null}
    </section>
  );
}
