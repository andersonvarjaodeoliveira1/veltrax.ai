import { describe, expect, it } from "vitest";

import { LOOK_POSES, buildLookPackage, lookFile, lookFilePrefix, lookImagePrompt, lookPersonas, lookVideoPrompt, productNameFromFile } from "./look-prompts";

const persona = { id: "p-camila", name: "Camila", look: "Brazilian woman, 24, long dark wavy hair.", setting: "bedroom with a mirror.", group: "Prontas" as const };
const product = { id: "prod-1", name: "Conjunto rosa", look: "pink two-piece set with a halter top." };

describe("poses de look", () => {
  it("cada pose tem nome, dica e os dois prompts, sem repetir identificador", () => {
    expect(LOOK_POSES.length).toBeGreaterThanOrEqual(8);
    expect(new Set(LOOK_POSES.map((pose) => pose.id)).size).toBe(LOOK_POSES.length);
    for (const pose of LOOK_POSES) {
      expect(pose.id, pose.id).toMatch(/^[a-z-]+$/);
      expect(pose.name.length, pose.id).toBeGreaterThan(5);
      for (const text of [pose.hint, pose.image, pose.video]) expect(text.length, pose.id).toBeGreaterThan(40);
    }
  });

  it("a foto pede a roupa da referência e proíbe copiar a pessoa da foto do vendedor", () => {
    const prompt = lookImagePrompt(persona, product, LOOK_POSES[0]);
    expect(prompt).toContain("Brazilian woman, 24, long dark wavy hair.");
    expect(prompt).toContain("attached reference image (pink two-piece set with a halter top), replacing any other clothing");
    expect(prompt).toContain("Do not copy the face, body, pose or background of the reference photo.");
    expect(prompt).toContain("Setting: bedroom with a mirror.");
    expect(prompt).toContain("Adult, fully clothed");
    expect(prompt).not.toContain("..");
  });

  it("sem descrição do produto e sem cenário, a foto ainda sai completa", () => {
    const prompt = lookImagePrompt({ look: "Brazilian man, 28", setting: "" }, { look: "  " }, LOOK_POSES[3]);
    expect(prompt).toContain("attached reference image, replacing");
    expect(prompt).toContain("Setting: bright bedroom with a full-length mirror");
  });

  it("o vídeo mantém a pessoa e a roupa da primeira imagem e não tem fala nem texto", () => {
    const prompt = lookVideoPrompt(LOOK_POSES[3]);
    expect(prompt).toContain("8 seconds");
    expect(prompt).toContain("Same person, same outfit and same place as the first frame.");
    expect(prompt).toContain(LOOK_POSES[3].video);
    expect(prompt).toContain("nobody talks");
    expect(prompt).not.toMatch(/no music|No speech/);
  });
});

describe("pacote do look", () => {
  const input = { runId: "0a1b2c3d-1111-2222-3333-444455556666", persona, product, poses: [LOOK_POSES[0], LOOK_POSES[3]], model: { name: "Veo 3.1 - Lite", needle: "Lite" }, lowerPriority: false, productImage: "data:image/jpeg;base64,AAAA" };

  it("sai no formato que a extensão entende, com a foto do produto como referência e uma cena por pose", () => {
    const pkg = JSON.parse(buildLookPackage(input));
    expect(pkg).toMatchObject({ app: "clipgringa-flow", version: 1, sceneCount: 2, flowModel: "Lite", lowerPriority: false, fallbackModels: [], attachProduct: true, productImage: "data:image/jpeg;base64,AAAA" });
    expect(pkg.videos).toHaveLength(1);
    expect(pkg.videos[0].title).toBe("Conjunto rosa com Camila");
    expect(pkg.videos[0].scenes.map((scene: { file: string }) => scene.file)).toEqual(["Look_0a1b2c3d_01_espelho-zoom.mp4", "Look_0a1b2c3d_02_giro.mp4"]);
    for (const scene of pkg.videos[0].scenes) {
      expect(scene.imagePrompt.length).toBeGreaterThan(200);
      expect(scene.videoPrompt.length).toBeGreaterThan(100);
    }
    expect(lookFile(input.runId, 0, LOOK_POSES[0]).startsWith(lookFilePrefix(input.runId))).toBe(true);
  });

  it("no Lower Priority leva os modelos de reserva; foto que não é imagem não vai como referência", () => {
    const pkg = JSON.parse(buildLookPackage({ ...input, lowerPriority: true, model: { name: "Lower", needle: "[Lower Priority]" }, productImage: "https://exemplo.com/foto.jpg" }));
    expect(pkg.fallbackModels).toEqual(["Lite", "Omni", "Fast"]);
    expect(pkg.attachProduct).toBe(false);
    expect(pkg.productImage).toBe("");
  });
});

