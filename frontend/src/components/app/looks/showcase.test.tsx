import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

const api = vi.hoisted(() => ({ addProduct: vi.fn(async () => ({ product: {} })), deleteProduct: vi.fn(async () => ({ ok: true })), updateProduct: vi.fn(async () => ({ product: {} })), describe: vi.fn(async () => "pink two-piece set") }));
vi.mock("@/lib/looks-api", async (original) => ({
  ...(await original<typeof import("@/lib/looks-api")>()),
  looksApi: { addProduct: api.addProduct, deleteProduct: api.deleteProduct, updateProduct: api.updateProduct }, describeLook: api.describe,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { Showcase } from "./showcase";

const products = [
  { id: "p1", name: "Conjunto rosa", code: "1729384756", link: "", influencer: "Camila", look: "pink set", created_at: null },
  { id: "p2", name: "Vestido vermelho", code: "", link: "", influencer: "Naty", look: "", created_at: null },
];
const onChanged = vi.fn();
const flush = () => act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
const cards = () => screen.queryAllByTestId("looks-product");

beforeEach(() => {
  onChanged.mockReset(); Object.values(api).forEach((mock) => mock.mockClear());
  Object.assign(URL, { createObjectURL: vi.fn(() => "blob:foto"), revokeObjectURL: vi.fn() });
});
afterEach(cleanup);

it("lista os produtos com ID e influencer, busca pelo nome ou pelo ID e filtra por influencer", () => {
  render(<Showcase products={products} limit={400} influencers={["Camila"]} onChanged={onChanged} />);
  expect(screen.getByText("2 produtos de 400. Use em qualquer fluxo e com qualquer influencer.")).toBeInTheDocument();
  expect(within(cards()[0]).getByText("ID 1729384756")).toBeInTheDocument();
  expect(within(cards()[1]).getByText("Sem ID")).toBeInTheDocument();
  expect(within(cards()[1]).getByText("Sem descrição da roupa")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Buscar produto"), { target: { value: "17293" } });
  expect(cards()).toHaveLength(1);
  fireEvent.change(screen.getByLabelText("Buscar produto"), { target: { value: "nada disso" } });
  expect(screen.getByText("Nenhum produto com esse filtro. Limpe a busca para ver todos.")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Buscar produto"), { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Naty" }));
  expect(within(cards()[0]).getByText("Vestido vermelho")).toBeInTheDocument();
  expect(cards()).toHaveLength(1);
});

it("adicionar: só a foto é obrigatória, a roupa é lida sozinha e o nome vem do arquivo quando ele diz algo", async () => {
  render(<Showcase products={[]} limit={400} influencers={["Camila"]} onChanged={onChanged} />);
  fireEvent.click(screen.getByRole("button", { name: "Adicionar o primeiro produto" }));
  const form = screen.getByTestId("looks-product-form");
  fireEvent.click(within(form).getByRole("button", { name: "Guardar na vitrine" }));
  expect(within(form).getByRole("alert")).toHaveTextContent("Escolha a foto do produto.");
  fireEvent.change(within(form).getByLabelText("Foto do produto"), { target: { files: [new File(["x"], "nota.pdf", { type: "application/pdf" })] } });
  expect(within(form).getByRole("alert")).toHaveTextContent("Envie a foto em PNG, JPG ou WebP.");
  const file = new File(["x"], "conjunto-rosa.jpg", { type: "image/jpeg" });
  fireEvent.change(within(form).getByLabelText("Foto do produto"), { target: { files: [file] } });
  await flush();
  expect(api.describe).toHaveBeenCalledTimes(1);
  expect(within(form).getByLabelText("Nome do produto (opcional)")).toHaveValue("conjunto rosa");
  expect(within(form).getByLabelText("Descrição da roupa (em inglês, vai no prompt)")).toHaveValue("pink two-piece set");
  fireEvent.change(within(form).getByLabelText("Nome do produto (opcional)"), { target: { value: "" } });
  fireEvent.change(within(form).getByLabelText("ID do produto na loja (opcional)"), { target: { value: "1729384756" } });
  fireEvent.click(within(form).getByRole("button", { name: "Guardar na vitrine" }));
  await flush();
  // Sem nome, vai vazio: o servidor chama de "Produto 1, 2, 3".
  expect(api.addProduct).toHaveBeenCalledWith({ image: file, name: "", code: "1729384756", link: "", influencer: "", look: "pink two-piece set" });
  expect(onChanged).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId("looks-product-form")).toBeNull();
});

it("a leitura automática não apaga o que a pessoa escreveu, e falha dela não vira erro na tela", async () => {
  api.describe.mockRejectedValueOnce(new Error("Cadastre a sua chave de IA em Minhas APIs."));
  render(<Showcase products={[]} limit={400} influencers={[]} onChanged={onChanged} />);
  fireEvent.click(screen.getByRole("button", { name: "Adicionar o primeiro produto" }));
  const form = screen.getByTestId("looks-product-form");
  fireEvent.change(within(form).getByLabelText("Foto do produto"), { target: { files: [new File(["x"], "IMG_2031.jpg", { type: "image/jpeg" })] } });
  await flush();
  expect(within(form).queryByRole("alert")).toBeNull();
  expect(within(form).getByLabelText("Nome do produto (opcional)")).toHaveValue("");
  // Pedindo na mão, o erro aparece.
  api.describe.mockRejectedValueOnce(new Error("Cadastre a sua chave de IA em Minhas APIs."));
  fireEvent.click(within(form).getByRole("button", { name: "Ler a foto com IA" }));
  await flush();
  expect(within(form).getByRole("alert")).toHaveTextContent("Cadastre a sua chave de IA em Minhas APIs.");
});

it("Gerar look no cartão manda o produto para o fluxo", () => {
  const onUse = vi.fn();
  render(<Showcase products={products} limit={400} influencers={[]} onChanged={onChanged} onUse={onUse} />);
  fireEvent.click(screen.getByRole("button", { name: "Gerar look com Vestido vermelho" }));
  expect(onUse).toHaveBeenCalledWith("p2");
});

it("apagar pede confirmação, e editar salva só o que a pessoa mudou no cartão", async () => {
  render(<Showcase products={products} limit={400} influencers={[]} onChanged={onChanged} />);
  const card = cards()[0];
  fireEvent.click(within(card).getByRole("button", { name: "Apagar Conjunto rosa" }));
  expect(api.deleteProduct).not.toHaveBeenCalled();
  fireEvent.click(within(card).getByRole("button", { name: "Apagar mesmo" }));
  await flush();
  expect(api.deleteProduct).toHaveBeenCalledWith("p1");

  const second = cards()[1];
  fireEvent.click(within(second).getByRole("button", { name: "Editar Vestido vermelho" }));
  fireEvent.change(within(second).getByLabelText("Descrição da roupa"), { target: { value: "red bodycon dress" } });
  fireEvent.click(within(second).getByRole("button", { name: "Salvar" }));
  await flush();
  expect(api.updateProduct).toHaveBeenCalledWith("p2", { name: "Vestido vermelho", code: "", influencer: "Naty", look: "red bodycon dress" });
});
