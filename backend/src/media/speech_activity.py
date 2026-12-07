"""Onde há fala no áudio, medido só pela energia do som (sem modelo nenhum).

Serve para acertar o tempo da legenda quando a transcrição vem do Gemini, que devolve o tempo por frase e com
folga de até cerca de um segundo. Como o Gemini parte as frases nas pausas naturais, o começo de cada frase
quase sempre cai num ponto em que a fala recomeça depois de um silêncio, e esse ponto dá para medir no áudio:

- o começo da frase é levado para o recomeço de fala mais próximo;
- o fim é levado para o silêncio mais próximo;
- as palavras são repartidas só pelo tempo em que há som, então nenhuma palavra acende no meio de uma pausa.

Áudio sem pausas claras (música de fundo alta, ruído constante) não dá medida confiável: nesse caso tudo
fica como veio do Gemini.
"""
from __future__ import annotations

import logging
import re
from bisect import bisect_left
from pathlib import Path
from statistics import median
from typing import Any, Optional

import numpy as np

from .ffmpeg import run_ffmpeg_command

logger = logging.getLogger(__name__)

SAMPLE_RATE = 8000
FRAME_SECONDS = 0.02
MIN_DYNAMIC_RANGE_DB = 15.0  # menos que isso entre o fundo e a fala: não há pausa que dê para medir
MIN_PAUSE_SECONDS = 0.25  # silêncio mais curto que isso é só o espaço entre duas palavras
MIN_BURST_SECONDS = 0.06  # som mais curto que isso é estalo, não fala
SNAP_BACK_SECONDS = 0.9  # quanto o começo da frase pode ser adiantado
SNAP_FORWARD_SECONDS = 0.5  # quanto pode ser atrasado
SNAP_END_SECONDS = 0.8
TAIL_SECONDS = 0.4  # resto de fala da frase anterior que pode sobrar depois do tempo marcado
MIN_PHRASE_SECONDS = 0.2
SECONDS_PER_CHAR = 0.055  # fala rápida: cerca de 18 letras por segundo
SLOW_SECONDS_PER_CHAR = 0.11  # fala devagar: cerca de 9 letras por segundo
BIAS_REACH_SECONDS = 3.0  # desvio máximo do Gemini que dá para medir pela vizinhança
BIAS_STEP_SECONDS = 0.05
BIAS_TOLERANCE_SECONDS = 0.5  # distância até o recomeço de fala para a frase contar como encaixada
BIAS_MIN_FIT = 0.35  # encaixe mínimo, por frase da região, para o deslocamento valer
BIAS_MIN_GAIN = 0.12  # quanto o deslocamento precisa encaixar melhor do que não deslocar
BIAS_NEIGHBOURS = 7  # frases de cada lado usadas para medir o desvio de uma região
BIAS_MIN_PHRASES = 6

Interval = tuple[float, float]
Phrase = tuple[float, float, str]


