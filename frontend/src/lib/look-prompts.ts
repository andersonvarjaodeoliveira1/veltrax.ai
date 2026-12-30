// Looks com IA (teste, 20/12): poses prontas e a montagem do pacote que a extensão leva ao Google Flow.
// Cada produto da vitrine vira um pacote com a foto dele como referência e uma cena por pose (imagem e depois vídeo).
import { PRESET_MODELS } from "@/lib/influencer-presets";
import type { MyModel } from "@/lib/influencer-models";

export type LookPose = { id: string; name: string; hint: string; image: string; video: string };

/** Poses de prova de roupa. Os prompts vão em inglês porque é como o Flow entende melhor; o nome e a dica ficam em português. */
export const LOOK_POSES: LookPose[] = [
  {
    id: "espelho-zoom", name: "Selfie no espelho com zoom", hint: "Corpo inteiro no espelho, chegando mais perto para mostrar o caimento.",
    image: "Full-body mirror selfie: the person stands in front of a full-length mirror holding a smartphone at chest height, weight on one leg, relaxed smile, the whole outfit visible from head to shoes.",
    video: "The person holds the phone steady in front of the mirror and walks two slow steps closer, so the frame goes from full body to waist-up. Then a small turn of the hips to the left and to the right to show how the outfit fits.",
  },
  {
    id: "espelho-costas", name: "Selfie de costas no espelho", hint: "De costas para o espelho, olhando por cima do ombro, para mostrar a parte de trás.",
    image: "Mirror selfie from behind: the person stands with the back to a full-length mirror, looking over one shoulder into the phone held up at face height, the back of the outfit fully visible in the reflection.",
    video: "The person looks over the shoulder into the phone, shifts the weight slowly from one leg to the other, then turns halfway to the side and back, keeping the back of the outfit in the reflection.",
  },
  {
    id: "agacha-levanta", name: "Agacha e levanta", hint: "Agacha e levanta devagar, para provar que o tecido estica e não marca.",
    image: "Full-body shot from a phone resting on the floor a few steps away: the person stands facing the camera with feet shoulder-width apart, hands on the waist, the whole outfit visible.",
    video: "The person does one slow squat and stands up again, then smooths the fabric at the waist with both hands and smiles at the camera. The fabric stretches and returns naturally.",
  },
  {
    id: "giro", name: "Giro completo", hint: "Uma volta inteira, devagar, mostrando frente, lado e costas.",
    image: "Full-body shot at eye level: the person stands in the middle of the room facing the camera, arms slightly away from the body, the whole outfit visible from head to shoes.",
    video: "The person makes one slow full turn on the spot, front, side, back and front again, arms slightly open, then stops facing the camera with one hand on the hip.",
  },
  {
    id: "caminhada", name: "Caminhada até a câmera", hint: "Vem andando do fundo até perto da câmera, como numa passarela em casa.",
    image: "Full-body shot from a phone on a tripod: the person stands at the far end of a hallway or room, facing the camera, about to walk, the whole outfit visible.",
    video: "The person walks calmly toward the camera with a natural stride until framed from the waist up, stops, tilts the head slightly and smiles. The clothes move naturally with each step.",
  },
  {
    id: "detalhe", name: "Detalhe do tecido", hint: "Close na roupa: a mão passa pelo tecido e mostra costura, estampa e textura.",
    image: "Close-up from chest to hips: the person stands sideways to a window, one hand resting on the fabric at the waist, the texture, seams and print of the outfit in sharp focus, face partly out of frame.",
    video: "The hand slides slowly along the fabric from the waist to the hip, pinches it lightly to show the stretch and lets go. The camera moves up a little to end on the neckline.",
  },
  {
    id: "provador", name: "Saindo do provador", hint: "Abre a cortina do provador e aparece com o look, como quem acabou de vestir.",
    image: "Full-body shot in front of a fitting room with a half-open curtain: the person stands in the doorway holding the curtain with one hand, facing the camera, the whole outfit visible.",
    video: "The person pushes the curtain open, takes one step out, looks down at the outfit, adjusts the hem with both hands and looks back at the camera with a pleased smile.",
  },
  {
    id: "sentada", name: "Sentada ajeitando o look", hint: "Sentada na beira da cama ou do sofá, ajeita a roupa e levanta.",
    image: "Three-quarter shot: the person sits on the edge of a bed or sofa, legs together and turned slightly to one side, hands resting on the knees, the outfit fully visible, soft window light.",
    video: "The person straightens the top of the outfit with both hands, crosses and uncrosses the legs, then stands up in one smooth move and faces the camera.",
  },
];

/** Prompt base para criar o rosto de uma influencer nova (tela Prompts). O caminho completo continua sendo o Avatar influencer. */
export const INFLUENCER_BASE_PROMPT = "Photorealistic vertical 9:16 portrait of a fictional adult Brazilian content creator, 25 to 35 years old, natural skin texture with visible pores, friendly relaxed smile, looking at the camera, plain light wall behind, soft daylight from a window, smartphone photo look. Not a real person, not a celebrity. No text, no logos, no watermark.";

export type LookPersona = { id: string; name: string; look: string; setting: string; group: "Meus modelos" | "Prontas" | "Outra"; photo?: string };
export type LookProductInfo = { id: string; name: string; look: string };
export type FlowChoice = { name: string; needle: string };

/** Influencers que podem vestir o look: as que a pessoa guardou em "Meus modelos" e as prontas do Avatar influencer. */
/** Foto de "Meus modelos": a que a pessoa guardou; um modelo pronto guardado sem foto usa a foto do modelo pronto de mesmo id ou nome. */
function myModelPhoto(model: MyModel): string | undefined {
  if (model.faces?.[0]) return model.faces[0];
  const name = (model.name || "").trim().toLowerCase();
  return PRESET_MODELS.find((preset) => preset.id === model.id || (name && preset.name.trim().toLowerCase() === name))?.photo;
}

