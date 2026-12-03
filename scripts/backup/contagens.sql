-- Contagem exata de linhas por tabela do schema public (saída: tabela<TAB>linhas).
-- Executada pelo backup e pela restauração; as duas listas precisam ser iguais.
SET row_security = off;
SELECT format('select %L || E''\t'' || count(*) from public.%I;', c.relname, c.relname)
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
ORDER BY c.relname
\gexec
