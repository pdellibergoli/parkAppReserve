-- Parametri dinamici per il sistema a gettoni e le assegnazioni consecutive
INSERT INTO system_settings (key, value, updated_at)
VALUES
  ('token_period_months', '3', now()),
  ('consecutive_reset_period', 'quarterly', now()),
  ('break_streak_on_not_assigned', 'true', now()),
  ('max_consecutive_assignments', '3', now())
ON CONFLICT (key) DO NOTHING;
