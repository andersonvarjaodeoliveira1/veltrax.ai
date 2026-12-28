import { describe, expect, it } from "vitest";
import { BANDS, barRows, dbLabel, logBands, smooth, spectrumLines, vuBlocks } from "./radio-spectrum";

describe("espectro do rádio", () => {
  it("reparte a FFT em 60 bandas logarítmicas entre 0 e 1", () => {
    const mags = new Uint8Array(1024).fill(200);
    const bands = logBands(mags);
    expect(bands).toHaveLength(BANDS);
    for (const v of bands) expect(v).toBeGreaterThanOrEqual(0);
    for (const v of bands) expect(v).toBeLessThanOrEqual(1);
    // o realce dos agudos deixa as bandas altas >= as graves com a mesma energia
    expect(bands[BANDS - 1]).toBeGreaterThanOrEqual(bands[0]);
  });

  it("devolve zeros quando não há áudio", () => {
    expect(logBands([]).every((v) => v === 0)).toBe(true);
  });

  it("sobe rápido e desce devagar (ataque e queda)", () => {
    const prev = new Array(4).fill(0);
    const up = smooth(prev, [1, 1, 1, 1]);
    expect(up.every((v) => v > 0.6)).toBe(true);
    const down = smooth(up, [0, 0, 0, 0], 0.72);
    expect(down.every((v) => v < up[0])).toBe(true);
    expect(down.every((v) => v > 0.2)).toBe(true);
  });

  it("desenha exatamente a largura e a altura pedidas em braille", () => {
    const bands = Array.from({ length: BANDS }, (_, i) => i / BANDS);
    const peaks = bands.map((v) => Math.min(1, v + 0.1));
    const lines = spectrumLines(bands, peaks, 20, 6);
    expect(lines).toHaveLength(6);
    for (const line of lines) expect([...line]).toHaveLength(20);
    // alguma célula precisa ter pontos, senão nada foi desenhado
    expect(lines.join("")).toMatch(/[\u2800-\u28FF]/);
    expect(lines.at(-1)).not.toBe("\u2800".repeat(20));
  });

  it("desenha o medidor de volume e o rótulo de dB", () => {
    expect(vuBlocks(0.8, 10)).toBe("████████░░");
    expect(vuBlocks(0, 10)).toBe("░░░░░░░░░░");
    expect(vuBlocks(1, 4)).toBe("████");
    expect(dbLabel(1)).toBe("0 dB");
    expect(dbLabel(0)).toBe("-inf dB");
  });

  it("monta o modo de blocos com a altura certa", () => {
    const rows = barRows([1, 1, 1, 1], 8, 3);
    expect(rows).toHaveLength(3);
    expect(rows[2].trim().length).toBeGreaterThan(0);
  });
});
