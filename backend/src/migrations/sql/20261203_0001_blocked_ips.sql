-- Endereços de internet bloqueados pela proteção contra robôs (visitante sem conta que pediu arquivo-isca).
-- O bloqueio vale no site e na API até o administrador liberar ou até vencer o prazo.
CREATE TABLE IF NOT EXISTS blocked_ips (
    ip VARCHAR(60) PRIMARY KEY,
    reason VARCHAR(40) NOT NULL,
    detail TEXT NOT NULL DEFAULT '',
    hits INTEGER NOT NULL DEFAULT 1,
    blocked_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    last_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    expires_at TIMESTAMP WITH TIME ZONE
);

-- Pedido do dono em 03/12 para o endereço do alerta das 07h46 (isca pedida por um cliente okhttp, sem conta).
INSERT INTO blocked_ips (ip, reason, detail, expires_at)
VALUES ('209.101.217.112', 'ai_probe_visit', '/api/interno/mapa-do-sistema.json okhttp/4.12.0', now() + interval '30 days')
ON CONFLICT (ip) DO NOTHING
