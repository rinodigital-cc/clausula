import { handleCallback } from "@vercel/queue";
import { workerPool } from "@/lib/db/client";
import { processOneJob } from "../../../../../services/worker/ingest";
import { dispatchEmails } from "../../../../../services/worker/email";

export const maxDuration = 300;
/** Começa outro documento só se ainda sobrar folga para um PDF grande (o limite da função é 300 s). */
const DRAIN_BUDGET_MS = 90_000;

// SDK verifies queue delivery. Never expose an unauthenticated drain endpoint.
export const POST = handleCallback(async (message: { kind: string }) => {
  if (message.kind !== "wake") throw new Error("Mensagem de processamento inválida");
  if (process.env.PROCESSING_DRIVER !== "vercel") throw new Error("Processamento não habilitado");
  const sql = workerPool();
  // Um aviso esvazia a fila em sequência, dentro de um orçamento de tempo:
  // documentos recolocados na fila não dependem de um aviso cada.
  const started = Date.now();
  const outcomes: string[] = [];
  let retry = false;
  while (Date.now() - started < DRAIN_BUDGET_MS) {
    const result = await processOneJob(sql);
    if (!result) break;
    outcomes.push(result.status);
    if (result.status === "retry") { retry = true; break; }
  }
  const emails = await dispatchEmails(sql, 5);
  console.info(JSON.stringify({ event: "processing_batch", processed: outcomes.length, outcomes, emails }));
  if (retry || emails.failed) throw new Error("Nova tentativa necessária");
}, {
  // Existing DB lease expires after 10 minutes: retry after expiry if execution dies.
  retry: (_error, metadata) => metadata.deliveryCount >= 5 ? { acknowledge: true } : { afterSeconds: 650 },
});
