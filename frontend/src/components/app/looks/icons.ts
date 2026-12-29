import { Images, Send, Smartphone, Sparkles, Store, type LucideIcon } from "lucide-react";

import type { LookPageId } from "@/lib/look-pages";

/** O ícone de cada página do Looks, igual no menu e no cabeçalho da página. */
export const LOOK_PAGE_ICONS: Record<LookPageId, LucideIcon> = { fluxo: Send, vitrine: Store, prompts: Sparkles, galeria: Images, postagem: Smartphone };
