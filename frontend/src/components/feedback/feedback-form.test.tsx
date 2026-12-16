import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import { FeedbackForm } from "./feedback-form";

const fetchMock = vi.fn();
const answer = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });

beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("sem login pede o texto, aceita o e-mail e manda para o servidor", async () => {
  fetchMock.mockResolvedValue(answer(200, { ok: true }));
  render(<FeedbackForm />);
  expect(screen.getByRole("button", { name: "Enviar feedback" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Alguma coisa está com problema?"), { target: { value: "Não consegui entrar" } });
  fireEvent.change(screen.getByLabelText("Seu e-mail (opcional)"), { target: { value: " ana@exemplo.com " } });
  fireEvent.click(screen.getByRole("button", { name: "Enviar feedback" }));
  await flush();
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe("/api/member-feedback");
  expect(JSON.parse(init.body)).toEqual({ improve: "", problem: "Não consegui entrar", email: "ana@exemplo.com", source: "pagina", page: "/feedback", site: "" });
  expect(screen.getByTestId("feedback-done")).toHaveTextContent("Recebido, obrigado");
  expect(screen.queryByTestId("feedback-form")).toBeNull();
});

it("com sessão não pede o e-mail, e erro do servidor aparece sem perder o texto", async () => {
  fetchMock.mockResolvedValue(answer(400, { detail: "Confira o e-mail: parece estar incompleto." }));
  render(<FeedbackForm signedIn />);
  expect(screen.queryByLabelText("Seu e-mail (opcional)")).toBeNull();
  fireEvent.change(screen.getByLabelText("O que podemos melhorar?"), { target: { value: "Mais modelos de legenda" } });
  fireEvent.click(screen.getByRole("button", { name: "Enviar feedback" }));
  await flush();
  expect(screen.getByRole("alert")).toHaveTextContent("Confira o e-mail");
  expect(screen.getByLabelText("O que podemos melhorar?")).toHaveValue("Mais modelos de legenda");
});

it("o campo-isca fica fora do teclado e do leitor de tela", () => {
  const { container } = render(<FeedbackForm />);
  const trap = container.querySelector("#feedback-site") as HTMLInputElement;
  expect(trap.tabIndex).toBe(-1);
  expect(trap.closest("[aria-hidden]")).not.toBeNull();
});
