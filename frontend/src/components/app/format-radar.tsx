"use client";

import { useCallback, useEffect, useState } from "react";
import { ExternalLink, Loader2, Plus, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { clipspy } from "@/lib/clipspy";
import { compact, daysAgo, durationLabel, radar, ratioLabel, type RadarFind, type RadarNiche, type RadarStatus } from "@/lib/radar";

const card = "rounded-[18px] border border-white/10 bg-[#1a191d]";
const field = "min-w-0 rounded-[10px] border border-white/15 bg-black/30 px-3 py-2 text-sm text-white outline-none focus-visible:border-white/40";
const quiet = "inline-flex min-h-10 items-center gap-2 rounded-full border border-white/15 px-4 text-sm text-white/80 disabled:opacity-60";
const chip = (on: boolean) => `min-h-10 rounded-full px-4 text-sm ${on ? "bg-white/10 text-white ring-1 ring-inset ring-white/20" : "text-white/60"}`;

function when(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
}

/** Radar de formatos: os vídeos curtos que mais passaram o tamanho do próprio canal nesta semana, por nicho. */
export function FormatRadar() {
  const [status, setStatus] = useState<RadarStatus | null>(null);
  const [niches, setNiches] = useState<RadarNiche[]>([]);
  const [items, setItems] = useState<RadarFind[] | null>(null);
  const [niche, setNiche] = useState("");
  const [error, setError] = useState("");
  const [sweeping, setSweeping] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError("");
    try {
      const current = await radar.status();
      setStatus(current);
      if (!current.can_view) { setItems([]); return; }
      const data = await radar.finds();
      setNiches(data.niches);
      setItems(data.items);
    } catch (e) {
      setError((e as Error).message);
      setItems((previous) => previous ?? []);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function sweep() {
    setSweeping(true);
    try {
      const done = await radar.sweep();
      if (done.error) toast(done.error);
      else toast.success(done.found === 1 ? "Radar atualizado: 1 vídeo em destaque" : `Radar atualizado: ${done.found} vídeos em destaque`);
      await load();
    } catch (e) { toast.error((e as Error).message); } finally { setSweeping(false); }
  }

  // Guarda o achado na biblioteca do ClipSpy (só administrador), de onde ele segue para a modelagem.
  async function keep(find: RadarFind) {
    setSavingId(find.video_id);
    try {
      await clipspy.addReference({ link: find.url, text: find.title, advertiser: find.channel, views: String(find.views), comments: find.comments });
      toast.success("Guardado na biblioteca do ClipSpy");
    } catch (e) { toast.error((e as Error).message); } finally { setSavingId(null); }
  }

  if (!status && !error) return <div className={`${card} h-40 animate-pulse`} aria-label="Carregando o radar" />;
  if (status && !status.can_view) {
    return <p className={`${card} p-5 text-sm text-white/80`}>O radar de formatos ainda não está liberado para a sua conta.</p>;
  }

  const admin = Boolean(status?.admin);
  const shown = (items ?? []).filter((find) => !niche || find.niche_id === niche);
  const rules = status?.rules;

  return (
    <div className="space-y-4" data-testid="format-radar">
      {error ? (
        <div className="rounded-[14px] border border-[#E5484D]/30 bg-[#E5484D]/10 p-4">
          <p className="text-sm text-white/85">Não consegui carregar o radar: {error}</p>
          <button type="button" onClick={() => void load()} className={`${quiet} mt-2`}><RefreshCw className="size-4" /> Tentar de novo</button>
        </div>
      ) : null}

      {admin && status && !status.configured ? (
        <div className={`${card} p-5`}>
          <p className="text-sm font-medium text-white">Falta a chave da API do YouTube</p>
          <p className="mt-1 text-sm leading-relaxed text-white/70">
            O radar busca os vídeos pela API oficial do YouTube. Crie a chave no Google Cloud (YouTube Data API v3) e cole em Admin, Configurações, no campo
            Chave da API de dados do YouTube. Depois volte aqui e toque em Atualizar agora.
          </p>
          <a href="/admin" className="mt-3 inline-flex min-h-10 items-center rounded-full bg-[#7B3FE4] px-5 text-sm font-semibold text-white">Abrir o Admin</a>
        </div>
      ) : null}

      {admin && status ? (
        <AdminBar status={status} niches={niches} sweeping={sweeping} onSweep={() => void sweep()} onChanged={() => void load()} />
      ) : null}

      {niches.length > 1 ? (
        <div className="flex flex-wrap gap-1" role="group" aria-label="Nicho">
          <button type="button" aria-pressed={!niche} onClick={() => setNiche("")} className={chip(!niche)}>Todos</button>
          {niches.map((n) => (
            <button key={n.id} type="button" aria-pressed={niche === n.id} onClick={() => setNiche(n.id)} className={chip(niche === n.id)}>
              {n.name}<span aria-hidden className="ml-1.5 text-white/50">{n.finds}</span>
            </button>
          ))}
        </div>
      ) : null}

      {items === null ? null : shown.length === 0 ? (
        <p className={`${card} p-5 text-sm leading-relaxed text-white/70`}>
          {!status?.last_sweep_at
            ? admin ? "O radar ainda não rodou. Toque em Atualizar agora para buscar os primeiros vídeos." : "O radar ainda não tem vídeos. Volte mais tarde."
            : niche ? "Nenhum vídeo em destaque neste nicho nesta semana. Veja os outros nichos." : "Nenhum vídeo em destaque nesta semana. O radar procura de novo todo dia."}
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((find) => (
            <article key={`${find.niche_id}-${find.video_id}`} className={`${card} flex flex-col overflow-hidden`} data-testid="radar-find">
              {find.thumbnail ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={find.thumbnail} alt="" loading="lazy" referrerPolicy="no-referrer" className="aspect-video w-full bg-black/40 object-cover" />
              ) : <div className="aspect-video w-full bg-black/40" />}
              <div className="flex flex-1 flex-col gap-2 p-4">
                <p className="text-sm font-semibold text-white">{ratioLabel(find.ratio)}</p>
                <h2 className="line-clamp-2 text-sm leading-snug text-white/85">{find.title || "Vídeo sem título"}</h2>
                <p className="text-xs leading-relaxed text-white/60">
                  {compact(find.views)} visualizações, canal {find.channel || "sem nome"} com {compact(find.subscribers)} {find.subscribers === 1 ? "inscrito" : "inscritos"}
                </p>
                <p className="text-xs text-white/50">
                  {[find.niche, durationLabel(find.duration_seconds), daysAgo(find.published_at)].filter(Boolean).join(", ")}
                </p>
                <div className="mt-auto flex flex-wrap gap-2 pt-2">
                  <a href={find.url} target="_blank" rel="noopener noreferrer" className={quiet}><ExternalLink className="size-4" /> Abrir no YouTube</a>
                  {admin ? (
                    <button type="button" disabled={savingId === find.video_id} onClick={() => void keep(find)} className={quiet}>
                      {savingId === find.video_id ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />} Guardar no ClipSpy
                    </button>
                  ) : null}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {rules ? (
        <p className="text-xs leading-relaxed text-white/50">
          Entra no radar o vídeo curto publicado nos últimos {rules.window_days} dias, com pelo menos {compact(rules.min_views)} visualizações, de canal com até{" "}
          {compact(rules.max_subscribers)} inscritos. Os números são do YouTube e são atualizados uma vez por dia.
        </p>
      ) : null}
    </div>
  );
}

function AdminBar({ status, niches, sweeping, onSweep, onChanged }: {
  status: RadarStatus; niches: RadarNiche[]; sweeping: boolean; onSweep: () => void; onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [query, setQuery] = useState("");
  const [language, setLanguage] = useState("pt");
  const [region, setRegion] = useState("BR");
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    try { await action(); toast.success(done); onChanged(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }

  async function add() {
    if (name.trim().length < 2 || query.trim().length < 2) { toast("Escreva o nome do nicho e o termo de busca."); return; }
    await run(async () => { await radar.addNiche({ name, query, language, region }); setName(""); setQuery(""); }, "Nicho adicionado. Ele entra na próxima atualização.");
  }

  return (
    <section className={`${card} p-4`} aria-label="Ajustes do radar">
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 text-sm text-white/70">
          {status.last_sweep_at ? `Atualizado em ${when(status.last_sweep_at)}` : "Ainda não atualizado"}
          {status.audience === "members" ? ", visível para todos os membros" : ", visível só para você"}
        </p>
        <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} className={quiet}>{open ? "Fechar ajustes" : "Ajustar nichos"}</button>
        <button type="button" disabled={sweeping || !status.configured} onClick={onSweep}
          className="inline-flex min-h-10 items-center gap-2 rounded-full bg-[#7B3FE4] px-5 text-sm font-semibold text-white disabled:opacity-60">
          {sweeping ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />} Atualizar agora
        </button>
      </div>
      {status.last_error ? <p className="mt-3 text-sm text-[#F5B454]">Atenção: {status.last_error}</p> : null}

      {open ? (
        <div className="mt-4 space-y-4 border-t border-white/10 pt-4">
          <div>
            <p className="mb-2 text-xs text-white/60">Quem vê o radar</p>
            <div className="flex flex-wrap gap-1" role="group" aria-label="Quem vê o radar">
              {([["admin", "Só eu"], ["members", "Todos os membros"]] as const).map(([value, label]) => (
                <button key={value} type="button" disabled={busy} aria-pressed={status.audience === value} className={chip(status.audience === value)}
                  onClick={() => status.audience !== value && void run(() => radar.setAudience(value), value === "members" ? "Radar liberado para todos os membros" : "Radar visível só para você")}>
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs text-white/60">Nichos acompanhados</p>
            {niches.length === 0 ? <p className="text-sm text-white/60">Nenhum nicho ainda. Adicione o primeiro abaixo.</p> : (
              <ul className="space-y-1">
                {niches.map((n) => (
                  <li key={n.id} className="flex items-center gap-3 rounded-[10px] bg-white/[0.04] px-3 py-1.5">
                    <span className="min-w-0 flex-1 truncate text-sm text-white/85">{n.name}<span className="ml-2 text-white/50">busca {n.query}, {n.language} {n.region}</span></span>
                    <button type="button" disabled={busy} aria-label={`Remover o nicho ${n.name}`} title="Remover o nicho e os vídeos dele"
                      onClick={() => void run(() => radar.removeNiche(n.id), "Nicho removido")}
                      className="grid size-10 shrink-0 place-items-center rounded-full text-white/60 hover:text-white disabled:opacity-60"><Trash2 className="size-4" /></button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_5rem_5rem_auto] sm:items-end">
            <label className="grid gap-1 text-xs text-white/60">Nome do nicho
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Ex.: Maquiagem" className={field} /></label>
            <label className="grid gap-1 text-xs text-white/60">Termo de busca no YouTube
              <input value={query} onChange={(e) => setQuery(e.target.value)} maxLength={160} placeholder="Ex.: tutorial de maquiagem" className={field} /></label>
            <label className="grid gap-1 text-xs text-white/60">Idioma
              <input value={language} onChange={(e) => setLanguage(e.target.value)} maxLength={5} placeholder="pt" className={field} /></label>
            <label className="grid gap-1 text-xs text-white/60">País
              <input value={region} onChange={(e) => setRegion(e.target.value)} maxLength={2} placeholder="BR" className={field} /></label>
            <button type="button" disabled={busy} onClick={() => void add()} className={quiet}><Plus className="size-4" /> Adicionar nicho</button>
          </div>
          <p className="text-xs leading-relaxed text-white/50">Cada nicho gasta cerca de 100 das 10.000 unidades diárias da API do YouTube por atualização.</p>
        </div>
      ) : null}
    </section>
  );
}
