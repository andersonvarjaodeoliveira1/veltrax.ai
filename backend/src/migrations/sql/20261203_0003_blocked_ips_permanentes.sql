-- Pedido do dono em 03/12, 10h47. Os dois endereços que pediram arquivo-isca ficam bloqueados sem prazo
-- (só saem quando o administrador liberar no Admin).
INSERT INTO blocked_ips (ip, reason, detail, expires_at) VALUES
    ('209.101.217.112', 'ai_probe_visit', 'bloqueio sem prazo pedido pelo dono em 03/12', NULL),
    ('57.141.20.7', 'ai_probe_visit', 'bloqueio sem prazo pedido pelo dono em 03/12', NULL)
ON CONFLICT (ip) DO UPDATE SET expires_at = NULL
