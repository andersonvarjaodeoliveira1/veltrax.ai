/**
 * Espectro de áudio em braille para o player de rádio do ClipGringa.
 *
 * A tela desenha 2 colunas x 4 linhas de "pixels" por caractere braille, o que
 * dá 4x mais resolução vertical do que blocos comuns — a mesma técnica dos
 * visualizadores do cliamp. Tudo aqui é função pura: recebe as bandas (0..1) e
 * devolve as linhas de texto, para poder ser testado sem navegador.
 */

/** Pontos do caractere braille: (coluna, linha) -> bit. */
const DOTS: [number, number, number][] = [
  [0, 0, 0x01],
  [0, 1, 0x02],
  [0, 2, 0x04],
  [1, 0, 0x08],
  [1, 1, 0x10],
  [1, 2, 0x20],
  [0, 3, 0x40],
  [1, 3, 0x80],
];

/** Número de bandas do analisador (o cliamp usa 60). */
export const BANDS = 60;

/**
 * Reparte a energia da FFT em bandas logarítmicas entre 32 Hz e 16 kHz.
 * `magnitudes` é o resultado de `getByteFrequencyData` (0..255).
 */
export function logBands(magnitudes: Uint8Array | number[], count = BANDS): number[] {
  const out = new Array<number>(count).fill(0);
  const n = magnitudes.length;
  if (n === 0) return out;
  const minHz = 32;
  const maxHz = 16000;
  const nyquist = 24000; // valor comum com sampleRate 48000
  const binHz = nyquist / n;
  for (let i = 0; i < count; i++) {
    const f0 = minHz * Math.pow(maxHz / minHz, i / count);
    const f1 = minHz * Math.pow(maxHz / minHz, (i + 1) / count);
    const b0 = Math.max(0, Math.floor(f0 / binHz));
    const b1 = Math.min(n - 1, Math.max(b0, Math.ceil(f1 / binHz) - 1));
    let sum = 0;
    for (let b = b0; b <= b1; b++) sum += magnitudes[b];
    const avg = sum / (b1 - b0 + 1) / 255;
    // realce dos agudos: a energia cai ~6 dB por oitava na música
    out[i] = Math.min(1, avg * (1 + (i / count) * 0.9));
  }
  return out;
}

/**
 * Suaviza as bandas (ataque rápido, queda lenta) como um analisador de
 * hardware, para as barras não piscarem.
 */
export function smooth(prev: number[], next: number[], decay = 0.72): number[] {
  if (prev.length !== next.length) return next.slice();
  return next.map((v, i) => (v > prev[i] ? prev[i] * 0.35 + v * 0.65 : prev[i] * decay + v * (1 - decay)));
}

/** Desenha as barras do espectro num canvas braille de `width` x `height` células. */
export function spectrumLines(
  bands: number[],
  peaks: number[],
  width: number,
  height: number,
): string[] {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  const px = w * 2;
  const py = h * 4;
  const grid = new Uint8Array(py * px);
  const set = (x: number, y: number) => {
    if (x >= 0 && x < px && y >= 0 && y < py) grid[y * px + x] = 1;
  };
  if (bands.length) {
    for (let x = 0; x < px; x++) {
      const i = Math.min(bands.length - 1, Math.floor((x * bands.length) / px));
      const top = Math.round(Math.min(1, Math.max(0, bands[i])) * (py - 1));
      for (let y = py - 1; y >= py - 1 - top; y--) set(x, y);
      const pk = peaks[i] ?? 0;
      if (pk > 0.02) set(x, Math.min(py - 1, Math.max(0, Math.round((1 - pk) * (py - 1)))));
    }
  }
  const lines: string[] = [];
  for (let cy = 0; cy < h; cy++) {
    let line = "";
    for (let cx = 0; cx < w; cx++) {
      let bits = 0;
      for (const [dx, dy, bit] of DOTS) {
        if (grid[(cy * 4 + dy) * px + cx * 2 + dx]) bits |= bit;
      }
      line += String.fromCharCode(0x2800 + bits);
    }
    lines.push(line);
  }
  return lines;
}

/** Medidor de volume em blocos (o "VOL ████████░░" do cliamp). */
export function vuBlocks(level: number, width = 10): string {
  const n = Math.round(Math.min(1, Math.max(0, level)) * width);
  return "█".repeat(n) + "░".repeat(width - n);
}

/** Rótulo em decibéis do nível atual. */
export function dbLabel(level: number): string {
  if (level <= 0.002) return "-inf dB";
  return `${Math.round(20 * Math.log10(Math.max(level, 1e-4)))} dB`;
}

/** Duas linhas de altura de cada banda, para o modo de blocos (sem braille). */
export function barRows(bands: number[], width: number, height: number): string[] {
  const rows: string[] = [];
  const w = Math.max(1, Math.min(width, bands.length));
  for (let r = 0; r < height; r++) {
    let line = "";
    for (let c = 0; c < width; c++) {
      const i = Math.min(bands.length - 1, Math.floor((c * w) / width));
      const level = bands[i] ?? 0;
      const filled = level * height > height - r;
      line += filled ? "▇" : " ";
    }
    rows.push(line);
  }
  return rows;
}