/** Modelo pronto que o Avatar influencer guardou em "Meus modelos" ao ser escolhido, sem foto própria: é a mesma pessoa das Prontas. */
const isPresetCopy = (model: MyModel) => !model.faces?.[0] && PRESET_MODELS.some((preset) => preset.id === model.id);

/** Escolha lembrada de antes de as cópias saírem de "Meus modelos" (`mine-p-camila`) passa a apontar para a pronta (`p-camila`). */
export function resolvePersonaId(id: string, list: LookPersona[]): string | null {
  if (list.some((item) => item.id === id)) return id;
  const bare = id.startsWith("mine-") ? id.slice(5) : "";
  return bare && list.some((item) => item.id === bare) ? bare : null;
}

export function lookPersonas(mine: MyModel[]): LookPersona[] {
  return [
    // A cópia de um modelo pronto não entra em "Meus modelos": aparecia duas vezes (pedido do dono em 30/12, "aqui tem 2 Camila").
    ...mine.filter((model) => model.persona?.look && !isPresetCopy(model)).map((model) => ({ id: `mine-${model.id}`, name: model.name || model.persona.name || "Meu modelo", look: model.persona.look, setting: model.persona.setting || "", group: "Meus modelos" as const, photo: myModelPhoto(model) })),
    ...PRESET_MODELS.map((preset) => ({ id: preset.id, name: preset.name, look: preset.model.persona.look, setting: preset.model.persona.setting || "", group: "Prontas" as const, photo: preset.photo })),
  ];
}

/**
 * O nome do produto a partir do arquivo, quando ele diz alguma coisa ("conjunto-rosa.jpg"). Nome de câmera, de print ou
 * de foto colada ("IMG_2031", "image") volta vazio, e o servidor chama de "Produto 1, 2, 3".
 */
export function productNameFromFile(fileName: string): string {
  const base = fileName.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  const letters = base.replace(/[^a-zA-ZÀ-ÿ]/g, "");
  if (letters.length < 4 || /\d{5,}/.test(base) || /^(img|image|imagem|dsc|pxl|foto|photo|screenshot|captura|whatsapp|download|untitled|sem t[ií]tulo|produto)\b/i.test(base)) return "";
  return base.slice(0, 80);
}

const DEFAULT_SETTING = "bright bedroom with a full-length mirror and neutral walls";

export function lookImagePrompt(persona: Pick<LookPersona, "look" | "setting">, product: Pick<LookProductInfo, "look">, pose: LookPose): string {
  const outfit = product.look.trim() ? ` (${product.look.trim().replace(/\.$/, "")})` : "";
  return [
    `Photorealistic vertical 9:16 smartphone photo of ${persona.look.trim().replace(/\.$/, "")}.`,
    `Outfit: the person wears exactly the clothing shown in the attached reference image${outfit}, replacing any other clothing described before.`,
    "Use the reference image only for the garment: same cut, color, fabric and print. Do not copy the face, body, pose or background of the reference photo.",
    pose.image,
    `Setting: ${(persona.setting.trim() || DEFAULT_SETTING).replace(/\.$/, "")}.`,
    "Natural daylight, realistic skin texture, true-to-life fabric. Adult, fully clothed, tasteful fashion try-on. No text, no logos, no watermark.",
  ].join(" ");
}

export function lookVideoPrompt(pose: LookPose): string {
  return [
    "Vertical 9:16, 8 seconds, one continuous shot. Same person, same outfit and same place as the first frame.",
    pose.video,
    // Áudio descrito de forma simples e positiva (30/12): com "No speech, ..., no music" o Flow devolveu "Falha ao gerar o áudio" no teste do dono.
    "Natural handheld smartphone feel, realistic fabric movement, no cuts. Audio: quiet indoor room tone with soft fabric rustle and light footsteps, nobody talks. No text on screen, no logos.",
  ].join(" ");
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Nome do arquivo de cada cena. O começo (`Look_<envio>_`) é como a tela reconhece o andamento do próprio envio na extensão. */
export function lookFile(runId: string, index: number, pose: LookPose): string {
  return `Look_${runId.slice(0, 8)}_${pad(index + 1)}_${pose.id}.mp4`;
}
export const lookFilePrefix = (runId: string) => `Look_${runId.slice(0, 8)}_`;

export type LookPackageInput = {
  runId: string; persona: LookPersona; product: LookProductInfo; poses: LookPose[]; model: FlowChoice; lowerPriority: boolean; productImage: string;
};

/** Pacote no formato que a extensão já entende (o mesmo do Avatar influencer), com a foto do produto como referência. */
export function buildLookPackage({ runId, persona, product, poses, model, lowerPriority, productImage }: LookPackageInput): string {
  const attach = /^data:image\/(jpeg|png|webp);base64,/.test(productImage);
  return JSON.stringify({
    app: "clipgringa-flow", version: 1, sceneCount: poses.length, model: model.name, flowModel: model.needle, lowerPriority,
    fallbackModels: lowerPriority ? ["Lite", "Omni", "Fast"] : [], mode: "frames",
    attachProduct: attach, productImage: attach ? productImage : "",
    videos: [{
      title: `${product.name} com ${persona.name}`.slice(0, 80), label: "Look", base: 0,
      scenes: poses.map((pose, index) => ({
        label: pose.name, imagePrompt: lookImagePrompt(persona, product, pose), videoPrompt: lookVideoPrompt(pose), file: lookFile(runId, index, pose), src: index,
      })),
    }],
  }, null, 2);
}
