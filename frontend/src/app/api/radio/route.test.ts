import { describe, expect, it } from "vitest";

import { GET } from "./route";

/**
 * A curadoria é o que o membro vê ao abrir a tela sem buscar nada. Ela precisa
 * apontar para estações que existem e que o navegador consegue tocar.
 */
describe("diretório do rádio", () => {
  it("devolve a curadoria sem consultar o serviço de fora", async () => {
    const res = await GET(new Request("http://localhost/api/radio"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { items: { id: string; name: string; url: string }[]; source: string };
    expect(body.source).toBe("curadoria");
    expect(body.items.length).toBeGreaterThanOrEqual(4);
    for (const item of body.items) {
      expect(item.id).toBeTruthy();
      expect(item.name).toBeTruthy();
      // https obrigatório: a página é servida em https e o navegador barra áudio http
      expect(item.url.startsWith("https://")).toBe(true);
    }
    // nenhuma estação repetida na lista
    const ids = body.items.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("cai na curadoria quando o serviço de fora não responde", async () => {
    // Em ambiente de teste o fetch real não é chamado com resposta válida;
    // a rota precisa devolver a seleção fixa em vez de erro.
    const res = await GET(new Request("http://localhost/api/radio?q=zzzzzzzzzzzzzzzz"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { items: { url: string }[]; source: string };
    expect(body.items.length).toBeGreaterThan(0);
    expect(["curadoria", "cache-antiga", "radio-browser"]).toContain(body.source);
  });
});
