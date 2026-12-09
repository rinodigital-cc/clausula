/**
 * Ingestão de um documento: extrai → divide por cláusula → indexa.
 *
 * O worker roda com o papel `app_worker` e define o contexto de tenant DO
 * TRABALHO antes de tocar em qualquer dado: a RLS continua valendo para ele.
 * Estados reais, nesta ordem: queued → processing → ready | ready_with_warnings | failed.
 */
import { readOriginal } from "../../src/lib/storage";
import type postgres from "postgres";
import { withWorkerTenant, type SqlClient } from "../../src/lib/db/client";
import { dividirDocumento, limparCabecalhos } from "../ai/nucleo";
import { extractPdf, ExtractionError } from "../ai/extract";

type SqlInput = SqlClient | ReturnType<typeof postgres>;
type Sql = SqlClient;
type Tx = SqlClient;

const SECTION_MAP: Record<string, string> = {
  coverage: "coverage",
  exclusion: "exclusion",
  condition: "waiting_period",
  definition: "definition",
  procedure: "procedure",
  other: "general",
};

const KEY_RE = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.pdf$/;

async function inTenant<T>(_sql: Sql, orgId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withWorkerTenant(orgId, fn);
}

async function setStage(sql: Sql, orgId: string, versionId: string, stage: string, status = "processing") {
  await inTenant(sql, orgId, (tx) => tx`UPDATE source_versions SET status = ${status}, stage = ${stage} WHERE id = ${versionId}`);
}

export type JobOutcome = { jobId: string; versionId: string; status: "ready" | "ready_with_warnings" | "failed" | "retry"; detail?: string };

