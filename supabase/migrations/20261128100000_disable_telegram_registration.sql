-- Disable Telegram-based employee registration requests; accounts are created and invited directly by System Admin.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'telegram_bot_settings'
  ) THEN
    UPDATE public.telegram_bot_settings
    SET allow_registration = false,
        is_enabled = false,
        updated_at = NOW();
  END IF;
END $$;
