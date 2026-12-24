"""Recortar por comando: o pedido do membro ("só o trecho sobre preço") muda a escolha dos trechos."""

from src.ai import (
    CLIP_FOCUS_MAX_CHARS,
    build_candidate_rerank_prompt,
    build_transcript_analysis_prompt,
    normalize_clip_focus,
)
from src.ai import TranscriptSegment
from src.api.routes.tasks import _merge_task_source_metadata
from src.services.task_service import TaskService

TRANSCRIPT = "[0:00 - 0:10] Hoje a gente vai falar de preço.\n[0:10 - 0:30] O plano custa trinta reais por mês."


def _segment():
    return TranscriptSegment(
        start_time="0:10",
        end_time="0:30",
        text="O plano custa trinta reais por mês.",
        relevance_score=8,
        reason="explica o preço",
        hook_title="Quanto custa",
    )


def test_normalize_clip_focus_limpa_espacos_e_ignora_vazio():
    assert normalize_clip_focus("  o trecho   sobre preço \n") == "o trecho sobre preço"
    assert normalize_clip_focus("") is None
    assert normalize_clip_focus("   \n ") is None
    assert normalize_clip_focus(None) is None
    assert normalize_clip_focus(123) is None


def test_normalize_clip_focus_corta_no_teto_de_caracteres():
    focus = normalize_clip_focus("a" * (CLIP_FOCUS_MAX_CHARS + 50))
    assert len(focus) == CLIP_FOCUS_MAX_CHARS


def test_prompt_de_analise_traz_o_pedido_do_membro():
    prompt = build_transcript_analysis_prompt(TRANSCRIPT, clip_focus="o trecho sobre preço")

    assert "MEMBER'S BRIEF" in prompt
    assert '"o trecho sobre preço"' in prompt
    # O pedido é tema, não regra nova: as regras de saída continuam no prompt.
    assert "Critical accuracy requirements:" in prompt
    assert "JSON" in prompt


def test_prompt_de_analise_sem_pedido_fica_igual_ao_de_antes():
    prompt = build_transcript_analysis_prompt(TRANSCRIPT)

    assert "MEMBER'S BRIEF" not in prompt


def test_prompt_de_rerank_usa_o_pedido_quando_existe():
    with_focus = build_candidate_rerank_prompt([_segment()], clip_focus="o trecho sobre preço")
    without_focus = build_candidate_rerank_prompt([_segment()])

    assert "o trecho sobre preço" in with_focus
    assert "o trecho sobre preço" not in without_focus


def test_chave_de_cache_separa_analise_com_e_sem_pedido():
    base = TaskService._build_cache_key("https://youtu.be/x", "youtube", "fast")
    same = TaskService._build_cache_key("https://youtu.be/x", "youtube", "fast", "   ")
    focused = TaskService._build_cache_key("https://youtu.be/x", "youtube", "fast", "o trecho sobre preço")
    other = TaskService._build_cache_key("https://youtu.be/x", "youtube", "fast", "a parte sobre contrato")

    assert base == same
    assert focused != base
    assert focused != other


def test_metadados_guardam_e_limpam_o_pedido_sem_apagar_o_resto():
    saved = _merge_task_source_metadata(
        {"url": "https://youtu.be/x", "add_hook_title": True, "cut_long_pauses": True},
        clip_focus="  o trecho sobre preço  ",
    )
    assert saved["clip_focus"] == "o trecho sobre preço"
    assert saved["cut_long_pauses"] is True

    # Sem o parâmetro, o que estava guardado continua (a tela de opções não apaga o pedido).
    untouched = _merge_task_source_metadata(saved, output_format="vertical")
    assert untouched["clip_focus"] == "o trecho sobre preço"

    # String vazia limpa o pedido.
    cleared = _merge_task_source_metadata(saved, clip_focus="")
    assert "clip_focus" not in cleared
