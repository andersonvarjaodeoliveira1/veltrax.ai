-- Feedback dos membros (pedido do dono em 16/12). Cada envio fica guardado e segue por e-mail para o dono
CREATE TABLE IF NOT EXISTS member_feedback (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36),
    email VARCHAR(255),
    source VARCHAR(20) NOT NULL DEFAULT 'popup',
    improve TEXT NOT NULL DEFAULT '',
    problem TEXT NOT NULL DEFAULT '',
    page VARCHAR(200) NOT NULL DEFAULT '',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    emailed_at TIMESTAMP WITH TIME ZONE
);
CREATE INDEX IF NOT EXISTS idx_member_feedback_created ON member_feedback (created_at DESC)
