import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import { TUTORIAL_DONE_KEY } from "./setup-tutorial";
import { FIRST_DELAY_MS, RETRY_DELAY_MS, SuggestionPopup } from "./suggestion-popup";
import { OPEN_SUGGESTION_EVENT, SUGGESTION_KEY, suggestionMessage, suggestionWhatsAppUrl } from "@/lib/suggestion";

vi.mock("@/hooks/use-flow-connection", () => ({ useFlowConnection: () => ({ state: "unknown" }) }));

const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => { vi.useFakeTimers(); window.localStorage.clear(); window.localStorage.setItem(TUTORIAL_DONE_KEY, "1"); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const popup = () => screen.queryByTestId("suggestion-popup");
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

const fetchMock = vi.fn();
const answer = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });

it("abre sozinho depois de alguns segundos e manda o feedback para o e-mail do dono", async () => {
  fetchMock.mockReset().mockResolvedValue(answer(200, { ok: true }));
  vi.stubGlobal("fetch", fetchMock);
  render(<SuggestionPopup enabled email="membro@teste.com" />);
  expect(popup()).toBeNull();
  wait(FIRST_DELAY_MS);
  expect(popup()).not.toBeNull();
  // Sem texto não há o que enviar.
  expect(screen.getByRole("button", { name: "Enviar feedback" })).toBeDisabled();
  expect(screen.queryByRole("link", { name: "Prefiro mandar pelo WhatsApp" })).toBeNull();
  fireEvent.change(screen.getByLabelText("O que podemos melhorar?"), { target: { value: "  Escolher o tamanho dos cortes " } });
  fireEvent.change(screen.getByLabelText("Alguma coisa está com problema?"), { target: { value: "Corte sem legenda" } });
  fireEvent.click(screen.getByRole("button", { name: "Enviar feedback" }));
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe("/api/member-feedback");
  expect(init.method).toBe("POST");
  // O e-mail da conta não vai pelo navegador: o servidor pega da sessão.
  expect(JSON.parse(init.body)).toEqual({ improve: "Escolher o tamanho dos cortes", problem: "Corte sem legenda", source: "popup", page: "/" });
  expect(screen.getByText("Recebido, obrigado")).toBeInTheDocument();
  // Depois de enviar, fica quieto por 15 dias, mesmo antes de fechar.
  expect(Number(window.localStorage.getItem(SUGGESTION_KEY))).toBeGreaterThan(Date.now() + 14 * DAY);
  fireEvent.click(screen.getByRole("button", { name: "Concluir" }));
  expect(popup()).toBeNull();
  vi.unstubAllGlobals();
});

