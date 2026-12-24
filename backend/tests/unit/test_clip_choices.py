"""Duração e quantidade escolhidas pelo membro (ideia das configurações do AutoClip)."""

from types import SimpleNamespace
from unittest.mock import AsyncMock

from src import ai
from src.api.routes.tasks import _merge_task_source_metadata
from src.services.task_service import TaskService


def _label(seconds: int) -> str:
    minutes, secs = divmod(seconds, 60)
    return f"{minutes:02d}:{secs:02d}"


def _transcript(minutes: int) -> str:
    return "\n".join(
        f"[{_label(start)} - {_label(start + 10)}] Speaker A: Line at {start} seconds is here."
        for start in range(0, minutes * 60, 10)
    )


def _segment(start: str, end: str, score: int = 60) -> ai.TranscriptSegment:
    quarter = score // 4
    return ai.TranscriptSegment(
        start_time=start,
        end_time=end,
        text="Some useful words here.",
        virality=ai.ViralityAnalysis(
            hook_score=quarter, engagement_score=quarter,
            value_score=quarter, shareability_score=score - 3 * quarter,
            total_score=score,
        ),
    )


def test_normalize_clip_count_aceita_de_um_ate_o_teto():
    assert ai.normalize_clip_count(5) == 5
    assert ai.normalize_clip_count(" 3 ") == 3
    assert ai.normalize_clip_count(0) is None
    assert ai.normalize_clip_count(-2) is None
    assert ai.normalize_clip_count(None) is None
    assert ai.normalize_clip_count(True) is None
    assert ai.normalize_clip_count("muitos") is None
    assert ai.normalize_clip_count(99) == ai.MAX_FINAL_CLIPS


def test_normalize_clip_length_aceita_so_os_tamanhos_conhecidos():
    assert ai.normalize_clip_length("curto") == "curto"
    assert ai.normalize_clip_length(" LONGO ") == "longo"
    assert ai.normalize_clip_length("padrao") == "padrao"
    assert ai.normalize_clip_length("gigante") is None
    assert ai.normalize_clip_length(None) is None


def test_prompt_sem_escolha_fica_igual_ao_de_sempre():
    prompt = ai.build_transcript_analysis_prompt(_transcript(3))

    assert "Choose 2-5 segments total." in prompt
    assert "MEMBER'S LENGTH" not in prompt
    assert "clips for the whole video" not in prompt


def test_prompt_usa_a_quantidade_e_a_duracao_escolhidas():
    prompt = ai.build_transcript_analysis_prompt(
        _transcript(3), clip_count=7, clip_length="curto"
    )

    assert "Choose 7 segments total." in prompt
    assert "MEMBER'S LENGTH: aim for 15-25 second clips" in prompt
    # Regras de saída continuam intactas.
    assert "Critical accuracy requirements:" in prompt


def test_prompt_de_janela_avisa_a_quantidade_total():
    prompt = ai.build_transcript_analysis_prompt(
        _transcript(3), window=(0, 120), clip_count=10
    )

    assert "Choose 3-5 segments total." in prompt
    assert "about 10 clips for the whole video" in prompt


async def test_entrada_da_analise_aceita_o_pedido_e_as_escolhas(monkeypatch):
    def window_analysis(prompt: str):
        first_line = prompt.split("Transcript:")[1].splitlines()[1]
        start = 600 if first_line.startswith("[10:00") else 0
        return SimpleNamespace(output=ai.TranscriptAnalysis(
            most_relevant_segments=[_segment(_label(start + 30), _label(start + 60))],
            summary="s", key_topics=[],
        ))

    agent = SimpleNamespace(run=AsyncMock(side_effect=window_analysis))
    rerank_prompts: list[str] = []

    def rerank(prompt: str):
        rerank_prompts.append(prompt)
        return SimpleNamespace(output=ai.CandidateRanking(ranking=[
            ai.RankedCandidate(candidate_id=i, score=90 - i)
            for i in reversed(range(prompt.count("candidate_id:")))
        ]))

    monkeypatch.setattr(ai, "get_transcript_agent", lambda: agent)
    monkeypatch.setattr(ai, "get_rerank_agent", lambda: SimpleNamespace(run=AsyncMock(side_effect=rerank)))

    # 10 + 20 min no 30 min: a análise é em janelas e o pedido precisa chegar até lá.
    result = await ai.get_most_relevant_parts_by_transcript(
        _transcript(30),
        clip_focus="o trecho sobre preço",
        clip_count=1,
        clip_length="longo",
    )

    prompts = [call.args[0] for call in agent.run.await_args_list]
    assert all("o trecho sobre preço" in prompt for prompt in prompts)
    assert all("40-60 second clips" in prompt for prompt in prompts)
    assert "o trecho sobre preço" in rerank_prompts[0]
    # A quantidade escolhida corta o resultado, mesmo vindo de duas janelas.
    assert len(result.most_relevant_segments) == 1


def test_chave_de_cache_separa_quantidade_e_duracao():
    base = TaskService._build_cache_key("https://youtu.be/x", "youtube", "fast")
    standard = TaskService._build_cache_key("https://youtu.be/x", "youtube", "fast", None, None, "padrao")
    three = TaskService._build_cache_key("https://youtu.be/x", "youtube", "fast", None, 3)
    short = TaskService._build_cache_key("https://youtu.be/x", "youtube", "fast", None, None, "curto")

    assert base == standard
    assert three != base and short != base and three != short


def test_metadados_guardam_quantidade_e_duracao_sem_apagar_o_resto():
    saved = _merge_task_source_metadata(
        {"url": "https://youtu.be/x", "add_hook_title": True},
        clip_count="4", clip_length="curto",
    )
    assert saved["clip_count"] == 4 and saved["clip_length"] == "curto"
    assert saved["add_hook_title"] is True

    cleared = _merge_task_source_metadata(saved, clip_count=None, clip_length="padrao")
    assert "clip_count" not in cleared and "clip_length" not in cleared
    assert cleared["url"] == "https://youtu.be/x"
