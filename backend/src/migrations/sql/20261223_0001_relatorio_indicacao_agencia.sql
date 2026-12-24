-- Relatório mensal (quantos cortes, minutos e postagens), programa de indicação e modo agência.
-- Tudo criado de forma idempotente: instalação antiga ganha as tabelas sem perder nada.

-- Relatório mensal: guarda o que já foi enviado (um envio por pessoa e mês).
CREATE TABLE IF NOT EXISTS monthly_reports (
    user_id VARCHAR(36) NOT NULL,
    month VARCHAR(7) NOT NULL,
    clips INTEGER NOT NULL DEFAULT 0,
    seconds DOUBLE PRECISION NOT NULL DEFAULT 0,
    posts INTEGER NOT NULL DEFAULT 0,
    sent_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, month)
);

-- Programa de indicação ("indique e ganhe X cortes").
-- referral_code é o código público de quem indica, e bonus_tasks são cortes extras já ganhos.
ALTER TABLE users ADD COLUMN IF NOT EXISTS referral_code VARCHAR(20);
ALTER TABLE users ADD COLUMN IF NOT EXISTS bonus_tasks INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_referral_code ON users (lower(referral_code));

-- Quem indicou quem: uma linha por pessoa indicada (a recompensa sai uma vez só).
CREATE TABLE IF NOT EXISTS referrals (
    id VARCHAR(36) PRIMARY KEY,
    referrer_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    referred_id VARCHAR(36) NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    code VARCHAR(20) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'concluido',
    reward_tasks INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    completed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_referrals_referrer ON referrals (referrer_id, created_at DESC);

-- Modo agência: uma conta principal (dono) liga contas de clientes e pessoas da equipe com permissão.
-- kind: 'conta' (conta de cliente que o dono acompanha) ou 'equipe' (pessoa que trabalha na conta do dono).
-- role: 'dono' (tudo), 'editor' (gera cortes e edita) ou 'leitor' (só vê).
CREATE TABLE IF NOT EXISTS agency_links (
    id VARCHAR(36) PRIMARY KEY,
    agency_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind VARCHAR(20) NOT NULL DEFAULT 'equipe',
    role VARCHAR(20) NOT NULL DEFAULT 'editor',
    label VARCHAR(120) NOT NULL DEFAULT '',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    UNIQUE (agency_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_agency_links_user ON agency_links (user_id);
