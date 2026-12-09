"""Modelar pelo vídeo: a IA lê quadros do vídeo modelo e o membro escolhe trocar só a pessoa ou só o cenário."""
import pytest

from src.api.routes import clone_plan
from src.api.routes.clone_plan import _context, _lock_to_model, _visual_block, _visual_in, stage_variations

VISUAL = {
    "gender": "woman",
    "person": "woman in her early 30s, long dark hair in a ponytail, light skin, slim",
    "outfit": "plain crew-neck t-shirt",
    "outfit_color": "white",
    "setting": "small bright kitchen, white tiles, wooden counter with a blender and a bowl of fruit, daylight from a window on the left",
    "framing": "handheld selfie, close-up from the chest up, phone slightly above eye level",
    "action": "she looks at the camera, lifts a glass jar toward the lens, points at it, then smiles and nods",
    "style": "raw phone UGC, energetic, no text on screen",
    "setting_pt": "cozinha pequena e clara, com liquidificador na bancada",
    "framing_pt": "selfie com o celular na mão, do peito para cima",
    "action_pt": "olha para a câmera, levanta um pote de vidro, aponta para ele e sorri",
    "person_pt": "mulher de uns 30 anos, cabelo escuro preso, camiseta branca",
}
SCENES = [{"what": "Mostra o pote", "line": "Olha isso aqui."}, {"what": "Chama para comentar", "line": "Comente QUERO."}]


def ctx(**extra):
    return _context({"reference": "x" * 40, "visual": VISUAL, "count": 3, **extra})


def items():
    return [{"title": "A", "avatar": "Ana", "look": "woman in her 40s, short blond hair, red dress", "setting": "dentro do carro", "summary": "s"},
            {"title": "B", "avatar": "Bia", "look": "woman in her 20s, curly red hair, green hoodie", "setting": "na varanda", "summary": "s"},
            {"title": "C", "avatar": "Cida", "look": "woman in her 50s, grey bob, denim jacket", "setting": "no quintal", "summary": "s"}]


def test_route_is_registered_and_prompt_never_identifies_people():
    assert any(route.path.endswith("/video-look") for route in clone_plan.router.routes)
    text = clone_plan.MODEL_LOOK_SYSTEM.lower()
    assert "never say who the person is" in text and "never as an individual" in text
    assert "logos or readable text" in text


def test_reading_is_sanitised_and_empty_without_a_visual_format():
    assert _visual_in("lixo") == {} and _visual_in({"person": "someone"}) == {}
    clean = _visual_in({**VISUAL, "gender": "robot", "setting": "a" * 900, "extra": "ignored"})
    assert clean["gender"] == "" and len(clean["setting"]) <= 300 and "extra" not in clean


def test_without_reading_nothing_changes():
    old = _context({"reference": "x" * 40})
    assert old["visual"] == {} and old["swap"] is None and _visual_block(old) == ""
    # Vídeo lido mas sem escolha (projeto antigo): só o formato vai para os prompts, nada fica travado.
    unset = _context({"reference": "x" * 40, "visual": VISUAL, "swap": "tudo"})
    assert unset["swap"] is None and "LOCKED" not in _visual_block(unset) and "Keep the same framing" in _visual_block(unset)
    assert _lock_to_model(unset, items()) == items()
    assert _context({"reference": "x" * 40, "visual": VISUAL, "swap": ["setting", "lixo", "person"]})["swap"] == ["person", "setting"]


def test_format_of_the_model_reaches_the_prompts_whatever_is_swapped():
    for swap in (["person"], ["setting"], ["outfit"], ["person", "outfit", "setting"], []):
        block = _visual_block(ctx(swap=swap))
        assert "handheld selfie" in block and "lifts a glass jar" in block and "Keep the same framing" in block
        assert "Never copy a real person's identity" in block
    only_person = _visual_block(ctx(swap=["person"]))
    assert "SETTING LOCKED" in only_person and "PERSON CHANGES" in only_person and "CLOTHES LOCKED" in only_person and "white plain crew-neck t-shirt" in only_person
    only_setting = _visual_block(ctx(swap=["setting"]))
    assert "PERSON LOCKED" in only_setting and "SETTING CHANGES" in only_setting
    assert "CLOTHES COLOR CHANGES" in _visual_block(ctx(swap=["outfit"])) and "never white" in _visual_block(ctx(swap=["outfit"]))
    assert "LOCKED" not in _visual_block(ctx(swap=["person", "outfit", "setting"]))


def test_swapping_only_the_person_keeps_the_model_setting_in_every_variation():
    out = _lock_to_model(ctx(swap=["person"]), items())
    assert [v["setting"] for v in out] == [VISUAL["setting_pt"]] * 3
    assert out[0]["look"] != out[1]["look"]


def test_swapping_only_the_setting_keeps_the_same_person_and_clothes():
    out = _lock_to_model(ctx(swap=["setting"]), items())
    assert {v["look"] for v in out} == {VISUAL["person"] + ", wearing white plain crew-neck t-shirt"}
    assert [v["setting"] for v in out] == ["dentro do carro", "na varanda", "no quintal"]


def test_swapping_only_the_clothes_color_gives_one_color_per_variation_never_the_original():
    out = _lock_to_model(ctx(swap=["outfit"]), items())
    looks = [v["look"] for v in out]
    assert all(look.startswith(VISUAL["person"] + ", wearing ") and look.endswith("plain crew-neck t-shirt") for look in looks)
    assert len(set(looks)) == 3 and not any("white" in look for look in looks)
    assert [v["setting"] for v in out] == [VISUAL["setting_pt"]] * 3


def test_nothing_marked_makes_every_variation_like_the_model():
    out = _lock_to_model(ctx(swap=[]), items())
    assert len({(v["look"], v["setting"]) for v in out}) == 1


def test_person_is_not_locked_when_the_member_asked_for_the_other_gender_or_uses_own_avatars():
    assert _lock_to_model(ctx(swap=["setting"], presenter="man"), items())[0]["look"].startswith("woman in her 40s")
    own = ctx(swap=["setting"], avatar_mode="own", avatars=[{"name": "Lia", "look": "mulher de 50 anos"}])
    assert _lock_to_model(own, items())[1]["look"].startswith("woman in her 20s")
    assert _lock_to_model(ctx(swap=["person", "outfit", "setting"]), items()) == items()


@pytest.mark.asyncio
async def test_variations_stage_sends_the_model_format_and_locks_the_result(monkeypatch):
    seen = {}

    async def fake_run(system, output_type, prompt, model=None):
        seen["prompt"] = prompt
        return clone_plan._Variations(items=[clone_plan._Variation(title=v["title"], avatar=v["avatar"], look=v["look"], setting=v["setting"], summary="s") for v in items()])

    monkeypatch.setattr(clone_plan, "_run", fake_run)
    out = await stage_variations(ctx(swap=["person"]), SCENES)
    assert "MODEL VIDEO" in seen["prompt"] and "SETTING LOCKED" in seen["prompt"]
    assert all(v["setting"] == VISUAL["setting_pt"] for v in out)
