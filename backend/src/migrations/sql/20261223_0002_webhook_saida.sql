-- Webhook de saida: o membro recebe um POST quando os cortes ficam prontos (Zapier, Make, n8n ou o proprio sistema).
ALTER TABLE users ADD COLUMN IF NOT EXISTS webhook_url VARCHAR(500);
