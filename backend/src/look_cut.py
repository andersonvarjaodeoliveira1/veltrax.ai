"""Corte simples de um vídeo do Looks: a pessoa divide a linha do tempo, apaga os pedaços ruins e o servidor grava só o que ficou.

Os pedaços são colados com corte seco, na ordem em que estão no vídeo. Não há transição: é para tirar um trecho que a
IA errou (mão torta, fala cortada), não para montar um vídeo novo.
"""
from __future__ import annotations

from pathlib import Path

from .media.ffmpeg import ffprobe_has_audio, run_ffmpeg_command

MIN_PIECE_SECONDS = 0.2
MIN_TOTAL_SECONDS = 1.0
MAX_PIECES = 24
MAX_SOURCE_SECONDS = 300.0


class CutError(ValueError):
    """Pedido de corte que não dá para atender. A mensagem já vai em português para a tela."""


def clean_keep(keep: list[list[float]] | list[tuple[float, float]], duration: float) -> list[tuple[float, float]]:
    """Confere os pedaços que ficam: dentro do vídeo, em ordem, sem se sobrepor e com tamanho mínimo."""
    if duration <= 0:
        raise CutError("Não consegui ler a duração deste vídeo.")
    if duration > MAX_SOURCE_SECONDS:
        raise CutError("O corte simples vale para vídeos de até 5 minutos.")
    if not keep:
        raise CutError("Deixe pelo menos um pedaço do vídeo.")
    if len(keep) > MAX_PIECES:
        raise CutError(f"São muitos pedaços. O corte simples aceita até {MAX_PIECES}.")
    pieces: list[tuple[float, float]] = []
    last_end = 0.0
    for item in keep:
        try:
            start, end = float(item[0]), float(item[1])
        except (TypeError, ValueError, IndexError):
            raise CutError("Não entendi os pedaços do corte.")
        start, end = max(0.0, start), min(duration, end)
        if start < last_end - 0.001:
            raise CutError("Os pedaços do corte estão fora de ordem.")
        if end - start < MIN_PIECE_SECONDS:
            raise CutError("Um dos pedaços ficou curto demais. Junte ou apague esse pedaço.")
        pieces.append((round(start, 3), round(end, 3)))
        last_end = end
    total = sum(end - start for start, end in pieces)
    if total < MIN_TOTAL_SECONDS:
        raise CutError("O vídeo ficaria com menos de 1 segundo.")
    if len(pieces) == 1 and pieces[0][0] <= 0.05 and pieces[0][1] >= duration - 0.05:
        raise CutError("Nada foi cortado: divida o vídeo e apague um pedaço antes de salvar.")
    return pieces


def render_cut(source: Path, pieces: list[tuple[float, float]], output: Path) -> bool:
    """Grava em `output` só os pedaços pedidos de `source`, com corte seco."""
    has_audio = ffprobe_has_audio(source)
    parts: list[str] = []
    joined: list[str] = []
    for index, (start, end) in enumerate(pieces):
        parts.append(f"[0:v]trim=start={start:.3f}:end={end:.3f},setpts=PTS-STARTPTS[v{index}]")
        joined.append(f"[v{index}]")
        if has_audio:
            parts.append(f"[0:a:0]atrim=start={start:.3f}:end={end:.3f},asetpts=PTS-STARTPTS[a{index}]")
            joined.append(f"[a{index}]")
    parts.append(f"{''.join(joined)}concat=n={len(pieces)}:v=1:a={1 if has_audio else 0}[v]" + ("[a]" if has_audio else ""))
    command = ["ffmpeg", "-y", "-i", str(source), "-filter_complex", ";".join(parts), "-map", "[v]"]
    if has_audio:
        command += ["-map", "[a]", "-c:a", "aac", "-b:a", "192k"]
    command += ["-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(output)]
    return run_ffmpeg_command(command, timeout=600).returncode == 0 and output.is_file() and output.stat().st_size > 1024
