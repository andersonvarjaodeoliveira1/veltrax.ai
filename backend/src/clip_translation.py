"""Legenda traduzida: traduz as falas sem perder o tempo de cada palavra.

A ideia central foi capturada do AutoClip (MIT, https://github.com/zhouxiaoka/autoclip):
os trechos são numerados (''cues''), o modelo devolve o mesmo número com o texto traduzido,
há uma nova tentativa quando algum número falta e o texto original preenche o que ficar de
fora. Arquivo de origem da ideia:
``backend/services/studio/render_parts/packaging_prep.py`` (``_parse_translated_cues`` e
``_apply_cue_translation``). Créditos completos em ``CREDITS.md``.

O renderizador do ClipGringa destaca palavra por palavra, então depois da tradução o texto
de cada cue é distribuído no tempo original das palavras proporcionalmente ao tamanho de
cada palavra (as pausas e o ritmo continuam os do vídeo original).
"""
from __future__ import annotations

import json
import logging
import re
from pathlib import Path
from typing import Any, Awaitable, Callable, Dict, List, Optional, Sequence

logger = logging.getLogger(__name__)

TRANSLATED_CACHE_VERSION = 1

# Pausa que fecha uma cue e limites de tamanho, para o modelo traduzir frases inteiras
# (tradução palavra a palavra perde o sentido).
CUE_PAUSE_SECONDS = 0.8
CUE_MAX_CHARS = 64
CUE_MAX_SECONDS = 5.5
CUE_MAX_WORDS = 14

# Idiomas que o membro pode pedir para a legenda. O nome é o que vai no pedido ao modelo.
CAPTION_LANGUAGES: Dict[str, str] = {
    "en": "English",
    "es": "Spanish",
    "pt": "Portuguese",
    "fr": "French",
    "de": "German",
    "it": "Italian",
    "ja": "Japanese",
    "ko": "Korean",
    "zh": "Chinese",
    "hi": "Hindi",
    "ar": "Arabic",
    "ru": "Russian",
}

_SENTENCE_END = (".", "!", "?", "…")


def normalize_caption_language(value: Any) -> Optional[str]:
    """Código do idioma da legenda (''en'', ''es''...) ou None quando desligado."""
    if not isinstance(value, str):
        return None
    code = value.strip().lower().replace("_", "-")
    if not code or code in {"original", "off", "none", "source"}:
        return None
    code = code.split("-")[0]
    return code if code in CAPTION_LANGUAGES else None


def language_name(code: str) -> str:
    return CAPTION_LANGUAGES.get(code, code)


def _join_tokens(tokens: Sequence[str]) -> str:
    text = " ".join(t.strip() for t in tokens if t and t.strip())
    for before, after in ((" ,", ","), (" .", "."), (" !", "!"), (" ?", "?"), (" ;", ";"), (" :", ":"), (" n't", "n't")):
        text = text.replace(before, after)
    return text.strip()


def _word_text(word: Dict[str, Any]) -> str:
    return str(word.get("text") or word.get("word") or "").strip()


def _word_bounds_ms(word: Dict[str, Any]) -> tuple[int, int]:
    start = int(float(word.get("start") or 0))
    end = int(float(word.get("end") or start))
    return start, max(end, start)


