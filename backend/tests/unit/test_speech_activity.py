"""Legenda atrasada com a chave do Gemini (reclamação de um membro em 04/12).

O Gemini marca o tempo por frase, com folga. O ajuste usa o próprio áudio: o começo de cada frase vai para o
ponto em que a fala recomeça depois de uma pausa, e as palavras são repartidas só no tempo em que há som.
"""
import json
import random
import shutil
from pathlib import Path

import httpx
import numpy as np
import pytest

from src.media import member_transcription as mt
from src.media import speech_activity as sa

RATE = sa.SAMPLE_RATE


def audio_with_speech(spans, total, noise=20, level=4000, seed=1):
    """Chiado de fundo com "fala" (ruído forte) nos trechos pedidos."""
    rng = np.random.default_rng(seed)
    samples = rng.normal(0, noise, int(total * RATE)).astype(np.float32)
    for start, end in spans:
        a, b = int(start * RATE), int(end * RATE)
        samples[a:b] += rng.normal(0, level, b - a)
    return np.clip(samples, -32767, 32767).astype(np.int16)


def intervals_of(spans, total, **kwargs):
    return sa.intervals_from_envelope(sa.envelope_db(audio_with_speech(spans, total, **kwargs)))


# --- Do áudio aos trechos de fala ------------------------------------------------------------------------------------
def test_acha_os_trechos_de_fala_e_ignora_o_espaco_entre_palavras():
    # Duas falas separadas por uma pausa de 0,8 s; dentro da primeira há um espaço de 0,1 s entre palavras.
    found = intervals_of([(1.0, 1.6), (1.7, 2.5), (3.3, 4.4)], total=6.0)
    assert len(found) == 2
    assert found[0] == pytest.approx((1.0, 2.5), abs=0.05)
    assert found[1] == pytest.approx((3.3, 4.4), abs=0.05)


def test_estalo_curto_nao_conta_como_fala():
    found = intervals_of([(1.0, 2.0), (3.0, 3.03), (4.0, 5.0)], total=6.0)
    assert [round(a) for a, _ in found] == [1, 4]


@pytest.mark.parametrize("spans,kwargs", [
    ([(0.0, 10.0)], {}),  # som o tempo todo: não há pausa para medir
    ([], {}),  # só chiado
    ([(1.0, 2.0), (4.0, 5.0)], {"noise": 2500}),  # música ou ruído alto por baixo da fala
])
def test_audio_sem_pausa_clara_nao_da_medida(spans, kwargs):
    assert intervals_of(spans, total=10.0, **kwargs) is None


def test_arquivo_que_nao_e_audio_segue_sem_o_ajuste(tmp_path):
    broken = tmp_path / "nada.mp3"
    broken.write_bytes(b"ID3" + b"\x00" * 64)
    assert sa.load_intervals(broken, tmp_path) is None
    assert not list(tmp_path.glob("*.raw"))


@pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="precisa do ffmpeg")
def test_mede_a_fala_do_audio_de_exemplo_de_verdade(tmp_path):
    found = sa.load_intervals(Path(mt.__file__).with_name("selftest.mp3"), tmp_path)
    assert found and found[0][0] < 1.0 and 5.0 < found[-1][1] < 6.3
    assert not list(tmp_path.glob("*.raw"))


# --- Começo e fim da frase -------------------------------------------------------------------------------------------
SPEECH = [(1.0, 3.0), (3.8, 6.0), (7.0, 9.0)]


def test_frase_marcada_atrasada_volta_para_onde_a_fala_recomeca():
    assert sa.snap_start(4.4, SPEECH, earliest=1.2, previous=(1.0, 3.2, "curta")) == 3.8


def test_frase_marcada_no_silencio_vai_para_o_recomeco_seguinte():
    assert sa.snap_start(3.5, SPEECH, earliest=1.2, previous=(1.0, 3.2, "curta")) == 3.8


def test_frase_no_meio_de_uma_fala_longa_sem_pausa_perto_fica_onde_esta():
    assert sa.snap_start(5.2, SPEECH, earliest=1.2, previous=None) == 5.2


def test_nao_rouba_o_recomeco_que_ainda_e_da_frase_anterior():
    # A frase anterior é longa e só teve 0,3 s de fala antes do recomeço em 3,8 s: esse recomeço é dela.
    longa = "esta frase anterior precisa de bem mais tempo do que isso para ser falada inteira"
    assert sa.snap_start(4.4, SPEECH, earliest=2.9, previous=(2.7, 4.3, longa)) == 4.4


def test_fim_da_frase_vai_para_o_silencio_mais_proximo():
    assert sa.snap_end(6.5, SPEECH, start=3.8, latest=7.0) == 6.0
    # Sem silêncio por perto, só não passa do começo da frase seguinte.
    assert sa.snap_end(5.0, SPEECH, start=3.8, latest=4.6) == 4.6


def test_fim_nao_encurta_a_frase_jogando_fora_fala_dela():
    # Pausa no meio da frase (5,0 a 5,4 s): o fim marcado em 5,7 s não volta para 5,0 s.
    speech = [(3.8, 5.0), (5.4, 9.0)]
    assert sa.snap_end(5.7, speech, start=3.8, latest=9.0) == 5.7


