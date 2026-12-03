-- De que endereço de internet cada conta entrou (o site grava a cada sessão aberta).
-- Serve para dizer ao administrador quais contas usaram um endereço que caiu na isca dos robôs.
CREATE TABLE IF NOT EXISTS account_ips (
    user_id VARCHAR(36) NOT NULL,
    ip VARCHAR(60) NOT NULL,
    hits INTEGER NOT NULL DEFAULT 1,
    first_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    last_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, ip)
);
CREATE INDEX IF NOT EXISTS idx_account_ips_ip ON account_ips (ip)
