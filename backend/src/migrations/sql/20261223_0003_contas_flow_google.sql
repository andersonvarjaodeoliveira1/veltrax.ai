-- Várias contas do Flow e do Google por membro: a ativa recebe os créditos lidos na tela
-- e o site passa para a próxima conta quando a ativa chega a zero.
CREATE TABLE IF NOT EXISTS flow_accounts (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    label VARCHAR(80) NOT NULL DEFAULT '',
    email VARCHAR(255) NOT NULL DEFAULT '',
    plan VARCHAR(40),
    credits INTEGER,
    active BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    checked_at TIMESTAMP WITH TIME ZONE
);
CREATE INDEX IF NOT EXISTS idx_flow_accounts_user ON flow_accounts (user_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_flow_accounts_one_active ON flow_accounts (user_id) WHERE active;
