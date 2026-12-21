-- Looks com IA (21 de dezembro) quem usa a tela, começa só com o administrador e ele libera para os membros depois de testar
CREATE TABLE IF NOT EXISTS looks_state (
    id INTEGER PRIMARY KEY,
    audience VARCHAR(12) NOT NULL DEFAULT 'admin',
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO looks_state (id) VALUES (1) ON CONFLICT (id) DO NOTHING
