-- =====================================================================
-- 0019 — completa a 0017: uuidv7() chama extensions.gen_random_bytes, e o
-- schema extensions só tinha USAGE para app_bootstrap e app_platform.
-- Sem isso, toda gravação feita como app_user (corretora), app_worker
-- (processador) ou app_public falha no Supabase com
-- "function gen_random_bytes(integer) does not exist".
-- Aditiva. No Postgres local (sem schema extensions) não faz nada.
-- =====================================================================
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'extensions') THEN
    GRANT USAGE ON SCHEMA extensions TO app_user, app_worker, app_public;
  END IF;
END
$$;
