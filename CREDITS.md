# Créditos de código aberto

Código de terceiros usado (ou adaptado) no ClipGringa. Cada item diz onde foi usado e qual licença vale.

## AutoClip — legenda traduzida

- Projeto: [zhouxiaoka/autoclip](https://github.com/zhouxiaoka/autoclip) (MIT)
- Onde: `backend/src/clip_translation.py`
- O que foi capturado: a ideia das **cues numeradas** — o texto é dividido em trechos numerados, o modelo devolve o mesmo número traduzido, há nova tentativa quando falta número e o texto original preenche o que ficar de fora. Arquivos de origem no AutoClip: `backend/services/studio/render_parts/packaging_prep.py` (`_parse_translated_cues`, `_apply_cue_translation`) e o prompt `_SUBTITLE_TRANSLATION_PROMPT` em `backend/services/studio/render_parts/render.py`.
- O que é do ClipGringa: a distribuição do texto traduzido no tempo de cada palavra (o renderizador destaca palavra por palavra), o agrupamento de cues por fala e o cache em arquivo ao lado da transcrição.

## AutoClip — duração e quantidade dos cortes

- Projeto: [zhouxiaoka/autoclip](https://github.com/zhouxiaoka/autoclip) (MIT)
- Onde: `backend/src/ai.py` (`CLIP_LENGTHS`, `normalize_clip_count`, `normalize_clip_length`), `backend/src/api/routes/tasks.py`, `backend/src/services/video_service.py`, `frontend/src/components/home-app.tsx`
- O que foi capturado: a ideia de o membro escolher **quantos cortes** quer (no AutoClip, campo `max_clips` de 1 a 20 em `backend/api/v1/studio_routes/intake.py`, linha 418) e **até quanto tempo** cada corte pode ter (`max_duration_sec`, em `backend/api/v1/studio_routes/share.py`, linha 60). No ClipGringa virou `clip_count` (1 a 20, vazio = automático) e `clip_length` (curto 15–25 s, padrão 25–50 s, longo 40–60 s), com os mesmos tetos de 15–60 s que o corte automático já aceitava.
- O que é do ClipGringa: os três tamanhos fixos (o AutoClip usa segundos soltos), a quantidade vencer o limite do modo rápido, a escolha entrar na chave de cache da análise e a UI de chips ("Clips", "Length").

Licença do AutoClip:

```
MIT License

Copyright (c) 2024 AutoClip Team

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
