"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, BarChart3, Briefcase, Coins, CornerDownLeft, Download, Film, FlaskConical, FolderOpen, LogOut, KeyRound, Link2, MessageCircle, Plus, Radar, Radio, Scissors, Megaphone, RotateCcw, Search, Settings2, Shield, ShoppingCart, Tag, UserRound, Workflow, Shirt } from "lucide-react";
import { toast } from "sonner";
import { TestBanner } from "@/components/app/test-banner";
import { AccountAiRelay } from "@/components/app/account-ai-relay";
import { ExtensionUpdateNotice } from "@/components/app/extension-update-notice";
import { ConnectionStatus } from "@/components/app/connection-status";
import { AccountAiSetup } from "@/components/app/account-ai-setup";
import { SetupTutorial } from "@/components/app/setup-tutorial";
import { SuggestionPopup } from "@/components/app/suggestion-popup";
import { FlowResumePrompt } from "@/components/app/flow-resume-prompt";
import { RobotNotice } from "@/components/app/robot-notice";
import { SecurityWatch } from "@/components/app/security-watch";
import { signOut, useSession } from "@/lib/auth-client";
import { useBillingSummary } from "@/hooks/use-billing-summary";
import { useTokenBalance } from "@/hooks/use-token-balance";
import { useFlowConnection } from "@/hooks/use-flow-connection";
import { radarAllowed } from "@/lib/radar";
import { LOOKS_GROUP, LOOK_PAGES } from "@/lib/look-pages";
import { LOOK_PAGE_ICONS } from "@/components/app/looks/icons";
import { ADMIN_WHATSAPP_URL } from "@/lib/token-balance";
import { formatBillingPlanName } from "@/lib/billing-plans";
import { getUpgradeState } from "@/components/billing/upgrade-prompt";
import { fetchGenerations, timeAgo, type GenerationSummary } from "@/lib/generations";
import { StatusBadge } from "@/components/app/status-badge";
import { Announcements } from "@/components/announcements";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";
import { DISPLAY_NAME } from "@/lib/site";
import { useI18n } from "@/lib/i18n";
import { AiProblemDialog } from "@/components/app/ai-problem-dialog";
import { DOWNLOADER_HD_URL, DOWNLOADER_URL } from "@/lib/downloaders";
import { Button } from "@/components/ui/button";
import {
  SIDEBAR_SPACES, SIDEBAR_SPACE_LABELS, buildDefaultSidebarLayout, clearSavedSidebarLayout,
  readSavedSidebarLayout, saveSidebarLayout, useSidebarSpace, type SidebarLayout, type SidebarSpace,
} from "@/lib/sidebar-spaces";

type NavItem = { href: string; label: string; icon: typeof Film; match: (path: string) => boolean; external?: boolean; badge?: string; group?: string; sub?: string; tile?: boolean; primary?: boolean };

const WHATSAPP_URL = "https://wa.me/5511913142143?text=" + encodeURIComponent("Olá! Quero comprar API ou conta do Flow para usar no ClipGringa.");

const PLAN_WHATSAPP_URL = "https://wa.me/5511913142143?text=" + encodeURIComponent("Olá! Quero assinar um plano do ClipGringa.");

