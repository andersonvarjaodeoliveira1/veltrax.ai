"""Proteção contra robôs e varreduras: bloqueia scanners conhecidos, caminhos de sondagem e excesso de requisições."""
from __future__ import annotations

import ipaddress
import re
import time
from collections import defaultdict, deque

from starlette.responses import JSONResponse

# Ferramentas de varredura/ataque e copiadores de site. (Navegadores, extensão, Stripe e RevenueCat não entram aqui.)
BLOCKED_AGENTS = re.compile(
    r"sqlmap|nikto|nmap|masscan|nuclei|wpscan|gobuster|dirbuster|dirb/|feroxbuster|ffuf|wfuzz|acunetix|nessus|openvas|"
    r"burp|zgrab|zmap|shodan|censys|netsparker|arachni|havij|metasploit|hydra|httrack|webcopier|teleport|"
    r"scrapy|python-scrapy|go-http-client/1\.1 \(scanner\)|libwww-perl|nutch|masscan",
    re.I,
)
# Robôs e agentes de IA que leem sistemas a pedido de alguém. A API só atende o site e as chaves de API dos membros.
AI_AGENTS = re.compile(
    r"gptbot|chatgpt-user|oai-searchbot|claudebot|claude-user|claude-searchbot|claude-web|anthropic-ai|perplexitybot|perplexity-user|"
    r"mistralai-user|cohere-ai|deepseekbot|google-cloudvertexbot|gemini-deep-research|googleagent-|google-agent|google-notebooklm|"
    r"google-gemininotebook|google-gemini-cli|googleother|amazonbot|amzn-user|amazonbuyforme|novaact|bedrockbot|meta-externalagent|"
    r"bytespider|ccbot|ai2bot|manus-user|twinagent|firecrawl|crawl4ai|diffbot",
    re.I,
)
# Caminhos que só robôs de varredura pedem (a aplicação não tem nada disso).
PROBE_PATHS = re.compile(
    r"^/(?:\.env|\.git|\.svn|\.hg|\.aws|\.ssh|\.DS_Store|wp-admin|wp-login|wp-content|wp-includes|xmlrpc\.php|phpmyadmin|pma|"
    r"admin\.php|config\.php|shell|cgi-bin|vendor/phpunit|actuator|server-status|manager/html|solr|\.well-known/security\.txt\.bak|"
    r"backup|dump|db\.sql|database\.sql|id_rsa|docker-compose|Dockerfile|package\.json|composer\.json)",
    re.I,
)

WINDOW = 60.0
LIMIT_PER_MINUTE = 240       # por IP, para quem chega direto (sem ser o próprio site do ClipGringa)
PROBE_STRIKES = 6            # 404 seguidos em 1 minuto = suspeito
BAN_SECONDS = 600
# O webhook da Meta chega de poucos IPs e em rajada; ele é protegido pela assinatura do app, não pelo limite por IP.
_EXEMPT = ("/health", "/facebook/webhook")


class Guard:
    def __init__(self) -> None:
        self.hits: dict[str, deque[float]] = defaultdict(deque)
        self.strikes: dict[str, deque[float]] = defaultdict(deque)
        self.banned: dict[str, float] = {}
        # Endereços bloqueados pela isca dos robôs (carregados do banco por `ip_blocks`).
        self.blocked_ips: set[str] = set()

    def client_ip(self, request) -> str:
        forwarded = request.headers.get("x-forwarded-for", "")
        first = forwarded.split(",")[0].strip() if forwarded else ""
        return first or (request.client.host if request.client else "unknown")

    @staticmethod
    def internal(ip: str) -> bool:
        try:
            addr = ipaddress.ip_address(ip)
        except ValueError:
            return False
        return addr.is_private or addr.is_loopback

    def _trim(self, dq: deque, now: float) -> None:
        while dq and now - dq[0] > WINDOW:
            dq.popleft()

    def check(self, request, now: float | None = None) -> str | None:
        """Devolve o motivo do bloqueio ('ip_blocked', 'scanner', 'probe', 'banned', 'rate', 'ai_visit') ou None."""
        now = time.monotonic() if now is None else now
        path = request.url.path
        if path in _EXEMPT:
            return None
        ip = self.client_ip(request)
        if ip in self.blocked_ips:
            return "ip_blocked"
        if ip in self.banned:
            if now < self.banned[ip]:
                return "banned"
            del self.banned[ip]
        if BLOCKED_AGENTS.search(request.headers.get("user-agent", "")):
            self.banned[ip] = now + BAN_SECONDS
            return "scanner"
        # Agente de IA: declarado no User-Agent ou assinado (Signature-Agent, como o agente do ChatGPT se identifica).
        if request.headers.get("signature-agent") or AI_AGENTS.search(request.headers.get("user-agent", "")):
            return "ai_visit"
        if PROBE_PATHS.match(path):
            self.banned[ip] = now + BAN_SECONDS
            return "probe"
        # O site do ClipGringa fala com a API pela rede interna; o limite vale para quem vem de fora.
        if not self.internal(ip):
            dq = self.hits[ip]
            self._trim(dq, now)
            dq.append(now)
            if len(dq) > LIMIT_PER_MINUTE:
                return "rate"
        return None

    def note_status(self, request, status: int, now: float | None = None) -> None:
        """Muitos 404 seguidos vindos de fora indicam varredura: bloqueia o IP por um tempo."""
        if status != 404:
            return
        ip = self.client_ip(request)
        if self.internal(ip):
            return
        now = time.monotonic() if now is None else now
        dq = self.strikes[ip]
        self._trim(dq, now)
        dq.append(now)
        if len(dq) >= PROBE_STRIKES:
            self.banned[ip] = now + BAN_SECONDS
            dq.clear()
            from .security_alerts import buffer

            buffer.add("ban", ip, f"{PROBE_STRIKES} erros 404 em 1 minuto", dedupe_seconds=300)

    def sweep(self, now: float | None = None) -> None:
        now = time.monotonic() if now is None else now
        for table in (self.hits, self.strikes):
            for ip in [k for k, dq in table.items() if not dq or now - dq[-1] > WINDOW]:
                del table[ip]
        for ip in [k for k, until in self.banned.items() if until < now]:
            del self.banned[ip]


guard = Guard()
_last_sweep = 0.0


async def security_middleware(request, call_next):
    global _last_sweep
    now = time.monotonic()
    if now - _last_sweep > 120:
        _last_sweep = now
        guard.sweep(now)
    reason = guard.check(request, now)
    if reason == "ip_blocked":
        from .ip_blocks import MESSAGE

        return JSONResponse({"detail": MESSAGE, "code": "ip_blocked"}, status_code=403, headers={"Cache-Control": "no-store"})
    if reason:
        if reason != "banned":
            from .security_alerts import buffer

            buffer.add(reason, guard.client_ip(request), f"{request.method} {request.url.path[:80]} · {request.headers.get('user-agent', '')[:60]}", dedupe_seconds=300)
        status = 429 if reason in ("rate", "banned") else 403
        return JSONResponse({"detail": "Forbidden" if status == 403 else "Too many requests"}, status_code=status, headers={"Retry-After": "600"} if status == 429 else {})
    response = await call_next(request)
    guard.note_status(request, response.status_code)
    return response
