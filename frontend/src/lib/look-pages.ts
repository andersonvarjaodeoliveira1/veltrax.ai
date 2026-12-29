// As telas do Looks com IA. Cada parte tem a sua página e o seu item no menu (pedido do dono em 21/12).
// A Postagem entrou em 29/12: lotes de vídeos prontos para postar pelo celular.
export type LookPageId = "fluxo" | "vitrine" | "prompts" | "galeria" | "postagem";
export type LookPage = { id: LookPageId; href: string; name: string; title: string; text: string };

export const LOOKS_GROUP = "Looks com IA";
export const LOOK_PAGES: LookPage[] = [
  { id: "fluxo", href: "/looks", name: "Fluxo", title: "Fluxo de looks", text: "Solte a foto do produto e envie para o Flow. A influencer e as poses já vêm escolhidas, e você troca se quiser." },
  { id: "vitrine", href: "/looks/vitrine", name: "Vitrine", title: "Vitrine de produtos", text: "Guarde cada produto uma vez, com a foto e o ID da loja, para usar em qualquer fluxo." },
  { id: "prompts", href: "/looks/prompts", name: "Prompts", title: "Prompts de poses", text: "Poses prontas de prova de roupa, com o prompt da foto e o do vídeo. Copie ou use no fluxo." },
  { id: "galeria", href: "/looks/galeria", name: "Galeria", title: "Galeria de looks", text: "O que o Flow já devolveu, por produto e influencer. Compare com a foto, corte o pedaço ruim, aprove e marque o que foi postado." },
  { id: "postagem", href: "/looks/postagem", name: "Postagem", title: "Fluxos de postagem", text: "Junte os vídeos prontos em um lote, abra no celular e poste com um toque por vídeo." },
];

/** A página do Looks que corresponde ao endereço; fora delas, o Fluxo. */
export function lookPageFor(pathname: string): LookPage {
  return LOOK_PAGES.find((page) => page.href !== "/looks" && pathname.startsWith(page.href)) ?? LOOK_PAGES[0];
}
