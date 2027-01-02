"use client";

import { useCallback, useSyncExternalStore } from "react";

/** Abas do menu lateral do app. A escolha da aba e a organização ficam salvas neste navegador. */
export type SidebarSpace = "pessoal" | "trabalho";

export const SIDEBAR_SPACES: SidebarSpace[] = ["pessoal", "trabalho"];
export const SIDEBAR_SPACE_LABELS: Record<SidebarSpace, string> = { pessoal: "Pessoal", trabalho: "Trabalho" };

/** Hrefs de ferramentas visíveis em cada aba, na ordem em que o menu deve mostrá-las. */
export type SidebarLayout = Record<SidebarSpace, string[]>;

const SPACE_KEY = "cg-sidebar-space-v1";
const LAYOUT_KEY = "cg-sidebar-layout-v1";
const SPACE_EVENT = "cg-sidebar-space-change";
const LAYOUT_VERSION = 1;

/** A aba Trabalho nasce com todas as ferramentas; a Pessoal, só com as indicadas. */
export function buildDefaultSidebarLayout(allHrefs: string[], personalHrefs: string[]): SidebarLayout {
  const personal = new Set(personalHrefs);
  return {
    trabalho: [...allHrefs],
    pessoal: allHrefs.filter((href) => personal.has(href)),
  };
}

export function readSavedSidebarLayout(): SidebarLayout | null {
  try {
    const raw = window.localStorage.getItem(LAYOUT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { v?: number; pessoal?: unknown; trabalho?: unknown };
    if (parsed?.v !== LAYOUT_VERSION || !Array.isArray(parsed.pessoal) || !Array.isArray(parsed.trabalho)) return null;
    const onlyStrings = (values: unknown[]) => [...new Set(values.filter((value): value is string => typeof value === "string"))];
    return { pessoal: onlyStrings(parsed.pessoal), trabalho: onlyStrings(parsed.trabalho) };
  } catch {
    return null;
  }
}

export function saveSidebarLayout(layout: SidebarLayout): void {
  try {
    window.localStorage.setItem(LAYOUT_KEY, JSON.stringify({ v: LAYOUT_VERSION, ...layout }));
  } catch { /* armazenamento indisponível ou cheio: a escolha vale só nesta visita */ }
}

export function clearSavedSidebarLayout(): void {
  try { window.localStorage.removeItem(LAYOUT_KEY); } catch { /* armazenamento indisponível */ }
}

function subscribeSpace(callback: () => void): () => void {
  window.addEventListener("storage", callback);
  window.addEventListener(SPACE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(SPACE_EVENT, callback);
  };
}

function getSpaceSnapshot(): SidebarSpace {
  try { return window.localStorage.getItem(SPACE_KEY) === "pessoal" ? "pessoal" : "trabalho"; } catch { return "trabalho"; }
}

/** No servidor a aba Trabalho é a padrão; a escolha salva entra depois da hidratação. */
function getSpaceServerSnapshot(): SidebarSpace { return "trabalho"; }

/** Aba ativa do menu lateral, compartilhada pela mesma janela e entre janelas. */
export function useSidebarSpace(): [SidebarSpace, (space: SidebarSpace) => void] {
  const space = useSyncExternalStore(subscribeSpace, getSpaceSnapshot, getSpaceServerSnapshot);
  const setSpace = useCallback((next: SidebarSpace) => {
    try { window.localStorage.setItem(SPACE_KEY, next); } catch { /* armazenamento indisponível */ }
    window.dispatchEvent(new Event(SPACE_EVENT));
  }, []);
  return [space, setSpace];
}
