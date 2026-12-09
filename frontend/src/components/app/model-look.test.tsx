import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";

vi.mock("@/lib/influencer-models", () => ({
  videoFrames: vi.fn(async () => ["data:image/jpeg;base64,/9j/AAAA", "data:image/jpeg;base64,/9j/BBBB"]),
  dataUrlToFile: vi.fn(async () => new File(["x"], "q.jpg", { type: "image/jpeg" })),
}));

import { DEFAULT_SWAP, ModelLookChoice, cleanVisual, swapSummary, useModelLook, type SwapAxis } from "./model-look";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const VISUAL = {
  gender: "woman", person: "woman in her 30s, dark hair", outfit: "plain t-shirt", outfit_color: "white", setting: "small bright kitchen", framing: "handheld selfie, close-up",
  action: "lifts a jar and points at it", style: "raw phone UGC", setting_pt: "cozinha pequena e clara", framing_pt: "selfie, do peito para cima",
  action_pt: "levanta um pote e aponta para ele", person_pt: "mulher de uns 30 anos, camiseta branca",
};

function Harness({ file }: { file: File | null }) {
  const read = useModelLook(file);
  const [value, setValue] = useState<SwapAxis[]>(DEFAULT_SWAP);
  return <>
    {read.reading && <p>lendo</p>}
    <ModelLookChoice visual={read.visual} value={value} onChange={setValue} />
    <output data-testid="picked">{value.join(",")}</output><output data-testid="gender">{read.gender}</output>
  </>;
}

const video = () => new File(["v"], "ref.mp4", { type: "video/mp4" });

it("lê o vídeo modelo, mostra o que viu e começa trocando só a pessoa", async () => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ visual: VISUAL }), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  render(<Harness file={video()} />);
  expect(await screen.findByText("cozinha pequena e clara")).toBeInTheDocument();
  expect(screen.getByText("selfie, do peito para cima")).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith("/api/multiplier/clone/video-look", expect.objectContaining({ method: "POST" }));
  expect(screen.getByTestId("gender")).toHaveTextContent("woman");
  expect(screen.getByRole("button", { name: "Pessoa" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "Cenário" })).toHaveAttribute("aria-pressed", "false");
  expect(screen.getByTestId("swap-summary")).toHaveTextContent("Muda a pessoa. Ficam iguais ao modelo: a roupa, o cenário, o enquadramento e os gestos.");
});

it("deixa marcar a cor da roupa e o cenário, e desmarcar a pessoa", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ visual: VISUAL }), { status: 200 })));
  render(<Harness file={video()} />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Cenário" }));
  expect(screen.getByTestId("picked")).toHaveTextContent("person,setting");
  await user.click(screen.getByRole("button", { name: "Pessoa" }));
  await user.click(screen.getByRole("button", { name: "Cor da roupa" }));
  expect(screen.getByTestId("picked")).toHaveTextContent("outfit,setting");
  expect(screen.getByTestId("swap-summary")).toHaveTextContent("Muda a cor da roupa e o cenário. Ficam iguais ao modelo: o tipo de pessoa, o enquadramento e os gestos.");
});

it("sem leitura não mostra nada e a modelagem segue como antes", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 502 })));
  render(<Harness file={video()} />);
  await waitFor(() => expect(screen.queryByText("lendo")).not.toBeInTheDocument());
  expect(screen.queryByTestId("model-look")).not.toBeInTheDocument();
});

it("não lê nada sem vídeo", () => {
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  render(<Harness file={null} />);
  expect(fetchMock).not.toHaveBeenCalled();
});

it("limpa a leitura que vem do servidor e resume o que muda", () => {
  expect(cleanVisual(null)).toBeNull();
  expect(cleanVisual({ person: "x" })).toBeNull();
  expect(cleanVisual({ ...VISUAL, gender: "robot", extra: 1 })).toMatchObject({ gender: "", setting: "small bright kitchen" });
  expect(swapSummary([])).toBe("Nada muda: as variações ficam com a mesma cara do modelo. Ficam iguais ao modelo: o tipo de pessoa, a roupa, o cenário, o enquadramento e os gestos.");
  expect(swapSummary(["person", "outfit", "setting"])).toBe("Muda a pessoa, a cor da roupa e o cenário. Ficam iguais ao modelo: o enquadramento e os gestos.");
});
