-- Diagnóstico da fila de processamento de PDFs — SOMENTE LEITURA.
-- Uso: Supabase → SQL Editor (projeto da homologação), colar e executar.
-- A transação é READ ONLY: qualquer escrita é recusada pelo próprio banco.
-- Não mostra conteúdo de documento, só situação, datas e motivo.

BEGIN TRANSACTION READ ONLY;

-- 1. Versões paradas ou com falha, por corretora.
SELECT o.name                         AS corretora,
       s.title                        AS documento,
       v.version_number               AS versao,
       v.status                       AS situacao,
       v.stage                        AS etapa,
       v.error_message                AS motivo_mostrado,
       v.created_at                   AS enviado_em,
       v.file_key IS NOT NULL         AS tem_arquivo,
       j.status                       AS trabalho,
       j.attempts                     AS tentativas,
       j.run_after                    AS proxima_tentativa,
       j.locked_at                    AS reservado_em,
       left(j.last_error, 160)        AS erro_interno,
       CASE
         WHEN v.status = 'failed' AND v.error_message ILIKE '%digitalizado%' THEN 'precisa de OCR (ou versão digital)'
         WHEN v.status = 'failed' AND v.error_message ILIKE '%não foi encontrado%' THEN 'arquivo ausente: reenviar o PDF'
         WHEN v.status = 'failed' THEN 'processar de novo'
         WHEN v.status IN ('queued','processing') AND (j.id IS NULL
              OR j.status IN ('failed','done')
              OR (j.status = 'queued'  AND j.run_after < now() - interval '15 minutes')
              OR (j.status = 'running' AND j.locked_at < now() - interval '15 minutes'))
           THEN 'parado: processar de novo (destrava)'
         WHEN v.status IN ('queued','processing') THEN 'em andamento: aguardar'
       END                            AS acao_sugerida
FROM source_versions v
JOIN knowledge_sources s ON s.id = v.source_id AND s.deleted_at IS NULL
JOIN organizations o     ON o.id = v.org_id
LEFT JOIN LATERAL (
  SELECT * FROM ingestion_jobs q WHERE q.source_version_id = v.id ORDER BY q.created_at DESC LIMIT 1
) j ON true
WHERE v.status IN ('queued','processing','failed')
ORDER BY o.name, v.created_at;

-- 2. Resumo por corretora.
SELECT o.name AS corretora,
       count(*) FILTER (WHERE v.status IN ('ready','ready_with_warnings')) AS prontos,
       count(*) FILTER (WHERE v.status IN ('queued','processing'))         AS na_fila_ou_processando,
       count(*) FILTER (WHERE v.status = 'failed')                         AS com_falha
FROM source_versions v JOIN organizations o ON o.id = v.org_id
WHERE v.is_current
GROUP BY o.name ORDER BY o.name;

ROLLBACK;
