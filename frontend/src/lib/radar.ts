// Cliente do Radar de formatos: vídeos curtos de canais pequenos que estouraram (API oficial do YouTube).
export type RadarRules = { max_subscribers: number; min_views: number; min_ratio: number; window_days: number; keep_days: number };

export type RadarStatus = {
  can_view: boolean;
  admin: boolean;
  // A chave da API do YouTube está configurada no servidor (o valor nunca vem para a tela).
  configured: boolean;
  last_sweep_at: string | null;
  rules: RadarRules;
  // Só para o administrador.
  audience?: "admin" | "members";
  last_error?: string | null;
  last_found?: number;
};

export type RadarNiche = { id: string; name: string; query: string; language: string; region: string; finds: number };

export type RadarFind = {
  video_id: string;
  niche_id: string;
  niche: string;
  title: string;
  channel: string;
  thumbnail: string;
  published_at: string | null;
  duration_seconds: number;
  views: number;
  likes: number;
  comments: number;
  subscribers: number;
  // Quantas vezes o vídeo passou o tamanho do canal (visualizações ÷ inscritos).
  ratio: number;
  refreshed_at: string | null;
  url: string;
};

async function call<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(`/api/radar/${path}`, {
    method: init?.method ?? "GET",
    headers: init?.body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { detail?: string; error?: string }).detail || (data as { error?: string }).error || "Falha no radar");
  return data as T;
}

export const radar = {
  status: () => call<RadarStatus>("status"),
  finds: (niche?: string) => call<{ niches: RadarNiche[]; items: RadarFind[] }>(`finds${niche ? `?niche=${encodeURIComponent(niche)}` : ""}`),
  sweep: () => call<{ niches: number; found: number; error: string | null }>("sweep", { method: "POST", body: {} }),
  addNiche: (body: { name: string; query: string; language: string; region: string }) => call<RadarNiche>("niches", { method: "POST", body }),
  removeNiche: (id: string) => call<{ ok: boolean }>(`niches/${encodeURIComponent(id)}`, { method: "DELETE" }),
  setAudience: (audience: "admin" | "members") => call<{ ok: boolean }>("audience", { method: "POST", body: { audience } }),
};

/** 1.234.567 vira "1,2 mi", 152.300 vira "152 mil", 980 fica "980". */
export function compact(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi`;
  if (value >= 10_000) return `${Math.round(value / 1_000).toLocaleString("pt-BR")} mil`;
  if (value >= 1_000) return `${(value / 1_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil`;
  return value.toLocaleString("pt-BR");
}

/** "30 vezes o tamanho do canal": a nota de destaque em palavras. */
export function ratioLabel(ratio: number): string {
  const rounded = ratio >= 10 ? Math.round(ratio) : Math.round(ratio * 10) / 10;
  return `${rounded.toLocaleString("pt-BR")} ${rounded === 1 ? "vez" : "vezes"} o tamanho do canal`;
}

export function daysAgo(iso: string | null, now = Date.now()): string {
  if (!iso) return "";
  const days = Math.floor((now - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return "hoje";
  return days === 1 ? "há 1 dia" : `há ${days} dias`;
}

export function durationLabel(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const rest = seconds % 60;
  return rest ? `${Math.floor(seconds / 60)} min ${rest} s` : `${Math.floor(seconds / 60)} min`;
}

const ACCESS_KEY = "cg-radar-acesso";

/** O menu do membro só mostra o radar quando o administrador liberou; a resposta fica lembrada por 30 minutos nesta aba. */
export async function radarAllowed(): Promise<boolean> {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(ACCESS_KEY) || "null") as { ok: boolean; at: number } | null;
    if (saved && Date.now() - saved.at < 30 * 60_000) return saved.ok;
  } catch { /* sem sessionStorage: pergunta ao servidor */ }
  try {
    const ok = (await radar.status()).can_view;
    try { window.sessionStorage.setItem(ACCESS_KEY, JSON.stringify({ ok, at: Date.now() })); } catch { /* só não lembra */ }
    return ok;
  } catch {
    return false;
  }
}
