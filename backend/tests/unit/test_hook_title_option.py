"""Cortes sem o título automático no início do vídeo (pedido de um membro em 07/12).

O título escrito pela IA continua guardado no corte (aparece na tela e serve de legenda da postagem);
a escolha da tarefa só decide se ele entra gravado na imagem.
"""
from pathlib import Path

import pytest

from src.api.routes.tasks import _merge_task_source_metadata
from src.clip_source_map import save_clip_source_ranges
from src.media.captions import burned_hook_title
from src.services.task_service import TaskService
from src.services.video_service import VideoService


class _RedisClient:
    def __init__(self, payload: str):
        self.payload = payload

    async def get(self, _key: str):
        return self.payload

    async def aclose(self):
        return None


def test_titulo_entra_no_video_quando_a_tarefa_nao_diz_nada():
    assert burned_hook_title({"hook_title": "O erro que quebra empresas"}) == "O erro que quebra empresas"
    assert burned_hook_title({"hook_title": "Com título", "burn_hook_title": True}) == "Com título"


def test_titulo_fica_fora_do_video_quando_a_tarefa_pede():
    assert burned_hook_title({"hook_title": "O erro que quebra empresas", "burn_hook_title": False}) is None


def test_titulo_vazio_nao_vira_faixa_em_branco():
    assert burned_hook_title({"hook_title": "   "}) is None
    assert burned_hook_title({"hook_title": None}) is None
    assert burned_hook_title({}) is None


def test_escolha_do_titulo_fica_guardada_na_tarefa():
    merged = _merge_task_source_metadata({}, source_url="upload://a.mp4", source_type="video_url", add_hook_title=False)
    assert merged["add_hook_title"] is False
    # Um ajuste que não fala do título não mexe na escolha guardada.
    assert _merge_task_source_metadata(merged, output_format="vertical")["add_hook_title"] is False
    assert "add_hook_title" not in _merge_task_source_metadata({}, source_url="upload://a.mp4")


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("payload", "expected"),
    [
        ('{"output_format": "vertical"}', True),  # tarefa antiga, sem o campo
        ('{"output_format": "vertical", "add_hook_title": true}', True),
        ('{"output_format": "vertical", "add_hook_title": false}', False),
        ('{"output_format": "vertical", "add_hook_title": "nao"}', True),  # valor estranho não tira o título
    ],
)
async def test_configuracoes_da_tarefa_dizem_se_o_titulo_vai_no_video(monkeypatch, payload, expected):
    monkeypatch.setattr("src.services.clip_service.redis.Redis", lambda **_kwargs: _RedisClient(payload))
    settings = await TaskService(db=None)._load_task_source_settings("task-1")
    assert settings["add_hook_title"] is expected


@pytest.mark.asyncio
@pytest.mark.parametrize("burn", [True, False])
async def test_gerar_o_corte_respeita_a_escolha_do_titulo(monkeypatch, tmp_path, burn):
    rendered: dict[str, object] = {}

    async def fake_run_in_thread(_fn, *args, **_kwargs):
        rendered["hook_title"] = args[-1]
        return True

    monkeypatch.setattr("src.services.video_service.run_in_thread", fake_run_in_thread)
    monkeypatch.setattr("src.services.video_service.build_clip_keep_ranges", lambda *_a, **_k: [(10.0, 14.0)])

    clip = await VideoService.create_single_clip(
        video_path=Path("/tmp/demo.mp4"),
        segment={"start_time": "00:10", "end_time": "00:20", "text": "oi", "hook_title": "Título da IA", "burn_hook_title": burn},
        clip_index=0,
        output_dir=tmp_path,
        add_subtitles=True,
    )

    assert rendered["hook_title"] == ("Título da IA" if burn else None)
    # O texto do título continua no corte, com ou sem ele na imagem.
    assert clip is not None and clip["hook_title"] == "Título da IA"


@pytest.mark.asyncio
@pytest.mark.parametrize("add_hook_title", [True, False])
async def test_refazer_os_cortes_leva_a_escolha_do_titulo(isolated_clip_edits, monkeypatch, tmp_path, add_hook_title):
    source_path = tmp_path / "source.mp4"
    source_path.write_bytes(b"source")
    clip_path = tmp_path / "clip.mp4"
    clip_path.write_bytes(b"clip")
    save_clip_source_ranges(clip_path, [(10.0, 15.0)])
    captured: dict[str, object] = {}

    class _TaskRepo:
        async def get_task_by_id(self, _db, _task_id):
            return {"id": "task-1", "source_url": "upload://source.mp4", "source_type": "video_url"}

        async def update_task_clips(self, _db, _task_id, _clip_ids):
            return None

    class _ClipRepo:
        async def get_clips_by_task(self, _db, _task_id):
            return [{
                "id": "clip-1", "task_id": "task-1", "file_path": str(clip_path), "start_time": "00:10", "end_time": "00:15",
                "duration": 5.0, "text": "oi", "hook_title": "Título da IA",
            }]

        async def delete_clips_by_task(self, _db, _task_id):
            return None

    class _VideoService:
        def resolve_local_video_path(self, _url):
            return source_path

        async def create_video_clips(self, _video_path, segments, *_args, **_kwargs):
            captured["segments"] = segments
            return []

    service = TaskService(db=None)

    async def fake_settings(_task_id):
        return {
            "output_format": "vertical", "add_subtitles": True, "add_hook_title": add_hook_title,
            "cut_long_pauses": False, "pause_threshold_ms": 700, "remove_filler_words": False, "filtered_words": [],
        }

    monkeypatch.setattr(service, "_load_task_source_settings", fake_settings)
    service.task_repo, service.clip_repo, service.video_service = _TaskRepo(), _ClipRepo(), _VideoService()

    await service.regenerate_all_clips_for_task("task-1", None, None, None, "default")

    segment = captured["segments"][0]
    assert segment["hook_title"] == "Título da IA"
    assert segment["burn_hook_title"] is add_hook_title
    assert burned_hook_title(segment) == ("Título da IA" if add_hook_title else None)