const NAV: NavItem[] = [
  { href: "/automacao", label: "Vídeo orgânico", group: "Criar", tile: true, icon: Workflow, match: (p) => p.startsWith("/automacao"), badge: "BETA" },
  { href: "/influencer", label: "Avatar influencer", tile: true, icon: UserRound, match: (p) => p.startsWith("/influencer"), badge: "BETA" },
  { href: "/", label: "Novos cortes", sub: "Cortes para TikTok", primary: true, icon: Plus, match: (p) => p === "/" },
  { href: "/list", label: "Biblioteca", sub: "Cortes para TikTok", icon: Film, match: (p) => p.startsWith("/list") || p.startsWith("/tasks") },
  { href: "/folders", label: "Pastas", sub: "Cortes para TikTok", icon: FolderOpen, match: (p) => p.startsWith("/folders") },
  { href: DOWNLOADER_URL, label: "Baixar vídeo", sub: "Cortes para TikTok", icon: Download, match: () => false, external: true },
  { href: DOWNLOADER_HD_URL, label: "Baixar vídeo em HD", sub: "Cortes para TikTok", icon: Download, match: () => false, external: true },
  { href: "/conectar-flow", label: "Conectar ao Flow", icon: Link2, match: (p) => p.startsWith("/conectar-flow") },
  { href: "/ofertas", label: "Ofertas", icon: Tag, match: (p) => p.startsWith("/ofertas") },
  { href: "/juntar-videos", label: "Juntar vídeos", icon: Film, match: (p) => p.startsWith("/juntar-videos") },
  { href: "/minhas-apis", label: "Minhas APIs", icon: KeyRound, match: (p) => p.startsWith("/minhas-apis") },
  { href: "/relatorio", label: "Relatório e indicação", icon: BarChart3, match: (p) => p.startsWith("/relatorio") },
  { href: "/radio", label: "Rádio", icon: Radio, match: (p) => p.startsWith("/radio") },
  { href: WHATSAPP_URL, label: "API e Flow", group: "Comprar", icon: ShoppingCart, match: () => false, external: true },
  { href: ADMIN_WHATSAPP_URL, label: "Mais tokens", icon: Coins, match: () => false, external: true },
  { href: PLAN_WHATSAPP_URL, label: "Assinar um plano", icon: MessageCircle, match: () => false, external: true },
];

// O radar entra no menu do membro logo depois de "Juntar vídeos".
// Looks com IA: um grupo próprio no menu, com uma página para cada parte (Fluxo, Vitrine, Prompts, Galeria).
const LOOK_ITEMS: NavItem[] = LOOK_PAGES.map((page) => ({
  href: page.href, label: page.name, sub: LOOKS_GROUP, icon: LOOK_PAGE_ICONS[page.id],
  match: (p: string) => (page.href === "/looks" ? p === "/looks" : p.startsWith(page.href)),
}));
const LOOKS_MOBILE: NavItem = { href: "/looks", label: LOOKS_GROUP, icon: Shirt, badge: "EM CONSTRUÇÃO", match: (p) => p.startsWith("/looks") };
// O ícone e o selo do título de cada grupo recuado do menu (sem entrada aqui, a tesoura dos cortes).
const SUB_HEAD: Record<string, { icon: typeof Film; badge?: string }> = { [LOOKS_GROUP]: { icon: Shirt, badge: "EM CONSTRUÇÃO" } };
/** O menu do membro, com o Looks depois do bloco de cortes e o Radar depois de Juntar vídeos, quando liberados. */
const memberNav = (looks: boolean, radar: NavItem | null): NavItem[] => NAV.flatMap((item) =>
  item.href === DOWNLOADER_HD_URL && looks ? [item, ...LOOK_ITEMS] : item.href === "/juntar-videos" && radar ? [item, radar] : [item]);

/** Hrefs que começam na aba Pessoal; as demais ferramentas ficam na aba Trabalho. */
const PERSONAL_DEFAULT_HREFS = [
  "/", "/list", "/folders", DOWNLOADER_URL, DOWNLOADER_HD_URL, "/automacao", "/influencer",
  ...LOOK_PAGES.map((page) => page.href), "/juntar-videos", "/radio",
];

function initials(name?: string | null, email?: string | null) {
  const source = name?.trim() || email || "?";
  return source.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("");
}

