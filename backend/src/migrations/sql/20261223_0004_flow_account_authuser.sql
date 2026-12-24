-- Índice da conta Google no navegador (authuser) para o site abrir o Flow já na conta certa.
ALTER TABLE flow_accounts ADD COLUMN IF NOT EXISTS authuser INTEGER;
