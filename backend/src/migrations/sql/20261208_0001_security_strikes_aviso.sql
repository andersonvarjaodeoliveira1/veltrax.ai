-- Aviso de atitude suspeita com confirmação: quando o aviso foi dado e quando a pessoa apertou Entendido
ALTER TABLE security_strikes ADD COLUMN IF NOT EXISTS warned_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE security_strikes ADD COLUMN IF NOT EXISTS acknowledged_at TIMESTAMP WITH TIME ZONE
