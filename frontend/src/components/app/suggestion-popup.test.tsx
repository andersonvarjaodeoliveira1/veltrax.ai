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

it("abre sozinho depois de alguns segundos e manda o texto para o WhatsApp do dono", () => {
  render(<SuggestionPopup enabled email="membro@teste.com" />);
  expect(popup()).toBeNull();
  wait(FIRST_DELAY_MS);
  expect(popup()).not.toBeNull();
  // Sem texto não há o que enviar.
  expect(screen.getByRole("button", { name: "Enviar pelo WhatsApp" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("O que podemos melhorar?"), { target: { value: "Escolher o tamanho dos cortes" } });
  fireEvent.change(screen.getByLabelText("Alguma coisa está com problema?"), { target: { value: "Corte sem legenda" } });
  const link = screen.getByRole("link", { name: "Enviar pelo WhatsApp" });
  const url = new URL(link.getAttribute("href") ?? "");
  expect(url.origin + url.pathname).toBe("https://wa.me/5511913142143");
  expect(url.searchParams.get("text")).toBe("Sugestão para o ClipGringa\n\nO que melhorar: Escolher o tamanho dos cortes\n\nO que está com problema: Corte sem legenda\n\nConta: membro@teste.com");
  expect(link.getAttribute("target")).toBe("_blank");
  link.addEventListener("click", (event) => event.preventDefault());
  fireEvent.click(link);
  expect(popup()).toBeNull();
  // Depois de enviar, fica quieto por 15 dias.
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
