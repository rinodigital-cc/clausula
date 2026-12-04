-- Cria/atualiza a credencial única de runtime (apoia_runtime) no Supabase.
-- Rodar no SQL Editor do projeto. A SENHA É GERADA PELO PRÓPRIO BANCO e
-- aparece UMA vez no resultado, já dentro da URL de conexão: copie direto
-- para a variável DATABASE_URL_RUNTIME na Vercel. Não salve em outro lugar.
--
-- Segurança: NOINHERIT = o login sozinho não lê nenhuma tabela; a aplicação
-- assume o papel de cada operação com SET LOCAL ROLE dentro da transação, e a
-- RLS continua valendo como hoje. Não altera nada que a produção usa.
DO $$
DECLARE pw text := encode(extensions.gen_random_bytes(24), 'hex');
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'apoia_runtime') THEN
    CREATE ROLE apoia_runtime LOGIN NOINHERIT;
  END IF;
  ALTER ROLE apoia_runtime LOGIN NOINHERIT;  -- BYPASSRLS/SUPERUSER já nascem falsos
  GRANT app_user, app_bootstrap, app_platform, app_worker, app_public TO apoia_runtime;
  EXECUTE format('ALTER ROLE apoia_runtime PASSWORD %L', pw);
  PERFORM set_config('apoia.nova_senha', pw, false);
END $$;

SELECT 'postgres://apoia_runtime.cvhujdexzvtjlnqnffai:' || current_setting('apoia.nova_senha')
       || '@aws-1-sa-east-1.pooler.supabase.com:6543/postgres' AS database_url_runtime;
