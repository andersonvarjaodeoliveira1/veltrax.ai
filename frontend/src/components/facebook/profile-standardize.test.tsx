import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { FbPage } from "@/lib/facebook";

// A categoria só existe como ID no Facebook: a tela lê a lista de uma página
// que já está certa e aplica o ID nas páginas marcadas.

const mocks = vi.hoisted(() => ({
  getPageProfile: vi.fn(),
  applyPageCategory: vi.fn(),
  applyPageProfile: vi.fn(),
}));

vi.mock("@/lib/facebook", async () => {
  const actual = await vi.importActual<typeof import("@/lib/facebook")>("@/lib/facebook");
  return {
    ...actual,
    fb: {
      getPageProfile: mocks.getPageProfile,
      applyPageCategory: mocks.applyPageCategory,
      applyPageProfile: mocks.applyPageProfile,
    },
  };
});

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { ProfileStandardize } from "./profile-standardize";

const PAGES: FbPage[] = [
  { id: "p1", name: "Página Certa", meta_connected: true } as FbPage,
  { id: "p2", name: "Página Nova", meta_connected: true } as FbPage,
  { id: "p3", name: "Sem Meta", meta_connected: false } as FbPage,
];

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("padronizar categoria", () => {
  it("lê a categoria da página de referência e aplica o ID nas marcadas", async () => {
    mocks.getPageProfile.mockResolvedValue({
      about: "", description: "", category: "Product/service",
      categories: [
        { id: "2200", name: "Product/service" },
        { id: "2201", name: "Advertising/Marketing" },
      ],
    });
    mocks.applyPageCategory.mockResolvedValue({ ok: true });

    render(<ProfileStandardize pages={PAGES} onChange={vi.fn(async () => undefined)} />);
    fireEvent.click(screen.getByRole("button", { name: "Padronizar bio" }));

    // marcar a página nova e a de referência
    fireEvent.click(screen.getByLabelText("Página Certa"));
    fireEvent.click(screen.getByLabelText("Página Nova"));

    // ler a lista a partir da página certa
    fireEvent.click(screen.getByRole("button", { name: "Usar Página Certa como referência de categoria" }));
    const combo = await screen.findByLabelText("Categoria a aplicar");
    expect(combo).toBeInTheDocument();
    fireEvent.change(combo, { target: { value: "2201" } });

    fireEvent.click(screen.getByRole("button", { name: /Aplicar categoria em 2 páginas/ }));
    await waitFor(() => expect(mocks.applyPageCategory).toHaveBeenCalledTimes(2));
    expect(mocks.applyPageCategory).toHaveBeenCalledWith("p1", "2201");
    expect(mocks.applyPageCategory).toHaveBeenCalledWith("p2", "2201");
  });

  it("não aplica nada antes de escolher uma página de referência", async () => {
    render(<ProfileStandardize pages={PAGES} onChange={vi.fn(async () => undefined)} />);
    fireEvent.click(screen.getByRole("button", { name: "Padronizar bio" }));
    fireEvent.click(screen.getByLabelText("Página Nova"));
    // sem referência lida, o botão da categoria nem aparece
    expect(screen.queryByLabelText("Categoria a aplicar")).not.toBeInTheDocument();
    expect(mocks.applyPageCategory).not.toHaveBeenCalled();
  });

  it("avisa quando a página de referência não devolve categorias", async () => {
    mocks.getPageProfile.mockResolvedValue({ about: "", description: "", category: "", categories: [] });
    const { toast } = await import("sonner");
    render(<ProfileStandardize pages={PAGES} onChange={vi.fn(async () => undefined)} />);
    fireEvent.click(screen.getByRole("button", { name: "Padronizar bio" }));
    fireEvent.click(screen.getByRole("button", { name: "Usar Página Nova como referência de categoria" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(screen.queryByLabelText("Categoria a aplicar")).not.toBeInTheDocument();
  });
});