def build_cues(words: Sequence[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Agrupa palavras em frases (cues) numeradas para pedir a tradução.

    Fecha a cue em pontuação final, pausa longa, muitas palavras, muito tempo ou muito
    texto. Devolve ``[{"number": 1, "indices": [...], "text": "..."}]``.
    """
    cues: List[Dict[str, Any]] = []
    current: List[int] = []
    chars = 0
    cue_start = 0

    def flush() -> None:
        nonlocal current, chars, cue_start
        if current:
            text = _join_tokens([_word_text(words[i]) for i in current])
            if text:
                cues.append({"number": len(cues) + 1, "indices": list(current), "text": text})
        current = []
        chars = 0
        cue_start = 0

    for index, word in enumerate(words):
        text = _word_text(word)
        if not text:
            continue
        start, end = _word_bounds_ms(word)
        if current:
            prev_start, prev_end = _word_bounds_ms(words[current[-1]])
            gap = (start - prev_end) / 1000.0
            duration = (end - cue_start) / 1000.0
            if (
                gap > CUE_PAUSE_SECONDS
                or duration > CUE_MAX_SECONDS
                or len(current) >= CUE_MAX_WORDS
                or chars + 1 + len(text) > CUE_MAX_CHARS
            ):
                flush()
        if not current:
            cue_start = start
        current.append(index)
        chars += len(text) + (1 if chars else 0)
        if text.rstrip('"\'') .endswith(_SENTENCE_END):
            flush()
    flush()
    return cues


def parse_translation_response(
    payload: Any,
    cue_numbers: Sequence[int],
    title_numbers: Sequence[int] = (),
) -> Dict[str, Any]:
    """Lê a resposta do modelo: número da cue -> texto traduzido.

    Aceita lista de textos (numerada pela posição), lista de objetos com ``n``/``id``/``index``
    e texto na chave ``text``. Números fora da faixa ou repetidos são ignorados; cue sem
    tradução fica de fora e o texto original é mantido. Adaptado do AutoClip.
    """
    cue_set = list(cue_numbers)
    title_set = list(title_numbers)
    result: Dict[str, Any] = {
        "cues": {},
        "titles": {},
        "returned": 0,
        "expected": len(cue_set) + len(title_set),
    }
    if not isinstance(payload, dict):
        return result

    def _number(value: Any, fallback: int) -> int:
        if type(value) is int:
            return value
        if isinstance(value, str) and value.strip().isdigit():
            return int(value.strip())
        return fallback

    def _collect(raw: Any, allowed: Sequence[int], target: Dict[int, str]) -> int:
        if not isinstance(raw, list):
            return 0
        returned = 0
        allowed_set = set(allowed)
        for position, item in enumerate(raw, start=1):
            if isinstance(item, str):
                number, text = allowed[position - 1] if position - 1 < len(allowed) else position, item
            elif isinstance(item, dict):
                fallback = allowed[position - 1] if position - 1 < len(allowed) else position
                number = _number(item.get("n", item.get("id", item.get("index"))), fallback)
                text = item.get("text")
            else:
                continue
            if not isinstance(text, str):
                continue
            returned += 1
            if text.strip() and number in allowed_set and number not in target:
                target[number] = text.strip()
        return returned

    if "titles" in payload:
        result["returned"] += _collect(payload.get("titles"), title_set, result["titles"])
    raw_cues = payload.get("cues")
    if not isinstance(raw_cues, list):
        raw_cues = payload.get("subtitles")
    result["returned"] += _collect(raw_cues, cue_set, result["cues"])
    result["complete"] = len(result["cues"]) == len(cue_set) and len(result["titles"]) == len(title_set)
    return result


async def translate_caption_payload(
    target_language: str,
    cues: Sequence[Dict[str, Any]],
    titles: Sequence[Dict[str, Any]] = (),
    *,
    call: Callable[[Dict[str, Any]], Awaitable[Any]],
    attempts: int = 2,
) -> Dict[str, Any]:
    """Pede a tradução das cues (e dos títulos de gancho) por número.

    Uma nova tentativa quando a resposta veio incompleta; fica a melhor resposta e o texto
    original preenche o que faltar. ``call`` recebe o pedido já montado e devolve a resposta
    (dict ou modelo com ``model_dump``).
    """
    request = {
        "target_language": language_name(target_language),
        "cues": [{"n": c["number"], "text": c["text"]} for c in cues],
    }
    if titles:
        request["titles"] = [{"n": t["number"], "text": t["text"]} for t in titles]
    cue_numbers = [c["number"] for c in cues]
    title_numbers = [t["number"] for t in titles]

    best: Optional[Dict[str, Any]] = None
    for attempt in range(1, max(1, attempts) + 1):
        try:
            response = await call(request)
        except Exception as error:  # noqa: BLE001 - sem tradução o vídeo ainda sai
            logger.warning("Tradução da legenda falhou (%s); tentativa %s de %s", type(error).__name__, attempt, attempts)
            continue
        if hasattr(response, "model_dump"):
            response = response.model_dump()
        parsed = parse_translation_response(response, cue_numbers, title_numbers)
        if parsed["complete"]:
            return parsed
        if best is None or len(parsed["cues"]) + len(parsed["titles"]) >= len(best["cues"]) + len(best["titles"]):
            best = parsed
        logger.warning(
            "Tradução incompleta: %s de %s trechos traduzidos (tentativa %s)",
            len(parsed["cues"]) + len(parsed["titles"]),
            parsed["expected"],
            attempt,
        )
    if best is None:
        best = parse_translation_response(None, cue_numbers, title_numbers)
    return best


def spread_translation(
    cue_words: Sequence[Dict[str, Any]], translated_text: str
) -> List[Dict[str, Any]]:
    """Distribui os tokens traduzidos no tempo das palavras originais da cue.

    Cada token recebe uma fatia do tempo da cue proporcional ao seu tamanho (em caracteres),
    então a legenda informa a mesma coisa e termina junto com a fala. Palavras de apoio
    (locutor, confiança) são copiadas da palavra original mais próxima da posição.
    """
    tokens = [token for token in translated_text.split() if token.strip()]
    if not tokens or not cue_words:
        return []
    span_start = _word_bounds_ms(cue_words[0])[0]
    span_end = max(_word_bounds_ms(cue_words[-1])[1], span_start + 40)
    total_weight = sum(max(1, len(token)) for token in tokens)
    total_ms = span_end - span_start

    out: List[Dict[str, Any]] = []
    cursor = span_start
    weights_so_far = 0
    for position, token in enumerate(tokens):
        weights_so_far += max(1, len(token))
        if position == len(tokens) - 1:
            end = span_end
        else:
            end = span_start + int(round(total_ms * weights_so_far / total_weight))
        if end <= cursor:
            end = cursor + 40
        source_index = min(len(cue_words) - 1, position * len(cue_words) // len(tokens))
        source = cue_words[source_index]
        word = {key: value for key, value in source.items() if key not in {"text", "word", "start", "end"}}
        word["text"] = token
        word["start"] = cursor
        word["end"] = end
        out.append(word)
        cursor = end
    if out:
        out[-1]["end"] = max(out[-1]["end"], span_end)
        if out[-1]["end"] <= out[-1]["start"]:
            out[-1]["end"] = out[-1]["start"] + 40
    return out


def apply_translation(
    words: Sequence[Dict[str, Any]],
    cues: Sequence[Dict[str, Any]],
    cue_texts: Dict[int, str],
) -> List[Dict[str, Any]]:
    """Devolve a lista de palavras com o texto traduzido (tempos originais preservados)."""
    replacements: Dict[int, List[Dict[str, Any]]] = {}
    for cue in cues:
        translated = cue_texts.get(cue["number"])
        if not translated:
            continue
        indices = [i for i in cue["indices"] if 0 <= i < len(words)]
        if not indices:
            continue
        spread = spread_translation([words[i] for i in indices], translated)
        if spread:
            replacements[indices[0]] = spread

    out: List[Dict[str, Any]] = []
    skip = set()
    for cue in cues:
        indices = [i for i in cue["indices"] if 0 <= i < len(words)]
        if indices and indices[0] in replacements:
            skip.update(indices[1:])
    for index, word in enumerate(words):
        if index in replacements:
            out.extend(replacements[index])
        elif index not in skip:
            out.append(dict(word))
    return out


def translated_cache_path(video_path: Path, language: str) -> Path:
    return Path(video_path).with_suffix(f".transcript_cache.{language}.json")


def load_translated_words(video_path: Path, language: str) -> Optional[List[Dict[str, Any]]]:
    """Palavras já traduzidas e guardadas para este vídeo, ou None."""
    cache = load_translation_cache(video_path, language)
    words = cache.get("words") if cache else None
    return words if isinstance(words, list) and words else None


def load_translation_cache(video_path: Path, language: str) -> Optional[Dict[str, Any]]:
    path = translated_cache_path(video_path, language)
    try:
        if not path.exists():
            return None
        payload = json.loads(path.read_text(encoding="utf-8"))
    except Exception as error:  # noqa: BLE001 - cache estragado só refaz a tradução
        logger.warning("Cache de legenda traduzida inválido em %s: %s", path, error)
        return None
    return payload if isinstance(payload, dict) else None


def save_translation_cache(video_path: Path, language: str, cache: Dict[str, Any]) -> None:
    path = translated_cache_path(video_path, language)
    payload = {"version": TRANSLATED_CACHE_VERSION, "language": language, **cache}
    try:
        path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    except Exception as error:  # noqa: BLE001 - sem cache a legenda ainda sai nesta rodada
        logger.warning("Não foi possível guardar a legenda traduzida em %s: %s", path, error)


def parse_time_seconds(value: Any) -> Optional[float]:
    """Aceita ''01:23'', ''00:01:23'' ou segundos (número ou texto)."""
    if isinstance(value, (int, float)):
        return float(value)
    if not isinstance(value, str):
        return None
    text = value.strip()
    if not text:
        return None
    try:
        parts = [float(part) for part in text.split(":")]
    except ValueError:
        return None
    seconds = 0.0
    for part in parts:
        seconds = seconds * 60 + part
    return seconds


def _chunks(items: Sequence[Any], size: int) -> List[Sequence[Any]]:
    return [items[i : i + size] for i in range(0, len(items), size)]


async def prepare_caption_translation(
    video_path: Path,
    segments: Sequence[Dict[str, Any]],
    language: str,
    *,
    call: Callable[[Dict[str, Any]], Awaitable[Any]],
    pad_seconds: float = 3.0,
    chunk_size: int = 40,
) -> Dict[str, Any]:
    """Traduz as palavras dos trechos escolhidos e os títulos de gancho.

    Guarda as palavras traduzidas ao lado do cache da transcrição, então a renderização
    (e uma nova tentativa) reaproveita a tradução sem chamar o modelo de novo. Devolve os
    títulos traduzidos por índice do trecho: ``{"titles": {0: "..."}}``.
    """
    from .media.transcription import load_cached_transcript_data

    transcript = load_cached_transcript_data(Path(video_path)) or {}
    all_words = [w for w in transcript.get("words") or [] if _word_text(w)]
    if not all_words:
        return {"titles": {}}

    ranges_ms: List[tuple[int, int]] = []
    for segment in segments:
        start = parse_time_seconds(segment.get("start_time"))
        end = parse_time_seconds(segment.get("end_time"))
        if start is None or end is None or end <= start:
            continue
        lo = max(0, int(round((start - pad_seconds) * 1000)))
        hi = int(round((end + pad_seconds) * 1000))
        ranges_ms.append((lo, hi))
    if not ranges_ms:
        return {"titles": {}}

    selected = [
        word
        for word in all_words
        if any(_word_bounds_ms(word)[0] < hi and _word_bounds_ms(word)[1] > lo for lo, hi in ranges_ms)
    ]
    if not selected:
        return {"titles": {}}

    cues = build_cues(selected)
    cache = load_translation_cache(Path(video_path), language) or {}
    cached_cues = {
        (c.get("start"), c.get("end"), c.get("text")): c.get("translated")
        for c in cache.get("cues") or []
        if isinstance(c, dict) and c.get("translated")
    }
    cached_titles = {
        k: v for k, v in (cache.get("titles") or {}).items() if isinstance(k, str) and isinstance(v, str)
    }

    def _cue_key(cue: Dict[str, Any]) -> tuple[int, int, str]:
        indices = cue["indices"]
        return (
            _word_bounds_ms(selected[indices[0]])[0],
            _word_bounds_ms(selected[indices[-1]])[1],
            cue["text"],
        )

    aligned: Dict[int, str] = {}
    pending: List[Dict[str, Any]] = []
    for cue in cues:
        cached = cached_cues.get(_cue_key(cue))
        if cached:
            aligned[cue["number"]] = cached
        else:
            pending.append(cue)

    pending_titles: List[Dict[str, Any]] = []
    titles_aligned: Dict[int, str] = {}
    for index, segment in enumerate(segments):
        title = segment.get("hook_title")
        if not isinstance(title, str) or not title.strip():
            continue
        cached = cached_titles.get(title.strip())
        if cached:
            titles_aligned[index] = cached
        else:
            pending_titles.append({"number": index + 1, "text": title.strip()})

    pending = [cue for cue in pending if cue["number"] not in aligned]
    for position, chunk in enumerate(_chunks(pending, chunk_size)):
        chunk_titles = pending_titles if position == 0 else []
        parsed = await translate_caption_payload(language, chunk, chunk_titles, call=call)
        aligned.update(parsed["cues"])
        titles_aligned.update({number - 1: text for number, text in parsed["titles"].items()})
    if not pending and pending_titles:
        parsed = await translate_caption_payload(language, [], pending_titles, call=call)
        titles_aligned.update({number - 1: text for number, text in parsed["titles"].items()})

    if not aligned and not titles_aligned:
        return {"titles": {}}

    translated_selected = apply_translation(selected, cues, aligned)
    merged = merge_translated_words(all_words, translated_selected, ranges_ms)

    for cue in cues:
        text = aligned.get(cue["number"])
        if text:
            start, end, source = _cue_key(cue)
            cached_cues[(start, end, source)] = text
    for index, text in titles_aligned.items():
        source = segments[index].get("hook_title")
        if isinstance(source, str) and source.strip():
            cached_titles[source.strip()] = text

    save_translation_cache(
        Path(video_path),
        language,
        {
            "words": merged,
            "cues": [
                {"start": key[0], "end": key[1], "text": key[2], "translated": value}
                for key, value in cached_cues.items()
            ],
            "titles": cached_titles,
        },
    )
    return {"titles": {index: text for index, text in titles_aligned.items() if text}}


async def translate_caption_segments(
    video_path: Path,
    segments: Sequence[Dict[str, Any]],
    language: str,
    *,
    call: Callable[[Dict[str, Any]], Awaitable[Any]],
) -> int:
    """Traduz as falas dos trechos e troca o ``hook_title`` pelo título traduzido.

    Devolve quantos títulos de gancho foram traduzidos (0 quando não há o que traduzir).
    """
    result = await prepare_caption_translation(video_path, segments, language, call=call)
    titles = result.get("titles") or {}
    for index, title in titles.items():
        if 0 <= index < len(segments) and isinstance(segments[index], dict) and title:
            segments[index]["hook_title"] = title
    return len(titles)


def merge_translated_words(
    source_words: Sequence[Dict[str, Any]],
    translated_words: Sequence[Dict[str, Any]],
    covered_ranges_ms: Sequence[tuple[int, int]],
) -> List[Dict[str, Any]]:
    """Palavras do vídeo com a tradução onde ela existe e o texto original no resto."""
    def _inside(word: Dict[str, Any]) -> bool:
        # Mesmo critério da seleção (sobreposição), para não sobrar nem faltar palavra.
        start, end = _word_bounds_ms(word)
        return any(start < hi and end > lo for lo, hi in covered_ranges_ms)

    usable = [w for w in translated_words if _word_text(w)]
    out: List[Dict[str, Any]] = []
    for word in source_words:
        if _inside(word):
            continue
        out.append(dict(word))
    out.extend(dict(w) for w in usable)
    out.sort(key=lambda w: _word_bounds_ms(w)[0])
    return out
