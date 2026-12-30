# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

ClipGringa is an open-source alternative to OpusClip — an AI-powered video clipping tool that transforms long-form content into viral short clips. AGPL-3.0 licensed.

## Development Commands

### Docker (recommended)

```bash
docker-compose up -d              # Start all 5 services
docker-compose up -d --build      # Rebuild after changes
docker-compose logs -f backend    # Debug backend
docker-compose logs -f worker     # Debug video processing
docker-compose down               # Stop all services
```

Services: Frontend (:3107), Backend API (:8000, docs at /docs), Worker (ARQ), PostgreSQL (:5432), Redis (:6379)

### Backend (local)

Uses `uv` (not pip/poetry). Requires Python 3.11+, ffmpeg, running PostgreSQL and Redis.

```bash
cd backend
uv venv .venv && source .venv/bin/activate
uv sync

# API server (uses refactored entry point)
uvicorn src.main:app --reload --host 0.0.0.0 --port 8000

# Worker process (required for video processing)
arq src.workers.tasks.WorkerSettings
```

### Frontend (local)

```bash
cd frontend
pnpm install
pnpm run dev          # Dev server with Turbopack
pnpm run build        # Prisma generate + Next.js build
pnpm run lint
```

### No tests

The project currently has no test files.

## Architecture

### System Overview

```
User → Frontend (Next.js 15) → Backend API (FastAPI) → Redis Queue → ARQ Worker
                                      ↓                                  ↓
                               PostgreSQL ←───────────────────────────────┘
```

Task creation returns immediately (<100ms). Video processing happens asynchronously in the worker. Frontend connects via SSE for real-time progress updates.

### Backend: Layered Architecture

The backend uses the layered application in `main.py`; `main_refactored.py` is a compatibility import:

```
api/routes/          → HTTP handlers (tasks.py, media.py)
services/            → Business logic (task_service.py, video_service.py)
repositories/        → Raw SQL via asyncpg (task_repository.py, clip_repository.py, source_repository.py)
workers/             → ARQ job queue (tasks.py, job_queue.py, progress.py)
utils/               → Thread pool helpers for blocking operations (async_helpers.py)
```

**Key patterns:**
- All DB access goes through repository classes using raw SQL (`text()` queries), not SQLAlchemy ORM
- Blocking operations (video processing, downloads, transcription) wrapped in `run_in_thread()` to avoid blocking the async event loop
- Progress tracking uses Redis pub/sub → SSE to frontend
- Task status flow: `queued → processing → completed/error/cancelled`

### Video Processing Pipeline

1. **Input** → YouTube URL (yt-dlp) or uploaded file
2. **Transcription** → AssemblyAI word-level timestamps (cached as `.transcript_cache.json`)
3. **AI Analysis** → Pydantic AI selects viral segments (15-60s each) with virality scoring. Transcripts over 15 min are analysed in 12-min windows (2-min overlap, 3 concurrent), deduplicated, then reranked together in one comparative call (`RERANK_LLM`, default `LLM`); final count scales ~1 clip per 5 min, capped by `MAX_CLIPS` (default 10)
4. **Clip Generation** → MoviePy creates 9:16 clips with:
   - Face-centered cropping: MediaPipe → OpenCV DNN → Haar cascade (fallback chain)
   - Word-synced subtitles from AssemblyAI
   - Custom fonts (TTF files in `backend/fonts/`)
   - Optional transition effects (`backend/transitions/`)
   - Optional B-roll overlays (Pexels API)
   - Caption templates with animation styles
5. **Storage** → Clips to `{TEMP_DIR}/clips/`, metadata to PostgreSQL

### Frontend Architecture

- **Next.js 15** with App Router, React 19, TailwindCSS v4
- **ShadCN UI** (New York style, stone base color, Radix primitives)
- **Better Auth** with Prisma adapter for email/password auth
- **No global state library** — React hooks only (`useState`, `useEffect`, `useSession`)
- All pages use `"use client"` — SSR is minimal
- Prisma client generated to `frontend/src/generated/prisma/` (custom output path)
- Build: `prisma generate && next build` (Prisma generate runs on both build and postinstall)

**Auth flow:** Frontend calls Better Auth → session cookie → passes `user_id` header to backend API

### Database

PostgreSQL 15. Schema in `init.sql`. Mixed naming conventions:
- `tasks`, `sources`, `generated_clips` → snake_case
- `session`, `account`, `verification`, `users` → camelCase (Better Auth)
- UUIDs stored as VARCHAR(36)
- Auto-update triggers on `updated_at`/`updatedAt` columns

## Key Backend Files

| File | Purpose |
|------|---------|
| `src/main_refactored.py` | Compatibility import for existing deployments |
| `src/main.py` | Canonical FastAPI application factory |
| `src/api/routes/tasks.py` | Task CRUD, SSE progress, clip editing endpoints (711 lines) |
| `src/api/routes/media.py` | Fonts, transitions, uploads, templates |
| `src/services/task_service.py` | Task orchestration, clip editing logic (574 lines) |
| `src/services/video_service.py` | Video download, transcription, AI analysis, clip generation |
| `src/workers/tasks.py` | ARQ worker task definitions |
| `src/workers/job_queue.py` | Job queue management |
| `src/workers/progress.py` | Real-time progress via Redis |
| `src/ai.py` | Pydantic AI agents, system prompt, segment validation |
| `src/video_utils.py` | Video processing, cropping, subtitles (~820 lines) |
| `src/clip_editor.py` | Clip trim, split, merge, export presets |
| `src/broll.py` | Pexels API B-roll integration |
| `src/caption_templates.py` | Caption template system |
| `src/config.py` | Environment variable configuration |

## API Endpoints (routes in `api/routes/`)

**Task lifecycle:**
- `POST /start-with-progress` — Create task, enqueue to worker (returns task_id)
- `GET /tasks/` — List user tasks
- `GET /tasks/{id}` — Get task with clips
- `GET /tasks/{id}/progress` — SSE real-time progress stream
- `POST /tasks/{id}/cancel` — Cancel processing
- `POST /tasks/{id}/resume` — Resume cancelled/errored task
- `DELETE /tasks/{id}` — Delete task

**Clip editing:**
- `PATCH /tasks/{id}/clips/{clip_id}` — Trim clip
- `POST /tasks/{id}/clips/{clip_id}/split` — Split at timestamp
- `POST /tasks/{id}/clips/merge` — Merge selected clips
- `PATCH /tasks/{id}/clips/{clip_id}/captions` — Update captions
- `GET /tasks/{id}/clips/{clip_id}/export?preset=tiktok` — Export with platform preset

