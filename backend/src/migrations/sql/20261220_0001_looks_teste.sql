-- Looks com IA (teste, 20/12): vitrine de produtos do membro, envios ao Flow e situação de cada resultado
CREATE TABLE IF NOT EXISTS look_products (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL,
    name VARCHAR(120) NOT NULL DEFAULT '',
    code VARCHAR(60) NOT NULL DEFAULT '',
    link TEXT NOT NULL DEFAULT '',
    influencer VARCHAR(60) NOT NULL DEFAULT '',
    look TEXT NOT NULL DEFAULT '',
    path TEXT NOT NULL,
    size BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP WITH TIME ZONE
);
CREATE INDEX IF NOT EXISTS idx_look_products_user ON look_products (user_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE TABLE IF NOT EXISTS look_runs (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL,
    product_id VARCHAR(36) NOT NULL,
    influencer VARCHAR(60) NOT NULL DEFAULT '',
    package VARCHAR(120) NOT NULL,
    poses TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_look_runs_user ON look_runs (user_id, package);
ALTER TABLE flow_videos ADD COLUMN IF NOT EXISTS posted_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE flow_videos ADD COLUMN IF NOT EXISTS review VARCHAR(12) NOT NULL DEFAULT ''