# ---------------------------------------------------------------------------------------------------------------------
# Do áudio aos trechos de fala
# ---------------------------------------------------------------------------------------------------------------------
def envelope_db(samples: np.ndarray, sample_rate: int = SAMPLE_RATE) -> np.ndarray:
    """Volume do áudio, em dB, a cada 20 ms."""
    frame = max(1, int(sample_rate * FRAME_SECONDS))
    usable = (len(samples) // frame) * frame
    if usable == 0:
        return np.zeros(0, dtype=np.float32)
    frames = samples[:usable].astype(np.float32).reshape(-1, frame) / 32768.0
    rms = np.sqrt(np.mean(frames * frames, axis=1))
    return (20.0 * np.log10(rms + 1e-7)).astype(np.float32)


def _runs(mask: np.ndarray) -> list[tuple[int, int]]:
    """Trechos seguidos de True, como (primeiro índice, índice depois do último)."""
    if mask.size == 0:
        return []
    edges = np.diff(np.concatenate(([0], mask.astype(np.int8), [0])))
    return list(zip(np.flatnonzero(edges == 1).tolist(), np.flatnonzero(edges == -1).tolist()))


def intervals_from_envelope(db: np.ndarray) -> Optional[list[Interval]]:
    """Trechos em que há fala. None quando o áudio não tem pausas que dê para medir."""
    if db.size < int(1.0 / FRAME_SECONDS):
        return None
    floor, speech = float(np.percentile(db, 10)), float(np.percentile(db, 90))
    if speech - floor < MIN_DYNAMIC_RANGE_DB:
        return None
    threshold = max(floor + 8.0, speech - 25.0)
    active = db > threshold
    # Fecha os buracos curtos (espaço entre palavras) e depois descarta os estalos.
    for start, end in _runs(~active):
        if start > 0 and end < active.size and (end - start) * FRAME_SECONDS < MIN_PAUSE_SECONDS:
            active[start:end] = True
    for start, end in _runs(active):
        if (end - start) * FRAME_SECONDS < MIN_BURST_SECONDS:
            active[start:end] = False
    share = float(active.mean())
    if share > 0.97 or share < 0.02:
        return None
    return [(round(start * FRAME_SECONDS, 3), round(end * FRAME_SECONDS, 3)) for start, end in _runs(active)]


def load_intervals(audio_path: Path, workdir: Path) -> Optional[list[Interval]]:
    """Mede os trechos de fala de um arquivo de áudio. Qualquer falha devolve None (segue sem o ajuste)."""
    raw_path = workdir / f"{audio_path.stem}.atividade.raw"
    try:
        result = run_ffmpeg_command(
            ["ffmpeg", "-y", "-v", "error", "-i", str(audio_path), "-vn", "-ac", "1", "-ar", str(SAMPLE_RATE),
             "-f", "s16le", str(raw_path)],
            timeout=600,
        )
        if result.returncode != 0 or not raw_path.exists():
            return None
        return intervals_from_envelope(envelope_db(np.fromfile(raw_path, dtype=np.int16)))
    except Exception as exc:  # o ajuste é um extra: nunca derruba a transcrição
        logger.warning("não foi possível medir a fala no áudio: %s", exc)
        return None
    finally:
        try:
            raw_path.unlink(missing_ok=True)
        except OSError:
            pass


# ---------------------------------------------------------------------------------------------------------------------
# Das frases do Gemini aos tempos acertados
# ---------------------------------------------------------------------------------------------------------------------
def plausible_seconds(text: str) -> float:
    """Tempo mínimo que alguém leva para falar o texto, falando rápido."""
    tokens = text.split()
    return SECONDS_PER_CHAR * sum(len(token) for token in tokens) + 0.03 * len(tokens)


def generous_seconds(text: str) -> float:
    """Tempo folgado para falar o texto devagar. Frase marcada com mais do que isso está carregando silêncio."""
    tokens = text.split()
    return max(0.6, 1.5 * (SLOW_SECONDS_PER_CHAR * sum(len(token) for token in tokens) + 0.1 * len(tokens)))


def voiced_seconds(intervals: list[Interval], start: float, end: float) -> float:
    return sum(max(0.0, min(b, end) - max(a, start)) for a, b in intervals if b > start and a < end)


def _interval_at(intervals: list[Interval], moment: float) -> Optional[Interval]:
    for a, b in intervals:
        if a <= moment < b:
            return (a, b)
        if a > moment:
            break
    return None


def snap_start(start: float, intervals: list[Interval], *, earliest: float, previous: Optional[Phrase]) -> float:
    """Leva o começo da frase para o recomeço de fala mais próximo, quando há um que faça sentido."""
    candidates: list[float] = []
    inside = _interval_at(intervals, start)
    for onset, _ in intervals:
        if onset < earliest or onset < start - SNAP_BACK_SECONDS:
            continue
        if onset > start + SNAP_FORWARD_SECONDS:
            break
        if onset > start and inside is not None and inside[1] - start > TAIL_SECONDS:
            # A frase já está no meio de uma fala longa: o recomeço seguinte é de outra frase.
            continue
        if onset < start and previous is not None:
            # Antes desse recomeço a frase anterior precisa ter tido tempo de ser falada.
            spoken = voiced_seconds(intervals, previous[0], onset)
            if spoken < 0.6 * plausible_seconds(previous[2]):
                continue
        candidates.append(onset)
    if not candidates:
        return start
    return min(candidates, key=lambda onset: (abs(onset - start), onset))


def snap_end(end: float, intervals: list[Interval], *, start: float, latest: float) -> float:
    """Leva o fim da frase para o silêncio mais próximo."""
    candidates = [
        offset for _, offset in intervals
        if abs(offset - end) <= SNAP_END_SECONDS and start + MIN_PHRASE_SECONDS <= offset <= latest
    ]
    fallback = min(max(end, start + MIN_PHRASE_SECONDS), max(latest, start + MIN_PHRASE_SECONDS))
    if not candidates:
        return fallback
    snapped = min(candidates, key=lambda offset: abs(offset - end))
    # Encurtar a frase não pode jogar fora fala que era dela (pausa no meio da frase, e não no fim).
    if snapped < fallback and voiced_seconds(intervals, start, snapped) < 0.85 * voiced_seconds(intervals, start, fallback):
        return fallback
    return snapped


def _nearest_distance(sorted_values: list[float], moment: float) -> float:
    position = bisect_left(sorted_values, moment)
    best = float("inf")
    if position < len(sorted_values):
        best = sorted_values[position] - moment
    if position > 0:
        best = min(best, moment - sorted_values[position - 1])
    return best


def _fit(starts: list[float], onsets: list[float], lag: float) -> float:
    """Quantas frases começam num recomeço de fala quando todas são deslocadas em `lag` segundos."""
    return sum(max(0.0, 1.0 - _nearest_distance(onsets, start + lag) / BIAS_TOLERANCE_SECONDS) for start in starts)


def estimate_bias(phrases: list[Phrase], intervals: list[Interval]) -> list[float]:
    """Atraso (ou adiantamento) do Gemini em cada frase, medido pela vizinhança.

    Para cada região do áudio procura o deslocamento único que faz mais frases começarem num recomeço de
    fala. Assim um atraso constante, ou um que cresce ao longo do áudio, é tirado antes do ajuste fino.
    Só vale quando o encaixe é claro: boa parte das frases da região precisa casar e casar bem melhor do
    que sem deslocamento nenhum. Na dúvida, não mexe.
    """
    onsets = sorted(onset for onset, _ in intervals)
    starts = [start for start, _end, _text in phrases]
    if len(onsets) < 3 or len(starts) < BIAS_MIN_PHRASES:
        return [0.0] * len(phrases)
    lags = [round(step * BIAS_STEP_SECONDS, 2) for step in range(-int(BIAS_REACH_SECONDS / BIAS_STEP_SECONDS), int(BIAS_REACH_SECONDS / BIAS_STEP_SECONDS) + 1)]
    raw: list[float] = []
    for index in range(len(starts)):
        window = starts[max(0, index - BIAS_NEIGHBOURS): index + BIAS_NEIGHBOURS + 1]
        if len(window) < BIAS_MIN_PHRASES:
            raw.append(0.0)
            continue
        still = _fit(window, onsets, 0.0)
        # Empate vai para o deslocamento menor.
        best_lag, best = max(((lag, _fit(window, onsets, lag)) for lag in lags), key=lambda item: (round(item[1], 3), -abs(item[0])))
        clear = best >= BIAS_MIN_FIT * len(window) and best - still >= BIAS_MIN_GAIN * len(window)
        raw.append(best_lag if clear and abs(best_lag) >= 0.1 else 0.0)
    # Tira os saltos isolados: o desvio de uma frase é a mediana do das vizinhas.
    return [round(median(raw[max(0, index - 2): index + 3]), 3) for index in range(len(raw))]


def _word_weights(tokens: list[str]) -> list[float]:
    return [float(len(token) + 1) for token in tokens]


def spread_words(text: str, start: float, end: float, intervals: Optional[list[Interval]] = None) -> list[tuple[str, float, float]]:
    """Reparte o tempo da frase entre as palavras, pelo tamanho de cada uma.

    Com os trechos de fala, o tempo repartido é só o tempo em que há som: uma pausa no meio da frase fica
    entre duas palavras, e não dentro de uma.
    """
    tokens = text.split()
    if not tokens:
        return []
    end = max(end, start + 0.05 * len(tokens))
    weights = _word_weights(tokens)
    total = sum(weights)
    pieces = [(max(a, start), min(b, end)) for a, b in (intervals or []) if b > start and a < end]
    voiced = sum(b - a for a, b in pieces)
    # Som de menos para caber a frase (fala baixa que a medida não pegou): reparte pelo tempo todo.
    if not pieces or voiced < max(0.5 * plausible_seconds(text), 0.04 * len(tokens)):
        pieces, voiced = [(start, end)], end - start

    def at(position: float, *, opening: bool) -> float:
        """Momento do áudio em que já se passaram `position` segundos de fala."""
        walked = 0.0
        for index, (a, b) in enumerate(pieces):
            length = b - a
            if position < walked + length - 1e-9:
                return a + (position - walked)
            if abs(position - (walked + length)) <= 1e-9:
                # Exatamente na borda: uma palavra que começa vai para depois da pausa; a que termina fica antes.
                if opening and index + 1 < len(pieces):
                    return pieces[index + 1][0]
                return b
            walked += length
        return pieces[-1][1]

    words: list[tuple[str, float, float]] = []
    cursor = 0.0
    for token, weight in zip(tokens, weights):
        span = voiced * weight / total
        word_start = at(cursor, opening=True)
        word_end = max(at(cursor + span, opening=False), word_start + 0.02)
        words.append((token, round(word_start, 3), round(word_end, 3)))
        cursor += span
    return words


def refine_phrases(phrases: list[Phrase], intervals: list[Interval], limit: float) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Acerta o começo e o fim de cada frase pelos trechos de fala e reparte as palavras pelo tempo com som.

    `phrases` vem em ordem, com os tempos do Gemini dentro do pedaço de áudio. Devolve as frases no mesmo
    formato, com as palavras, e um resumo do que mudou (para o registro).
    """
    original = phrases
    biases = estimate_bias(phrases, intervals)
    phrases = [(max(start + bias, 0.0), max(end + bias, 0.0), text) for (start, end, text), bias in zip(phrases, biases)]
    starts: list[float] = []
    for index, (start, _end, _text) in enumerate(phrases):
        previous = (starts[index - 1], phrases[index - 1][1], phrases[index - 1][2]) if index else None
        earliest = starts[index - 1] + MIN_PHRASE_SECONDS if index else 0.0
        snapped = snap_start(max(start, 0.0), intervals, earliest=earliest, previous=previous)
        starts.append(min(max(snapped, earliest), max(limit - MIN_PHRASE_SECONDS, 0.0)))

    refined: list[dict[str, Any]] = []
    shifts: list[float] = []
    for index, (start, end, text) in enumerate(phrases):
        new_start = starts[index]
        latest = starts[index + 1] if index + 1 < len(phrases) else limit
        new_end = snap_end(max(end, new_start + MIN_PHRASE_SECONDS), intervals, start=new_start, latest=max(latest, new_start + MIN_PHRASE_SECONDS))
        new_end = min(new_end, max(limit, new_start + MIN_PHRASE_SECONDS))
        # A frase vai do primeiro ao último som dentro do tempo dela, sem carregar o silêncio das pontas.
        pieces = [(max(a, new_start), min(b, new_end)) for a, b in intervals if b > new_start and a < new_end]
        if pieces and sum(b - a for a, b in pieces) >= max(0.5 * plausible_seconds(text), MIN_PHRASE_SECONDS):
            new_start, new_end = pieces[0][0], max(pieces[-1][1], pieces[0][0] + MIN_PHRASE_SECONDS)
        refined.append({"start": round(new_start, 3), "end": round(new_end, 3), "text": text, "words": spread_words(text, new_start, new_end, intervals)})
        shifts.append(new_start - original[index][0])

    moved = [shift for shift in shifts if abs(shift) >= 0.05]
    third = max(1, len(shifts) // 3)
    stats = {
        "phrases": len(phrases),
        "moved": len(moved),
        "earlier": sum(1 for shift in moved if shift < 0),
        "median_shift": round(median(moved), 2) if moved else 0.0,
        # Atraso que cresce do começo para o fim do pedaço indica que o tempo do Gemini escorrega em áudio longo.
        "first_third_shift": round(sum(shifts[:third]) / third, 2) if shifts else 0.0,
        "last_third_shift": round(sum(shifts[-third:]) / third, 2) if shifts else 0.0,
        "first_marked": round(original[0][0], 2) if original else 0.0,
        "first_spoken": refined[0]["start"] if refined else 0.0,
    }
    return refined, stats


def describe(stats: dict[str, Any]) -> str:
    return re.sub(r"\s+", " ", (
        f"{stats['moved']} de {stats['phrases']} frases acertadas pelo áudio ({stats['earlier']} adiantadas), "
        f"ajuste mediano {stats['median_shift']:+.2f}s, média no começo {stats['first_third_shift']:+.2f}s "
        f"e no fim {stats['last_third_shift']:+.2f}s; primeira frase marcada em {stats['first_marked']:.2f}s "
        f"e falada em {stats['first_spoken']:.2f}s"
    ))