# --- Palavras dentro da frase ----------------------------------------------------------------------------------------
def test_palavras_nao_acendem_no_meio_de_uma_pausa():
    # Fala de 10,0 a 11,0 s, pausa, fala de 12,0 a 13,0 s: quatro palavras iguais, duas em cada trecho.
    words = sa.spread_words("aaaa bbbb cccc dddd", 10.0, 13.0, [(10.0, 11.0), (12.0, 13.0)])
    assert [w[0] for w in words] == ["aaaa", "bbbb", "cccc", "dddd"]
    assert [w[1] for w in words] == pytest.approx([10.0, 10.5, 12.0, 12.5], abs=0.01)
    assert words[1][2] == pytest.approx(11.0, abs=0.01)  # a segunda termina antes da pausa
    assert all(not 11.0 < start < 12.0 for _, start, _ in words)


def test_frase_com_silencio_no_fim_nao_estica_as_palavras():
    # O Gemini marcou a frase até 14 s, mas a fala acaba em 11 s. Antes a última palavra só acendia em 12,7 s.
    words = sa.spread_words("aaaa bbbb cccc", 10.0, 14.0, [(10.0, 11.0)])
    assert words[-1][1] < 11.0


def test_sem_medida_de_fala_reparte_pelo_tempo_todo_como_antes():
    assert sa.spread_words("aaaa bbbb", 10.0, 12.0) == [("aaaa", 10.0, 11.0), ("bbbb", 11.0, 12.0)]
    assert sa.spread_words("aaaa bbbb", 10.0, 12.0, [(20.0, 21.0)]) == [("aaaa", 10.0, 11.0), ("bbbb", 11.0, 12.0)]
    assert sa.spread_words("   ", 1.0, 2.0) == []


# --- Atraso de uma região inteira ------------------------------------------------------------------------------------
def talk(seed, count=30):
    """Frases com palavras de tempo conhecido, separadas por pausas."""
    rng = random.Random(seed)
    moment, phrases = 0.6, []
    for _ in range(count):
        words = []
        for _ in range(rng.randint(4, 10)):
            length = rng.randint(2, 9)
            duration = 0.06 * length + rng.uniform(0.02, 0.08)
            words.append(("x" * length, moment, moment + duration))
            moment += duration + rng.uniform(0.02, 0.07)
        phrases.append(words)
        moment += rng.uniform(0.35, 1.2)
    return phrases, moment + 1.0


def marked_by_gemini(truth, total, *, late=0.0, drift=0.0, noise=0.2, seed=7):
    rng = random.Random(seed)
    out = []
    for words in truth:
        shift = late + drift * words[0][1] / total
        start = max(0.0, words[0][1] + shift + rng.uniform(-noise, noise))
        out.append((start, words[-1][2] + shift + rng.uniform(0.0, 0.5), " ".join(w for w, _, _ in words)))
    return out


def word_errors(truth, refined):
    return [got[1] - real for words, phrase in zip(truth, refined) for (_, real, _), got in zip(words, phrase["words"])]


def old_word_errors(truth, phrases, total):
    errors, previous_end = [], 0.0
    for words, (start, end, text) in zip(truth, phrases):
        start = min(max(start, previous_end), total - 0.2)
        end = min(max(end, start + 0.2), total)
        previous_end = end
        errors += [got["start"] - real for (_, real, _), got in zip(words, mt._spread_words(text, start, end))]
    return errors


