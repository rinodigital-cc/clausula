-- =====================================================================
-- 0020 — painel da plataforma lista os PDFs de cada corretora (só dados
-- de cadastro). O operador vê nome, seguradora, tipo, situação e datas.
-- Continua SEM acesso a páginas, trechos, chave do arquivo no Storage ou
-- hash: para abrir ou mexer nos PDFs, ele entra na corretora (fica
-- registrado em audit_logs como platform.entered_brokerage).
-- Aditiva e reversível (REVOKE + DROP POLICY).
-- =====================================================================
GRANT SELECT (id, org_id, title, doc_type, insurer_id, status, created_at, updated_at, deleted_at)
  ON knowledge_sources TO app_platform;
CREATE POLICY platform_read ON knowledge_sources FOR SELECT TO app_platform USING (true);

-- source_versions já tinha (id, org_id, status, created_at) para a contagem.
GRANT SELECT (source_id, version_number, is_current, file_size, page_count, valid_until, updated_at)
  ON source_versions TO app_platform;
