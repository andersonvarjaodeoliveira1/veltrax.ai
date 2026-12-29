import { expect, it } from "vitest";

import { canSplit, clock, editedDuration, isCut, keepRanges, locate, removePiece, splitAt, toEdited, wholeVideo } from "./video-cut";

it("divide na agulha e apaga o pedaço do meio, como na linha do tempo", () => {
  let pieces = wholeVideo(23.5);
  expect(pieces).toEqual([{ start: 0, end: 23.5 }]);
  pieces = splitAt(pieces, 8.7);
  pieces = splitAt(pieces, 12.4);
  expect(pieces).toEqual([{ start: 0, end: 8.7 }, { start: 8.7, end: 12.4 }, { start: 12.4, end: 23.5 }]);
  expect(isCut(pieces, 23.5)).toBe(false);
  expect(keepRanges(pieces)).toEqual([[0, 23.5]]);  // só dividir não corta nada

  pieces = removePiece(pieces, 1);
  expect(editedDuration(pieces)).toBe(19.8);
  expect(isCut(pieces, 23.5)).toBe(true);
  expect(keepRanges(pieces)).toEqual([[0, 8.7], [12.4, 23.5]]);
});

it("o tempo editado pula o pedaço apagado", () => {
  const pieces = [{ start: 0, end: 8.7 }, { start: 12.4, end: 23.5 }];
  expect(locate(pieces, 5)).toEqual({ index: 0, source: 5 });
  expect(locate(pieces, 10)).toEqual({ index: 1, source: 13.7 });
  expect(locate(pieces, 999)).toEqual({ index: 1, source: 23.5 });
  expect(toEdited(pieces, 5)).toBe(5);
  expect(toEdited(pieces, 10)).toBe(8.7);  // dentro do pedaço apagado: começo do seguinte
  expect(toEdited(pieces, 13.7)).toBe(10);
  // dividir depois do corte usa o tempo editado
  expect(splitAt(pieces, 10)).toEqual([{ start: 0, end: 8.7 }, { start: 12.4, end: 13.7 }, { start: 13.7, end: 23.5 }]);
});

it("não divide colado na borda nem apaga o último pedaço", () => {
  const pieces = wholeVideo(10);
  expect(canSplit(pieces, 0.1)).toBe(false);
  expect(canSplit(pieces, 9.95)).toBe(false);
  expect(splitAt(pieces, 0.1)).toBe(pieces);
  expect(canSplit(pieces, 5)).toBe(true);
  expect(removePiece(pieces, 0)).toBe(pieces);
  expect(removePiece(splitAt(pieces, 5), 7)).toHaveLength(2);
  expect(wholeVideo(0)).toEqual([]);
});

it("mostra o relógio com minutos e décimos", () => {
  expect(clock(8.7)).toBe("00:08,7");
  expect(clock(0)).toBe("00:00,0");
  expect(clock(83.44)).toBe("01:23,4");
  expect(clock(-3)).toBe("00:00,0");
});
