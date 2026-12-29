import { expect, it } from "vitest";

import { LOOK_PAGES, lookPageFor } from "./look-pages";

it("cada endereço do Looks abre a sua página, e o resto cai no Fluxo", () => {
  expect(LOOK_PAGES.map((page) => page.href)).toEqual(["/looks", "/looks/vitrine", "/looks/prompts", "/looks/galeria", "/looks/postagem"]);
  expect(lookPageFor("/looks").id).toBe("fluxo");
  expect(lookPageFor("/looks/vitrine").id).toBe("vitrine");
  expect(lookPageFor("/looks/prompts").id).toBe("prompts");
  expect(lookPageFor("/looks/galeria").id).toBe("galeria");
  expect(lookPageFor("/looks/postagem").id).toBe("postagem");
  expect(lookPageFor("/looks/outra").id).toBe("fluxo");
});