**Media:**
- `GET /fonts`, `GET /transitions`, `GET /caption-templates`, `GET /broll/status`
- `POST /upload` — Upload video file
- `GET /clips/{filename}` — Serve generated clips

**API keys (programmatic access):**
- `GET /api-keys/` — List the user's API keys (metadata only)
- `POST /api-keys/` — Create a key (plaintext `sk_...` returned exactly once)
- `DELETE /api-keys/{key_id}` — Revoke a key

API keys authenticate `/tasks/*`, `/fonts` and `/upload` directly via
`Authorization: Bearer sk_...` or `x-api-key`. Resolution lives in
`auth_headers.resolve_authenticated_user_id` (API key → DB lookup, else falls
back to the frontend's HMAC-signed session headers). Only the SHA-256 hash is
stored (`api_keys` table). The frontend manages keys at `/settings/api-keys`.

## Entrada sem senha e acesso do assinante (Gringatools)

A tela de entrada (`/sign-in`) pede só o e-mail e manda um link (plugin `magicLink` do Better Auth, 15 min, uso único,
guardado em hash). O link abre `/entrar/confirmar`, onde a pessoa aperta um botão (`POST /api/entrar/confirmar`):
abrir a página não gasta o link, porque provedores de e-mail abrem links sozinhos. "Entrar com senha" continua lá.

Quem recebe o link é decidido no servidor (`backend/src/member_access.py`, rota `POST /access/login-link`):
administrador, conta convidada e cadastro liberado pela captura recebem sempre; e-mail sem conta só recebe se for
assinante ativo da Gringatools (a conta nasce no primeiro acesso e ganha uma linha em `member_access`). A resposta ao
navegador é sempre a mesma, para não revelar quem é assinante. Conta de teste (convite com prazo, `users.test_expires_at`) de quem é
assinante ativo perde o prazo no pedido de link e passa a seguir a assinatura (ganha linha em `member_access`).

- **Conferência:** `check_remote` chama a função `clipgringa-acesso` da base da Gringatools (Supabase; código em
  `supabase/functions/clipgringa-acesso`, regra em `public.clipgringa_acesso`, a mesma do login da extensão). O pedido
  vai assinado com Ed25519: a chave privada é gerada aqui e fica criptografada em `app_settings`
  (`GT_MEMBER_SIGNING_KEY`); a pública sai em `GET /access/public-key`. Não há segredo compartilhado.
  `MEMBER_CHECK_URL=off` desliga (instalação própria).
  A função também anota em `public.clipgringa_vistos` (na base) os e-mails conferidos: chamada com 1 e-mail é pedido de
  link de entrada, chamada com vários é a varredura (contas que já existem). É por aí que o dono vê quem já entrou.
- **Perda de acesso:** a cada pedido de link e a cada 30 min (`sweep_forever`, no processo da API) as contas de
  `member_access` são conferidas; assinatura inativa (cancelou, reembolso, venceu) encerra as sessões e revoga as chaves.
  Só vale para quem entrou como assinante: nunca administrador, convidado ou cadastro liberado. O Admin (aba Cadastros)
  mostra a situação e tem "Manter acesso" (`member_access.exempt`). Se metade ou mais das contas "cair" de uma vez, a
  varredura não altera nada (problema na base, não cancelamento em massa).
- **Testes:** `EMAIL_OUTBOX_DIR` grava os e-mails em arquivo em vez de enviar; o e2e sobe uma base de mentira no
  `global-setup` (`e2e/entrar-por-email.spec.ts`).

## API própria obrigatória (transcrição e cortes com a chave do membro)

O ClipGringa é um bônus do assinante: a transcrição e a análise dos cortes rodam com a chave do próprio membro
(Gemini ou ChatGPT/OpenAI, cadastrada em Minhas APIs). `backend/src/member_keys.py` resolve o plano da conta:
`house` (administrador, ou conta com tokens liberados e ainda com saldo), `own` (tem chave do Gemini ou da OpenAI)
ou `missing` (não tem: `POST /tasks/` responde 403 com a orientação, e os trabalhos de legenda também).
O plano fica num contextvar (`activate`/`current_plan`) lido por `media/transcription.get_video_transcript` e por
`ai._run_agent_for_account`. `MEMBER_KEY_REQUIRED=false` devolve o comportamento antigo.

- **Transcrição** (`media/member_transcription.py`, mesmo formato do Whisper local): OpenAI `whisper-1` com tempo por
  palavra (a OpenAI anunciou o desligamento dele para 26/02/2027); Gemini por frase, com o tempo de cada palavra
  repartido dentro da frase. Áudio longo é cortado em pedaços (20 min OpenAI, 8 min Gemini) e os tempos são somados.
  Com as duas chaves, tenta a OpenAI e depois o Gemini. Erros de chave e de cota chegam ao membro em português.
- **Legenda do Gemini acertada pelo áudio** (07/12, reclamação de legenda atrasada): o Gemini marca o tempo por
  frase, com folga. `media/speech_activity.py` mede pela energia do som onde a fala recomeça depois de cada pausa
  (sem modelo), tira o atraso de cada região (`estimate_bias`), leva o começo e o fim da frase para esses pontos e
  reparte as palavras só no tempo em que há som. O registro do worker mostra o ajuste de cada pedaço ("legenda do
  Gemini acertada pelo áudio"). Áudio sem pausa clara (jogo ou música por baixo da fala) não dá medida: vale o tempo
  do Gemini, só sem esticar a frase pelo silêncio que vem depois. A chave da OpenAI continua sendo a mais precisa.
- **Cortes:** `agent.run(prompt, model=...)` com `member_keys.text_models` (Gemini primeiro, depois OpenAI).
- **Tela:** o guia de entrada tem o passo obrigatório `key`; ao tentar cortar sem chave aparece o botão
  "Conectar minha chave".

## Bloqueio de robôs e agentes de IA (anti-cópia)

O sistema é privado: nenhum robô ou assistente de IA pode ler as telas. Camadas, da borda para dentro:

- **Lista e detecção** (`frontend/src/lib/ai-agents.ts`): `aiReason()` reconhece (1) `Signature-Agent` (Web Bot Auth; é
  como o agente do ChatGPT se identifica, com User-Agent de Chrome comum), (2) User-Agent de robô/assistente de IA
  (`AI_AGENT_TOKENS`, também usado no `robots.txt`) e (3) arquivos-isca que só robô pede (`/llms.txt`, `/openapi.json`,
  `/.well-known/ai-plugin.json`, `/api/interno/*`). Textos legais e `robots.txt` ficam abertos.
- **Middleware** desvia esses pedidos (rewrite, com a marca `x-cg-guard`) para `/api/security/agente`, que registra e
  responde 403. Com sessão: `POST /security/report` (`ai_agent` bloqueia a conta na hora; `ai_probe` conta como uma
  tentativa). Sem sessão: `POST /security/visit` (só alerta, por IP). A API (`security_guard.py`) recusa os mesmos agentes.
- **Sem conta, bloqueia o endereço (IP)** (pedido do dono em 03/12): quem pede um arquivo-isca sem sessão tem o IP
  gravado em `blocked_ips` (`backend/src/ip_blocks.py`, chamado pelo `POST /security/visit` com `ai_probe_visit`; só
  endereço público, nunca rede interna). O middleware do site recusa esse IP em todas as telas com a página "Acesso
  bloqueado", que manda falar com o administrador pelo WhatsApp (11) 91314-2143 (`lib/ip-block.ts`; a lista vem de
  `GET /security/blocked-ips`, guardada por `IP_BLOCK_CACHE_SECONDS`, 30 s), e a API recusa com 403 `ip_blocked`
  (`security_guard`, lista em memória recarregada a cada 30 s). Ficam abertos os textos legais, o `robots.txt`, os avisos
  de pagamento (`/api/billing/webhook`, `/api/billing/revenuecat-webhook`) e, na API, `/health` e `/facebook/webhook`.
  O bloqueio vence em `IP_BLOCK_DAYS` (30; 0 = só o administrador libera) e cada nova isca renova o prazo. Robô que só
  se declara no User-Agent continua recusado pedido a pedido, sem bloquear o IP. Admin, Atividade lista, bloqueia na
  mão e libera (`components/admin/blocked-addresses.tsx`, `/api/admin/ip-blocks`); o servidor não deixa o
  administrador bloquear o próprio endereço.
- **Arquivo de invasor e caça ao código também bloqueiam o endereço** (pedido do dono em 18/12, depois de um robô de
  varredura pedir `/.env` e 30 mapas de código antes de tocar na isca): `probeReason()` no middleware separa
  "sondagem" (`PROBE_PATHS`: `.env`, `.git`, `wp-admin` e parecidos, bloqueia na primeira vez) e "codigo"
  (`SOURCE_PROBE`: `.map`, `.ts`; só bloqueia com 5 pedidos do mesmo endereço em 1 minuto, `lib/source-probe.ts`, porque
  um pedido só pode ser o navegador com as ferramentas abertas). Os dois são desviados para `/api/security/agente`, que
  chama `POST /security/visit` com `probe_visit` ou `source_probe_visit` (`IP_BLOCK_VISITS` em `security_alerts.py`).
  Vale a mesma regra da isca: endereço de administrador não é bloqueado e as contas ligadas (até 3) caem junto. Com
  sessão, a sondagem conta como `ai_probe` (aviso e depois bloqueio) e a caça ao código é só recusada. Ferramenta de
  varredura reconhecida pelo User-Agent continua recusada pedido a pedido.
- **Aviso no Telegram do dono** (pedido em 18/12): todo bloqueio de endereço ou de conta dispara na hora
  `owner_alerts.notify` (`backend/src/owner_alerts.py`), com o motivo, o endereço e os e-mails das contas que entraram
  por ele (sem conta ligada, o aviso diz que é visitante sem login). O pedido vai assinado com a chave Ed25519 da
  conferência de assinatura para a função `clipgringa-alerta` da base da Gringatools
  (`supabase/functions/clipgringa-alerta`), que envia por `public.acesso_alerta` aos administradores do painel; o
  token do Telegram nunca vem para este servidor. Um aviso por endereço ou conta por dia. `OWNER_ALERT_URL=off`
  desliga. No e2e os avisos caem em `e2e/.telegram`.
- **Quem estava naquele endereço** (pedido do dono em 03/12): a cada sessão aberta o site grava o IP da conta em
  `account_ips` (`recordAccountIp`, gancho `session.create.after` do Better Auth). `ip_blocks.linked_accounts` junta
  esse histórico com as sessões abertas. Quando a isca bloqueia um endereço: até `IP_BLOCK_MAX_ACCOUNTS` (3) contas
  ligadas são bloqueadas junto (`security_alerts.block_account`, sessões encerradas) e o e-mail de alerta traz os
  e-mails delas; acima disso (endereço dividido por muita gente) nenhuma conta é bloqueada sozinha, e o Admin decide.
  Se um administrador usa o endereço, o endereço não é bloqueado (alerta `ip_admin`). O Admin lista as contas de cada
  endereço com "Bloquear conta" e "Liberar conta" (`/api/admin/account-block` → `POST|DELETE /security/block/{id}`).
- **Bloqueio de conta vale no servidor** (`security_alerts.close_sessions` + `isAccountBlocked` no gancho de sessão do
  Better Auth): as sessões caem e a conta não entra de novo até o administrador liberar (`DELETE /security/block/{id}`).
  Administrador nunca é bloqueado.
- **Aviso com "Entendido" e bloqueio na segunda vez** (pedido do dono em 08/12): atitude suspeita dentro do app
  (`WARNING_KINDS` em `security_alerts.py`: atalho de ferramentas do navegador, ver código-fonte, colar código, copiar
  mais de 1.500 caracteres) abre na 1ª vez um aviso por cima da tela (`data-testid="security-warn"`), que só fecha no
  botão "Entendido" (`POST /security/ack`, grava `security_strikes.acknowledged_at`) e volta em toda tela enquanto a
  pessoa não apertar. A 2ª ocorrência bloqueia a conta, encerra as sessões e manda falar com o administrador no
  WhatsApp (11) 91314-2143. Depois do primeiro aviso há 1 minuto de folga (`WARNING_GRACE_SECONDS`) para a pessoa ler;
  robô e arquivo-isca não têm folga. O aviso não vence: só some quando o administrador libera a conta. Botão direito
  só gera alerta, não conta.
  O administrador vê e libera em Admin, Atividade, "Contas avisadas e bloqueadas"
  (`components/admin/blocked-accounts.tsx`, `GET /security/account-blocks`, liberar = `DELETE /security/block/{id}`).
- **Dentro do app** (`SecurityWatch`, só para não administradores): `automationSignal()` confere ao abrir e a cada 5 s
  (webdriver, navegador sem tela, marcas de Selenium/Puppeteer/PhantomJS/ChromeDriver, marcações de agentes tipo
  browser-use). Não inclui marcas do Playwright, que é o que roda os testes e2e.
- **Aviso e isca** (`components/ai-notice.tsx`, em todas as telas menos as legais): texto do dono, fora da vista e do
  leitor de tela, dizendo que a análise por IA não é autorizada, e um link escondido para a isca.
- **Aviso visível e fixo** (`components/app/robot-notice.tsx`, pedido do dono em 27/11): uma linha no topo de todas as telas
  do app e na tela de entrada dizendo que o sistema tem proteção contra robôs e que a conta é bloqueada. Não tem botão de fechar.

Limite conhecido: um assistente que roda dentro do Chrome da própria pessoa (extensão que lê a tela ou tira print) usa
o navegador e a sessão dela e não tem como ser distinguido com certeza.

## Modelar pelo vídeo (trocar só a pessoa, a cor da roupa ou o cenário)

Pedido do dono em 08/12 (feedback de membro: "o vídeo ficou bem diferente do vídeo modelo"). Antes a modelagem só ouvia o
vídeo modelo (transcrição) e inventava a pessoa e o cenário de cada variação. Agora ela também olha o vídeo:

- **Leitura:** `useModelLook` (`components/app/model-look.tsx`) tira 6 quadros do vídeo modelo no navegador e chama
  `POST /multiplier/clone/video-look` (`clone_plan.py`, `MODEL_LOOK_SYSTEM`). Volta o formato visual: cenário, enquadramento,
  o que acontece, clima, tipo de pessoa, roupa e cor (em inglês para os prompts, em português para a tela) e o gênero
  (a mesma leitura alimenta o `PresenterChoice`; o assistente não chama mais `person-look`). Os quadros não são guardados.
  A pessoa é descrita como tipo, nunca identificada.
- **Escolha do membro:** `ModelLookChoice` mostra "O que eu vi no vídeo modelo" e três marcações de o que muda nas
  variações: Pessoa, Cor da roupa, Cenário (`Project.visual` e `Project.swap`; padrão: só Pessoa). O que não está marcado
  fica igual ao modelo. Enquadramento, gestos e clima seguem o modelo sempre.
- **Servidor:** `visual` e `swap` entram no contexto (`_visual_in`, `_swap_in`). `_visual_block` vai para os prompts de
  cenas, variações, imagens e vídeos. `_lock_to_model` trava no resultado, sem depender da IA: cenário igual ao do
  modelo em todas as variações, mesma pessoa e mesma roupa, ou a mesma roupa numa cor diferente por variação
  (`OUTFIT_COLORS`, nunca a cor do modelo). Não trava a pessoa com "Meus avatares" nem se o membro pediu o outro gênero.
- **Sem leitura** (vídeo sem quadro legível, projeto antigo, IA fora do ar): nada é enviado e vale o comportamento antigo.
  Com o cenário travado, a dica da Roleta ("mude o cenário") não é enviada.
- **Limite:** a imagem ainda nasce de descrição em texto, então fica parecida, não idêntica. Usar o próprio quadro do
  modelo como base no Flow exigiria versão nova da extensão.

## Looks com IA (teste; o administrador libera para os membros)

Pedido do dono em 20/12, a partir de um aplicativo de afiliado de TikTok Shop que ele viu nos stories: guardar os
produtos uma vez, escolher a influencer e as poses e mandar tudo ao Google Flow, e depois saber o que já foi postado.
Em 21/12 ele pediu cada parte separada e a liberação aos membros depois do teste.

- **Páginas separadas:** `/looks` (Fluxo), `/looks/vitrine`, `/looks/prompts`, `/looks/galeria` e, desde 29/12,
  `/looks/postagem` (`lib/look-pages.ts`).
  No menu é o grupo "Looks com IA" com o selo TESTE e um item por página (`LOOK_ITEMS` e `SUB_HEAD` no `app-shell`).
  A moldura `LooksFrame` (`components/app/looks/looks-frame.tsx`, montada no `app/looks/layout.tsx`) confere o acesso,
  guarda o que as páginas dividem (`useLooks`: vitrine, galeria, poses marcadas) e mantém o Fluxo montado (escondido
  fora da página dele), para a fila de envios não parar quando a pessoa abre outra página do Looks. No celular as
  quatro páginas aparecem numa linha de links no alto.
- **Quem usa** (`looks_state.audience`, `admin` ou `members`; começa em `admin`): o administrador sempre; o membro, só
  depois que o administrador escolhe "Todos os membros" no aviso de teste de qualquer página do Looks (pede
  confirmação; "Só eu" fecha de novo na hora, sem apagar nada). Quem decide é o servidor (`looks.py`, `_allowed`;
  `GET /looks/status`, `POST /looks/audience`); o repasse `/api/looks/[...path]` só exige sessão. Liberado, o grupo
  aparece no menu do membro depois do bloco de cortes e na lista de ferramentas da tela inicial
  (`getting-started.tsx`); em teste, só no menu do administrador, em Administração. `looksAccess()` lembra a resposta
  por 30 min na aba (`sessionStorage`), então um membro com a aba aberta pode levar até 30 min para ver o item.
  A vitrine é de cada conta: até 400 produtos para o administrador e 100 para o membro (`MEMBER_MAX_PRODUCTS`).
- **Caminho curto** (pedido do dono em 21/12: "o mais fácil possível"): na página do Fluxo a pessoa solta, cola
  (Ctrl+V) ou escolhe as fotos dos produtos, sem passar pela Vitrine e sem preencher nada. Cada foto entra na vitrine
  já marcada (`addPhotos` em `look-flow.tsx`); o nome vem do arquivo quando ele diz algo (`productNameFromFile`) e,
  se não, o servidor chama de "Produto 1, 2, 3" (o nome é opcional em `POST /looks/products`). A descrição da roupa é
  lida pela IA em segundo plano e gravada depois (falha da leitura não aparece: a foto vai como referência do mesmo
  jeito; o envio espera até 8 s por ela). A influencer (cartões com foto) e as poses já vêm escolhidas e ficam
  lembradas no navegador (`localStorage` `cg-looks-influencer` e `cg-looks-poses`); vitrine com um produto só já vem
  com ele marcado. No computador a barra "Enviar ao Flow" acompanha a rolagem. Na fila, "Ver na Galeria" quando
  termina e "Conectar ao Flow" quando falta a extensão.
- **Vitrine** (`showcase.tsx`, tabela `look_products`): foto (PNG, JPG ou WebP, regravada como JPEG de até 1280 px em
  `{TEMP_DIR}/looks/{conta}/`), nome (opcional), ID do produto na loja, link, influencer que divulga e a descrição da
  roupa em inglês (lida sozinha ao escolher a foto; "Ler a foto com IA" lê de novo, com
  `POST /multiplier/clone/product-look`). "Gerar look" no cartão abre o Fluxo com o produto marcado (`pickForFlow`).
- **Prompts** (`prompt-gallery.tsx`, `lib/look-prompts.ts`): 8 poses de prova de roupa (`LOOK_POSES`), cada uma com o
  prompt da foto de partida e o do vídeo de 8 s, com "Copiar" e "Usar no fluxo".
- **Fluxo** (`look-flow.tsx`): três passos numerados (foto do produto, influencer, poses, até 6) e a barra de envio.
  A influencer pode ser de Meus modelos, uma das prontas do Avatar influencer ou "Outra", descrita à mão (pode ser em
  português). Cada produto vira um pacote no formato que a extensão já entende (`buildLookPackage`), com a
  foto do produto como referência (`attachProduct` e `productImage`, que a extensão 1.24.2 já aceita) e uma cena por
  pose. `POST /looks/runs` registra o envio e devolve o nome do pacote (`Look <8 letras> <produto> com <influencer>`),
  que é como os resultados voltam ligados ao produto. A extensão só guarda um pacote por vez: a fila manda o próximo
  produto quando o andamento publicado pela extensão mostra o atual terminado (arquivos `Look_<8 letras>_...`). A aba
  precisa ficar aberta. Não há parada para aprovar a imagem antes do vídeo, porque isso pediria versão nova da extensão.
- **Galeria** (`look-gallery.tsx`, `GET /looks/gallery`): os arquivos de `flow_videos` cujo pacote é de um envio desta
  tela, com produto, influencer, "Postado / Não postado" (`flow_videos.posted_at`) e "Comparar e aprovar"
  (`flow_videos.review`: `approved`, `rejected` ou vazio), que mostra a foto do produto ao lado do resultado.
- **Corte simples** (pedido do dono em 29/12, a partir dos stories do AutoFlow): botão "Cortar" em cada vídeo da
  Galeria abre a janela `VideoCutter` (`video-cutter.tsx`). A linha do tempo é uma lista de pedaços do vídeo original
  (`lib/video-cut.ts`): "Dividir aqui" parte o pedaço debaixo da agulha, "Apagar pedaço" tira o pedaço escolhido,
  "Desfazer" volta um passo. A agulha anda com o mouse, o dedo ou as setas (Shift anda 1 s). "Salvar corte" chama
  `POST /looks/gallery/{id}/cut` com os pedaços que ficam (`keep`); o servidor (`look_cut.py`, ffmpeg, corte seco, sem
  transição) grava um resultado novo no mesmo pacote, com `_corte` no nome e `flow_videos.cut_from` apontando para o
  original. O original continua na galeria, a menos que a pessoa marque "Apagar o vídeo original depois de salvar"
  (`replace`), e aí os lotes de postagem passam a apontar para o corte. Um corte por conta de cada vez, vídeo de até
  5 minutos, pedaço mínimo de 0,2 s.
- **Fluxos de postagem** (29/12, `post-flows.tsx`, tabela `look_post_flows`, rotas `/looks/posts`): um lote com os
  vídeos prontos (escolhidos da Galeria, na ordem do toque), a influencer (conta) e a legenda. As etapas aparecem como
  cartões (Vídeos, Influencer, Conteúdo, Publicação, Resultados). A Publicação é uma fila de um vídeo por vez, com
  "Compartilhar vídeo" (compartilhamento do próprio celular, quando o navegador tem), "Baixar vídeo", "Copiar
  legenda", "Copiar ID do produto" e "Postei, próximo" (marca `flow_videos.posted_at`, o mesmo "postado" da Galeria).
  No computador aparece o QR code (`qr-code.tsx`, desenhado no navegador com `qrcode-generator`) com o endereço
  `/looks/postagem?fluxo=<id>`, que abre o lote no celular depois do login. A situação do lote sai da contagem:
  sem vídeos, pronto para postar, em andamento, concluído. Quem posta é a pessoa: o site não controla o celular nem
  o aplicativo do TikTok.
- **Levar para o celular: QR code ou cabo USB** (pedido do dono em 29/12: "coloca as duas funções, deixa mais
  organizado"; `phone-handoff.tsx`): quadro ao lado da fila, só no computador, com as duas opções. O QR code abre a
  fila do lote no celular (qualquer aparelho). O cabo USB (`lib/phone-usb.ts`) copia os vídeos que faltam postar para
  `/sdcard/Movies/ClipGringa` de um Android, pelo WebUSB do Chrome ou do Edge, com as bibliotecas `@yume-chan/adb*`
  (carregadas só no clique). A pessoa precisa ativar a Depuração USB e tocar em Permitir no celular. É só cópia de
  arquivo (`sync.write`) e o aviso para a galeria enxergar o vídeo: nenhum comando abre aplicativo, toca na tela ou
  posta. O cabeçalho `Permissions-Policy` continua com `usb=()` no site todo e só `/looks/postagem` tem `usb=(self)`
  (`next.config.ts`); como a regra vale desde a carga da página, quem chega pelo menu é recarregado no primeiro clique
  em "Conectar o celular" (`usbBlockedByPage`). Não dá para testar sem um Android de verdade: os testes usam um
  celular de mentira (`phone-handoff.test.tsx`) e o e2e confere a liberação do USB e o erro de "nenhum celular".
- **Passo a passo e atalhos** (pedido do dono em 29/12: "coloca um tutorial e deixa fácil para o membro usar"):
  `LooksGuide` (`looks-guide.tsx`) mostra o caminho inteiro em cinco passos (foto do produto, esperar o Flow, conferir
  e cortar, montar o lote, levar ao celular e postar), cada um com o botão que abre a página dele. Abre sozinho na
  primeira visita ao Looks (`localStorage` `cg-looks-guia-visto`; para o membro, só depois do tutorial de entrada da
  conta, para não abrir uma janela por cima da outra) e volta pelo botão "Como usar o Looks", que fica em todas as
  páginas. Atalhos: na Postagem, "Criar lote com N vídeos prontos" monta o lote com os vídeos da Galeria ainda não
  postados e não descartados (do mais antigo para o mais novo) e já abre a fila; na Galeria, o aviso "N vídeos prontos
  para postar" leva à Postagem; no cabo USB, "Como ativar a Depuração USB" abre o caminho no Android. No e2e,
  `skipTutorial` marca o passo a passo como visto.
- **Ajustes de uso de 29/12 à noite** (pedidos do dono: "colocar um x para apagar a foto que eu anexei" e "deixa mais
  fácil para o cliente usar"): no Fluxo, cada cartão de foto tem um X que apaga a foto depois de confirmar (ela sai da
  Vitrine também, `looksApi.deleteProduct`; foto que está na fila de envio não mostra o X). O botão "Como usar o
  Looks" foi para o cabeçalho da página (`PageHeader.action`), sem ocupar uma linha. No celular, com um lote de
  postagem aberto, o cabeçalho, o aviso de construção e os links das páginas ficam escondidos (`setFocus` no
  `useLooks`, classe `max-sm:hidden`), para o vídeo da vez e os botões caberem na primeira tela.
- **Ajustes do teste real do dono em 30/12** ("depois que eu anexei a extensão ele não me deu atualização", "aqui tem
  2 Camila", "tá demorando", "deixar algo mais animado, mostrando o que tá sendo gerado"):
  - `useFlowConnection` procura a extensão a cada 3 s enquanto ela não aparece (`SEARCH_EVERY_MS`; antes era uma pergunta
    a cada 30 s) e pergunta de novo ao voltar para a aba; devolve `recheck`. Em Conectar ao Flow (`connect-all.tsx`) o
    passo diz "Continuo procurando sozinho", tem o botão "Já instalei, conferir agora" e os passos em conferência dizem
    "aguarde". A recarga automática ficou só como reserva (5 s depois de voltar à aba, com o download lembrado na sessão).
  - Modelo pronto que o Avatar influencer guardou em "Meus modelos" sem foto própria aparece uma vez só, nas Prontas
    (`isPresetCopy` e `resolvePersonaId` em `lib/look-prompts.ts`; a escolha lembrada `mine-p-…` continua valendo).
  - Depois do envio, quem abre o projeto e clica em Começar no Flow é a pessoa. A fila diz "Esperando o seu clique no
    Flow" com o que clicar (`FLOW_NEXT`), em vez de "Gerando no Flow" parado em 0. O `FlowRunPanel` (usado no site todo)
    tem quatro modos (`data-mode`): `waiting` ("Falta um clique seu no Flow", passos e "Abrir o Flow"), `running`
    ("Gerando agora: <cena>, <etapa>. Cena N de T.", cena da vez destacada e pulsando), `paused` (diz como continuar)
    e `done`. O texto da extensão ("aqui no Flow") não aparece mais no site nesses modos.
  - **Extensão 1.25.1:** no Flow novo (`flow.google.com`) o botão "Novo projeto" fica dentro da aba "Projetos" da tela
    inicial, e o guia mandava clicar num botão que não estava na tela (conferido no Chrome do dono em 30/12). Agora o
    guia marca a aba "Projetos" quando o botão não está à vista (`findProjectsTab`), e o `ensureProject` abre a aba
    sozinho antes de procurar o botão.
  - **Extensão 1.25.2** (teste no Chrome do dono, 30/12 à tarde; o projeto do Flow estava cheio de "Falhou"):
    (1) "Falha ao gerar o áudio": o Flow joga o vídeo fora quando o som falha. A extensão liga sozinha "Devolver vídeos
    silenciosos" nas Definições do projeto (engrenagem `settings_2`) antes de animar (`ensureSilentVideos`); com isso o
    vídeo voltou ("Não foi gerado áudio", sem som). (2) O vídeo pronto não chegava à Galeria ("baixado, não enviado, o
    card não mostra o endereço do vídeo"): no Flow novo o card só tem a miniatura, o `<video>` aparece com o mouse por
    cima, e o endereço dele (`flow.google.com/asb/...`) redireciona para `*.googlevideo.com`, que a página não consegue
    ler. Agora `uploadVideo` passa o mouse no card e manda o endereço para o fundo da extensão
    (`clipgringa-upload-url` → `fetchFlowVideo`), que tem a permissão nova `https://*.googlevideo.com/*`. O plano B
    (pelo download) também passou a mandar os cookies.
  - **Extensão 1.25.3** (30/12, 15h): com a aba do Flow em segundo plano o Chrome freia os temporizadores da página
    (até 1 por minuto) e a geração "travava nos ajustes" ou ficava minutos em "tentando de novo em 3s". As esperas da
    extensão (`sleep` → `pause`) passam a ser contadas pelo fundo (`clipgringa-sleep`) quando a aba está escondida.
    O botão do quadro inicial hoje chama "Adicionar ao comando": `chooseStartFrame` aceita o nome novo, tenta o clique
    de verdade e aceita a lista que fecha sozinha. Com a 1.25.2 e a aba do Flow à frente (mensagem `flow-resume`, que
    traz a aba), o primeiro vídeo chegou à Galeria no Chrome do dono (`Look_0e99e385_01_espelho-zoom.mp4`).
    Atenção ao depurar: ler a aba do Flow com outra ferramenta de depuração (Claude in Chrome) enquanto a extensão
    trabalha derruba o clique de verdade dela; acompanhe pela aba do ClipGringa.
  - Aviso de pouco crédito na barra de envio (`looks-low-credits`) quando a conta do Flow mostra menos créditos do que
    o envio pede. Não bloqueia.
- **O que ficou de fora de propósito:** live com vídeo injetado por câmera virtual, rodízio de várias contas do Google
  Flow para multiplicar crédito, fazenda de celulares e robô que controla o celular para postar sozinho no TikTok.
  São formas de burlar a plataforma.
- Testes: `tests/unit/test_looks.py`, `look-flow.test.tsx` (a fila), `looks-frame.test.tsx` (páginas e liberação),
  `video-cut.test.ts`, `video-cutter.test.tsx`, `post-flows.test.tsx`, `phone-handoff.test.tsx`, `phone-usb.test.ts`,
  `e2e/looks-teste.spec.ts`. O envio de verdade ao
  Flow, com a foto como referência, só dá para conferir com a extensão e uma conta do Flow.

## Avatar influencer: ideias prontas junto do tipo de vídeo

Pedido do dono em 29/12 (print da galeria de exemplos: "verifica se essa parte é necessária, se não for tenta incluir
as duas partes em conjunto"). A tela inicial do chat (`components/app/influencer-chat.tsx`, `/influencer`) tinha o passo
"2 Tipo de vídeo" (Nutra, Dropshipping, Mercado Livre, Infoproduto, Shopee) e, lá no fim, uma galeria de exemplos com
os mesmos cinco filtros outra vez ("Todos, Nutra…"), fotos que não batiam com o título (presets genéricos) e o texto
"⚡ Skill" solto. Agora é um bloco só: as ideias (`EXAMPLES` de `lib/influencer-examples.ts`) aparecem dentro do passo 2
(`data-testid="influencer-examples"` dentro de `home-niche`), como cartões de texto com emoji, título e formato.
Sem tipo escolhido aparecem as 10, cada uma com a etiqueta do tipo; ao escolher um tipo ficam só as dele
("Ideias prontas para Shopee:"). Tocar numa ideia preenche o texto do passo 3 e marca o tipo (`recreateExample`).
As fotos `public/influencers/<id>.jpg` e o `models.json` saíram do repositório (as fotos das modelos prontas, em
`public/influencers/presets/`, continuam). A página `/influencer/skills` (skills salvas e fixadas) não mudou.
Testes: `app/influencer/page.test.tsx`, `influencer-chat.test.tsx`, `e2e/membro-passos.spec.ts`.

## Feedback dos membros (popup e página, vai para o e-mail do dono)

Pedido do dono em 30/11 (popup) e em 16/12 (mandar para o e-mail dele): `components/app/suggestion-popup.tsx` (montado no
`app-shell`, para todos os usuários) abre sozinho 12 s depois de a pessoa entrar, com dois campos ("O que podemos
melhorar?" e "Alguma coisa está com problema?"). "Enviar feedback" chama `POST /api/member-feedback` (`lib/suggestion.ts`,
`sendSuggestion`), que repassa para o servidor (`POST /member-feedback`, `backend/src/api/routes/member_feedback.py`):
o texto fica guardado em `member_feedback` e segue por e-mail para o dono (`FEEDBACK_EMAIL`, padrão
`contatoafilink@gmail.com`), com Reply-To do membro (`EmailContent.reply_to`). Se o e-mail falhar, o feedback continua
guardado (`emailed_at` vazio). Limite de 5 envios por hora por conta (ou por endereço, sem conta) e de 40 por hora para todos os visitantes sem conta juntos. O link "Prefiro mandar
pelo WhatsApp" (`wa.me/5511913142143`, texto pronto) ficou como segunda opção.

- **Página pública `/feedback`** (`components/feedback/feedback-form.tsx`): mesmo formulário, sem login, com e-mail
  opcional. É para onde aponta o botão dos e-mails de pedido de feedback enviados aos assinantes (modelos
  `clipgringa_feedback_usa` e `clipgringa_feedback_ativos` na base da Gringatools; o sistema de e-mail de lá não aceita
  link `mailto:`). Com sessão aberta vale o e-mail da conta, nunca o digitado. Tem campo-isca contra robô. Nenhum dado
  pessoal vai em parâmetro de endereço.
- **Popup:** volta em 7 dias depois de "Agora não" e em 15 dias depois de enviar (`localStorage` `cg-sugestao-ate`). Espera
  o tutorial da conta nova e não abre por cima de outra janela. O evento `cg-abrir-sugestao` abre na hora. Nos testes e2e
  a abertura automática fica desligada por `NEXT_PUBLIC_SUGGESTION_POPUP=off` (`playwright.config.ts`); os e-mails caem em
  `e2e/.outbox` (`e2e/feedback-por-email.spec.ts`).
- A rota antiga `POST /feedback` (Discord, do projeto original) continua existindo e não é usada pelo popup.

## Creator (affiliate) program

Creators apply at `/settings/creator-program` (public pitch page: `/affiliate`).
Admins approve/decline/revoke in the `/admin` "Creator Program" panel. Logic
lives in `frontend/src/server/affiliates.ts`; applications are the `affiliates`
table (one per user, `slug` cleared on decline).

- **Approve** creates Stripe promotion code `SLUG` on the shared coupon
  `STRIPE_CREATOR_COUPON_ID` (default `creator-20-3mo`, 20% off for 3 months) and
  grants Pro with `subscription_provider = "affiliate"` (Stripe/Apple webhooks
  never clobber it with a non-paid state).
- **Checkout** applies the coupon from a typed/remembered code (`body.code`) or the
  signup `user_acquisition.ref`. The browser remembers validated `?ref=` codes
  (`lib/creator-code.ts`).
- **Emails** go through the backend `POST /account/affiliate-email` (SES): new
  applications to every `is_admin` user, decisions to the applicant.
- **iOS:** creators' free Pro reaches the app through the billing summary
  (`subscription_provider: "affiliate"`). The audience discount on iPhone is an
  App Store offer code: custom codes on the Pro subscription's "Creator offer"
  (20% off for 3 months), added by hand in App Store Connect; admins then mark
  "App Store code added" and the creator page shows `appStoreRedeemUrl(code)`.
  The app's paywall opens Apple's redeem sheet ("Have a creator code?").

## ClipSpy: acesso à Ad Library (renovação automática)

O token da Ad Library é colado uma vez em Admin, Configurações ("Token da Ad Library",
chave `META_ADLIB_TOKEN`; o ambiente também vale). `backend/src/adlib_auth.py` adota o
token colado mais recente, troca pelo de longa duração (`fb_exchange_token`, com
`META_APP_ID`/`META_APP_SECRET` do Admin, ou `META_ADLIB_APP_ID`/`META_ADLIB_APP_SECRET`
no ambiente quando o app for outro) e renova antes de vencer. Sem token colado que sirva, adota o acesso de
"Entrar com o Facebook" (`fb_meta_auth`) de um administrador, desde que consiga pesquisar
na Ad Library; reconectar o Facebook refaz o acesso com um clique. O token vivo fica
criptografado em `app_settings` (`META_ADLIB_TOKEN_AUTO`) e nunca volta para a tela.
O laço `renew_forever` roda no processo da API (lifespan). `GET /clipspy/status` devolve
`access` (validade, renovação) só para administrador; `POST /clipspy/access/check` confere
na hora. A Meta não tem refresh token: senha trocada ou acesso revogado pedem um token
novo, e o servidor avisa por e-mail (mesmos destinatários dos alertas de segurança).

## Radar de formatos (YouTube Shorts de canais pequenos que estouraram)

Pedido do dono em 01/12: achar todo dia os vídeos curtos que estão viralizando em contas pequenas, por nicho.
`backend/src/format_radar.py` usa só a API oficial de dados do YouTube (`search` com `videoDuration=short` e
`order=viewCount` nos últimos 7 dias, depois `videos` e `channels`); nada é raspado e nenhum vídeo é baixado.
TikTok e Instagram ficaram de fora porque não têm API oficial para isso.

- **Nota de destaque:** visualizações ÷ inscritos do canal. Entra o vídeo de até 180 s, com 10 mil visualizações ou
  mais, de canal com até 50 mil inscritos e nota 2 ou mais (`RADAR_MAX_SECONDS`, `RADAR_MIN_VIEWS`,
  `RADAR_MAX_SUBSCRIBERS`, `RADAR_MIN_RATIO`). Canal que esconde os inscritos fica de fora.
- **Dados:** `radar_niches` (nome, termo, idioma, país; 6 nichos de partida, até 30), `radar_finds` (compartilhados,
  não por conta) e `radar_state` (uma linha: público e última varredura). As regras da API do YouTube pedem no máximo
  30 dias de guarda: o que não reaparece é apagado em `RADAR_KEEP_DAYS` (14).
- **Varredura:** `sweep_forever` no processo da API, uma vez a cada 20 h, só com chave configurada. Cada nicho gasta
  102 das 10.000 unidades diárias. Erro de cota ou de chave para a varredura e fica em `radar_state.last_error`
  (só o administrador vê, já em português). A chave é a `YOUTUBE_DATA_API_KEY` do Admin (ou a `GOOGLE_API_KEY`) e
  nunca aparece em tela, erro ou registro.
- **Rotas** (`api/routes/radar.py`): `GET /radar/status`, `GET /radar/finds`, e só para administrador
  `POST /radar/sweep` (no máximo a cada 10 min), `POST|DELETE /radar/niches`, `POST /radar/audience`.
- **Quem vê:** só o administrador até ele escolher "Todos os membros" na própria tela (`/radar`,
  `components/app/format-radar.tsx`). O item do menu do membro aparece quando `radarAllowed()` diz que sim
  (lembrado 30 min em `sessionStorage`). "Guardar no ClipSpy" (administrador) manda o achado para a biblioteca de
  referências, de onde segue para a modelagem.
- A política de privacidade tem a seção "Dados do YouTube" (PT e EN), exigida pelos termos da API.

## Environment Variables

Required in `.env` (root) or `backend/.env`:

```bash
ASSEMBLY_AI_API_KEY=...              # Required: video transcription
TRANSCRIPTION_LANGUAGE=              # Optional: empty = auto-detect; e.g. es, de, en_us forces it
LLM=google-gla:gemini-3-flash-preview # Format: provider:model-name
GOOGLE_API_KEY=...                   # Or OPENAI_API_KEY / ANTHROPIC_API_KEY
OLLAMA_BASE_URL=http://localhost:11434/v1  # Optional for ollama:* models
OLLAMA_API_KEY=...                   # Optional; required for Ollama Cloud
RERANK_LLM=                          # Optional; model for the long-video candidate rerank (default: LLM)

# Optional
PEXELS_API_KEY=...                   # B-roll stock footage
REDIS_HOST=localhost                 # Default: localhost
REDIS_PORT=6379                      # Default: 6379
QUEUED_TASK_TIMEOUT_SECONDS=180      # Fail-safe for stuck tasks
TEMP_DIR=/tmp                        # Temp file storage
DATABASE_URL=postgresql+asyncpg://...
BETTER_AUTH_SECRET=...               # Frontend auth secret
```

## Common Workflows

### Adding fonts/transitions

Drop `.ttf` files into `backend/fonts/` or `.mp4` files into `backend/transitions/`. They auto-appear via their respective `GET` endpoints.

### Modifying AI clip selection

Edit `backend/src/ai.py`: `simplified_system_prompt` controls selection criteria, `TranscriptSegment` defines the output model, `get_most_relevant_parts_by_transcript()` runs analysis with validation.

### Video processing constraints

- Output: 9:16 vertical format, H.264, even pixel dimensions (`round_to_even()`)
- Subtitles positioned at 75% down the frame
- Virality scoring: `hook_score`, `engagement_score`, `value_score`, `shareability_score` (0-25 each, summed to `virality_score` 0-100)
- Each segment gets an AI-written `hook_title` (3-9 words) burned into the top safe area for the first ~4s (`build_hook_title_ass` in `video_utils.py`), persisted on `generated_clips.hook_title`
- The member can turn the burned title off (07/12): `add_hook_title` on `POST /tasks/` (chip "Título no vídeo" on the home screen) and on `POST /tasks/{id}/settings` (checkbox in the task's settings sheet, regenerates the clips). The choice lives in the task's `source_metadata`; `burned_hook_title()` in `media/captions.py` is the single rule. The title text stays on the clip either way (screen and post caption).
- Static talking-head crops get a slow ~5% Ken Burns punch-in (`kenburns_zoom_fragment`); tracked pans and split screens keep their own motion

## iOS App

A native iOS app ships on the App Store
(https://apps.apple.com/us/app/clipgringa/id6784760040, app id `6784760040`). Its
source lives outside this repo. It talks to the hosted API and bills through
RevenueCat, which is what `frontend/src/app/api/billing/revenuecat-webhook/`
serves; App Store subscribers are blocked from Stripe checkout/portal by the
"managed through the App Store" guard in the billing routes. The www references
the app via `APP_STORE_ID`/`APP_STORE_URL` in `frontend/src/lib/site.ts`
(Smart App Banner meta, JSON-LD `MobileApplication`, hero badge, footer link).

## MCP Server

`mcp/` is a standalone [MCP](https://modelcontextprotocol.io) server
(`clipgringa-mcp`, Python/FastMCP, stdio) that exposes ClipGringa to MCP clients
(Claude Desktop/Code, Cursor, …). It is a thin client over the REST API.

- **Default target:** the hosted API `https://api.clipgringa.gringatools.com`. Override with
  `CLIPGRINGA_API_URL` for self-hosting (e.g. `http://localhost:8000`).
- **Auth:** a per-user API key in `CLIPGRINGA_API_KEY` (see API keys above).
  Self-hosters may instead use `CLIPGRINGA_USER_ID` (+ `CLIPGRINGA_AUTH_SECRET` when
  signing is enforced).
- **Tools:** create/list/get/wait/cancel/resume/delete tasks, list/download/
  export clips, and public discovery (templates, transitions, fonts, B-roll).
- Run with `cd mcp && uv run clipgringa-mcp`. Details in `mcp/README.md`.

## Extension releases (Chrome extension `extension/flow`)

Whenever `extension/flow` changes: bump `manifest.json` version, run `bash scripts/build-extension-zip.sh` (writes the zip and `frontend/public/extensao/version.json`), update the version texts in the frontend (`conectar-flow/page.tsx`, `clone-wizard.tsx`, `link-video.tsx`), and send the zip to the user. Members are told about the update automatically: `ExtensionUpdateNotice` (app-shell) compares their installed version with `version.json` and shows a persistent "Atualização da extensão" notice with a button to `/conectar-flow`, on every visit until they update; the extension badge "NOVA" does the same inside Chrome.
