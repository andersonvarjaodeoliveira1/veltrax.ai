# Código aberto: o que foi procurado e o que foi capturado

Levantamento feito em 22/12/2026 no GitHub (`gh search repos`) para cada lacuna do ClipGringa
frente aos concorrentes. Onde havia código aberto compatível, ele foi **capturado** para o
produto (com crédito em `CREDITS.md`); onde não havia, a função foi feita aqui a partir do
comportamento observado nas páginas e resenhas dos concorrentes (engenharia reversa de recurso,
sem copiar código de produto fechado).

## O que foi capturado nesta rodada

| Recurso | Origem | Licença | Onde entrou |
|---|---|---|---|
| Legenda traduzida (texto traduzido no mesmo tempo da fala, título do gancho incluído) | [zhouxiaoka/autoclip](https://github.com/zhouxiaoka/autoclip) — cues numeradas + nova tentativa | MIT | `backend/src/clip_translation.py`, `backend/src/ai.py` (`translate_captions`) |
| Recortar por comando (pedido do membro manda na escolha dos trechos) | feito aqui, comparando o comportamento do ClipAnything (OpusClip) | — | `clip_focus` em `ai.py`, `video_service.py`, `task_service.py`, `routes/tasks.py`, `home-app.tsx` |
| Quantidade e duração dos cortes escolhidas pelo membro | [zhouxiaoka/autoclip](https://github.com/zhouxiaoka/autoclip) — `max_clips` (1–20) e `max_duration_sec` | MIT | `clip_count`/`clip_length` em `ai.py`, `video_service.py`, `task_service.py`, `routes/tasks.py`, `home-app.tsx` |

## Mapa dos repositórios encontrados (22/12/2026)

| Repositório | Estrelas | Licença | O que tem de útil |
|---|---:|---|---|
| [zhouxiaoka/autoclip](https://github.com/zhouxiaoka/autoclip) | 24,8 mil | MIT | Tradução de legenda por cue, estúdio de edição, trilha/zoom, publicação, dublagem |
| [FujiwaraChoki/supoclip](https://github.com/FujiwaraChoki/supoclip) | 4,5 mil | AGPL-3.0 | É a origem do próprio ClipGringa (ver `NOTICE.md`) |
| [gitroomhq/postiz-app](https://github.com/gitroomhq/postiz-app) | 44 mil | AGPL-3.0 | Agenda e publica em várias redes (TikTok, Instagram, YouTube, X...) |
| [WyattBlue/auto-editor](https://github.com/WyattBlue/auto-editor) | 6,5 mil | Unlicense | Corte de silêncio/pausas por análise de volume (referência para `clip_cleanup.py`) |
| [Spinti1/clipy](https://github.com/Spinti1/clipy) | 319 | — | Tradução e dublagem de vídeo com queima de legenda |
| [denys-potapov/eye-contact](https://github.com/denys-potapov/eye-contact) | 189 | MIT | Correção de olhar para a câmera em chamadas de vídeo |
| [yebekhe/srt-ai-translate](https://github.com/yebekhe/srt-ai-translate) | 185 | — | Tradução de arquivo SRT com IA preservando os tempos |
| [dane-9/gemini-srt-translator-gui](https://github.com/dane-9/gemini-srt-translator-gui) | 110 | — | Tradução de SRT com Gemini |

## Próximas capturas sugeridas

1. **Publicar e agendar em várias redes** — Postiz (AGPL-3.0, mesma licença daqui): estudar os
   adaptadores por rede e trazer o fluxo de "conectar conta → agendar → publicar". Hoje o
   ClipGringa só publica no Facebook.
2. **Corte de silêncio e "é-ahn"** — já existe em `backend/src/media/clip_cleanup.py`; comparar
   limiares com o `auto-editor` (Unlicense) antes de mexer.
3. **Zoom e destaque de palavra** — já existem em `backend/src/media/emoji_captions.py`; o
   AutoClip tem planejador de movimento (`motion_planner.py`) para inspiração de câmera lenta.
4. **Olhar para a câmera** — `denys-potapov/eye-contact` (MIT) como base, se o custo de render
   por clipe compensar.
5. **Efeitos sonoros e trilha** — ainda sem código aberto escolhido; buscar bibliotecas de SFX
   com licença clara (CC0) antes de implementar.

## Observações

- Não foi baixado nenhum repositório de concorrente fechado; OpusClip, Submagic, Klap e Vizard
  foram lidos pelas páginas públicas e resenhas (comportamento, não código).
- O AutoClip é MIT: pode entrar em projeto AGPL-3.0 mantendo o aviso de copyright — está em
  `CREDITS.md`.
