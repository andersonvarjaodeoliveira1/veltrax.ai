import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import InfluencerPage from "./page";

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.restoreAllMocks());

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const BRIEF = { persona: { name: "Bia", age: "22 anos", look: "loira", setting: "quarto" }, searches: ["loira 22 anos"], copy: "Fala de teste longa o bastante para o vídeo." };

function mockApi(extra: Record<string, (body: unknown) => Response> = {}, bodies: Record<string, unknown>[] = []) {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : init?.body;
    if (u.includes("influencer-brief")) {
      bodies.push(body as Record<string, unknown>);
      if (extra.brief) return extra.brief(body);
      return json(BRIEF);
    }
    if (u.includes("influencer-pins")) return json({ pins: [{ id: "1", thumb: "https://i.pinimg.com/474x/a.jpg", full: "https://i.pinimg.com/736x/a.jpg" }] });
    if (u.includes("influencer-prompt")) return json({ prompts: ["POV selfie. visible pores"], summaries: ["Selfie realista da Bia"] });
    if (u.includes("influencer-storyboard")) { bodies.push(body as Record<string, unknown>); return json({ scenes: [{ line: "Eu não dormia", what: "x" }], imagePrompts: ["i"], videoPrompts: ["v"] }); }
    return json({});
  }));
}

async function noProduct() {
  fireEvent.click(await screen.findByRole("button", { name: "Não tenho" }));
}