/** Processa UM trabalho da fila, se houver. Devolve null quando a fila está vazia. */
export async function processOneJob(sqlInput: SqlInput): Promise<JobOutcome | null> {
  const sql = sqlInput as unknown as SqlClient;
  const [job] = await sql<{ job_id: string; org_id: string; source_version_id: string; attempts: number }[]>`
    SELECT * FROM claim_ingestion_job()
  `;
  if (!job) return null;
  const { job_id: jobId, org_id: orgId, source_version_id: versionId } = job;

  try {
    const meta = await inTenant(sql, orgId, async (tx) => {
      const [v] = await tx<{ file_key: string | null; source_id: string; is_current: boolean; specialist_id: string }[]>`
        SELECT v.file_key, v.source_id, v.is_current, s.specialist_id
        FROM source_versions v JOIN knowledge_sources s ON s.id = v.source_id
        WHERE v.id = ${versionId}
      `;
      return v;
    });
    if (!meta || !meta.file_key || !KEY_RE.test(meta.file_key)) {
      throw new ExtractionError("arquivo ausente", "O arquivo original não foi encontrado. Envie o documento de novo.");
    }

    await setStage(sql, orgId, versionId, "Lendo arquivo");
    const data = new Uint8Array(await readOriginal(meta.file_key));

    await setStage(sql, orgId, versionId, "Extraindo texto");
    const { pages, pageCount } = await extractPdf(data);
    const pagesWithoutText = pages.map((t, i) => (t.replace(/\s/g, "").length < 20 ? i + 1 : 0)).filter(Boolean);
    const totalChars = pages.reduce((n, t) => n + t.replace(/\s/g, "").length, 0);
    if (totalChars < 80 || pagesWithoutText.length / Math.max(1, pageCount) > 0.8) {
      throw new ExtractionError(
        "sem camada de texto",
        "O PDF não tem texto selecionável (provavelmente é digitalizado). Reconhecimento de texto em imagem ainda não está disponível: envie a versão digital do documento.",
      );
    }

    // Evidências candidatas, não metadados confirmados. Nunca inferir vigência de uma data solta.
    const metadataEvidence: { kind: string; page: number; excerpt: string }[] = [];
    const patterns = [
      { kind: "susep", re: /(?:processo\s+(?:administrativo\s+)?susep|susep\s*(?:n[º°o.]\s*)?)\s*[:–-]?\s*\d{5}[.\s]?\d{6}\s*\/\s*\d{4}\s*-\s*\d{2}/gi },
      { kind: "vigencia", re: /(?:in[ií]cio\s+(?:da|de)\s+vig[eê]ncia|vig[eê]ncia\s+a\s+partir\s+de)\s*[:–-]?\s*\d{1,2}[/.\-]\d{1,2}[/.\-]\d{4}/gi },
    ];
    for (let page = 0; page < pages.length && metadataEvidence.length < 20; page++) {
      for (const { kind, re } of patterns) {
        for (const match of (pages[page] ?? "").matchAll(re)) {
          if (metadataEvidence.length >= 20) break;
          metadataEvidence.push({ kind, page: page + 1, excerpt: match[0].slice(0, 240) });
        }
      }
    }

    // Compare only names visible under the current tenant's worker context.
    const catalog = await inTenant(sql, orgId, async (tx) => ({
      insurers: await tx<{ name: string }[]>`SELECT name FROM insurers`,
      products: await tx<{ name: string }[]>`SELECT name FROM products`,
    }));
    const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const opening = pages.slice(0, 5).map(normalize);
    for (const [kind, entries] of [["seguradora", catalog.insurers], ["produto", catalog.products]] as const) {
      for (const entry of entries) {
        if (metadataEvidence.length >= 30) break;
        const name = normalize(entry.name);
        if (name.length < 5) continue;
        const page = opening.findIndex((text) => (" " + text + " ").includes(" " + name + " "));
        if (page >= 0) metadataEvidence.push({ kind, page: page + 1, excerpt: entry.name.slice(0, 240) });
      }
    }

    await setStage(sql, orgId, versionId, `Organizando por cláusula (${pageCount} páginas)`);
    const trechos = dividirDocumento(limparCabecalhos(pages));
    const suspicious = trechos.filter((t) => t.suspicious).length;
    if (trechos.length === 0) {
      throw new ExtractionError("sem trechos indexáveis", "O texto foi extraído, mas não foi possível identificar trechos para consulta. Revise o PDF antes de reprocessar.");
    }

    await inTenant(sql, orgId, async (tx) => {
      // Reprocessamento: apaga o que a própria versão tinha (worker tem DELETE desde a 0010).
      await tx`DELETE FROM chunks WHERE source_version_id = ${versionId}`;
      await tx`DELETE FROM document_pages WHERE source_version_id = ${versionId}`;

      // Lotes limitados reduzem viagens ao banco sem alterar a atomicidade.
      const batchSize = 50;
      for (let i = 0; i < pages.length; i += batchSize) {
        const batch = pages.slice(i, i + batchSize).map((content, offset) => ({
          page_number: i + offset + 1, content: content ?? "",
        }));
        await tx`
          INSERT INTO document_pages (org_id, source_version_id, page_number, content)
          SELECT ${orgId}::uuid, ${versionId}::uuid, p.page_number, p.content
          FROM jsonb_to_recordset(${JSON.stringify(batch)}::text::jsonb)
            AS p(page_number integer, content text)
        `;
      }
      let ordinal = 0;
      for (const t of trechos) {
        ordinal++;
        await tx`
          INSERT INTO chunks (org_id, specialist_id, source_version_id, ordinal, clause_path, clause_title, section_kind,
                              page_start, page_end, content, heading_trail, suspicious)
          VALUES (${orgId}, ${meta.specialist_id}, ${versionId}, ${ordinal}, ${t.clause_path}, ${t.clause_title},
                  ${SECTION_MAP[t.section_kind] ?? "general"}, ${t.page_number}, ${t.page_number}, ${t.content},
                  ${t.heading_trail}, ${t.suspicious})
        `;
      }

      const warnings =
        pagesWithoutText.length || suspicious
          ? { pages_without_text: pagesWithoutText, suspicious_chunks: suspicious }
          : null;
      const status = warnings ? "ready_with_warnings" : "ready";
      const warningSummary = warnings || metadataEvidence.length ? { ...warnings, metadata_evidence: metadataEvidence } : null;

      // Nova versão de um documento existente: a anterior só sai de cena AGORA, pronta a nova.
      if (!meta.is_current) {
        await tx`
          UPDATE source_versions SET is_current = false, status = 'superseded', stage = 'Substituída'
          WHERE source_id = ${meta.source_id} AND is_current
        `;
      }
      await tx`
        UPDATE source_versions SET status = ${status}, stage = ${status === "ready" ? "Pronto" : "Pronto com ressalvas"},
               is_current = true, page_count = ${pageCount}, chunk_count = ${ordinal}, processed_at = now(),
               error_message = NULL, warning_summary = ${warningSummary ? JSON.stringify(warningSummary) : null}::text::jsonb
        WHERE id = ${versionId}
      `;
      await tx`UPDATE ingestion_jobs SET status = 'done', last_error = NULL WHERE id = ${jobId}`;
      await tx`
        INSERT INTO audit_logs (org_id, actor_id, actor_type, action, entity_type, entity_id, metadata)
        VALUES (${orgId}, NULL, 'system', 'document.processed', 'source_version', ${versionId},
                ${JSON.stringify({ pages: pageCount, chunks: ordinal, status })}::text::jsonb)
      `;
    });
    return { jobId, versionId, status: pagesWithoutText.length || suspicious ? "ready_with_warnings" : "ready" };
  } catch (e) {
    const err = e as Error;
    const userMessage = err instanceof ExtractionError ? err.userMessage : "Falha inesperada ao processar. Tente reprocessar.";
    const permanent = err instanceof ExtractionError;
    const lastAttempt = job.attempts >= 3;
    console.error(JSON.stringify({ level: "error", event: "ingestion_failed", jobId, versionId, message: err.message }));
    await inTenant(sql, orgId, async (tx) => {
      if (permanent || lastAttempt) {
        await tx`UPDATE source_versions SET status = 'failed', stage = 'Falhou', error_message = ${userMessage} WHERE id = ${versionId}`;
        await tx`UPDATE ingestion_jobs SET status = 'failed', last_error = ${err.message.slice(0, 500)} WHERE id = ${jobId}`;
      } else {
        const backoff = 30 * 2 ** (job.attempts - 1);
        await tx`UPDATE source_versions SET status = 'queued', stage = 'Aguardando nova tentativa' WHERE id = ${versionId}`;
        await tx`
          UPDATE ingestion_jobs SET status = 'queued', last_error = ${err.message.slice(0, 500)},
                 run_after = now() + make_interval(secs => ${backoff})
          WHERE id = ${jobId}
        `;
      }
    });
    return { jobId, versionId, status: permanent || lastAttempt ? "failed" : "retry", detail: userMessage };
  }
}
