// Chamadas da tela Looks com IA (teste). Os erros do servidor já vêm em português e são mostrados como estão.
export type LookProduct = { id: string; name: string; code: string; link: string; influencer: string; look: string; created_at: string | null };
export type LookReview = "" | "approved" | "rejected";
export type LookItem = {
  id: string; file: string; kind: "video" | "image"; size: number; created_at: string | null; posted: boolean; review: LookReview;
  run_id: string; influencer: string; product: { id: string; name: string; code: string; has_image: boolean };
};

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/looks/${path}`, { cache: "no-store", ...init });
  } catch {
    throw new Error("Sem conexão com o servidor. Confira a internet e tente de novo.");
  }
  const data = (await response.json().catch(() => ({}))) as { detail?: unknown };
  if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Não deu certo agora. Tente de novo em instantes.");
  return data as T;
}
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export const productImageUrl = (id: string) => `/api/looks/products/${id}/image`;
export const resultFileUrl = (id: string, download = false) => `/api/multiplier/flow-videos/${id}/file${download ? "?download=1" : ""}`;

export const looksApi = {
  products: () => call<{ products: LookProduct[]; limit: number }>("products"),
  addProduct: (fields: { image: File; name: string; code: string; link: string; influencer: string; look: string }) => {
    const form = new FormData();
    form.append("image", fields.image);
    for (const key of ["name", "code", "link", "influencer", "look"] as const) form.append(key, fields[key]);
    return call<{ product: LookProduct }>("products", { method: "POST", body: form });
  },
  updateProduct: (id: string, fields: Partial<Pick<LookProduct, "name" | "code" | "link" | "influencer" | "look">>) => call<{ product: LookProduct }>(`products/${id}`, json("PUT", fields)),
  deleteProduct: (id: string) => call<{ ok: boolean }>(`products/${id}`, { method: "DELETE" }),
  startRun: (productId: string, influencer: string, poses: string[]) => call<{ id: string; package: string }>("runs", json("POST", { product_id: productId, influencer, poses })),
  gallery: () => call<{ items: LookItem[] }>("gallery"),
  mark: (id: string, fields: { posted?: boolean; review?: LookReview }) => call<{ ok: boolean }>(`gallery/${id}`, json("POST", fields)),
};

/** Lê a foto e devolve uma descrição curta da roupa (em inglês, como os prompts). Usa a mesma leitura de produto do Avatar influencer. */
export async function describeLook(image: Blob): Promise<string> {
  const form = new FormData();
  form.append("images", image, "produto.jpg");
  const response = await fetch("/api/multiplier/clone/product-look", { method: "POST", body: form });
  const data = (await response.json().catch(() => ({}))) as { look?: unknown; detail?: unknown };
  if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Não consegui ler a foto agora.");
  return typeof data.look === "string" ? data.look : "";
}

/** A foto do produto como data URL, para ir de referência no pacote do Flow. */
export async function productImageData(id: string): Promise<string> {
  const response = await fetch(productImageUrl(id), { cache: "no-store" });
  if (!response.ok) throw new Error("Não consegui abrir a foto deste produto.");
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Não consegui abrir a foto deste produto."));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(blob);
  });
}
