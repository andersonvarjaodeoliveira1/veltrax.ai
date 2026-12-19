import { beforeEach, expect, it } from "vitest";

import { SOURCE_PROBE_LIMIT, SOURCE_PROBE_WINDOW_MS, resetSourceProbes, sourceProbeHit } from "./source-probe";

beforeEach(resetSourceProbes);

it("só acusa no quinto pedido do mesmo endereço dentro de um minuto, e recomeça a conta", () => {
  for (let index = 0; index < SOURCE_PROBE_LIMIT - 1; index++) expect(sourceProbeHit("203.0.113.5", 1000 + index)).toBe(false);
  expect(sourceProbeHit("203.0.113.5", 2000)).toBe(true);
  expect(sourceProbeHit("203.0.113.5", 2001)).toBe(false);
});

it("pedidos espalhados (navegador com as ferramentas abertas de vez em quando) nunca acusam", () => {
  for (let index = 0; index < 20; index++) expect(sourceProbeHit("203.0.113.6", index * (SOURCE_PROBE_WINDOW_MS / 3))).toBe(false);
});

it("cada endereço tem a sua conta, e pedido sem endereço não conta", () => {
  for (let index = 0; index < SOURCE_PROBE_LIMIT - 1; index++) sourceProbeHit("203.0.113.7", index);
  expect(sourceProbeHit("203.0.113.8", 10)).toBe(false);
  for (let index = 0; index < 10; index++) expect(sourceProbeHit("", index)).toBe(false);
});
