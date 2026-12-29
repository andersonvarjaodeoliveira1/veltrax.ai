"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, ClipboardCopy, Copy, Download, ListChecks, Loader2, PenLine, Share2, Smartphone, Trash2, UserRound, Video, type LucideIcon } from "lucide-react";
import { toast } from "sonner";

import { looksApi, resultFileUrl, type LookItem, type PostFlow, type PostFlowFields, type PostFlowItem, type PostFlowState } from "@/lib/looks-api";
import { PhoneHandoff } from "./phone-handoff";
import { card, chip, field, label, primary, quiet } from "./ui";

type Panel = "videos" | "influencer" | "conteudo" | "publicacao" | "resultados";
const MAX_VIDEOS = 60;
const MAX_CAPTION = 2000;
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR") : "");
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const icon = "inline-flex size-10 shrink-0 items-center justify-center rounded-full border border-white/15 text-white/70 disabled:opacity-40";

/** A situação do lote, sempre com palavra (a cor só acompanha). */
export function stateText(flow: Pick<PostFlow, "state" | "total" | "posted">): string {
  const map: Record<PostFlowState, string> = { vazio: "Sem vídeos", pronto: "Pronto para postar", andamento: `Em andamento, ${flow.posted} de ${flow.total}`, concluido: `Concluído, ${flow.posted} de ${flow.total}` };
  return map[flow.state];
}
const stateTone: Record<PostFlowState, string> = { vazio: "text-white/60", pronto: "text-white/85", andamento: "text-[#F5B454]", concluido: "text-[#4CC38A]" };

async function copyText(text: string, done: string) {
  try { await navigator.clipboard.writeText(text); toast.success(done); } catch { toast.error("Não consegui copiar. Selecione o texto e copie à mão."); }
}

/**
 * Fluxos de postagem (pedido do dono em 29/12): um lote com os vídeos prontos de uma influencer, a legenda e a fila
 * para postar pelo celular. Quem posta é a pessoa, com um toque por vídeo; a tela só organiza e marca o que já foi.
 */
