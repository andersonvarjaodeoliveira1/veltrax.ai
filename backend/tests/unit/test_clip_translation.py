"""Legenda traduzida: cues numeradas, tempo preservado e cache reutilizado.

O algoritmo veio do AutoClip (MIT) — ver CREDITS.md e backend/src/clip_translation.py.
"""

import asyncio
import json

from src.clip_translation import (
    apply_translation,
    build_cues,
    load_translated_words,
    merge_translated_words,
    normalize_caption_language,
    parse_translation_response,
    spread_translation,
    translate_caption_payload,
    translate_caption_segments,
)


def _words():
    return [
        {"text": "Olá", "start": 0, "end": 400, "speaker": "A"},
        {"text": "pessoal.", "start": 420, "end": 900, "speaker": "A"},
        {"text": "Hoje", "start": 5000, "end": 5300, "speaker": "B"},
        {"text": "falamos", "start": 5320, "end": 5800, "speaker": "B"},
        {"text": "de", "start": 5820, "end": 6000, "speaker": "B"},
        {"text": "preço.", "start": 6020, "end": 6600, "speaker": "B"},
    ]


def test_normalize_caption_language():
    assert normalize_caption_language("EN-us") == "en"
    assert normalize_caption_language(" pt_BR ") == "pt"
    assert normalize_caption_language("original") is None
    assert normalize_caption_language("") is None
    assert normalize_caption_language("xx") is None


def test_build_cues_splits_on_sentence_and_pause():
    cues = build_cues(_words())
    assert [c["number"] for c in cues] == [1, 2]
    assert [c["indices"] for c in cues] == [[0, 1], [2, 3, 4, 5]]
    assert cues[0]["text"] == "Olá pessoal."
    assert cues[1]["text"] == "Hoje falamos de preço."


def test_parse_translation_response_accepts_lists_and_ignores_unknown():
    payload = {
        "cues": [{"n": 1, "text": " Hello "}, {"n": 9, "text": "Fora"}, {"n": 2, "text": ""}],
        "titles": [{"n": 1, "text": "Hello everyone"}],
    }
    parsed = parse_translation_response(payload, [1, 2], [1])
    assert parsed["cues"] == {1: "Hello"}
    assert parsed["titles"] == {1: "Hello everyone"}
    assert parsed["complete"] is False  # cue 2 veio vazia

    by_position = parse_translation_response({"cues": ["Olá", "Hoje"]}, [1, 2])
    assert by_position["cues"] == {1: "Olá", 2: "Hoje"}
    assert by_position["complete"] is True


def test_translate_payload_retries_when_incomplete():
    calls = []

    async def fake_call(request):
        calls.append(request)
        if len(calls) == 1:
            return {"cues": [{"n": 1, "text": "Hello"}]}
        return {"cues": [{"n": 1, "text": "Hello"}, {"n": 2, "text": "Today we talk about price."}]}

    cues = [{"number": 1, "text": "Olá pessoal."}, {"number": 2, "text": "Hoje falamos de preço."}]
    parsed = asyncio.run(translate_caption_payload("en", cues, call=fake_call))
    assert len(calls) == 2
    assert calls[0]["target_language"] == "English"
    assert parsed["complete"] is True
    assert parsed["cues"][2] == "Today we talk about price."


def test_translate_payload_survives_model_failure():
    async def failing_call(_request):
        raise RuntimeError("sem chave")

    cues = [{"number": 1, "text": "Olá pessoal."}]
    parsed = asyncio.run(translate_caption_payload("en", cues, call=failing_call))
    assert parsed["cues"] == {}


def test_spread_translation_keeps_window_and_order():
    cue_words = _words()[:2]
    out = spread_translation(cue_words, "Hello everyone")
    assert [w["text"] for w in out] == ["Hello", "everyone"]
    assert out[0]["start"] == 0
    assert out[-1]["end"] == 900
    assert all(out[i]["end"] <= out[i + 1]["start"] for i in range(len(out) - 1))
    assert out[0]["speaker"] == "A"


def test_apply_translation_replaces_only_translated_cues():
    words = _words()
    cues = build_cues(words)
    out = apply_translation(words, cues, {1: "Hello everyone"})
    texts = [w["text"] for w in out]
    assert texts[:2] == ["Hello", "everyone"]
    # A segunda cue não foi traduzida e continua igual.
    assert texts[2:] == ["Hoje", "falamos", "de", "preço."]
    assert all(out[i]["end"] <= out[i + 1]["start"] for i in range(len(out) - 1))


def test_merge_translated_words_does_not_duplicate():
    source = _words()
    translated = [{"text": "Hello", "start": 0, "end": 400}, {"text": "everyone", "start": 400, "end": 900}]
    merged = merge_translated_words(source, translated, [(0, 1000)])
    assert [w["text"] for w in merged] == ["Hello", "everyone", "Hoje", "falamos", "de", "preço."]
    starts = [w["start"] for w in merged]
    assert starts == sorted(starts)


def _write_transcript(video_path, words):
    payload = {
        "version": 4,
        "words": words,
        "utterances": [],
        "text": " ".join(w["text"] for w in words),
        "language_code": "pt",
    }
    video_path.with_suffix(".transcript_cache.json").write_text(json.dumps(payload), encoding="utf-8")


def test_prepare_translation_caches_words_and_titles(tmp_path):
    video = tmp_path / "aula.mp4"
    _write_transcript(video, _words())
    segments = [{"start_time": "00:00", "end_time": "00:07", "hook_title": "Olá pessoal"}]
    calls = []

    async def fake_call(request):
        calls.append(request)
        numbers = [c["n"] for c in request["cues"]]
        texts = {1: "Hello everyone", 2: "Today we talk about price."}
        return {
            "cues": [{"n": n, "text": texts[n]} for n in numbers],
            "titles": [{"n": 1, "text": "Hello everyone"}],
        }

    count = asyncio.run(translate_caption_segments(video, segments, "en", call=fake_call))
    assert count == 1
    assert segments[0]["hook_title"] == "Hello everyone"
    assert len(calls) == 1

    translated = load_translated_words(video, "en")
    assert translated is not None
    texts = [w["text"] for w in translated]
    assert texts[0] == "Hello"
    assert "price." in texts
    assert translated[-1]["end"] == 6600

    # Segunda rodada: cache resolve tudo, sem chamar o modelo de novo.
    segments_again = [{"start_time": "00:00", "end_time": "00:07", "hook_title": "Olá pessoal"}]
    count_again = asyncio.run(translate_caption_segments(video, segments_again, "en", call=fake_call))
    assert count_again == 1
    assert segments_again[0]["hook_title"] == "Hello everyone"
    assert len(calls) == 1
