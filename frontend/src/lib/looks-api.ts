// Chamadas das telas do Looks com IA (teste). Os erros do servidor já vêm em português e são mostrados como estão.
export type LookAudience = "admin" | "members";
/** `open`: liberado para os membros. `audience` só vem para o administrador. */
export type LookAccess = { can_view: boolean; admin: boolean; open: boolean; audience?: LookAudience };
export type LookProduct = { id: string; name: string; code: string; link: string; influencer: string; look: string; created_at: string | null };
export type LookReview = "" | "approved" | "rejected";
export type LookItem = {
  id: string; file: string; kind: "video" | "image"; size: number; created_at: string | null; posted: boolean; review: LookReview;
  /** Veio do corte simples de outro vídeo da galeria. */
  cut?: boolean;
  run_id: string; influencer: string; product: { id: string; name: string; code: string; has_image: boolean };
};
/** `vazio`: sem vídeos; `pronto`: nada postado ainda; `andamento`: parte postada; `concluido`: tudo postado. */
export type PostFlowState = "vazio" | "pronto" | "andamento" | "concluido";
export type PostFlowItem = { id: string; file: string; size: number; posted: boolean; influencer: string; product: { name: string; code: string; link: string } };
export type PostFlow = { id: string; name: string; influencer: string; caption: string; created_at: string | null; total: number; posted: number; state: PostFlowState; items?: PostFlowItem[] };
export type PostFlowFields = { name?: string; influencer?: string; caption?: string; video_ids?: string[] };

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
  status: () => call<LookAccess>("status"),
  setAudience: (audience: LookAudience) => call<{ ok: boolean; audience: LookAudience }>("audience", json("POST", { audience })),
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
  /** Corte simples: grava um vídeo novo só com os pedaços que ficaram (`keep`, em segundos do original). */
  cut: (id: string, keep: [number, number][], replace: boolean) => call<{ id: string; file: string; seconds: number; replaced: boolean }>(`gallery/${id}/cut`, json("POST", { keep, replace })),
  postFlows: () => call<{ flows: PostFlow[]; limit: number }>("posts"),
  postFlow: (id: string) => call<{ flow: PostFlow }>(`posts/${id}`),
  createPostFlow: (fields: PostFlowFields) => call<{ flow: PostFlow }>("posts", json("POST", fields)),
  updatePostFlow: (id: string, fields: PostFlowFields) => call<{ flow: PostFlow }>(`posts/${id}`, json("PUT", fields)),
  duplicatePostFlow: (id: string) => call<{ id: string }>(`posts/${id}/duplicate`, { method: "POST" }),
  deletePostFlow: (id: string) => call<{ ok: boolean }>(`posts/${id}`, { method: "DELETE" }),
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

/** Lê a foto do avatar e devolve a descrição de como a pessoa é (em inglês, como os prompts). */
export async function describePerson(image: Blob): Promise<string> {
  const form = new FormData();
  form.append("images", image, "avatar.jpg");
  const response = await fetch("/api/multiplier/clone/person-look", { method: "POST", body: form });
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

const ACCESS_KEY = "cg-looks-acesso";
/** Avisa o menu e a tela inicial que o administrador mudou quem usa o Looks. */
export const LOOKS_ACCESS_EVENT = "cg-looks-acesso";

/** O menu e a tela inicial só mostram o Looks a quem pode usar; a resposta fica lembrada por 30 minutos nesta aba. */
export async function looksAccess(): Promise<LookAccess> {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(ACCESS_KEY) || "null") as { access: LookAccess; at: number } | null;
    if (saved && Date.now() - saved.at < 30 * 60_000) return saved.access;
  } catch { /* sem sessionStorage: pergunta ao servidor */ }
  try {
    const access = await looksApi.status();
    rememberLooksAccess(access);
    return access;
  } catch {
    return { can_view: false, admin: false, open: false };
  }
}

/** Guarda a resposta mais nova (a tela do Looks acabou de perguntar, ou o administrador acabou de mudar) e avisa quem mostra o menu. */
export function rememberLooksAccess(access: LookAccess, announce = false) {
  try { window.sessionStorage.setItem(ACCESS_KEY, JSON.stringify({ access, at: Date.now() })); } catch { /* só não lembra */ }
  if (announce) window.dispatchEvent(new Event(LOOKS_ACCESS_EVENT));
}