export function PostFlows({ items, onGalleryChanged, onOpenGallery, onFocus }: { items: LookItem[] | null; onGalleryChanged: () => void; onOpenGallery: () => void; onFocus?: (on: boolean) => void }) {
  const [flows, setFlows] = useState<PostFlow[] | null>(null);
  const [error, setError] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState("");

  const reload = useCallback(async () => {
    try { setFlows((await looksApi.postFlows()).flows); setError(""); } catch (e) { setError((e as Error).message); setFlows((current) => current ?? []); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  // Com um lote aberto, a página dá a tela inteira para a fila no celular.
  useEffect(() => { onFocus?.(Boolean(openId)); return () => onFocus?.(false); }, [openId, onFocus]);
  // O QR code do celular abre o lote direto pelo endereço.
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("fluxo");
    if (wanted) setOpenId(wanted);
  }, []);
  const open = useCallback((id: string | null) => {
    setOpenId(id);
    try { window.history.replaceState(null, "", id ? `/looks/postagem?fluxo=${encodeURIComponent(id)}` : "/looks/postagem"); } catch { /* o endereço só não muda */ }
    if (!id) void reload();
  }, [reload]);

  // Os vídeos prontos: da Galeria, ainda não postados e não descartados, do mais antigo para o mais novo.
  const ready = useMemo(() => (items ?? []).filter((item) => item.kind === "video" && !item.posted && item.review !== "rejected").map((item) => item.id).reverse().slice(0, MAX_VIDEOS), [items]);
  async function create(videoIds: string[] = []) {
    setBusy(true);
    try { const made = await looksApi.createPostFlow(videoIds.length ? { video_ids: videoIds } : {}); open(made.flow.id); } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  }
  async function duplicate(flow: PostFlow) {
    try { await looksApi.duplicatePostFlow(flow.id); toast.success("Fluxo duplicado"); void reload(); } catch (e) { toast.error((e as Error).message); }
  }
  async function remove(flow: PostFlow) {
    setConfirm("");
    try { await looksApi.deletePostFlow(flow.id); void reload(); } catch (e) { toast.error((e as Error).message); }
  }

  if (openId) return <FlowEditor id={openId} items={items} onBack={() => open(null)} onGalleryChanged={onGalleryChanged} onOpenGallery={onOpenGallery} />;

  return (
    <section className="space-y-4" data-testid="looks-posts">
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 text-sm leading-relaxed text-white/70">
          {flows ? `${plural(flows.length, "fluxo", "fluxos")}. ` : ""}Cada fluxo é um lote de vídeos prontos de uma influencer, com a legenda, para você postar pelo celular.
        </p>
        {ready.length > 0 ? (
          <>
            <button type="button" onClick={() => void create()} disabled={busy} className={quiet}>Criar fluxo vazio</button>
            <button type="button" onClick={() => void create(ready)} disabled={busy} className={primary}>Criar lote com {plural(ready.length, "vídeo pronto", "vídeos prontos")}</button>
          </>
        ) : <button type="button" onClick={() => void create()} disabled={busy} className={primary}>Criar fluxo</button>}
      </div>
      {error ? <p className="rounded-[14px] border border-[#E5484D]/30 bg-[#E5484D]/10 p-4 text-sm text-white/85">Não consegui carregar os fluxos: {error}</p> : null}
      {flows === null ? <div className={`${card} h-32 animate-pulse`} aria-label="Carregando os fluxos" /> : null}
      {flows && flows.length === 0 && !error ? (
        <div className={`${card} p-6`}>
          <p className="text-sm font-medium text-white">Nenhum fluxo ainda</p>
          <p className="mt-1 text-sm leading-relaxed text-white/70">
            {ready.length > 0
              ? `Você tem ${plural(ready.length, "vídeo pronto", "vídeos prontos")} na Galeria. Um clique monta o lote com eles, e depois é só escrever a legenda e abrir no celular.`
              : "Os vídeos entram aqui depois que o Flow termina os looks. Com vídeos na Galeria, um clique monta o lote."}
          </p>
          {ready.length === 0 && items ? <button type="button" onClick={onOpenGallery} className={`${quiet} mt-3`}>Abrir a Galeria</button> : null}
        </div>
      ) : null}
      <ul className="space-y-2">
        {(flows ?? []).map((flow) => (
          <li key={flow.id} className={`${card} flex flex-wrap items-center gap-3 p-4`} data-testid="looks-post-flow">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-white">{flow.name}</p>
              <p className="text-xs text-white/55">{["criado em " + day(flow.created_at), flow.influencer, plural(flow.total, "vídeo", "vídeos")].filter(Boolean).join(", ")}</p>
            </div>
            <span className={`text-xs font-medium ${stateTone[flow.state]}`}>{stateText(flow)}</span>
            <div className="flex items-center gap-1.5">
              <button type="button" onClick={() => open(flow.id)} className={quiet}>Abrir</button>
              <button type="button" onClick={() => void duplicate(flow)} aria-label={`Duplicar ${flow.name}`} className={icon}><Copy className="size-3.5" /></button>
              {confirm === flow.id
                ? <button type="button" onClick={() => void remove(flow)} className="inline-flex min-h-10 items-center rounded-full border border-[#E5484D]/60 px-3 text-xs text-[#FF8A8E]">Apagar mesmo</button>
                : <button type="button" onClick={() => setConfirm(flow.id)} aria-label={`Apagar ${flow.name}`} className={icon}><Trash2 className="size-3.5" /></button>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function FlowEditor({ id, items, onBack, onGalleryChanged, onOpenGallery }: { id: string; items: LookItem[] | null; onBack: () => void; onGalleryChanged: () => void; onOpenGallery: () => void }) {
  const [flow, setFlow] = useState<PostFlow | null>(null);
  const [error, setError] = useState("");
  const [panel, setPanel] = useState<Panel | null>(null);
  const [name, setName] = useState("");
  const [caption, setCaption] = useState("");

  const take = useCallback((next: PostFlow) => { setFlow(next); setName(next.name); setCaption(next.caption); }, []);
  const load = useCallback(async () => {
    try { take((await looksApi.postFlow(id)).flow); setError(""); } catch (e) { setError((e as Error).message); }
  }, [id, take]);
  useEffect(() => { void load(); }, [load]);
  // Abre na parte que falta: sem vídeos, a escolha; com vídeos, a fila para postar.
  useEffect(() => { if (flow && panel === null) setPanel(flow.total === 0 ? "videos" : "publicacao"); }, [flow, panel]);

  async function save(fields: PostFlowFields, done?: string) {
    try { take((await looksApi.updatePostFlow(id, fields)).flow); if (done) toast.success(done); } catch (e) { toast.error((e as Error).message); }
  }
  async function mark(item: PostFlowItem, posted: boolean) {
    try { await looksApi.mark(item.id, { posted }); await load(); onGalleryChanged(); } catch (e) { toast.error((e as Error).message); }
  }

  if (error && !flow) {
    return (
      <section className="space-y-4" data-testid="looks-post-editor">
        <button type="button" onClick={onBack} className={quiet}><ArrowLeft className="size-4" /> Voltar para os fluxos</button>
        <p className="rounded-[14px] border border-[#E5484D]/30 bg-[#E5484D]/10 p-4 text-sm text-white/85">Não consegui abrir este fluxo: {error}</p>
      </section>
    );
  }
  if (!flow) return <div className={`${card} h-40 animate-pulse`} aria-label="Abrindo o fluxo" />;

  const list = flow.items ?? [];
  const steps: { id: Panel; title: string; text: string; ok: boolean; icon: LucideIcon }[] = [
    { id: "videos", title: "Vídeos", text: plural(flow.total, "vídeo", "vídeos"), ok: flow.total > 0, icon: Video },
    { id: "influencer", title: "Influencer", text: flow.influencer ? `posta em ${flow.influencer}` : "qualquer conta", ok: Boolean(flow.influencer), icon: UserRound },
    { id: "conteudo", title: "Conteúdo", text: flow.caption ? "legenda pronta" : "sem legenda", ok: Boolean(flow.caption), icon: PenLine },
    { id: "publicacao", title: "Publicação", text: "pelo celular", ok: flow.total > 0, icon: Smartphone },
    { id: "resultados", title: "Resultados", text: `${flow.posted} de ${flow.total} ${flow.total === 1 ? "postado" : "postados"}`, ok: flow.state === "concluido", icon: ListChecks },
  ];

  return (
    <section className="space-y-4" data-testid="looks-post-editor">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={onBack} aria-label="Voltar para os fluxos" className={icon}><ArrowLeft className="size-4" /></button>
        <label className="sr-only" htmlFor="post-flow-name">Nome do fluxo</label>
        <input id="post-flow-name" value={name} maxLength={80} onChange={(event) => setName(event.target.value)}
          onBlur={() => { if (name.trim() && name.trim() !== flow.name) void save({ name: name.trim() }); else setName(flow.name); }}
          className={`${field} max-w-sm flex-1 text-base font-medium`} />
        <span className={`text-xs font-medium ${stateTone[flow.state]}`}>{stateText(flow)}</span>
      </div>

      {/* No celular as etapas ficam numa linha só, que rola de lado, para a fila aparecer logo. */}
      <ol className="flex gap-2 overflow-x-auto pb-1 sm:grid sm:grid-cols-5 sm:overflow-visible sm:pb-0" aria-label="Etapas do fluxo">
        {steps.map((step) => (
          <li key={step.id} className="w-36 shrink-0 sm:w-auto">
            <button type="button" onClick={() => setPanel(step.id)} aria-pressed={panel === step.id}
              className={`flex h-full w-full flex-col gap-1.5 rounded-[14px] border p-3 text-left ${panel === step.id ? "border-white/30 bg-white/10" : "border-white/10 bg-[#1a191d]"}`}>
              <span className="flex items-center justify-between gap-2">
                <step.icon className="size-4 text-white/70" aria-hidden />
                <span className={`text-[11px] ${step.ok ? "text-white/75" : "text-white/45"}`}>{step.ok ? "Definido" : "Falta"}</span>
              </span>
              <span className="text-sm font-medium text-white">{step.title}</span>
              <span className="text-xs leading-snug text-white/60">{step.text}</span>
            </button>
          </li>
        ))}
      </ol>

      {panel === "videos" ? <VideoPicker flow={flow} items={items} onSave={(ids) => void save({ video_ids: ids })} onOpenGallery={onOpenGallery} /> : null}
      {panel === "influencer" ? <InfluencerPicker flow={flow} items={items} onSave={(value) => void save({ influencer: value }, value ? `Este lote posta em ${value}` : "Lote sem influencer definida")} /> : null}
      {panel === "conteudo" ? (
        <div className={`${card} space-y-3 p-4`} data-testid="looks-post-content">
          <label className={label} htmlFor="post-flow-caption">Legenda dos vídeos deste lote (com as hashtags)</label>
          <textarea id="post-flow-caption" value={caption} maxLength={MAX_CAPTION} rows={5} onChange={(event) => setCaption(event.target.value)} placeholder="Ex.: Achei esse conjunto e não tiro mais. Link na sacolinha. #tiktokshop #achadinhos" className={field} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs tabular-nums text-white/50">{caption.length} de {MAX_CAPTION}</span>
            <button type="button" onClick={() => void save({ caption }, "Legenda salva")} disabled={caption.trim() === flow.caption} className={primary}>Salvar legenda</button>
          </div>
          <p className="text-xs leading-relaxed text-white/55">O texto na tela, a música e o link do produto você coloca no TikTok na hora de postar. Aqui fica a legenda, que vai copiada para o celular.</p>
        </div>
      ) : null}
      {panel === "publicacao" ? <Publish flow={flow} list={list} onMark={mark} onPickVideos={() => setPanel("videos")} /> : null}
      {panel === "resultados" ? (
        <div className={`${card} p-4`} data-testid="looks-post-results">
          {list.length === 0 ? <p className="text-sm text-white/70">Este lote ainda não tem vídeos.</p> : (
            <ul className="divide-y divide-white/10">
              {list.map((item, index) => (
                <li key={item.id} className="flex flex-wrap items-center gap-3 py-2.5">
                  <span className="w-6 text-xs tabular-nums text-white/45">{index + 1}</span>
                  <span className="min-w-0 flex-1 truncate text-sm text-white">{item.product.name}<span className="ml-2 text-xs text-white/45">{item.file}</span></span>
                  <span className={`text-xs ${item.posted ? "text-[#4CC38A]" : "text-white/60"}`}>{item.posted ? "Postado" : "Não postado"}</span>
                  <button type="button" onClick={() => void mark(item, !item.posted)} className="inline-flex min-h-10 items-center rounded-full border border-white/15 px-3 text-xs text-white/80">{item.posted ? "Desmarcar" : "Marcar como postado"}</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </section>
  );
}

function VideoPicker({ flow, items, onSave, onOpenGallery }: { flow: PostFlow; items: LookItem[] | null; onSave: (ids: string[]) => void; onOpenGallery: () => void }) {
  const [onlyNew, setOnlyNew] = useState(true);
  const chosen = useMemo(() => (flow.items ?? []).map((item) => item.id), [flow.items]);
  const videos = (items ?? []).filter((item) => item.kind === "video" && item.review !== "rejected");
  const shown = videos.filter((item) => chosen.includes(item.id) || ((!onlyNew || !item.posted) && (!flow.influencer || item.influencer === flow.influencer)));
  const toggle = (id: string) => {
    if (chosen.includes(id)) onSave(chosen.filter((value) => value !== id));
    else if (chosen.length >= MAX_VIDEOS) toast.error(`Cada lote leva até ${MAX_VIDEOS} vídeos.`);
    else onSave([...chosen, id]);
  };
  return (
    <div className={`${card} space-y-3 p-4`} data-testid="looks-post-videos">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 text-sm text-white/75">Toque nos vídeos da Galeria que entram neste lote. A ordem do toque é a ordem da fila.</p>
        <button type="button" aria-pressed={onlyNew} onClick={() => setOnlyNew((value) => !value)} className={chip(onlyNew)}>Só não postados</button>
        <button type="button" onClick={() => onSave(shown.map((item) => item.id).slice(0, MAX_VIDEOS))} disabled={!shown.length} className={quiet}>Escolher todos</button>
      </div>
      {items === null ? <div className="h-32 animate-pulse rounded-[12px] bg-white/5" aria-label="Carregando a galeria" /> : null}
      {items && videos.length === 0 ? (
        <div>
          <p className="text-sm text-white/70">A Galeria ainda não tem vídeos. Eles aparecem lá quando o Flow termina os looks.</p>
          <button type="button" onClick={onOpenGallery} className={`${quiet} mt-3`}>Abrir a Galeria</button>
        </div>
      ) : null}
      {items && videos.length > 0 && shown.length === 0 ? <p className="text-sm text-white/70">Nenhum vídeo com esse filtro{flow.influencer ? ` para ${flow.influencer}` : ""}. Desligue {"\"Só não postados\""} ou troque a influencer do lote.</p> : null}
      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-6">
        {shown.map((item) => {
          const position = chosen.indexOf(item.id);
          return (
            <li key={item.id}>
              <button type="button" onClick={() => toggle(item.id)} aria-pressed={position >= 0} aria-label={`${position >= 0 ? "Tirar do lote" : "Pôr no lote"}: ${item.product.name}, ${item.file}`}
                className={`relative block w-full overflow-hidden rounded-[10px] ${position >= 0 ? "ring-2 ring-white" : "ring-1 ring-white/10"}`}>
                <video src={`${resultFileUrl(item.id)}#t=0.5`} preload="metadata" muted playsInline tabIndex={-1} className="pointer-events-none aspect-[9/16] w-full bg-black object-cover" />
                {position >= 0 ? <span className="absolute left-1.5 top-1.5 inline-flex min-w-6 items-center justify-center rounded-full bg-white px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-black">{position + 1}</span> : null}
                <span className="absolute inset-x-0 bottom-0 truncate bg-black/65 px-1.5 py-1 text-left text-[10px] text-white/90">{item.product.name}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function InfluencerPicker({ flow, items, onSave }: { flow: PostFlow; items: LookItem[] | null; onSave: (value: string) => void }) {
  const names = useMemo(() => [...new Set([...(items ?? []).map((item) => item.influencer), flow.influencer].filter(Boolean))].sort(), [items, flow.influencer]);
  return (
    <div className={`${card} space-y-3 p-4`} data-testid="looks-post-influencer">
      <p className="text-sm text-white/75">Em qual influencer (conta) este lote vai ser postado? A escolha dos vídeos passa a mostrar só os dela.</p>
      <div className="flex flex-wrap gap-1" role="group" aria-label="Influencer do lote">
        <button type="button" aria-pressed={!flow.influencer} onClick={() => onSave("")} className={chip(!flow.influencer)}>Qualquer uma</button>
        {names.map((value) => <button key={value} type="button" aria-pressed={flow.influencer === value} onClick={() => onSave(value)} className={chip(flow.influencer === value)}>{value}</button>)}
      </div>
      {names.length === 0 ? <p className="text-xs text-white/55">As influencers aparecem aqui quando a Galeria tiver vídeos.</p> : null}
    </div>
  );
}

/** A fila do lote: um vídeo por vez, com compartilhar, legenda e ID do produto à mão, e "Postei, próximo". */
function Publish({ flow, list, onMark, onPickVideos }: { flow: PostFlow; list: PostFlowItem[]; onMark: (item: PostFlowItem, posted: boolean) => Promise<void>; onPickVideos: () => void }) {
  const [skipped, setSkipped] = useState<string[]>([]);
  const [link, setLink] = useState("");
  const [canShare, setCanShare] = useState(false);
  const [file, setFile] = useState<{ id: string; file: File } | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = list.filter((item) => !item.posted);
  const current = pending.find((item) => !skipped.includes(item.id)) ?? pending[0] ?? null;
  const currentId = current?.id ?? "";

  useEffect(() => {
    setLink(`${window.location.origin}/looks/postagem?fluxo=${encodeURIComponent(flow.id)}`);
    setCanShare(typeof navigator.share === "function" && typeof navigator.canShare === "function");
  }, [flow.id]);
  // No celular o vídeo da vez já fica baixado: o botão de compartilhar precisa abrir na hora do toque.
  useEffect(() => {
    if (!canShare || !currentId) return;
    let alive = true;
    setFile(null);
    fetch(resultFileUrl(currentId)).then((response) => (response.ok ? response.blob() : Promise.reject(new Error("vídeo")))).then((blob) => {
      if (alive) setFile({ id: currentId, file: new File([blob], current?.file || "video.mp4", { type: "video/mp4" }) });
    }).catch(() => undefined);
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- o nome do arquivo acompanha o id
  }, [canShare, currentId]);

  async function share() {
    if (!current || !file || file.id !== current.id) return;
    if (flow.caption) { try { await navigator.clipboard.writeText(flow.caption); toast.success("Legenda copiada. Cole no TikTok."); } catch { /* segue sem copiar */ } }
    try {
      if (!navigator.canShare({ files: [file.file] })) throw new Error("sem suporte");
      await navigator.share({ files: [file.file] });
    } catch (e) {
      if ((e as Error).name !== "AbortError") toast.error("Este aparelho não abriu o compartilhamento. Use Baixar vídeo.");
    }
  }
  async function posted() {
    if (!current || busy) return;
    setBusy(true);
    await onMark(current, true);
    setBusy(false);
  }

  if (list.length === 0) {
    return (
      <div className={`${card} p-5`} data-testid="looks-post-publish">
        <p className="text-sm text-white/75">Escolha os vídeos do lote para montar a fila de postagem.</p>
        <button type="button" onClick={onPickVideos} className={`${primary} mt-3`}>Escolher os vídeos</button>
      </div>
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]" data-testid="looks-post-publish">
      <div className={`${card} space-y-3 p-4`}>
        {current ? (
          <>
            <p className="text-sm font-medium text-white">Vídeo {list.findIndex((item) => item.id === current.id) + 1} de {list.length}<span className="ml-2 font-normal text-white/55">{plural(pending.length, "falta postar", "faltam postar")}</span></p>
            <div className="flex flex-col gap-4 sm:flex-row">
              <video key={current.id} src={resultFileUrl(current.id)} controls playsInline preload="metadata" className="aspect-[9/16] w-full max-w-[220px] self-center rounded-[14px] bg-black object-cover sm:self-start" />
              <div className="min-w-0 flex-1 space-y-2">
                <p className="text-sm text-white">{current.product.name}</p>
                <p className="break-all text-xs text-white/50">{current.file}</p>
                <div className="grid gap-2 pt-1">
                  {canShare ? (
                    <button type="button" onClick={() => void share()} disabled={!file || file.id !== current.id} className={quiet}>
                      {!file || file.id !== current.id ? <><Loader2 className="size-4 animate-spin" /> Preparando o vídeo...</> : <><Share2 className="size-4" /> Compartilhar vídeo</>}
                    </button>
                  ) : null}
                  <a href={resultFileUrl(current.id, true)} className={quiet}><Download className="size-4" /> Baixar vídeo</a>
                  <button type="button" onClick={() => void copyText(flow.caption, "Legenda copiada")} disabled={!flow.caption} className={quiet}><ClipboardCopy className="size-4" /> Copiar legenda</button>
                  {current.product.code ? <button type="button" onClick={() => void copyText(current.product.code, "ID do produto copiado")} className={quiet}><ClipboardCopy className="size-4" /> Copiar ID do produto ({current.product.code})</button> : null}
                  <button type="button" onClick={() => void posted()} disabled={busy} className={primary}><Check className="size-4" /> Postei, próximo</button>
                  {pending.length > 1 ? <button type="button" onClick={() => setSkipped((value) => (value.length + 1 >= pending.length ? [] : [...value, current.id]))} className="min-h-10 text-xs text-white/60 underline-offset-2 hover:underline">Pular este por enquanto</button> : null}
                </div>
              </div>
            </div>
            <ol className="space-y-1 text-xs leading-relaxed text-white/55">
              <li>1. Compartilhe (ou baixe) o vídeo e escolha o TikTok.</li>
              <li>2. Cole a legenda e adicione o produto pelo ID.</li>
              <li>3. Publique e volte aqui para tocar em {"\"Postei, próximo\""}.</li>
            </ol>
          </>
        ) : (
          <div data-testid="looks-post-done">
            <p className="text-sm font-medium text-white">Lote concluído</p>
            <p className="mt-1 text-sm text-white/70">{flow.posted} de {plural(flow.total, "vídeo marcado como postado", "vídeos marcados como postados")}.</p>
          </div>
        )}
      </div>
      <PhoneHandoff link={link} list={list} />
    </div>
  );
}
