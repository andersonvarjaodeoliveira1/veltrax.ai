-- Looks com IA (29/12): corte simples dos resultados e lotes de postagem para postar pelo celular
ALTER TABLE flow_videos ADD COLUMN IF NOT EXISTS cut_from VARCHAR(36);
CREATE TABLE IF NOT EXISTS look_post_flows (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL,
    name VARCHAR(80) NOT NULL DEFAULT '',
    influencer VARCHAR(60) NOT NULL DEFAULT '',
    caption TEXT NOT NULL DEFAULT '',
    video_ids TEXT NOT NULL DEFAULT '[]',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP WITH TIME ZONE
);
CREATE INDEX IF NOT EXISTS idx_look_post_flows_user ON look_post_flows (user_id, created_at DESC) WHERE deleted_at IS NULL
