import { NextResponse } from "next/server";

/**
 * Diretório de rádio e favoritos do membro.
 *
 * A lista de estações vem do Radio Browser (catálogo público, sem chave) e é
 * guardada em cache por 10 minutos no servidor: o navegador do membro não
 * precisa falar com o serviço de fora, e o catálogo continua funcionando se o
 * Radio Browser estiver fora do ar (devolve o último resultado conhecido).
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Station = {
  id: string;
  name: string;
  url: string;
  genre: string;
  country: string;
  bitrate: string;
};

const MIRRORS = [
  "https://de1.api.radio-browser.info",
  "https://de2.api.radio-browser.info",
  "https://nl1.api.radio-browser.info",
];

const CACHE_MS = 10 * 60 * 1000;
const cache = new Map<string, { at: number; items: Station[] }>();

/** Cura para abrir a tela já com música: estações estáveis, que tocam no navegador. */
const CURATED: Station[] = [
  { id: "somafm-groovesalad", name: "SomaFM Groove Salad", url: "https://ice1.somafm.com/groovesalad-128-mp3", genre: "Chillout", country: "EUA", bitrate: "128k" },
  { id: "somafm-deepspaceone", name: "SomaFM Deep Space One", url: "https://ice1.somafm.com/deepspaceone-128-mp3", genre: "Ambient", country: "EUA", bitrate: "128k" },
  { id: "somafm-secretagent", name: "SomaFM Secret Agent", url: "https://ice1.somafm.com/secretagent-128-mp3", genre: "Lounge", country: "EUA", bitrate: "128k" },
  { id: "radiofrance-fip", name: "FIP", url: "https://icecast.radiofrance.fr/fip-midfi.mp3", genre: "Eclético", country: "França", bitrate: "128k" },
  { id: "srg-rsj", name: "Radio Swiss Jazz", url: "https://stream.srg-ssr.ch/m/rsj/mp3_128", genre: "Jazz", country: "Suíça", bitrate: "128k" },
  { id: "rp-main", name: "Radio Paradise", url: "https://stream.radioparadise.com/mp3-192", genre: "Rock", country: "EUA", bitrate: "192k" },
];

function normalize(raw: Record<string, unknown>, index: number): Station | null {
  const url = String(raw.url_resolved || raw.url || "");
  if (!url.startsWith("http")) return null;
  const tags = String(raw.tags || "").split(",").filter(Boolean);
  return {
    id: String(raw.stationuuid || `st-${index}`),
    name: String(raw.name || "Sem nome").trim().slice(0, 80),
    url,
    genre: (tags[0] || "").slice(0, 24),
    country: String(raw.country || "").slice(0, 24),
    bitrate: raw.bitrate ? `${raw.bitrate}k` : "",
  };
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const query = (url.searchParams.get("q") || "").trim();
  const limit = Math.min(60, Math.max(1, Number(url.searchParams.get("limit")) || 24));

  if (!query) {
    return NextResponse.json({ items: CURATED, source: "curadoria" });
  }

  const key = `${query.toLowerCase()}|${limit}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) {
    return NextResponse.json({ items: hit.items, source: "cache" });
  }

  const path =
    `/json/stations/search?limit=${limit * 2}&hidebroken=true&order=votes&reverse=true` +
    `&name=${encodeURIComponent(query)}`;

  for (const mirror of MIRRORS) {
    try {
      const res = await fetch(mirror + path, {
        headers: { "User-Agent": "ClipGringa/1.0 (radio)" },
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      });
      if (!res.ok) continue;
      const data = (await res.json()) as Record<string, unknown>[];
      const items = data
        .map(normalize)
        .filter((s): s is Station => Boolean(s))
        .slice(0, limit);
      if (items.length) {
        cache.set(key, { at: Date.now(), items });
        return NextResponse.json({ items, source: "radio-browser" });
      }
    } catch {
      // espelho fora do ar: tenta o próximo
    }
  }

  if (hit) return NextResponse.json({ items: hit.items, source: "cache-antiga" });
  return NextResponse.json({ items: CURATED, source: "curadoria" });
}