it("mostra o erro do servidor, não fecha e deixa tentar de novo", async () => {
  fetchMock.mockReset().mockResolvedValueOnce(answer(429, { detail: "Você já enviou vários feedbacks agora há pouco. Tente de novo mais tarde." })).mockRejectedValueOnce(new Error("sem rede"));
  vi.stubGlobal("fetch", fetchMock);
  render(<SuggestionPopup enabled />);
  wait(FIRST_DELAY_MS);
  fireEvent.change(screen.getByLabelText("Alguma coisa está com problema?"), { target: { value: "Travou" } });
  fireEvent.click(screen.getByRole("button", { name: "Enviar feedback" }));
  await flush();
  expect(screen.getByRole("alert")).toHaveTextContent("Você já enviou vários feedbacks agora há pouco");
  expect(window.localStorage.getItem(SUGGESTION_KEY)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Enviar feedback" }));
  await flush();
  expect(screen.getByRole("alert")).toHaveTextContent("Confira a internet e tente de novo");
  expect(screen.getByLabelText("Alguma coisa está com problema?")).toHaveValue("Travou");
  vi.unstubAllGlobals();
});

it("quem prefere ainda manda pelo WhatsApp do dono com o texto pronto", () => {
  render(<SuggestionPopup enabled email="membro@teste.com" />);
  wait(FIRST_DELAY_MS);
  fireEvent.change(screen.getByLabelText("O que podemos melhorar?"), { target: { value: "Escolher o tamanho dos cortes" } });
  fireEvent.change(screen.getByLabelText("Alguma coisa está com problema?"), { target: { value: "Corte sem legenda" } });
  const link = screen.getByRole("link", { name: "Prefiro mandar pelo WhatsApp" });
  const url = new URL(link.getAttribute("href") ?? "");
  expect(url.origin + url.pathname).toBe("https://wa.me/5511913142143");
  expect(url.searchParams.get("text")).toBe("Sugestão para o ClipGringa\n\nO que melhorar: Escolher o tamanho dos cortes\n\nO que está com problema: Corte sem legenda\n\nConta: membro@teste.com");
  expect(link.getAttribute("target")).toBe("_blank");
  link.addEventListener("click", (event) => event.preventDefault());
  fireEvent.click(link);
  expect(popup()).toBeNull();
  expect(Number(window.localStorage.getItem(SUGGESTION_KEY))).toBeGreaterThan(Date.now() + 14 * DAY);
});

it("\"Agora não\" fecha e só volta em uma semana", () => {
  const first = render(<SuggestionPopup enabled />);
  wait(FIRST_DELAY_MS);
  fireEvent.click(screen.getByRole("button", { name: "Agora não" }));
  expect(popup()).toBeNull();
  const until = Number(window.localStorage.getItem(SUGGESTION_KEY));
  expect(until).toBeGreaterThan(Date.now() + 6 * DAY);
  expect(until).toBeLessThan(Date.now() + 8 * DAY);
  first.unmount();
  render(<SuggestionPopup enabled />);
  wait(FIRST_DELAY_MS + RETRY_DELAY_MS);
  expect(popup()).toBeNull();
  // Passada a semana, volta a abrir.
  cleanup();
  vi.setSystemTime(Date.now() + 8 * DAY);
  render(<SuggestionPopup enabled />);
  wait(FIRST_DELAY_MS);
  expect(popup()).not.toBeNull();
});

it("espera o tutorial da conta nova e outra janela aberta antes de aparecer", () => {
  window.localStorage.removeItem(TUTORIAL_DONE_KEY);
  render(<SuggestionPopup enabled />);
  wait(FIRST_DELAY_MS);
  expect(popup()).toBeNull();
  window.localStorage.setItem(TUTORIAL_DONE_KEY, "1");
  const other = document.createElement("div");
  other.setAttribute("role", "dialog");
  document.body.appendChild(other);
  wait(RETRY_DELAY_MS);
  expect(popup()).toBeNull();
  other.remove();
  wait(RETRY_DELAY_MS);
  expect(popup()).not.toBeNull();
});

it("administrador não depende do tutorial, e o evento abre na hora", () => {
  window.localStorage.removeItem(TUTORIAL_DONE_KEY);
  render(<SuggestionPopup enabled waitTutorial={false} />);
  wait(FIRST_DELAY_MS);
  expect(popup()).not.toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Agora não" }));
  act(() => { window.dispatchEvent(new Event(OPEN_SUGGESTION_EVENT)); });
  expect(popup()).not.toBeNull();
});

it("não abre quando está desligado", () => {
  render(<SuggestionPopup enabled={false} />);
  wait(FIRST_DELAY_MS + RETRY_DELAY_MS);
  expect(popup()).toBeNull();
});

it("a mensagem deixa de fora o campo vazio", () => {
  expect(suggestionMessage({ improve: "  ", problem: "Travou no envio", email: "" })).toBe("Sugestão para o ClipGringa\n\nO que está com problema: Travou no envio");
  expect(suggestionWhatsAppUrl({ improve: "a&b", problem: "" })).toBe("https://wa.me/5511913142143?text=" + encodeURIComponent("Sugestão para o ClipGringa\n\nO que melhorar: a&b"));
});