/** Signed-in application chrome: sidebar on desktop, tab bar on mobile, ⌘K palette everywhere. */
export function AppShell({ children }: { children: React.ReactNode }) {
  const { data: session } = useSession();
  const pathname = usePathname();
  const { lang, setLang } = useI18n();
  // A tradução completa existe só no Avatar influencer: no resto do app, o idioma é sempre português.
  useEffect(() => { if (lang !== "pt" && !pathname.startsWith("/influencer")) setLang("pt"); }, [lang, pathname, setLang]);
  const router = useRouter();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [billing] = useBillingSummary(Boolean(session?.user));
  const tokens = useTokenBalance(Boolean(session?.user));
  useFlowConnection(Boolean(session?.user));
  // The editor needs every pixel — collapse the sidebar to an icon rail there.
  const compact = /^\/tasks\/[^/]+\/edit/.test(pathname);

  // Voltar para a tela inicial (onde a pessoa escolhe para onde ir) avisa que estamos no menu central.
  const lastPath = useRef(pathname);
  useEffect(() => {
    const previous = lastPath.current;
    lastPath.current = pathname;
    if (pathname === "/" && previous !== "/" && session?.user) {
      toast("Back to the main menu", { description: "Pick where you want to go.", duration: 2600, id: "back-to-hub" });
    }
  }, [pathname, session?.user]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }
      const target = event.target as HTMLElement | null;
      const typing = target?.closest("input, textarea, select, [contenteditable=true], [role=dialog]");
      if (!typing && !event.metaKey && !event.ctrlKey && !event.altKey && event.key.toLowerCase() === "n") {
        event.preventDefault();
        router.push("/");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);

  // Children must keep the same tree position whether or not the session has
  // loaded — otherwise the page remounts and re-runs its initial fetches.
  const user = session?.user;
  const admin = Boolean((user as { is_admin?: boolean } | undefined)?.is_admin);
  // Radar de formatos: o administrador sempre vê; o membro, só depois que o administrador libera.
  const [radarOpen, setRadarOpen] = useState(false);
  const userId = user?.id;
  useEffect(() => {
    if (!userId || admin) return;
    let alive = true;
    void radarAllowed().then((ok) => { if (alive) setRadarOpen(ok); });
    return () => { alive = false; };
  }, [userId, admin]);
  const radarItem: NavItem = { href: "/radar", label: "Radar de formatos", sub: "Vídeos curtos em alta", icon: Radar, badge: "BETA", match: (p: string) => p.startsWith("/radar") };
  // Looks com IA está em construção e aparece para todos os membros (antes ficava só para o administrador).
  const items: NavItem[] = admin ? [
    ...memberNav(true, null),
    { href: "/novidades", label: "Novas funções", sub: "Área de teste", group: "Administração", icon: FlaskConical, badge: "NOVO", match: (p: string) => p.startsWith("/novidades") },
    { ...radarItem, group: "Administração" },
    { href: "/clipspy", label: "ClipSpy", sub: "Radar de vencedores", group: "Administração", icon: Search, badge: "BETA", match: (p: string) => p.startsWith("/clipspy") },
    { href: "/facebook", label: "Facebook", icon: Megaphone, badge: "EM CONSTRUÇÃO", match: (p) => p.startsWith("/facebook") },
    { href: "/admin", label: "Admin", group: "Administração", icon: Shield, match: (p) => p.startsWith("/admin") },
  ] : memberNav(true, radarOpen ? radarItem : null);
  const mobileItems = [...NAV.slice(0, 2), LOOKS_MOBILE, ...NAV.slice(2)];

  // Abas Pessoal/Trabalho do menu lateral. Sem layout salvo, Trabalho mostra todas as ferramentas
  // (o comportamento de antes) e Pessoal começa com o fluxo de criação; Organizar permite trocar.
  const [space, setSpace] = useSidebarSpace();
  const [savedLayout, setSavedLayout] = useState<SidebarLayout | null>(null);
  const [organizerOpen, setOrganizerOpen] = useState(false);
  useEffect(() => { setSavedLayout(readSavedSidebarLayout()); }, []);
  const baseLayout = savedLayout ?? buildDefaultSidebarLayout(items.map((item) => item.href), PERSONAL_DEFAULT_HREFS);
  const visibleItems = items.filter((item) => baseLayout[space].includes(item.href));
  const toggleToolInSpace = (targetSpace: SidebarSpace, href: string) => {
    const next: SidebarLayout = { pessoal: [...baseLayout.pessoal], trabalho: [...baseLayout.trabalho] };
    next[targetSpace] = next[targetSpace].includes(href)
      ? next[targetSpace].filter((entry) => entry !== href)
      : [...next[targetSpace], href];
    setSavedLayout(next);
    saveSidebarLayout(next);
  };
  const resetSidebarLayout = () => {
    clearSavedSidebarLayout();
    setSavedLayout(null);
  };

  return (
    <div data-app-shell={user ? "" : undefined} className={cn(user && "flex min-h-dvh bg-canvas")}>
      {user ? <aside
        className={cn(
          "sticky top-0 hidden h-dvh shrink-0 flex-col overflow-y-auto border-r border-sidebar-border bg-sidebar md:flex",
          compact ? "w-16 items-center px-2" : "w-60 px-3",
        )}
      >
        <div className={cn("flex h-14 shrink-0 items-center", compact ? "flex-col justify-center" : "justify-between")}>
          <Link href="/" className={cn("flex items-center gap-2 font-display text-lg font-bold tracking-tight", compact ? "justify-center" : "px-2")}>
            <Image src="/logo.png" alt="" width={24} height={24} className="size-6" priority />
            {!compact && "ClipGringa"}
          </Link>
          {!compact && <QuickSignOut />}
        </div>

        {!compact && (
          <div className="mb-2 mt-1 w-full shrink-0">
            <div role="tablist" aria-label="Abas do menu lateral" className="grid grid-cols-2 gap-1 rounded-2xl border border-sidebar-border bg-background/70 p-1">
              {SIDEBAR_SPACES.map((key) => {
                const active = space === key;
                const SpaceIcon = key === "pessoal" ? UserRound : Briefcase;
                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    aria-label={`Aba ${SIDEBAR_SPACE_LABELS[key]}`}
                    onClick={() => setSpace(key)}
                    className={cn(
                      "inline-flex h-9 items-center justify-center gap-1.5 rounded-xl text-[13px] font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "bg-gradient-to-br from-[#8b5cf6] to-[#7b3fe4] text-white shadow-[0_8px_18px_-10px_#7b3fe4]"
                        : "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground",
                    )}
                  >
                    <SpaceIcon className="size-3.5 shrink-0" />
                    {SIDEBAR_SPACE_LABELS[key]}
                  </button>
                );
              })}
            </div>
            <div className="mt-2 flex items-center justify-between px-1">
              <span className="text-[11px] text-muted-foreground/80">{visibleItems.length} {visibleItems.length === 1 ? "ferramenta" : "ferramentas"}</span>
              <button
                type="button"
                onClick={() => setOrganizerOpen(true)}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
              >
                <Settings2 className="size-3" />Organizar
              </button>
            </div>
          </div>
        )}


        <div className="scrollbar-thin min-h-0 w-full flex-1 overflow-y-auto">
        <nav aria-label="Main navigation" className="flex w-full flex-col gap-0.5">
          {visibleItems.map((item, index) => {
            const active = item.match(pathname);
            const prev = visibleItems[index - 1];
            const header = !compact && item.group && item.group !== prev?.group ? (
              <p key={`g-${item.group}`} data-no-translate className="mb-1.5 mt-5 px-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/70 first:mt-1">{item.group}</p>
            ) : null;
            const SubIcon = (item.sub && SUB_HEAD[item.sub]?.icon) || Scissors;
            const subHeader = !compact && item.sub && item.sub !== prev?.sub ? (
              <p key={`s-${item.sub}`} className="mb-1 mt-4 flex items-center gap-2 px-3 text-xs font-semibold text-foreground/85">
                <span aria-hidden className="grid size-7 place-items-center rounded-lg bg-[#7b3fe4]/15 text-[#a98bff]"><SubIcon className="size-3.5" /></span>
                {item.sub}
                {SUB_HEAD[item.sub]?.badge ? <span data-no-translate className="rounded-full bg-gradient-to-br from-[#8b5cf6] to-[#7b3fe4] px-1.5 py-px text-[9px] font-semibold tracking-wide text-white">{SUB_HEAD[item.sub]?.badge}</span> : null}
              </p>
            ) : null;
            const icon = item.tile && !compact
              ? <span className={cn("grid size-7 shrink-0 place-items-center rounded-lg", active ? "bg-[#7b3fe4]/35" : "bg-[#7b3fe4]/15")}><item.icon className="size-4" /></span>
              : <item.icon className="size-4" />;
            return (
              <div key={item.href} className="contents">
                {header}
                {subHeader}
                <div className={cn(item.sub && !compact && "ml-6 border-l border-sidebar-border pl-2")}>
                  <SidebarLink
                    compact={compact} href={item.href} label={item.label} active={active} external={item.external} badge={item.badge}
                    className={cn(
                      item.tile && !compact && "h-11",
                      item.sub && !compact && "h-9 rounded-xl text-[13px]",
                      item.primary && "mb-0.5 bg-gradient-to-br from-[#8b5cf6] to-[#7b3fe4] text-white shadow-[0_8px_22px_-10px_#7b3fe4] ring-0 hover:bg-transparent hover:text-white hover:brightness-110 [&_svg]:text-white",
                    )}
                  >
                    {icon}
                  </SidebarLink>
                </div>
              </div>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className={cn(
            "mt-4 flex h-9 w-full items-center gap-2 rounded-lg border border-sidebar-border bg-background text-sm text-muted-foreground transition-colors hover:text-foreground",
            compact ? "justify-center px-0" : "px-2.5",
          )}
          aria-label="Search generations"
        >
          <Search className="size-4 shrink-0" />
          {!compact && <><span className="flex-1 text-left">Search</span><Kbd>⌘K</Kbd></>}
        </button>
        </div>

        <div className="w-full shrink-0 space-y-2 border-t border-sidebar-border/60 pb-3 pt-2">
          <Announcements key={user.id} userId={user.id} compact={compact} />
          {!compact && tokens && !tokens.unlimited && <TokenCard balance={tokens} />}
          {!compact && billing?.monetization_enabled && <UsageCard billing={billing} />}
          <UserRow compact={compact} name={DISPLAY_NAME} email={user.email} />
        </div>
      </aside> : null}

      <div className={cn(user && "flex min-w-0 flex-1 flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0")}>
        {user ? <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b bg-background/80 px-4 backdrop-blur md:hidden">
          <Link href="/" className="flex items-center gap-2 font-display text-lg font-bold tracking-tight">
            <Image src="/logo.png" alt="" width={22} height={22} className="size-[22px]" />ClipGringa
          </Link>
          <div className="flex items-center gap-1">
            <QuickSignOut />
            <Announcements key={user.id} userId={user.id} compact />
            <button type="button" onClick={() => setPaletteOpen(true)} aria-label="Search generations" className="rounded-lg p-2 text-muted-foreground hover:bg-accent">
              <Search className="size-5" />
            </button>
          </div>
        </header> : null}
        {user ? <RobotNotice className="border-b bg-muted/40 px-4 py-2 md:px-6" /> : null}
        {user ? <TestBanner enabled={!admin} /> : null}
        {user ? <SecurityWatch enabled={!admin} /> : null}
        {user ? <AiProblemDialog /> : null}
        {user ? <AccountAiRelay /> : null}
        {user ? <ExtensionUpdateNotice /> : null}
        {user && !admin ? <ConnectionStatus /> : null}
        {user ? <SetupTutorial enabled={!admin} /> : null}
        {user ? <SuggestionPopup enabled waitTutorial={!admin} email={user.email ?? ""} /> : null}
        {user ? <AccountAiSetup enabled={!admin} /> : null}
        {user ? <FlowResumePrompt enabled={!admin} /> : null}
        {children}
        {user ? <div aria-hidden className="h-24 shrink-0" /> : null}
      </div>

      {user ? <nav aria-label="Mobile navigation" className="scrollbar-none fixed inset-x-0 bottom-0 z-40 flex overflow-x-auto border-t bg-background/90 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        {mobileItems.map((item) => {
          const active = item.match(pathname);
          const cls = cn("flex h-16 min-w-[4.75rem] flex-1 flex-col items-center justify-center gap-1 px-2 text-[11px] font-medium", active ? "text-foreground" : "text-muted-foreground");
          const inner = <><item.icon className={cn("size-5", active && "text-brand")} />{item.label}{item.badge && <span data-no-translate className="-mt-0.5 text-[8px] font-semibold text-brand">{item.badge}</span>}</>;
          return item.external ? (
            <a key={item.href} href={item.href} target="_blank" rel="noopener noreferrer" className={cls}>{inner}</a>
          ) : (
            <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined} className={cls}>{inner}</Link>
          );
        })}
      </nav> : null}

      {user ? <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} /> : null}
      {user ? (
        <SidebarOrganizer
          open={organizerOpen}
          onOpenChange={setOrganizerOpen}
          items={items}
          layout={baseLayout}
          onToggle={toggleToolInSpace}
          onReset={resetSidebarLayout}
        />
      ) : null}
    </div>
  );
}