@pytest.mark.parametrize("late,drift", [(0.6, 0.0), (1.4, 0.0), (-0.4, 0.0), (0.0, 2.0)])
def test_atraso_do_gemini_some_e_a_palavra_acende_na_hora(late, drift):
    truth, total = talk(seed=3)
    intervals = intervals_of([(w[1], w[2]) for words in truth for w in words], total)
    phrases = marked_by_gemini(truth, total, late=late, drift=drift)

    refined, stats = sa.refine_phrases(phrases, intervals, total)

    before = sorted(abs(e) for e in old_word_errors(truth, phrases, total))
    after = sorted(abs(e) for e in word_errors(truth, refined))
    assert after[len(after) // 2] < 0.12  # metade das palavras a menos de 0,12 s do som
    assert after[len(after) // 2] < before[len(before) // 2] / 3
    assert sum(e > 0.3 for e in after) < len(after) * 0.2
    assert stats["phrases"] == len(phrases) and stats["moved"] > len(phrases) // 2
    starts = [p["start"] for p in refined]
    assert starts == sorted(starts) and all(p["end"] > p["start"] for p in refined)
    assert all(b[1] >= a[1] for p in refined for a, b in zip(p["words"], p["words"][1:]))


def test_tempo_que_ja_vinha_certo_nao_e_estragado():
    truth, total = talk(seed=5)
    intervals = intervals_of([(w[1], w[2]) for words in truth for w in words], total)
    phrases = marked_by_gemini(truth, total, noise=0.02)

    assert max(abs(b) for b in sa.estimate_bias(phrases, intervals)) == 0.0
    refined, _ = sa.refine_phrases(phrases, intervals, total)
    errors = sorted(abs(e) for e in word_errors(truth, refined))
    assert errors[len(errors) // 2] < 0.06 and errors[int(len(errors) * 0.9)] < 0.2


def test_mede_o_atraso_constante_de_uma_regiao():
    truth, total = talk(seed=9)
    intervals = intervals_of([(w[1], w[2]) for words in truth for w in words], total)
    biases = sa.estimate_bias(marked_by_gemini(truth, total, late=1.2, noise=0.15), intervals)
    assert all(-1.45 <= bias <= -0.95 for bias in biases)


def test_poucas_frases_nao_arriscam_medir_atraso():
    assert sa.estimate_bias([(1.0, 2.0, "a"), (3.0, 4.0, "b")], SPEECH) == [0.0, 0.0]


# --- Na transcrição do Gemini ----------------------------------------------------------------------------------------
def gemini_ok(phrases):
    return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": json.dumps(phrases)}]}}]})


@pytest.fixture()
def audio(tmp_path, monkeypatch):
    path = tmp_path / "audio.mp3"
    path.write_bytes(b"ID3" + b"\x00" * 64)
    monkeypatch.setattr(mt, "ffprobe_duration", lambda p: 60.0)
    return path


def test_legenda_do_gemini_usa_o_audio_e_soma_o_tempo_do_pedaco(audio, tmp_path, monkeypatch, caplog):
    monkeypatch.setattr(mt, "split_audio", lambda audio_path, chunk, workdir: [(audio_path, 480.0)])
    monkeypatch.setattr(mt, "load_intervals", lambda part, workdir: [(1.0, 3.0), (3.8, 6.0), (7.0, 9.0)])
    # O Gemini marcou a segunda frase 0,6 s atrasada e esticou a primeira até o começo dela.
    post = lambda url, **kwargs: gemini_ok([{"start": 1.0, "end": 4.4, "text": "olha só isso aqui"}, {"start": 4.4, "end": 6.5, "text": "funciona muito bem"}])

    with caplog.at_level("INFO"):
        result = mt.transcribe_gemini("chave-g", audio, None, tmp_path, post)

    one, two = result["segments"]
    assert (one["start"], one["end"]) == (481.0, 483.0)
    assert (two["start"], two["end"]) == (483.8, 486.0)
    assert two["words"][0] == {"word": "funciona", "start": 483.8, "end": pytest.approx(484.84, abs=0.02), "probability": 0.7}
    assert one["words"][-1]["end"] == pytest.approx(483.0, abs=0.01)  # nada da primeira frase acende na pausa
    assert result["timing"][0]["moved"] == 1 and result["timing"][0]["offset"] == 480.0
    assert "acertada pelo áudio" in caplog.text


def test_sem_medida_do_audio_vale_o_tempo_do_gemini(audio, tmp_path, monkeypatch):
    monkeypatch.setattr(mt, "split_audio", lambda audio_path, chunk, workdir: [(audio_path, 0.0)])
    monkeypatch.setattr(mt, "load_intervals", lambda part, workdir: None)
    post = lambda url, **kwargs: gemini_ok([{"start": 1.0, "end": 3.0, "text": "olha só isso"}])
    result = mt.transcribe_gemini("chave-g", audio, None, tmp_path, post)
    assert (result["segments"][0]["start"], result["segments"][0]["end"]) == (1.0, 3.0)
    assert result["timing"] == []


def test_sem_medida_do_audio_a_frase_nao_carrega_o_silencio_que_vem_depois(audio, tmp_path, monkeypatch):
    # Jogo ou música por baixo da fala: não dá para medir as pausas. O Gemini marcou a frase até o começo da
    # seguinte, 20 s depois; a última palavra acendia só aos 14 s.
    monkeypatch.setattr(mt, "split_audio", lambda audio_path, chunk, workdir: [(audio_path, 0.0)])
    monkeypatch.setattr(mt, "load_intervals", lambda part, workdir: None)
    post = lambda url, **kwargs: gemini_ok([{"start": 1.0, "end": 21.0, "text": "olha só isso"}, {"start": 21.0, "end": 23.0, "text": "funciona"}])
    one, two = mt.transcribe_gemini("chave-g", audio, None, tmp_path, post)["segments"]
    assert one["words"][-1]["start"] < 3.0 and one["end"] < 4.0
    assert two["start"] == 21.0


def test_falha_no_ajuste_nao_derruba_a_transcricao(audio, tmp_path, monkeypatch):
    monkeypatch.setattr(mt, "split_audio", lambda audio_path, chunk, workdir: [(audio_path, 0.0)])
    monkeypatch.setattr(mt, "load_intervals", lambda part, workdir: [(1.0, 3.0)])
    monkeypatch.setattr(mt, "refine_phrases", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("quebrou")))
    post = lambda url, **kwargs: gemini_ok([{"start": 1.0, "end": 3.0, "text": "olha só isso"}])
    result = mt.transcribe_gemini("chave-g", audio, None, tmp_path, post)
    assert [w["word"] for w in result["segments"][0]["words"]] == ["olha", "só", "isso"]
