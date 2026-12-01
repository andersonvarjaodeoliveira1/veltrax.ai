-- Radar de formatos: vídeos curtos de canais pequenos que estouraram, achados todo dia pela API oficial do YouTube.
-- Os achados são de todos, não de uma conta. O administrador define os nichos e quem pode ver.
CREATE TABLE IF NOT EXISTS radar_niches (
    id VARCHAR(36) PRIMARY KEY,
    name VARCHAR(80) NOT NULL,
    query VARCHAR(160) NOT NULL,
    language VARCHAR(8) NOT NULL DEFAULT 'pt',
    region VARCHAR(4) NOT NULL DEFAULT 'BR',
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_radar_niches_name ON radar_niches (lower(name));

-- Os números vêm do YouTube e são apagados depois de RADAR_KEEP_DAYS (as regras da API pedem no máximo 30 dias).
CREATE TABLE IF NOT EXISTS radar_finds (
    video_id VARCHAR(20) NOT NULL,
    niche_id VARCHAR(36) NOT NULL REFERENCES radar_niches(id) ON DELETE CASCADE,
    title TEXT NOT NULL DEFAULT '',
    channel_id VARCHAR(40) NOT NULL DEFAULT '',
    channel_title TEXT NOT NULL DEFAULT '',
    thumbnail TEXT NOT NULL DEFAULT '',
    published_at TIMESTAMP WITH TIME ZONE,
    duration_seconds INTEGER NOT NULL DEFAULT 0,
    views BIGINT NOT NULL DEFAULT 0,
    likes BIGINT NOT NULL DEFAULT 0,
    comments BIGINT NOT NULL DEFAULT 0,
    subscribers BIGINT NOT NULL DEFAULT 0,
    ratio DOUBLE PRECISION NOT NULL DEFAULT 0,
    found_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    refreshed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (video_id, niche_id)
);
CREATE INDEX IF NOT EXISTS idx_radar_finds_niche ON radar_finds (niche_id, ratio DESC);

-- Uma linha só, com quem vê o radar e como foi a última varredura.
CREATE TABLE IF NOT EXISTS radar_state (
    id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    audience VARCHAR(10) NOT NULL DEFAULT 'admin',
    last_sweep_at TIMESTAMP WITH TIME ZONE,
    last_error TEXT,
    last_found INTEGER NOT NULL DEFAULT 0
);
INSERT INTO radar_state (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- Nichos de partida. O administrador troca na própria tela do radar.
INSERT INTO radar_niches (id, name, query, language, region) VALUES
    ('0b7f4c1e-0001-4a10-9c01-000000000001', 'GTA 6 (Brasil)', 'gta 6', 'pt', 'BR'),
    ('0b7f4c1e-0001-4a10-9c01-000000000002', 'GTA 6 (EUA)', 'gta 6', 'en', 'US'),
    ('0b7f4c1e-0001-4a10-9c01-000000000003', 'Cortes de podcast', 'cortes podcast', 'pt', 'BR'),
    ('0b7f4c1e-0001-4a10-9c01-000000000004', 'Renda extra', 'renda extra', 'pt', 'BR'),
    ('0b7f4c1e-0001-4a10-9c01-000000000005', 'Skincare (EUA)', 'skincare routine', 'en', 'US'),
    ('0b7f4c1e-0001-4a10-9c01-000000000006', 'Emagrecimento (EUA)', 'weight loss', 'en', 'US')
ON CONFLICT DO NOTHING