/** Escolhe em quais abas cada ferramenta do menu aparece. A preferência fica só neste navegador. */
function SidebarOrganizer({ open, onOpenChange, items, layout, onToggle, onReset }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: NavItem[];
  layout: SidebarLayout;
  onToggle: (space: SidebarSpace, href: string) => void;
  onReset: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md gap-4">
        <DialogHeader>
          <DialogTitle>Organizar abas</DialogTitle>
          <DialogDescription>
            Escolha em quais abas cada ferramenta aparece no menu lateral. As escolhas ficam salvas neste navegador.
          </DialogDescription>
        </DialogHeader>
        <div className="scrollbar-thin max-h-[52vh] space-y-0.5 overflow-y-auto pr-1">
          {items.map((item) => (
            <div key={item.href} className="flex items-center gap-2 rounded-xl px-2 py-1.5 transition-colors hover:bg-accent/60">
              <item.icon className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate text-sm">{item.label}</span>
              {SIDEBAR_SPACES.map((key) => {
                const checked = layout[key].includes(item.href);
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={checked}
                    aria-label={`${item.label} em ${SIDEBAR_SPACE_LABELS[key]}`}
                    onClick={() => onToggle(key, item.href)}
                    className={cn(
                      "rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      checked
                        ? "border-transparent bg-[#7b3fe4] text-white"
                        : "border-border text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {SIDEBAR_SPACE_LABELS[key]}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          <Button type="button" variant="ghost" size="sm" onClick={onReset} className="text-muted-foreground">
            <RotateCcw className="size-3.5" />Restaurar padrão
          </Button>
          <Button type="button" size="sm" onClick={() => onOpenChange(false)}>Concluir</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SidebarLink({ href, label, active, compact, shortcut, className, external, badge, children }: {
  badge?: string; href: string; label: string; active?: boolean; compact: boolean; shortcut?: string; className?: string; external?: boolean; children: React.ReactNode;
}) {
  const Anchor = (external ? "a" : Link) as typeof Link;
  const extra = external ? { target: "_blank", rel: "noopener noreferrer" } : {};
  const link = (
    <Anchor
      {...extra}
      href={href}
      aria-current={active ? "page" : undefined}
      aria-label={compact ? label : undefined}
      className={cn(
        "flex h-10 w-full items-center gap-2.5 rounded-full text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        compact ? "justify-center" : "px-2.5",
        active ? "bg-[#7b3fe4]/20 text-foreground ring-1 ring-[#a98bff]/40 [&_svg]:text-[#a98bff]" : "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground",
        className,
      )}
    >
      {children}
      {!compact && <span className="flex-1">{label}</span>}
      {!compact && badge && <span data-no-translate className="rounded-full bg-gradient-to-br from-[#8b5cf6] to-[#7b3fe4] px-1.5 py-px text-[9px] font-semibold tracking-wide text-white">{badge}</span>}
      {!compact && shortcut && <span className="text-[11px] opacity-60">{shortcut}</span>}
    </Anchor>
  );
  if (!compact) return link;
  return <Tooltip><TooltipTrigger asChild>{link}</TooltipTrigger><TooltipContent side="right">{label}</TooltipContent></Tooltip>;
}

/** Chave própria conectada: troca o aviso vermelho de tokens por um selo de "logado e pronto". */
function ReadyCard() {
  return (
    <div data-testid="ready-card" className="relative overflow-hidden rounded-xl border border-[#7B3FE4]/40 bg-gradient-to-br from-[#7B3FE4]/20 via-[#141316] to-[#0d1a18] px-3 py-2.5 text-xs shadow-[0_0_30px_-12px_#7B3FE4]">
      <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#A98BFF] to-transparent" />
      <div className="flex items-center gap-2">
        <span className="relative grid size-5 place-items-center" aria-hidden>
          <span className="absolute size-5 animate-ping rounded-full bg-[#5BD69A]/30" />
          <span className="size-2 rounded-full bg-[#5BD69A] shadow-[0_0_10px_#5BD69A]" />
        </span>
        <span className="font-semibold uppercase tracking-[0.14em] text-[#C9BBFA]">IA online</span>
      </div>
      <p className="mt-1.5 text-foreground">Logado e pronto para uso.</p>
      <p className="mt-0.5 text-muted-foreground">Rodando com a sua chave de IA.</p>
    </div>
  );
}

export function TokenCard({ balance }: { balance: NonNullable<ReturnType<typeof useTokenBalance>> }) {
  if (balance.own_key) return <ReadyCard />;
  const granted = balance.granted ?? 0;
  const remaining = balance.remaining ?? 0;
  const pct = granted > 0 ? Math.min(100, (remaining / granted) * 100) : 0;
  const low = !balance.exhausted && pct <= 20;
  const color = balance.exhausted ? "#F0466B" : low ? "#F5B454" : "#5BD69A";
  return (
    <div className="space-y-1.5 rounded-lg border border-sidebar-border px-3 py-2 text-xs" data-testid="token-card">
      <div className="flex items-center justify-between">
        <span className="font-semibold">Tokens restantes</span>
        <span className="tabular-nums text-muted-foreground">{new Intl.NumberFormat("pt-BR").format(remaining)}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-border"><div className="h-full rounded-full" style={{ width: `${pct}%`, background: color }} /></div>
      {(balance.exhausted || low) && (
        <p style={{ color }}>
          {balance.exhausted ? (granted === 0 ? "Você ainda não tem tokens liberados. " : "Seus tokens acabaram. ") : "Seus tokens estão acabando. "}
          <a href={ADMIN_WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className="underline">{granted === 0 ? "Chamar o administrador para liberar o seu plano" : "Chamar o administrador para comprar mais"}</a>
        </p>
      )}
    </div>
  );
}

function UsageCard({ billing }: { billing: NonNullable<ReturnType<typeof useBillingSummary>[0]> }) {
  const limit = billing.usage_limit;
  const pct = limit ? Math.min(100, (billing.usage_count / limit) * 100) : 0;
  const upgrade = getUpgradeState(billing);
  const nudge = !upgrade?.isPaid
    ? "Pick a plan to start clipping"
    : upgrade.nextPlan && (upgrade.atLimit || upgrade.nearLimit)
    ? `Get more with ${upgrade.nextPlan.name}`
    : null;
  return (
    <Link href="/" className="group block rounded-xl border border-sidebar-border bg-background p-3 text-xs transition-colors hover:border-foreground/20">
      <div className="flex items-center justify-between">
        <span className="font-semibold">{formatBillingPlanName(billing.plan)}</span>
        <span className="text-muted-foreground tabular-nums">{billing.usage_count}{limit ? ` / ${limit}` : ""}</span>
      </div>
      {limit ? (
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
        </div>
      ) : null}
      {nudge ? (
        <p className="mt-2 flex items-center gap-1 font-medium text-foreground">
          {nudge}
          <ArrowRight className="ml-auto size-3 transition-transform group-hover:translate-x-0.5" />
        </p>
      ) : (
        <p className="mt-2 text-muted-foreground">{limit && upgrade?.remaining !== null ? `${upgrade?.remaining} left this period` : "videos this period"}</p>
      )}
    </Link>
  );
}

/** Botão "Sair" sempre à vista (topo do menu / cabeçalho do celular), mesmo quando o rodapé não cabe na tela. */
function QuickSignOut() {
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try { await signOut(); window.location.assign("/sign-in"); }
    catch { toast.error("Could not sign out. Please try again."); setBusy(false); }
  };
  return (
    <button type="button" onClick={() => void go()} disabled={busy} aria-label="Sair da conta" data-no-translate
      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-sidebar-border px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground disabled:opacity-50">
      <LogOut className="size-3.5" />{busy ? "Saindo…" : "Sair"}
    </button>
  );
}

function UserRow({ compact, name, email }: { compact: boolean; name?: string | null; email?: string | null }) {
  const [signingOut, setSigningOut] = useState(false);
  const handleSignOut = async () => {
    setSigningOut(true);
    try { await signOut(); window.location.assign("/sign-in"); }
    catch { toast.error("Could not sign out. Please try again."); setSigningOut(false); }
  };
  return (
    <div className={cn("flex items-center gap-2 rounded-lg", compact ? "flex-col" : "px-1.5 py-1")}>
      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand to-amber-400 text-xs font-semibold text-white">
        {initials(name, email)}
      </span>
      {!compact && (
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-sm font-medium">{name || "Creator"}</p>
          <p className="truncate text-xs text-muted-foreground">{email}</p>
        </div>
      )}
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" onClick={() => void handleSignOut()} disabled={signingOut} aria-label="Sign out"
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground disabled:opacity-50">
            <LogOut className="size-4" />
          </button>
        </TooltipTrigger>
        <TooltipContent side={compact ? "right" : "top"}>{signingOut ? "Signing out…" : "Sign out"}</TooltipContent>
      </Tooltip>
    </div>
  );
}

type PaletteEntry = { id: string; label: string; hint?: string; href: string; icon: typeof Film; generation?: GenerationSummary };

function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [generations, setGenerations] = useState<GenerationSummary[]>([]);
  const [folderList, setFolderList] = useState<{ id: string; name: string }[]>([]);
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActive(0);
    void fetchGenerations().then(setGenerations).catch(() => {});
    void fetch("/api/folders", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { folders: [] }))
      .then((d) => setFolderList(Array.isArray(d.folders) ? d.folders.map((f: { id: string; name: string }) => ({ id: String(f.id), name: String(f.name) })) : []))
      .catch(() => {});
  }, [open]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const norm = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const nq = norm(q);
    const actions: PaletteEntry[] = [
      { id: "new", label: "Novos cortes", hint: "Colar um link ou enviar um vídeo", href: "/", icon: Plus },
      { id: "library", label: "Abrir biblioteca", hint: "Seus cortes prontos", href: "/list", icon: Film },
      { id: "folders", label: "Pastas", hint: "Organizar seus vídeos", href: "/folders", icon: Film },
      { id: "automacao", label: "Vídeo orgânico (Automação)", hint: "Clonar um vídeo e gerar prompts", href: "/automacao", icon: Film },
      { id: "influencer", label: "Avatar influencer", hint: "Criar uma influencer com IA", href: "/influencer", icon: Film },
      { id: "flow", label: "Conectar ao Flow", hint: "Extensão e conta do Google", href: "/conectar-flow", icon: Film },
      { id: "apis", label: "Minhas APIs", hint: "Chaves de IA", href: "/minhas-apis", icon: Film },
    ].filter((entry) => !nq || norm(`${entry.label} ${entry.hint ?? ""}`).includes(nq));
    const matches = generations
      .filter((generation) => !q || generation.source_title.toLowerCase().includes(q))
      .slice(0, 8)
      .map((generation) => ({
        id: generation.id, label: generation.source_title, hint: timeAgo(generation.created_at),
        href: `/tasks/${generation.id}`, icon: Film, generation,
      }));
    const folderMatches: PaletteEntry[] = nq
      ? folderList.filter((f) => norm(f.name).includes(nq)).slice(0, 5)
          .map((f) => ({ id: `folder-${f.id}`, label: f.name, hint: "Pasta", href: "/folders", icon: FolderOpen }))
      : [];
    return [...actions, ...folderMatches, ...matches];
  }, [generations, folderList, query]);

  const go = useCallback((entry: PaletteEntry | undefined) => {
    if (!entry) return;
    onOpenChange(false);
    router.push(entry.href);
  }, [onOpenChange, router]);

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="top-[18%] max-w-xl translate-y-0 gap-0 overflow-hidden p-0">
        <DialogTitle className="sr-only">Search</DialogTitle>
        <div className="flex items-center gap-3 border-b px-4">
          <Search className="size-4 text-muted-foreground" />
          <input
            autoFocus
            value={query}
            onChange={(event) => { setQuery(event.target.value); setActive(0); }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") { event.preventDefault(); setActive((i) => Math.min(entries.length - 1, i + 1)); }
              if (event.key === "ArrowUp") { event.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
              if (event.key === "Enter") { event.preventDefault(); go(entries[active]); }
            }}
            placeholder="Buscar cortes ou ir para uma página…"
            aria-label="Search generations or jump to a page"
            className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
          <Kbd>esc</Kbd>
        </div>
        <div ref={listRef} className="max-h-80 overflow-y-auto p-1.5" role="listbox">
          {entries.length === 0 && <p className="px-3 py-8 text-center text-sm text-muted-foreground">Nada encontrado para “{query}”.</p>}
          {entries.map((entry, index) => (
            <button
              key={entry.id}
              type="button"
              role="option"
              aria-selected={index === active}
              data-index={index}
              onMouseMove={() => setActive(index)}
              onClick={() => go(entry)}
              className={cn("flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm", index === active && "bg-accent")}
            >
              <entry.icon className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">{entry.label}</span>
              {entry.generation ? <StatusBadge status={entry.generation.status} /> : null}
              {entry.hint && <span className="shrink-0 text-xs text-muted-foreground">{entry.hint}</span>}
              {index === active && <CornerDownLeft className="size-3.5 text-muted-foreground" />}
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
