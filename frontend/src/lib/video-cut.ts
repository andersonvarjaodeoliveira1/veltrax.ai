// Corte simples de um vídeo do Looks: a linha do tempo é uma lista de pedaços do vídeo original, em ordem.
// "Dividir aqui" parte um pedaço em dois; "Apagar pedaço" tira um da lista. O servidor grava só o que ficou.
// Os tempos dos pedaços são do vídeo original; o "tempo editado" é a posição na linha do tempo já sem os pedaços apagados.
export type Piece = { start: number; end: number };

/** Menor pedaço aceito (igual ao servidor). */
export const MIN_PIECE = 0.2;
const round = (value: number) => Math.round(value * 1000) / 1000;

export const wholeVideo = (duration: number): Piece[] => (duration > 0 ? [{ start: 0, end: round(duration) }] : []);
export const editedDuration = (pieces: Piece[]) => round(pieces.reduce((sum, piece) => sum + (piece.end - piece.start), 0));

/** Em que pedaço cai um tempo editado, e a que tempo do vídeo original ele corresponde. */
export function locate(pieces: Piece[], edited: number): { index: number; source: number } {
  let left = Math.max(0, edited);
  for (let index = 0; index < pieces.length; index++) {
    const length = pieces[index].end - pieces[index].start;
    if (left < length || index === pieces.length - 1) return { index, source: round(pieces[index].start + Math.min(left, length)) };
    left -= length;
  }
  return { index: -1, source: 0 };
}

/** O tempo editado de um tempo do vídeo original; dentro de um pedaço apagado, cai no começo do pedaço seguinte. */
export function toEdited(pieces: Piece[], source: number): number {
  let before = 0;
  for (const piece of pieces) {
    if (source < piece.start) return round(before);
    if (source <= piece.end) return round(before + (source - piece.start));
    before += piece.end - piece.start;
  }
  return round(before);
}

/** Dá para dividir aqui? Só quando os dois lados ficam com o tamanho mínimo. */
export function canSplit(pieces: Piece[], edited: number): boolean {
  const { index, source } = locate(pieces, edited);
  if (index < 0) return false;
  return source - pieces[index].start >= MIN_PIECE && pieces[index].end - source >= MIN_PIECE;
}

/** Parte em dois o pedaço que está debaixo da agulha. Sem espaço para dividir, devolve a mesma lista. */
export function splitAt(pieces: Piece[], edited: number): Piece[] {
  if (!canSplit(pieces, edited)) return pieces;
  const { index, source } = locate(pieces, edited);
  return [...pieces.slice(0, index), { start: pieces[index].start, end: source }, { start: source, end: pieces[index].end }, ...pieces.slice(index + 1)];
}

/** Tira um pedaço da linha do tempo. O último pedaço não sai: o vídeo não pode ficar vazio. */
export function removePiece(pieces: Piece[], index: number): Piece[] {
  if (pieces.length <= 1 || index < 0 || index >= pieces.length) return pieces;
  return pieces.filter((_, position) => position !== index);
}

/** Pedaços vizinhos que continuam um no outro viram um só, para o servidor não cortar onde nada foi tirado. */
export function mergeTouching(pieces: Piece[]): Piece[] {
  const merged: Piece[] = [];
  for (const piece of pieces) {
    const last = merged[merged.length - 1];
    if (last && Math.abs(last.end - piece.start) < 0.001) last.end = piece.end;
    else merged.push({ ...piece });
  }
  return merged;
}

/** Alguma coisa foi tirada do vídeo? */
export function isCut(pieces: Piece[], duration: number): boolean {
  return duration > 0 && editedDuration(pieces) < duration - 0.05;
}

/** O que vai para o servidor: os pedaços que ficam, já juntos onde não houve corte. */
export const keepRanges = (pieces: Piece[]): [number, number][] => mergeTouching(pieces).map((piece) => [round(piece.start), round(piece.end)]);

/** "00:08,7" como no relógio da tela. */
export function clock(seconds: number): string {
  const safe = Math.max(0, seconds);
  const minutes = Math.floor(safe / 60);
  const rest = safe - minutes * 60;
  return `${String(minutes).padStart(2, "0")}:${rest.toFixed(1).padStart(4, "0").replace(".", ",")}`;
}
