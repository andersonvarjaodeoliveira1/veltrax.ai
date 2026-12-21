import { RequireSession } from "@/components/app/require-session";
import { AppShell } from "@/components/app/app-shell";
import { LooksFrame } from "@/components/app/looks/looks-frame";
import { noIndexMetadata } from "@/lib/seo";

export const metadata = noIndexMetadata;

// Looks com IA (teste): Fluxo, Vitrine, Prompts e Galeria são páginas separadas dentro desta moldura, que confere quem
// pode usar (o administrador sempre; os membros, depois que ele libera) e guarda o que as páginas dividem.
export default function LooksLayout({ children }: { children: React.ReactNode }) {
  return <RequireSession><AppShell><LooksFrame>{children}</LooksFrame></AppShell></RequireSession>;
}
