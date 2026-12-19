/**
 * Caça ao código do site (pedidos de .map, .ts e parecidos, que o site nunca serve). Um pedido só pode ser o próprio
 * navegador com as ferramentas abertas; vários em menos de um minuto é um robô baixando o código. A conta é por
 * endereço e fica na memória do servidor do site.
 */
export const SOURCE_PROBE_LIMIT = 5;
export const SOURCE_PROBE_WINDOW_MS = 60_000;

const hits = new Map<string, number[]>();

/** Anota o pedido e diz se o endereço chegou ao limite agora (a contagem recomeça depois disso). */
export function sourceProbeHit(ip: string, now: number = Date.now()): boolean {
  if (!ip) return false;
  const recent = (hits.get(ip) ?? []).filter((at) => now - at < SOURCE_PROBE_WINDOW_MS);
  recent.push(now);
  if (recent.length >= SOURCE_PROBE_LIMIT) {
    hits.delete(ip);
    return true;
  }
  hits.set(ip, recent);
  if (hits.size > 5000) {
    for (const [key, list] of hits) if (now - list[list.length - 1] >= SOURCE_PROBE_WINDOW_MS) hits.delete(key);
  }
  return false;
}

export function resetSourceProbes(): void {
  hits.clear();
}