describe("influencers do look", () => {
  it("junta os modelos da pessoa (primeiro) com as prontas, e ignora modelo sem descrição", () => {
    const mine = [
      { id: "m1", name: "Naty", persona: { name: "Naty", age: "27", look: "Brazilian woman, 27, red hair", setting: "closet" }, faces: [], voice: "" },
      { id: "m2", name: "Vazia", persona: { name: "", age: "", look: "", setting: "" }, faces: [], voice: "" },
    ];
    const list = lookPersonas(mine);
    expect(list[0]).toEqual({ id: "mine-m1", name: "Naty", look: "Brazilian woman, 27, red hair", setting: "closet", group: "Meus modelos" });
    expect(list.some((item) => item.id === "mine-m2")).toBe(false);
    expect(list.filter((item) => item.group === "Prontas").length).toBeGreaterThanOrEqual(6);
  });
});

describe("nome do produto a partir do arquivo", () => {
  it("aproveita o nome quando ele diz alguma coisa e descarta nome de câmera, print ou foto colada", () => {
    expect(productNameFromFile("conjunto-rosa_alcinha.jpg")).toBe("conjunto rosa alcinha");
    expect(productNameFromFile("Vestido Vermelho.PNG")).toBe("Vestido Vermelho");
    for (const name of ["IMG_2031.jpg", "image.png", "WhatsApp Image 2026-12-21 at 09.18.01.jpeg", "Screenshot 2026-12-21.png", "20261221_091801.jpg", "foto (3).webp", "a1.png", "saia 1729384756012.jpg"]) {
      expect(productNameFromFile(name)).toBe("");
    }
    expect(productNameFromFile("x".repeat(200) + ".jpg")).toHaveLength(80);
  });

  it("as influencers trazem a foto para o cartão de escolha", () => {
    const list = lookPersonas([{ id: "m1", name: "Naty", persona: { name: "Naty", age: "27", look: "red hair", setting: "" }, faces: ["data:image/jpeg;base64,AAAA"], voice: "" }]);
    expect(list[0]).toMatchObject({ id: "mine-m1", group: "Meus modelos", photo: "data:image/jpeg;base64,AAAA" });
    expect(list.find((item) => item.id === "p-camila")?.photo).toBe("/influencers/presets/p-camila.jpg");
  });

  it("modelo pronto guardado em Meus modelos sem foto aparece uma vez só, nas Prontas", async () => {
    const { PRESET_MODELS } = await import("./influencer-presets");
    const { resolvePersonaId } = await import("./look-prompts");
    const preset = PRESET_MODELS[0];
    const list = lookPersonas([{ id: preset.id, ...preset.model, faces: [] }]);
    expect(list.filter((item) => item.name === preset.name)).toHaveLength(1);
    expect(list.filter((item) => item.group === "Meus modelos")).toHaveLength(0);
    expect(list[0]).toMatchObject({ id: preset.id, group: "Prontas", photo: preset.photo });
    // a escolha lembrada de antes continua valendo
    expect(resolvePersonaId(`mine-${preset.id}`, list)).toBe(preset.id);
    expect(resolvePersonaId("mine-nao-existe", list)).toBeNull();
  });
  it("modelo pronto com a foto da própria pessoa continua em Meus modelos", async () => {
    const { PRESET_MODELS } = await import("./influencer-presets");
    const preset = PRESET_MODELS[0];
    const list = lookPersonas([{ id: preset.id, ...preset.model, faces: ["data:image/jpeg;base64,AAAA"] }]);
    expect(list[0]).toMatchObject({ id: `mine-${preset.id}`, group: "Meus modelos", photo: "data:image/jpeg;base64,AAAA" });
  });
});
