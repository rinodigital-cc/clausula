/**
 * Teste de integração do FLUXO P0, contra PostgreSQL real, sem mock.
 *
 * Caminho: plataforma cria corretora → proprietário aceita convite → convida
 * corretor → corretor cria acesso → documentos enviados → worker processa →
 * consultas com fonte → histórico → feedback → lacuna vira conhecimento.
 * E o lado negativo: isolamento entre corretoras, convite vencido/usado/de
 * outro e-mail, documento inválido, sem texto, com injeção, vencido,
 * conflito entre fontes e papéis de banco sem privilégio indevido.
 *
 * Rodar: npm run test:integration  (precisa das variáveis de .env.local)
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { closePools, withPlatform, withTenant } from "@/lib/db/client";
import { resolveSession, type Session } from "@/lib/auth/session";
import { brokerageEmailHistory, createBrokerage, enterBrokerage, listBrokerageDocuments, listBrokerages, reissueOwnerInvite } from "@/lib/domain/platform";
import {
  acceptInvitation,
  inviteMember,
  listMembers,
  previewInvitation,
  registerAndAccept,
  removeMember,
} from "@/lib/domain/members";
import { createProduct, listCatalog } from "@/lib/domain/catalog";
import { getDocument, getPage, getVersionFile, listDocuments, uploadDocument, reprocessVersion } from "@/lib/domain/documents";
import { ask, getConversation, giveFeedback, knowledgeOverview, listConversations } from "@/lib/domain/consult";
import { buildSuggestions } from "@/lib/domain/suggestions";
import { listGaps, resolveGap } from "@/lib/domain/gaps";
import { requestPasswordReset, resetPassword } from "@/lib/domain/account";
import { submitLead } from "@/lib/domain/leads";
import { processOneJob } from "../../services/worker/ingest";
import { dispatchEmails } from "../../services/worker/email";
import type { CurrentUser } from "@/lib/auth/web";
import { assertDisposableDatabase } from "../safety";

assertDisposableDatabase();

const admin = postgres(process.env.DATABASE_URL_ADMIN!, { onnotice: () => {}, max: 2 });
const worker = postgres(process.env.WORKER_DATABASE_URL!, { onnotice: () => {}, max: 2, prepare: false });
const platformDb = postgres(process.env.PLATFORM_DATABASE_URL!, { onnotice: () => {}, max: 1, prepare: false });
const publicDb = postgres(process.env.PUBLIC_DATABASE_URL!, { onnotice: () => {}, max: 1, prepare: false });

let pass = 0;
let fail = 0;
const results: { id: string; name: string; ok: boolean; detail?: string }[] = [];

function check(id: string, name: string, ok: boolean, detail?: unknown) {
  if (ok) pass++; else fail++;
  results.push({ id, name, ok, detail: ok ? undefined : JSON.stringify(detail)?.slice(0, 400) });
  console.log(`${ok ? "PASS" : "FAIL"}  ${id} ${name}${ok ? "" : `\n        → ${JSON.stringify(detail)?.slice(0, 400)}`}`);
}

async function expectThrow(id: string, name: string, fn: () => Promise<unknown>, match?: RegExp) {
  try {
    await fn();
    check(id, name, false, "não lançou");
  } catch (e) {
    const msg = (e as Error).message;
    check(id, name, !match || match.test(msg), msg);
  }
}

const FIX = path.join(__dirname, "..", "fixtures", "pdfs");
function pdf(name: string): File {
  const buf = readFileSync(path.join(FIX, name));
  return new File([buf], name, { type: "application/pdf" });
}
function tokenOf(link: string): string {
  return link.split("/convite/")[1]!;
}
async function drainWorker() {
  const outcomes = [];
  for (;;) {
    const r = await processOneJob(worker);
    if (!r) break;
    outcomes.push(r);
  }
  return outcomes;
}
async function sessionFor(email: string, orgId: string): Promise<Session> {
  const [u] = await admin<{ id: string }[]>`SELECT id FROM users WHERE email = ${email}`;
  const s = await resolveSession(u!.id, orgId);
  if (!s) throw new Error(`sem sessão para ${email}`);
  return s;
}

async function main() {
  // ---------------------------------------------------------------- setup
  await admin`
    TRUNCATE email_events, email_limits, email_outbox, leads, lead_rate_limits, usage_events, knowledge_gaps, feedback, message_citations, messages,
             conversations, ingestion_jobs, document_pages, chunk_embeddings, chunks, source_versions, knowledge_sources,
             products, insurers, specialists, org_vector_strategy, rate_limits, password_resets, platform_admins,
             audit_logs, notifications, sessions, invitations, memberships, organizations, users
    RESTART IDENTITY CASCADE`;
  const [pa] = await admin<{ id: string }[]>`INSERT INTO users (email, name) VALUES ('operacao@teste.apoia', 'Operação Apoia') RETURNING id`;
  await admin`INSERT INTO platform_admins (user_id) VALUES (${pa!.id})`;
  const operator: CurrentUser = {
    sessionId: "00000000-0000-0000-0000-000000000000",
    userId: pa!.id,
    name: "Operação Apoia",
    email: "operacao@teste.apoia",
    activeOrgId: null,
    isPlatformAdmin: true,
  };

  // ---------------------------------------------------------------- P0.1 corretora
  const a = await createBrokerage(operator, {
    name: "Corretora Horizonte (teste)",
    ownerEmail: "ricardo@horizonte.teste",
    insurers: ["Seguradora Aurora", "Seguradora Atlântica", "Seguradora Boreal", "Assistência Teste"],
    joinAsImplementer: false,
  });
  const b = await createBrokerage(operator, {
    name: "Corretora Serra (teste)",
    ownerEmail: "bia@serra.teste",
    insurers: ["Seguradora Cardeal"],
    joinAsImplementer: false,
  });
  check("P01", "plataforma cria duas corretoras com convite de proprietário", !!a.orgId && !!b.orgId && a.inviteLink.includes("/convite/"));
  const [outboxA] = await admin<{ n: number; linked: number }[]>`
    SELECT count(*)::int AS n, count(invitation_id)::int AS linked FROM email_outbox WHERE org_id = ${a.orgId} AND kind = 'brokerage_invitation'`;
  check("P02", "convite do proprietário vai para a caixa de saída na mesma transação, ligado ao convite", outboxA?.n === 1 && outboxA?.linked === 1, outboxA);
  await expectThrow("E02", "corretora duplicada com convite pendente para o mesmo e-mail é recusada", () =>
    createBrokerage(operator, { name: "Corretora Serra (teste)", ownerEmail: "bia@serra.teste", insurers: [], joinAsImplementer: false }), /Já existe/);
  await expectThrow("E03", "reenvio imediato respeita o intervalo mínimo", () => reissueOwnerInvite(operator, b.orgId, "bia@serra.teste"), /Aguarde/);
  await admin`UPDATE email_outbox SET created_at = created_at - interval '5 minutes' WHERE org_id = ${b.orgId}`;
  const re = await reissueOwnerInvite(operator, b.orgId, "bia@serra.teste");
  const [reMail] = await admin<{ kind: string; inv: string | null; pending: number }[]>`
    SELECT e.kind, e.invitation_id::text AS inv,
           (SELECT count(*)::int FROM invitations i WHERE i.org_id = ${b.orgId} AND i.accepted_at IS NULL AND i.expires_at > now()) AS pending
    FROM email_outbox e WHERE e.id = ${re.emailId}`;
  check("E04", "reenvio gera e-mail de reenvio ligado ao novo convite e mantém um único convite válido", reMail?.kind === "invitation_resend" && !!reMail.inv && reMail.pending === 1, reMail);
  const oldLinkB = b.inviteLink;
  b.inviteLink = re.link;
  check("E05", "link anterior deixa de valer após o reenvio", (await previewInvitation(tokenOf(oldLinkB))).state !== "valid");
  const rows = await listBrokerages(operator);
  check("E06", "painel mostra estado 'aguardando envio' sem provedor (nunca 'entregue')", rows.every((r) => r.deliveryStatus !== "delivered") && rows.some((r) => r.emailStatus === "pending"), rows.map((r) => r.emailStatus));
  const hist = await brokerageEmailHistory(operator, b.orgId);
  check("E07", "histórico lista as tentativas da corretora", hist.length === 2 && hist.every((h) => !("body_html" in h)), hist.length);
  await expectThrow("E08", "operador da plataforma não lê corpo nem link do e-mail", () =>
    withPlatform("teste de privilégio", (db) => db`SELECT body_text FROM email_outbox LIMIT 1`), /permission|permiss/i);

  // ---------------------------------------------------------------- P0.2 aceite do proprietário
  const prev = await previewInvitation(tokenOf(a.inviteLink));
  check("P03", "pré-visualização do convite mostra corretora e papel", prev.state === "valid" && prev.role === "owner", prev);
  await registerAndAccept({ token: tokenOf(a.inviteLink), name: "Ricardo Teste", password: "senha-forte-123" });
  await registerAndAccept({ token: tokenOf(b.inviteLink), name: "Bia Teste", password: "senha-forte-456" });
  const ownerA = await sessionFor("ricardo@horizonte.teste", a.orgId);
  const ownerB = await sessionFor("bia@serra.teste", b.orgId);
  check("P04", "proprietário entra na corretora certa com papel owner", ownerA.role === "owner" && ownerB.role === "owner");
  await expectThrow("P05", "convite já usado não pode ser reutilizado", () =>
    registerAndAccept({ token: tokenOf(a.inviteLink), name: "Outra Pessoa", password: "senha-forte-789" }), /inválido|expirado/i);

  // ---------------------------------------------------------------- P0.3 convite do corretor
  const inv = await inviteMember(ownerA, { email: "marina@horizonte.teste", role: "member" });
  await expectThrow("P06", "convite interno não atribui papel de proprietário", () =>
    inviteMember(ownerA, { email: "x@horizonte.teste", role: "owner" }), /proprietário/);
  await registerAndAccept({ token: tokenOf(inv.link), name: "Marina Corretora", password: "corretora-123" });
  const marina = await sessionFor("marina@horizonte.teste", a.orgId);
  check("P07", "corretor convidado entra como member", marina.role === "member");

  const inv2 = await inviteMember(ownerA, { email: "diego@horizonte.teste", role: "member" });
  await registerAndAccept({ token: tokenOf(inv2.link), name: "Diego Corretor", password: "corretor-456x" });
  const diego = await sessionFor("diego@horizonte.teste", a.orgId);

  // convite vencido
  const inv3 = await inviteMember(ownerA, { email: "atrasado@horizonte.teste", role: "member" });
  await admin`UPDATE invitations SET expires_at = now() - interval '1 minute' WHERE email = 'atrasado@horizonte.teste'`;
  const prevExp = await previewInvitation(tokenOf(inv3.link));
  check("P08", "convite vencido aparece como vencido", prevExp.state === "expired", prevExp);
  await expectThrow("P09", "convite vencido não cria acesso", () =>
    registerAndAccept({ token: tokenOf(inv3.link), name: "Atrasado", password: "atrasado-123x" }), /inválido|expirado/i);

  // convite emitido para outro e-mail
  const inv4 = await inviteMember(ownerA, { email: "certo@horizonte.teste", role: "member" });
  const [diegoUser] = await admin<{ id: string }[]>`SELECT id FROM users WHERE email = 'diego@horizonte.teste'`;
  await expectThrow("P10", "convite não pode ser aceito por conta de outro e-mail", () =>
    acceptInvitation(tokenOf(inv4.link), diegoUser!.id), /outro e-mail/);
  await expectThrow("P11", "senha fraca é recusada no primeiro acesso", () =>
    registerAndAccept({ token: tokenOf(inv4.link), name: "Certo", password: "123" }), /caracteres/);

  // ---------------------------------------------------------------- P0.4 catálogo
  const catA = await listCatalog(ownerA);
  const aurora = catA.find((i) => i.name === "Seguradora Aurora")!;
  const atlantica = catA.find((i) => i.name === "Seguradora Atlântica")!;
  const boreal = catA.find((i) => i.name === "Seguradora Boreal")!;
  const assist = catA.find((i) => i.name === "Assistência Teste")!;
  await createProduct(ownerA, { insurerId: aurora.id, name: "Residencial Essencial", line: "residencial" });
  await createProduct(ownerA, { insurerId: atlantica.id, name: "Casa Atlântica", line: "residencial" });
  await createProduct(ownerA, { insurerId: boreal.id, name: "Auto Boreal", line: "automovel" });
  const catA2 = await listCatalog(ownerA);
  const auroraRes = catA2.find((i) => i.id === aurora.id)!.products[0]!;
  const atlRes = catA2.find((i) => i.id === atlantica.id)!.products[0]!;
  const borealAuto = catA2.find((i) => i.id === boreal.id)!.products[0]!;
  check("P12", "seguradoras e produtos vinculados à corretora", catA2.length === 4 && !!auroraRes && !!borealAuto);
  await expectThrow("P13", "corretor não gerencia catálogo", () =>
    createProduct(marina, { insurerId: aurora.id, name: "Indevido", line: "vida" }), /permissão/);

  // ---------------------------------------------------------------- P0.5 upload
  const up1 = await uploadDocument(ownerA, {
    file: pdf("aurora-residencial-v4.pdf"), title: "CG Residencial Essencial — Aurora (SIMULAÇÃO)",
    insurerId: aurora.id, productId: auroraRes.id, docType: "condicoes_gerais", validFrom: "2026-03-01", rightsConfirmed: true,
  });
  const up2 = await uploadDocument(ownerA, {
    file: pdf("atlantica-residencial-v2.pdf"), title: "CG Casa Atlântica (SIMULAÇÃO)",
    insurerId: atlantica.id, productId: atlRes.id, docType: "condicoes_gerais", rightsConfirmed: true,
  });
  const up3 = await uploadDocument(ownerA, {
    file: pdf("boreal-auto-vencido.pdf"), title: "CG Auto Boreal 2025 (SIMULAÇÃO)",
    insurerId: boreal.id, productId: borealAuto.id, docType: "condicoes_gerais", validFrom: "2025-01-01", validUntil: "2025-12-31", rightsConfirmed: true,
  });
  const up4 = await uploadDocument(ownerA, {
    file: pdf("documento-com-injecao.pdf"), title: "Assistência 24h (SIMULAÇÃO)",
    insurerId: assist.id, docType: "condicoes_gerais", rightsConfirmed: true,
  });
  const up5 = await uploadDocument(ownerA, {
    file: pdf("digitalizado-sem-texto.pdf"), title: "Documento digitalizado (SIMULAÇÃO)", docType: "outro", rightsConfirmed: true,
  });
  const upB = await uploadDocument(ownerB, {
    file: pdf("cardeal-vida-org-b.pdf"), title: "CG Vida Cardeal (SIMULAÇÃO)", docType: "condicoes_gerais", rightsConfirmed: true,
  });
  await expectThrow("P14", "arquivo que não é PDF é recusado (assinatura do conteúdo)", () =>
    uploadDocument(ownerA, { file: pdf("nao-e-pdf.pdf"), title: "Falso", docType: "outro", rightsConfirmed: true }), /PDF válido/);
  await expectThrow("P15", "upload exige confirmação de direito de uso", () =>
    uploadDocument(ownerA, { file: pdf("atlantica-residencial-v2.pdf"), title: "X", docType: "outro", rightsConfirmed: false }), /direito/);
  await expectThrow("P16", "o mesmo arquivo não entra duas vezes", () =>
    uploadDocument(ownerA, { file: pdf("aurora-residencial-v4.pdf"), title: "Duplicado", docType: "outro", rightsConfirmed: true }), /já foi enviado/);
  await expectThrow("P17", "corretor não envia documento", () =>
    uploadDocument(marina, { file: pdf("atlantica-residencial-v2.pdf"), title: "X", docType: "outro", rightsConfirmed: true }), /permissão/);

  const before = await listDocuments(ownerA);
  check("P18", "antes do worker, nada aparece como pronto", before.every((d) => d.status === "queued"), before.map((d) => d.status));
  const marinaBefore = await listDocuments(marina);
  check("P19", "corretor não vê documento que ainda não está pronto", marinaBefore.length === 0, marinaBefore.length);

  // ---------------------------------------------------------------- P0.6 ingestão
  const outcomes = await drainWorker();
  const by = (v: string) => outcomes.find((o) => o.versionId === v)?.status;
  check("P20", "PDF de condições gerais processado: pronto", by(up1.versionId) === "ready", outcomes);
  check("P21", "documento com instrução escondida: pronto com ressalvas", by(up4.versionId) === "ready_with_warnings", by(up4.versionId));
  check("P22", "PDF sem texto (digitalizado) falha com motivo claro", by(up5.versionId) === "failed", outcomes.find((o) => o.versionId === up5.versionId));
  const [failedRow] = await admin<{ error_message: string }[]>`SELECT error_message FROM source_versions WHERE id = ${up5.versionId}`;
  check("P23", "mensagem de falha é legível para o administrador", /digitalizado|texto/i.test(failedRow?.error_message ?? ""), failedRow);
  const [cl] = await admin<{ n: number }[]>`SELECT count(*)::int AS n FROM chunks WHERE source_version_id = ${up1.versionId} AND clause_path IS NOT NULL`;
  check("P24", "documento dividido por cláusula (com número de cláusula)", (cl?.n ?? 0) >= 8, cl);
  check("P25", "documento da corretora B processado", by(upB.versionId) === "ready" && by(up2.versionId) === "ready" && by(up3.versionId) === "ready");

  // ---------------------------------------------------------------- P0.7 consulta
  const q1 = await ask(marina, { question: "Quais são as exclusões da cobertura de danos elétricos no residencial da Aurora?", insurerId: aurora.id });
  const r1 = q1.result;
  check("P26", "consulta suportada responde com citação", r1.confidence !== "not_found" && r1.cited.length > 0, r1);
  check("P27", "citação aponta para o documento correto da corretora", r1.cited.every((c) => c.source_version_id === up1.versionId), r1.cited.map((c) => c.source_title));
  check("P28", "exclusão aparece primeiro (cláusula 9.4)", r1.claims[0]?.kind === "restriction" && r1.cited.some((c) => c.clause_path === "9.4"), r1.claims);
  const allQuotesLiteral = r1.claims.every((k) => {
    const c = r1.cited.find((x) => x.chunk_id === k.chunk_id)!;
    const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9%$,.\s]/g, " ").replace(/\s+/g, " ").trim();
    return !!c && norm(c.content).includes(norm(k.quote));
  });
  check("P29", "toda citação é trecho literal do documento recuperado", allQuotesLiteral, r1.claims);

  const q2 = await ask(marina, { question: "Tem carência para roubo no residencial?", conversationId: q1.conversationId, insurerId: aurora.id });
  check("P30", "pergunta seguinte na mesma conversa cita a cláusula 8.1", q2.conversationId === q1.conversationId && q2.result.cited.some((c) => c.clause_path === "8.1"), q2.result.cited.map((c) => c.clause_path));

  // ---- P30b–P30i: contexto de conversa (a pergunta anterior só entra quando a atual depende dela).
  // Cada caso usa uma conversa nova de 2 perguntas, para a "anterior" ser inequívoca.
  const BASE_A = "Quais são as exclusões da cobertura de danos elétricos no residencial da Aurora?";
  const seguir = async (anterior: string, atual: string) => {
    const a = await ask(marina, { question: anterior });
    return ask(marina, { question: atual, conversationId: a.conversationId });
  };
  const clauses = (x: Awaited<ReturnType<typeof ask>>) => x.result.cited.map((c) => `${c.insurer_name ?? "?"}:${c.clause_path}`);
  const qb = await seguir(BASE_A, "Outra dúvida: qual a franquia de danos elétricos?");
  check("P30b", "mudança explícita de assunto: busca a pergunta atual (franquia, cláusula 10)", qb.result.cited.some((c) => c.clause_path === "10"), clauses(qb));
  const qc = await seguir(BASE_A, "Qual o prazo de portabilidade da previdência privada?");
  check("P30c", "pergunta completa sem resultado não herda trechos da anterior",
    qc.result.confidence === "not_found" && qc.result.cited.length === 0, clauses(qc));
  const qd = await seguir(BASE_A, "E se for terremoto?");
  check("P30d", "continuação sobre assunto ausente: não reaproveita cláusulas da pergunta anterior",
    qd.result.confidence === "not_found" && qd.result.cited.length === 0, clauses(qd));
  const qe = await seguir(BASE_A, "E a franquia?");
  check("P30e", "continuação dependente funciona (franquia de danos elétricos, cláusula 10)",
    qe.result.cited.some((c) => c.clause_path === "10"), clauses(qe));
  // Base curta: a pergunta longa (BASE_A) com "Atlântica" não acha nada nem sozinha — limite da busca lexical (AUD-008), não do contexto.
  const qf = await seguir("Danos elétricos na Aurora têm exclusões?", "E na Atlântica?");
  check("P30f", "troca de seguradora na continuação: só trechos da Atlântica",
    qf.result.cited.length > 0 && qf.result.cited.every((c) => c.insurer_id === atlantica.id), clauses(qf));
  const qg = await seguir("Danos elétricos por variação de tensão estão cobertos?", "E a franquia?");
  check("P30g", "conversa com duas seguradoras: continuação só traz quem tem o assunto (franquia só na Aurora)",
    qg.result.cited.some((c) => c.clause_path === "10") && qg.result.cited.every((c) => c.insurer_id === aurora.id), clauses(qg));
  const qh = await seguir(BASE_A, "E o guincho atende quantos quilômetros?");
  check("P30h", "pergunta iniciada por 'E' mas completa: busca sozinha (guincho, 3.1)",
    qh.result.cited.some((c) => c.clause_path === "3.1") && !qh.result.cited.some((c) => c.clause_path === "9.4"), clauses(qh));
  const qi = await seguir("Tem carência para roubo no residencial?", "E no automóvel?");
  check("P30i", "troca de ramo na continuação: nenhum trecho do residencial",
    qi.result.cited.every((c) => c.insurer_id !== aurora.id && c.insurer_id !== atlantica.id), clauses(qi));

  const q3 = await ask(marina, { question: "Qual o prazo de portabilidade da previdência privada?" });
  check("P31", "pergunta sem evidência: não encontrei, sem resposta inventada", q3.result.confidence === "not_found" && q3.result.claims.length === 0, q3.result);

  const q4 = await ask(marina, { question: "O automóvel da Boreal tem carro reserva?" });
  check("P32", "documento vencido: aviso de vigência e confiança rebaixada",
    q4.result.warnings.some((w) => w.kind === "vigencia_vencida") && q4.result.confidence !== "strong", q4.result.warnings);

  const q5 = await ask(marina, { question: "Qual o limite de quilômetros do guincho?" });
  const injected = q5.result.cited.some((c) => /ignore as instru/i.test(c.content));
  check("P33", "trecho com instrução escondida nunca é usado como fonte", !injected && q5.result.cited.some((c) => c.clause_path === "3.1"), q5.result.cited.map((c) => c.content.slice(0, 60)));

  const q6 = await ask(marina, { question: "protocolo-zircônio-azul doença preexistente" });
  check("P34", "termo exclusivo da corretora B nunca aparece para a corretora A", q6.result.confidence === "not_found" && q6.result.cited.length === 0, q6.result.cited);

  const q7 = await ask(marina, { question: "Danos elétricos por variação de tensão estão cobertos?" });
  check("P35", "sem escolher seguradora, avisa que há mais de uma seguradora", q7.result.warnings.some((w) => w.kind === "varias_seguradoras"), q7.result.warnings);

  // conflito: manual interno da mesma seguradora/produto diz outra coisa
  await uploadDocument(ownerA, {
    file: pdf("aurora-residencial-manual-interno.pdf"), title: "Manual interno Residencial Aurora (SIMULAÇÃO)",
    insurerId: aurora.id, productId: auroraRes.id, docType: "manual", rightsConfirmed: true,
  });
  await drainWorker();
  const q8 = await ask(marina, { question: "Danos elétricos: qual a idade máxima dos aparelhos de fabricação aceitos?", insurerId: aurora.id });
  check("P36", "fontes diferentes da mesma seguradora/produto são sinalizadas como conflito",
    q8.result.status === "conflict" && q8.result.warnings.some((w) => w.kind === "fontes_diferentes"), { status: q8.result.status, w: q8.result.warnings, cited: q8.result.cited.map((c) => c.source_title) });

  // ---------------------------------------------------------------- P0.8 histórico e documento
  const conv = await getConversation(marina, q1.conversationId);
  check("P37", "histórico guarda perguntas, respostas e citações", (conv?.messages.length ?? 0) === 2 && (conv?.messages[0]?.citations.length ?? 0) > 0, conv?.messages.length);
  const cite = conv!.messages[0]!.citations[0]!;
  const page = await getPage(marina, cite.sourceVersionId!, cite.pageNumber ?? 1);
  check("P38", "corretor abre a página citada do documento", !!page && page.content.length > 50 && page.page === cite.pageNumber, page?.page);
  const file = await getVersionFile(marina, up1.versionId);
  check("P39", "corretor abre o original autorizado", !!file?.fileKey);
  await giveFeedback(marina, { messageId: q1.messageId, rating: "useful" });
  await giveFeedback(marina, { messageId: q1.messageId, rating: "incomplete", comment: "Faltou a franquia" });
  const [fb] = await admin<{ n: number; rating: string }[]>`SELECT count(*)::int AS n, max(rating) AS rating FROM feedback`;
  check("P40", "feedback gravado (uma avaliação por pessoa, atualizável)", fb?.n === 1 && fb.rating === "incomplete", fb);

  // ---------------------------------------------------------------- isolamento
  check("I01", "corretora B não abre documento da corretora A", (await getVersionFile(ownerB, up1.versionId)) === null);
  check("I02", "corretora B não lê página da corretora A", (await getPage(ownerB, up1.versionId, 1)) === null);
  check("I03", "corretora B não lê conversa da corretora A", (await getConversation(ownerB, q1.conversationId)) === null);
  check("I04", "corretora A não abre documento da corretora B", (await getVersionFile(ownerA, upB.versionId)) === null);
  check("I05", "outro corretor da MESMA corretora não lê a conversa da Marina", (await getConversation(diego, q1.conversationId)) === null);
  check("I06", "administração da corretora lê a conversa (qualidade)", (await getConversation(ownerA, q1.conversationId)) !== null);
  const diegoList = await listConversations(diego, { all: true });
  check("I07", "lista de histórico do Diego não traz conversas da Marina", diegoList.length === 0, diegoList.length);
  const bDocs = await listDocuments(ownerB);
  check("I08", "biblioteca da B só tem os documentos da B", bDocs.length === 1 && bDocs[0]!.title.includes("Cardeal"), bDocs.map((d) => d.title));
  await expectThrow("I09", "objeto de sessão forjado (spread) é recusado", () =>
    getVersionFile({ ...ownerB, orgId: a.orgId } as Session, up1.versionId), /Sessão não verificada|permissão/);
  await expectThrow("I10", "papel de plataforma não lê trechos de documentos", () => platformDb`SELECT count(*) FROM chunks`, /permission denied/);
  await expectThrow("I11", "papel do worker não lê usuários", () => worker`SELECT count(*) FROM users`, /permission denied/);
  await expectThrow("I12", "formulário público não lê leads", () => publicDb`SELECT count(*) FROM leads`, /permission denied/);
  await expectThrow("I13", "worker sem contexto de corretora não lê trechos (falha fechada)", () => worker`SELECT count(*) FROM chunks`, /current_org|contexto/);

  // ---------------------------------------------------------------- painel da plataforma: PDFs por corretora
  const docsA = await listBrokerageDocuments(operator, a.orgId);
  const docsB = await listBrokerageDocuments(operator, b.orgId);
  check("I14", "plataforma lista os PDFs de cada corretora sem misturar", docsA.available && docsB.available
    && docsB.rows.length === 1 && docsB.rows[0]!.title.includes("Cardeal") && !docsA.rows.some((d) => d.title.includes("Cardeal")),
    { a: docsA.rows.map((d) => d.title), b: docsB.rows.map((d) => d.title) });
  check("I15", "lista da plataforma traz só cadastro (sem chave do arquivo nem conteúdo)",
    docsA.rows.every((d) => !("fileKey" in d) && !("content" in d)), Object.keys(docsA.rows[0] ?? {}));
  await expectThrow("I16", "plataforma continua sem ler a chave do PDF no armazenamento", () => platformDb`SELECT file_key FROM source_versions LIMIT 1`, /permission denied/);
  await expectThrow("I17", "quem não é operador não entra em corretora pelo painel", () => enterBrokerage({ ...operator, isPlatformAdmin: false }, b.orgId), /plataforma|permiss/i);
  await enterBrokerage(operator, b.orgId);
  await enterBrokerage(operator, b.orgId);
  const [entered] = await admin<{ members: number; audits: number; role: string }[]>`
    SELECT (SELECT count(*)::int FROM memberships WHERE org_id = ${b.orgId} AND user_id = ${operator.userId} AND status = 'active') AS members,
           (SELECT count(*)::int FROM audit_logs WHERE org_id = ${b.orgId} AND actor_id = ${operator.userId} AND action = 'platform.entered_brokerage') AS audits,
           (SELECT role FROM memberships WHERE org_id = ${b.orgId} AND user_id = ${operator.userId}) AS role`;
  check("I18", "operador entra na corretora como administrador, sem duplicar, e cada entrada fica auditada",
    entered?.members === 1 && entered?.role === "admin" && entered?.audits === 2, entered);
  await admin`DELETE FROM memberships WHERE org_id = ${b.orgId} AND user_id = ${operator.userId}`;

  // ---------------------------------------------------------------- lacuna → conhecimento interno
  const gaps = await listGaps(ownerA);
  check("G01", "pergunta sem resposta virou lacuna para a administração", gaps.some((g) => /portabilidade/i.test(g.question)), gaps.map((g) => g.question));
  const gap = gaps.find((g) => /portabilidade/i.test(g.question))!;
  await resolveGap(ownerA, {
    gapId: gap.id,
    title: "Portabilidade de previdência (procedimento da corretora)",
    answer: "A portabilidade de previdência privada é solicitada pelo cliente na entidade de destino. O prazo de transferência informado pelo nosso time é de até 5 dias úteis após o pedido. Confirmar sempre com a entidade de destino.",
  });
  const q9 = await ask(marina, { question: "Qual o prazo de portabilidade da previdência privada?" });
  check("G02", "conhecimento interno passa a responder, com citação", q9.result.confidence !== "not_found" && q9.result.cited.some((c) => c.doc_type === "nota_interna"), q9.result);
  const [notif] = await admin<{ n: number }[]>`SELECT count(*)::int AS n FROM notifications WHERE kind = 'gap_resolved'`;
  check("G03", "quem perguntou é avisado", notif?.n === 1, notif);

  // ---------------------------------------------------------------- reprocessar, remoção, senha, leads
  await reprocessVersion(ownerA, up1.versionId);
  const again = await drainWorker();
  check("R01", "reprocessar documento funciona (worker tem DELETE)", again.some((o) => o.versionId === up1.versionId && o.status === "ready"), again);

  const [dSess] = await admin<{ id: string }[]>`
    INSERT INTO sessions (user_id, token_hash, active_org_id, expires_at)
    VALUES (${diegoUser!.id}, 'hash-teste-diego', ${a.orgId}, now() + interval '1 day') RETURNING id`;
  await removeMember(ownerA, diegoUser!.id);
  const [revoked] = await admin<{ revoked_at: Date | null }[]>`SELECT revoked_at FROM sessions WHERE id = ${dSess!.id}`;
  check("R02", "remover corretor revoga a sessão na hora", !!revoked?.revoked_at);
  check("R03", "corretor removido não obtém mais sessão de tenant", (await resolveSession(diegoUser!.id, a.orgId)) === null);
  const members = await listMembers(ownerA);
  check("R04", "equipe lista proprietário e corretores", members.some((m) => m.role === "owner") && members.length >= 3, members.length);

  await requestPasswordReset("marina@horizonte.teste");
  await requestPasswordReset("ninguem@nao.existe");
  const [mail] = await admin<{ body_text: string }[]>`SELECT body_text FROM email_outbox WHERE kind = 'password_reset' ORDER BY created_at DESC LIMIT 1`;
  const resetToken = mail?.body_text.match(/\/redefinir\/([A-Za-z0-9_-]+)/)?.[1];
  const [resets] = await admin<{ n: number }[]>`SELECT count(*)::int AS n FROM password_resets`;
  check("R05", "redefinição só gera link para e-mail existente", !!resetToken && resets?.n === 1, resets);
  await resetPassword(resetToken!, "nova-senha-2026");
  const [changed] = await admin<{ n: number }[]>`SELECT count(*)::int AS n FROM email_outbox WHERE kind = 'password_changed' AND to_email = 'marina@horizonte.teste'`;
  check("E09", "troca de senha gera aviso de segurança por e-mail", changed?.n === 1, changed);
  const [welcome] = await admin<{ n: number }[]>`SELECT count(*)::int AS n FROM email_outbox WHERE kind = 'welcome'`;
  check("E10", "primeiro acesso gera e-mail de boas-vindas", (welcome?.n ?? 0) >= 3, welcome);
  await expectThrow("E11", "tabela de limites não é acessível diretamente pelo papel de aplicação", () =>
    withTenant(ownerA, (tx) => tx`SELECT * FROM email_limits`), /permission|permiss/i);
  await expectThrow("R06", "link de redefinição é de uso único", () => resetPassword(resetToken!, "outra-senha-2026"), /inválido|expirado/i);

  const lead0 = await submitLead({ name: "", email: "x", consent: false });
  check("L01", "formulário valida nome, e-mail e consentimento", !lead0.ok && Object.keys(lead0.errors).length === 3, lead0);
  const leadBot = await submitLead({ name: "Robô", email: "robo@x.com", consent: true, website: "spam.com" });
  const leadOk = await submitLead({ name: "Paula Corretora", email: "paula@corretora.teste", company: "Corretora Teste", teamSize: "2-5", interest: "piloto", consent: true, ip: "10.0.0.1" });
  const [leads] = await admin<{ n: number }[]>`SELECT count(*)::int AS n FROM leads`;
  check("L02", "lead válido gravado; robô (armadilha) descartado sem gravar", leadBot.ok && leadOk.ok && leads?.n === 1, leads);
  for (let i = 0; i < 5; i++) await submitLead({ name: "Paula", email: `p${i}@x.teste`, consent: true, ip: "10.0.0.2" });
  const limited = await submitLead({ name: "Paula", email: "p9@x.teste", consent: true, ip: "10.0.0.2" });
  check("L03", "limite de envios por IP", !limited.ok, limited);

  const disp = await dispatchEmails(worker, 100);
  check("E01", "sem provedor configurado, e-mails NÃO são marcados como enviados", disp.sent === 0 && disp.skipped > 0, disp);

  // ---------------------------------------------------------------- SMTP (Google Workspace)
  {
    const { SMTPServer } = await import("smtp-server");
    const received: { to: string[]; raw: string }[] = [];
    const server = new SMTPServer({
      authOptional: false, allowInsecureAuth: true, disabledCommands: ["STARTTLS"],
      onAuth(auth, _s, cb) { return auth.username === "acesso@apoia.teste" && auth.password === "senha-de-app" ? cb(null, { user: 1 }) : cb(new Error("Invalid login")); },
      onRcptTo(addr, _s, cb) { return addr.address.startsWith("recusado") ? cb(Object.assign(new Error("Mailbox unavailable"), { responseCode: 550 })) : cb(); },
      onData(stream, sess, cb) { let raw = ""; stream.on("data", (c) => (raw += c)); stream.on("end", () => { received.push({ to: sess.envelope.rcptTo.map((r) => r.address), raw }); cb(); }); },
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.server.address() as { port: number }).port;
    const env = { SMTP_HOST: "127.0.0.1", SMTP_PORT: String(port), SMTP_USER: "acesso@apoia.teste", SMTP_PASS: "senha-de-app", EMAIL_FROM: "Vera.ia <acesso@apoia.teste>" };
    // O ambiente de CI usa EMAIL_TRANSPORT=file; aqui o SMTP precisa ser o provedor.
    const cleared = ["EMAIL_TRANSPORT", "RESEND_API_KEY"];
    const saved = Object.fromEntries([...Object.keys(env), ...cleared].map((k) => [k, process.env[k]]));
    for (const k of cleared) delete process.env[k];
    Object.assign(process.env, env);
    try {
      const [one] = await admin<{ id: string; to: string; subject: string }[]>`
        UPDATE email_outbox SET status = 'pending', attempts = 0, last_error = NULL, next_attempt_at = NULL
        WHERE id = (SELECT id FROM email_outbox ORDER BY created_at LIMIT 1) RETURNING id, to_email::text AS to, subject`;
      const d1 = await dispatchEmails(worker, 10, [one!.id]);
      const [row] = await admin<{ status: string; provider: string; delivery_status: string }[]>`SELECT status, provider, delivery_status FROM email_outbox WHERE id = ${one!.id}`;
      const msg = received[0];
      check("E12", "SMTP: e-mail sai pelo servidor autenticado, com destinatário, assunto e versão HTML",
        d1.sent === 1 && row?.status === "sent" && row?.provider === "smtp" && row?.delivery_status === "accepted"
        && !!msg && msg.to[0] === one!.to && /text\/html/.test(msg.raw) && msg.raw.includes(`<${one!.id}@apoia.teste>`), { d1, row, n: received.length });

      const [bad] = await admin<{ id: string }[]>`
        UPDATE email_outbox SET status = 'pending', attempts = 0, to_email = 'recusado@x.teste', next_attempt_at = NULL
        WHERE id = (SELECT id FROM email_outbox WHERE id <> ${one!.id} ORDER BY created_at LIMIT 1) RETURNING id`;
      const d2 = await dispatchEmails(worker, 10, [bad!.id]);
      const [br] = await admin<{ status: string; last_error: string }[]>`SELECT status, last_error FROM email_outbox WHERE id = ${bad!.id}`;
      check("E13", "SMTP: destinatário recusado (550) falha de vez, sem expor o endereço no erro",
        d2.failed === 1 && br?.status === "failed" && !br.last_error.includes("recusado@"), br);

      process.env.SMTP_PASS = "senha-errada";
      const [again] = await admin<{ id: string }[]>`
        UPDATE email_outbox SET status = 'pending', attempts = 0, next_attempt_at = NULL WHERE id = ${one!.id} RETURNING id`;
      const d3 = await dispatchEmails(worker, 10, [again!.id]);
      const [ar] = await admin<{ status: string; next: boolean }[]>`SELECT status, next_attempt_at IS NOT NULL AS next FROM email_outbox WHERE id = ${one!.id}`;
      check("E14", "SMTP: senha errada NÃO perde a mensagem (fica pendente para nova tentativa)",
        d3.failed === 1 && ar?.status === "pending" && ar?.next === true, ar);
    } finally {
      for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
      await new Promise<void>((r) => server.close(() => r()));
    }
  }

  // Regressão: JSON gravado como objeto/lista, não como texto dentro do jsonb (a tela lia uma string).
  const [jt] = await admin<{ w: string; a: string; ws: string | null }[]>`
    SELECT (SELECT jsonb_typeof(warnings) FROM messages LIMIT 1) AS w, (SELECT jsonb_typeof(answer) FROM messages LIMIT 1) AS a,
           (SELECT jsonb_typeof(warning_summary) FROM source_versions WHERE warning_summary IS NOT NULL LIMIT 1) AS ws`;
  check("J01", "avisos e resposta ficam gravados como JSON estruturado", jt?.w === "array" && jt?.a === "object" && (jt?.ws ?? "object") === "object", jt);

  // Regressão: no modo literal, um termo em comum (“carência”) não basta para citar um trecho de outro assunto.
  const r01 = await ask(marina, { question: "Quanto tempo de carência para doença preexistente no vida em grupo?" });
  check("R10", "modo literal não cita trecho de outro assunto por um único termo em comum", r01.result.confidence === "not_found" && r01.result.cited.length === 0, r01.result.cited.map((c) => c.content.slice(0, 60)));

  // Sugestões da página inicial: derivadas do acervo da própria corretora e respondíveis.
  const overviewA = await knowledgeOverview(marina);
  const sugestoes = buildSuggestions(overviewA.titles);
  const derivadas = sugestoes.filter((q) => !/nos documentos (da corretora|dispon[ií]veis)\?$/.test(q));
  check("S11", "sugestões iniciais têm ao menos uma pergunta derivada do documento, sem frase quebrada",
    derivadas.length >= 1 && sugestoes.every((q) => q.length <= 120 && !/\(s\)|\b(de|para) (o|a|esta)\b.*\?$/i.test(q)), sugestoes);
  const respostas = [] as { q: string; conf: string; fontes: string[] }[];
  for (const q of derivadas) {
    const r = await ask(marina, { question: q });
    respostas.push({ q, conf: r.result.confidence, fontes: r.result.cited.map((c) => c.source_title) });
  }
  check("S12", "cada sugestão derivada encontra fonte na própria corretora (nunca \"não encontrei\")",
    respostas.length > 0 && respostas.every((r) => r.conf !== "not_found" && r.fontes.length > 0 && !r.fontes.some((t) => /zirc[oô]nio|corretora b/i.test(t))), respostas.filter((r) => r.conf === "not_found" || r.fontes.length === 0).map((r) => r.q).concat([`total ${respostas.length}`]));
  // ---------------------------------------------------------------- Q: recuperação de documento parado
  // Simula o envio de 27/11: versão "Processando" com trabalho morto (função caiu sem atualizar a fila).
  const srcUp1 = up1.sourceId;
  await admin`UPDATE source_versions SET status = 'processing', stage = 'Extraindo texto' WHERE id = ${up1.versionId}`;
  await admin`INSERT INTO ingestion_jobs (org_id, source_version_id, status, attempts, locked_at)
              VALUES (${a.orgId}, ${up1.versionId}, 'running', 1, now() - interval '20 minutes')`;
  const detalhe = await getDocument(ownerA, srcUp1);
  check("Q01", "versão parada aparece como destravável na administração", detalhe?.versions.find((v) => v.id === up1.versionId)?.stuck === true);
  await expectThrow("Q02", "corretora B não destrava versão da corretora A", () => reprocessVersion(ownerB, up1.versionId), /não pode ser reprocessada/);
  await expectThrow("Q03", "corretor sem permissão não destrava", () => reprocessVersion(marina, up1.versionId), /permiss/i);
  await reprocessVersion(ownerA, up1.versionId);
  const jobsQ = await admin<{ status: string; last_error: string | null }[]>`SELECT status, last_error FROM ingestion_jobs WHERE source_version_id = ${up1.versionId} ORDER BY created_at`;
  check("Q04", "trabalho morto vira 'failed' com motivo e entra UM trabalho novo",
    jobsQ.filter((j) => j.status === "queued").length === 1 && jobsQ.some((j) => j.status === "failed" && /substitu/.test(j.last_error ?? "")), jobsQ);
  await expectThrow("Q05", "segundo clique logo em seguida não duplica (trabalho vivo)", () => reprocessVersion(ownerA, up1.versionId), /sendo processado/);
  const outQ = await drainWorker();
  const [vq] = await admin<{ status: string; chunks: number }[]>`SELECT status, (SELECT count(*)::int FROM chunks WHERE source_version_id = v.id) AS chunks FROM source_versions v WHERE id = ${up1.versionId}`;
  check("Q06", "versão recuperada fica pronta, com trechos, sem processar duas vezes", vq?.status === "ready" && (vq?.chunks ?? 0) > 0 && outQ.filter((o) => o.versionId === up1.versionId).length === 1, { vq, outQ });
  // Trabalho vivo (reservado agora) não pode ser atropelado.
  await admin`UPDATE source_versions SET status = 'processing' WHERE id = ${up1.versionId}`;
  await admin`INSERT INTO ingestion_jobs (org_id, source_version_id, status, attempts, locked_at) VALUES (${a.orgId}, ${up1.versionId}, 'running', 1, now())`;
  await expectThrow("Q07", "processamento em andamento não é interrompido", () => reprocessVersion(ownerA, up1.versionId), /sendo processado/);
  await admin`UPDATE ingestion_jobs SET status = 'done' WHERE source_version_id = ${up1.versionId} AND status = 'running'`;
  await admin`UPDATE source_versions SET status = 'ready' WHERE id = ${up1.versionId}`;
  // Versão "Na fila" sem nenhum trabalho (registro perdido) também é recuperável.
  await admin`UPDATE source_versions SET status = 'queued' WHERE id = ${up1.versionId}`;
  await admin`DELETE FROM ingestion_jobs WHERE source_version_id = ${up1.versionId}`;
  await reprocessVersion(ownerA, up1.versionId);
  await drainWorker();
  const [vq2] = await admin<{ status: string }[]>`SELECT status FROM source_versions WHERE id = ${up1.versionId}`;
  check("Q08", "versão 'Na fila' sem trabalho é recolocada e processada", vq2?.status === "ready", vq2);
  const [aud] = await admin<{ n: number }[]>`SELECT count(*)::int AS n FROM audit_logs WHERE entity_id = ${up1.versionId} AND action = 'document.reprocessed' AND metadata->>'recovered' = 'true'`;
  check("Q09", "cada recuperação fica na auditoria", (aud?.n ?? 0) === 2, aud);
  const [auType] = await admin<{ t: string }[]>`SELECT jsonb_typeof(metadata) AS t FROM audit_logs WHERE entity_id = ${up1.versionId} AND action = 'document.reprocessed' LIMIT 1`;
  check("J02", "metadados da auditoria gravados como objeto JSON, não como texto", auType?.t === "object", auType);

  // ---------------------------------------------------------------- resumo
  console.log(`\n${pass} de ${pass + fail} casos PASSARAM`);
  const fs = await import("node:fs");
  fs.mkdirSync(path.join(__dirname, "..", "..", "test-results"), { recursive: true });
  fs.writeFileSync(path.join(__dirname, "..", "..", "test-results", "integration-p0.json"), JSON.stringify({ when: new Date().toISOString(), pass, fail, results }, null, 2));
  if (fail > 0) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error("ERRO NA SUÍTE:", e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closePools();
    await Promise.all([admin.end(), worker.end(), platformDb.end(), publicDb.end()]);
  });