async function sendPrompt(text = "Gere uma influencer de 22 anos loira vendendo roupas") {
  fireEvent.change(screen.getByLabelText("Descreva a influencer"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Criar a influencer" }));
}

describe("Criar influencer em chat", () => {
  it("abre com a pergunta inicial, exemplos e a caixa de mensagem", () => {
    mockApi();
    render(<InfluencerPage />);
    expect(screen.getByRole("heading", { name: "O que vamos criar hoje?" })).toBeInTheDocument();
    expect(screen.getByTestId("influencer-examples")).toBeInTheDocument();
    expect(screen.getByTestId("chat-composer")).toBeInTheDocument();
    expect(screen.queryByText(/XP|Missão|Etapa/)).toBeNull();
  });

  it("Enter envia o pedido e mostra a estimativa de gasto por vídeo", async () => {
    mockApi();
    render(<InfluencerPage />);
    expect(screen.getByTestId("cost-estimate")).toHaveTextContent(/Sem custo|Estimativa de gasto/);
    const box = screen.getByLabelText("Descreva a influencer");
    fireEvent.change(box, { target: { value: "Influencer de 22 anos, loira, vendendo roupas" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(await screen.findByTestId("chat-niche")).toBeInTheDocument();
  });

  it("mostra as skills fixadas e ao tocar preenche o pedido, o nicho e os ajustes", async () => {
    window.localStorage.setItem("gv-influencer-pinned", JSON.stringify([{ id: "p1", title: "Minha skill batom", prompt: "Influencer de 28 anos vendendo batom", skill: "shopee", style: { captions: true, camera: "pov" }, videoCount: 3 }]));
    mockApi();
    render(<InfluencerPage />);
    fireEvent.click(within(await screen.findByTestId("pinned-home")).getByRole("button", { name: /Minha skill batom/ }));
    expect((screen.getByLabelText("Descreva a influencer") as HTMLTextAreaElement).value).toBe("Influencer de 28 anos vendendo batom");
    expect(within(screen.getByRole("group", { name: "Nicho (opcional)" })).getByRole("button", { name: /Shopee/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("as ideias prontas ficam junto do tipo de vídeo: seguem o tipo escolhido e preenchem o pedido e o nicho", () => {
    mockApi();
    render(<InfluencerPage />);
    const step = screen.getByTestId("home-niche");
    const ideas = () => within(screen.getByTestId("influencer-examples")).getAllByRole("button", { name: /^Usar esta ideia/ });
    expect(within(step).getByTestId("influencer-examples")).toBeInTheDocument();   // dentro do passo 2, não numa galeria à parte
    expect(ideas()).toHaveLength(10);
    expect(screen.getByText("Ideias prontas: toque em uma para preencher o texto.")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /Mulher de 55 anos/ })).toBeNull();     // sem as fotos que não batiam com o título

    const niches = within(screen.getByRole("group", { name: "Nicho (opcional)" }));
    fireEvent.click(niches.getByRole("button", { name: /Shopee/ }));
    expect(screen.getByText("Ideias prontas para Shopee:")).toBeInTheDocument();
    expect(ideas().map((item) => item.getAttribute("aria-label"))).toEqual(["Usar esta ideia: Mulher de 22 anos, achadinhos de moda", "Usar esta ideia: Mulher de 25 anos, unboxing de beleza"]);

    fireEvent.click(ideas()[0]);
    expect((screen.getByLabelText("Descreva a influencer") as HTMLTextAreaElement).value).toMatch(/22 anos/);
    expect(niches.getByRole("button", { name: /Shopee/ })).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(niches.getByRole("button", { name: /Shopee/ }));   // sem tipo escolhido, voltam todas
    fireEvent.click(screen.getByRole("button", { name: "Usar esta ideia: Homem de 48 anos, energia no dia a dia" }));
    expect(niches.getByRole("button", { name: /Nutra/ })).toHaveAttribute("aria-pressed", "true");
    expect(ideas()).toHaveLength(2);
  });

  it("pergunta, pede aprovação, mostra fotos e escreve o prompt em português", async () => {
    const bodies: Record<string, unknown>[] = [];
    mockApi({ brief: (body) => ((body as { answers?: unknown }).answers ? json(BRIEF) : json({ questions: [{ question: "Qual estilo?", options: [{ label: "Casual" }, { label: "Chique" }, { label: "Esportivo" }] }] })) }, bodies);
    render(<InfluencerPage />);
    fireEvent.click(within(screen.getByRole("group", { name: "Nicho (opcional)" })).getByRole("button", { name: /Shopee/ }));
    await sendPrompt();
    await noProduct();
    fireEvent.click(await screen.findByRole("radio", { name: /Casual/ })); // tocar na opção já avança, sem botão Continuar
    expect(await screen.findByTestId("chat-approval")).toHaveTextContent("Bia");
    expect(bodies[0].skill).toBe("shopee");
    expect(bodies[0].language).toBe("pt");
    fireEvent.click(screen.getByRole("button", { name: /^Aprovar/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Aprovar 1/ }));
    expect(await screen.findByText(/Selfie realista da Bia/)).toBeInTheDocument();
    expect(screen.getByText(/visible pores/)).toBeInTheDocument();
  });

  it("aceita a opção Outro e manda o texto escrito como resposta", async () => {
    const bodies: Record<string, unknown>[] = [];
    mockApi({ brief: (body) => ((body as { answers?: unknown }).answers ? json(BRIEF) : json({ questions: [{ question: "Qual estilo?", options: [{ label: "Casual" }, { label: "Chique" }, { label: "Esportivo" }] }] })) }, bodies);
    render(<InfluencerPage />);
    fireEvent.click(within(screen.getByRole("group", { name: "Nicho (opcional)" })).getByRole("button", { name: /Shopee/ }));
    await sendPrompt();
    await noProduct();
    fireEvent.click(await screen.findByRole("radio", { name: /Outro/ }));
    const next = screen.getByRole("button", { name: /Continuar/ });
    expect(next).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Escreva o que você quer"), { target: { value: "Estilo praia" } });
    fireEvent.click(next);
    expect(await screen.findByTestId("chat-approval")).toBeInTheDocument();
    expect(JSON.stringify(bodies)).toContain("Estilo praia");
  });

  it("escolhe quantos vídeos, mostra o gasto e monta um storyboard por vídeo", async () => {
    const bodies: Record<string, unknown>[] = [];
    mockApi({}, bodies);
    render(<InfluencerPage />);
    await sendPrompt();
    fireEvent.click(within(await screen.findByTestId("chat-niche")).getByRole("button", { name: /Nutra/ }));
    await noProduct();
    fireEvent.click(await screen.findByRole("button", { name: /^Aprovar/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Seguir sem foto" }));
    fireEvent.click(await screen.findByRole("button", { name: /Fazer os vídeos/ }));
    const step = async (group: string | RegExp, name?: string | RegExp) => {
      const box = await screen.findByRole("radiogroup", { name: group });
      fireEvent.click(name ? within(box).getByRole("radio", { name }) : within(box).getAllByRole("radio")[0]);
    };
    await step("Quantos vídeos você quer gerar?", /^2 vídeos/);
    await step("Quantas cenas em cada vídeo?", "2 cenas");
    await step("Formato do vídeo", /Receita sem rosto/);
    await step("Tipo de câmera", /POV/);
    await step("Mostrar o produto");
    await step("Variar o avatar a cada vídeo", "Sim");
    await step("Cenário", "Fazenda");
    await step("Idioma da voz", "Español");
    await step("Tipo de voz");
    await step("Chamada final (CTA)", /Link nos comentários/);
    await step("Legenda no vídeo", "Com");
    fireEvent.click(await screen.findByRole("button", { name: /^Corpo/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Quero escrever uma alteração" }));
    fireEvent.click(await screen.findByRole("button", { name: "Continuar" }));
    fireEvent.click(await screen.findByRole("radio", { name: /Lite · 10 créditos por cena/ }));
    expect(await screen.findByTestId("video-approval")).toHaveTextContent("40 créditos");
    fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
    expect(await screen.findByTestId("chat-style")).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Continuar" }));
    fireEvent.click(await screen.findByRole("radio", { name: /Lite · 10 créditos por cena/ }));
    const sentPackages: string[] = [];
    const onPackage = (event: MessageEvent) => { if (event.data?.source === "clipgringa-page" && event.data?.type === "flow-package") sentPackages.push(String(event.data.raw)); };
    window.addEventListener("message", onPackage);
    fireEvent.click(await screen.findByRole("button", { name: /^Aprovar/ }));
    expect(await screen.findByRole("tab", { name: "Vídeo 2" })).toBeInTheDocument();
    // Pacote pronto vai sozinho para a extensão, sem clicar em nada.
    await waitFor(() => expect(sentPackages.length).toBe(1));
    window.removeEventListener("message", onPackage);
    expect(JSON.parse(sentPackages[0]).videos.map((v: { label: string }) => v.label)).toEqual(["Vídeo 01", "Vídeo 02"]);
    expect(screen.getByRole("button", { name: /Enviar de novo para o Flow/ })).toBeInTheDocument();
    await waitFor(() => expect(bodies.filter((b) => "scene_count" in b).length).toBe(2));
    const boards = bodies.filter((b) => "scene_count" in b);
    expect(boards[0].scene_count).toBe(2);
    expect(boards[0].language).toBe("es");
    expect(boards[0].captions).toBe(true);
    expect(boards[0].camera).toBe("pov");
    expect(boards[0].angle).toBe("curiosity");
    expect(boards[1].angle).toBe("problem");
    expect(boards[0].body_style).not.toBe(boards[1].body_style);
    expect(boards[0].format).toBe("recipe");
    expect((boards[0].persona as { look: string }).look).toContain("on a farm");
    expect((boards[0].persona as { look: string }).look).not.toBe((boards[1].persona as { look: string }).look);
    expect(boards[0].cta).toMatch(/comentários/);
  });

  it("mostra erro simples quando a IA falha", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ detail: "x" }, 502)));
    render(<InfluencerPage />);
    await sendPrompt();
    fireEvent.click(within(await screen.findByTestId("chat-niche")).getByRole("button", { name: /Nutra/ }));
    await noProduct();
    expect(await screen.findByRole("alert")).toHaveTextContent(/Algo deu errado/);
  });

  it("pergunta o nicho e a foto ou o link do produto, e coloca no prompt", async () => {
    const bodies: Record<string, unknown>[] = [];
    mockApi({}, bodies);
    render(<InfluencerPage />);
    await sendPrompt();
    expect(await screen.findByTestId("chat-niche")).toBeInTheDocument();
    fireEvent.click(within(screen.getByTestId("chat-niche")).getByRole("button", { name: /Dropshipping/ }));
    expect(await screen.findByTestId("chat-product")).toHaveTextContent(/foto do produto ou o link/);
    fireEvent.click(screen.getByRole("button", { name: "Colar o link" }));
    fireEvent.change(screen.getByLabelText("Colar o link", { selector: "input" }), { target: { value: "https://loja.com/produto" } });
    fireEvent.click(within(screen.getByTestId("chat-product")).getByRole("button", { name: "Adicionar" }));
    expect(await screen.findByTestId("chat-approval")).toBeInTheDocument();
    expect(String(bodies[0].prompt)).toContain("https://loja.com/produto");
    expect(bodies[0].skill).toBe("dropshipping");
  });

  it("guarda o chat, reabre de onde parou e apaga", async () => {
    mockApi();
    render(<InfluencerPage />);
    await sendPrompt();
    fireEvent.click(within(await screen.findByTestId("chat-niche")).getByRole("button", { name: /Nutra/ }));
    await noProduct();
    expect(await screen.findByTestId("chat-approval")).toBeInTheDocument();
    await waitFor(() => expect(window.localStorage.getItem("gv-influencer-chats")).toContain("Bia"));
    fireEvent.click(within(screen.getByTestId("chat-sidebar")).getByRole("button", { name: /Novo chat/ }));
    expect(screen.getByRole("heading", { name: "O que vamos criar hoje?" })).toBeInTheDocument();
    const sidebar = screen.getByTestId("chat-sidebar");
    fireEvent.click(within(sidebar).getByRole("button", { name: /^Gere uma influencer de 22 anos/ }));
    expect(await screen.findByTestId("chat-approval")).toHaveTextContent("Bia");
    fireEvent.click(within(sidebar).getByRole("button", { name: /Apagar chat/ }));
    expect(window.localStorage.getItem("gv-influencer-chats")).toBe("[]");
  });

  it("cria projeto e o modelo escolhido na caixa pula a pergunta do modelo", async () => {
    mockApi();
    render(<InfluencerPage />);
    const sidebar = screen.getByTestId("chat-sidebar");
    fireEvent.change(within(sidebar).getByLabelText("Novo projeto"), { target: { value: "Loja de roupas" } });
    fireEvent.click(within(sidebar).getByRole("button", { name: "Criar projeto" }));
    expect(within(sidebar).getByRole("button", { name: "Loja de roupas" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Modelo do Flow"), { target: { value: "lite" } });
    await sendPrompt();
    fireEvent.click(within(await screen.findByTestId("chat-niche")).getByRole("button", { name: /Nutra/ }));
    await noProduct();
    fireEvent.click(await screen.findByRole("button", { name: /^Aprovar/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Seguir sem foto" }));
    fireEvent.click(await screen.findByRole("button", { name: /Fazer os vídeos/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Quero escrever uma alteração" }));
    fireEvent.click(await screen.findByRole("button", { name: "Continuar" }));
    expect(await screen.findByTestId("video-approval")).toBeInTheDocument();
    expect(screen.queryByTestId("chat-model")).toBeNull();
  });

  it("abre já preenchido quando vem de uma skill", () => {
    window.history.pushState({}, "", "/influencer?prompt=Influencer%20de%2030%20anos%20teste&skill=shopee");
    mockApi();
    render(<InfluencerPage />);
    expect((screen.getByLabelText("Descreva a influencer") as HTMLTextAreaElement).value).toBe("Influencer de 30 anos teste");
    expect(within(screen.getByRole("group", { name: "Nicho (opcional)" })).getByRole("button", { name: /Shopee/ })).toHaveAttribute("aria-pressed", "true");
    window.history.pushState({}, "", "/");
  });

  it("trabalha em cima do modelo do membro: rosto como referência e voz nas cenas", async () => {
    const bodies: Record<string, unknown>[] = [];
    const forms: FormData[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u.includes("influencer-prompt")) { forms.push(init?.body as FormData); return json({ prompts: ["p. visible pores"], summaries: ["Resumo"] }); }
      const body = typeof init?.body === "string" ? JSON.parse(init.body) : init?.body;
      if (u.includes("influencer-brief")) { bodies.push(body as Record<string, unknown>); return json(BRIEF); }
      if (u.includes("influencer-storyboard")) { bodies.push(body as Record<string, unknown>); return json({ scenes: [{ line: "x", what: "y" }], imagePrompts: ["i"], videoPrompts: ["v"] }); }
      return json({});
    }));
    window.localStorage.setItem("gv-influencer-models", JSON.stringify([{ id: "m1", name: "Carol", persona: { name: "Carol", age: "30 anos", look: "morena, cabelo liso", setting: "sala" }, faces: ["data:image/jpeg;base64,AAAA"], voice: "feminina, calma" }]));
    render(<InfluencerPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Carol" }));
    await sendPrompt("Faça um vídeo vendendo um suplemento natural");
    fireEvent.click(await screen.findByRole("button", { name: /^Aprovar/ }));
    await waitFor(() => expect(forms.length).toBe(1));
    expect(forms[0].get("image")).toBeInstanceOf(File);
    expect(forms[0].get("look")).toBe("morena, cabelo liso");
    expect(String(bodies[0].prompt)).toContain("Carol");
    fireEvent.click(await screen.findByRole("button", { name: /Fazer os vídeos/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Quero escrever uma alteração" }));
    fireEvent.click(await screen.findByRole("button", { name: "Continuar" }));
    fireEvent.click(await screen.findByRole("radio", { name: /Lite/ }));
    fireEvent.click(await screen.findByRole("button", { name: /^Aprovar/ }));
    expect(await screen.findByRole("link", { name: /Baixar o rosto/ })).toBeInTheDocument();
    const board = bodies.find((b) => "scene_count" in b) as { persona: { look: string } };
    expect(board.persona.look).toContain("Voice: feminina, calma");
  });

  it("salva um novo modelo com nome e voz", async () => {
    mockApi();
    render(<InfluencerPage />);
    fireEvent.click(screen.getByRole("button", { name: /Novo modelo/ }));
    fireEvent.change(screen.getByLabelText("Nome do modelo"), { target: { value: "Duda" } });
    fireEvent.change(screen.getByLabelText(/^Voz/), { target: { value: "alegre" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar modelo" }));
    expect(await screen.findByRole("button", { name: "Duda" })).toHaveAttribute("aria-pressed", "true");
    expect(window.localStorage.getItem("gv-influencer-models")).toContain("alegre");
  });
});
