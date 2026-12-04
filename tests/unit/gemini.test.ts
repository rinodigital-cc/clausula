import { test } from "node:test";
import assert from "node:assert/strict";
import { geminiEndpoint, googleAccessToken, parseJsonLoose, resetGoogleAccessCache, toGeminiSchema } from "../../services/ai/gemini";
import { answerQuestion } from "../../services/ai/answer";
import { ESQUEMA_RESPOSTA, montarMensagem } from "../../services/ai/nucleo";
import type { Retrieved } from "../../services/ai/retrieval";

// Trechos reais do Santander Seguro Casa (versão 2025_12), resumidos.
function chunk(id: string, kind: string, clause: string, page: number, content: string): Retrieved {
  return {
    chunk_id: id, source_id: "s1", source_version_id: "v1", source_title: "Seguro residencial santander",
    insurer_id: "i1", insurer_name: "Santander", product_id: "p1", product_name: "Casa", doc_type: "conditions",
    version_number: 1, valid_until: null, page_number: page, clause_path: clause, clause_title: null,
    section_kind: kind, content, matched: 2, score: 1, via: "search",
  };
}
const CHUNKS: Retrieved[] = [
  chunk("c-309", "coverage", "30.9", 38,
    "Riscos Cobertos Perdas e/ou danos causados aos bens segurados por água de origem súbita e imprevista, sem qualquer interferência e/ou participação do segurado, ainda que indiretamente. Eventos Cobertos a. Entupimento ou transbordamento de calha; b. Ruptura, entupimento ou transbordamento de tubulações que danifiquem o Imóvel Segurado; c. Desmoronamento causado por acúmulo de água; d. Transbordamento da caixa acoplada de vaso sanitário; e. Enchente e inundações; Riscos Excluídos a. Torneiras deixadas ou esquecidas abertas; b. portas ou janelas deixadas ou esquecidas abertas; c. infiltração de água."),
  chunk("c-411", "exclusion", "4.1.1", 11,
    "Alagamento, inundações, enchentes, rompimento de tubulação ou caixa d’água, exceto se contratada a cobertura de Danos por água; k. explosão causada por fogos de artifício;"),
  chunk("c-def", "definition", "1", 5,
    "Enchente: grande abundância ou fluidez no volume de águas devido a excesso de chuvas, subida de maré, cheias de rios, mares, represas, lagos, lagoas e mananciais."),
];

type Call = { url: string; headers: Record<string, string>; body: { generationConfig: { responseSchema: unknown }; contents: { parts: { text: string }[] }[] } };

function mockGemini(payload: unknown, status = 200) {
  const calls: Call[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
    const body = status === 200
      ? { candidates: [{ content: { parts: [{ text: "pensando…", thought: true }, { text: JSON.stringify(payload) }] } }], usageMetadata: { promptTokenCount: 1200, candidatesTokenCount: 300, thoughtsTokenCount: 100 } }
      : { error: { status: "RESOURCE_EXHAUSTED", message: "Quota exceeded" } };
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { calls, restore: () => { globalThis.fetch = original; } };
}

function withKey<T>(fn: () => Promise<T>): Promise<T> {
  const before = { k: process.env.GEMINI_API_KEY, a: process.env.ANTHROPIC_API_KEY, m: process.env.GEMINI_MODEL };
  process.env.GEMINI_API_KEY = "chave-de-teste-123";
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.GEMINI_MODEL;
  return fn().finally(() => {
    if (before.k === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = before.k;
    if (before.a !== undefined) process.env.ANTHROPIC_API_KEY = before.a;
    if (before.m !== undefined) process.env.GEMINI_MODEL = before.m;
  });
}

const BASE = { question: "Danos por Água cobre alagamento por chuva forte ou só vazamento de tubulação?", terms: ["alagamento", "chuva"], chunks: CHUNKS, insurerFiltered: false, budget: "normal" as const };

test("G-01 esquema vira o formato do Gemini (sem additionalProperties/maxLength, tipo em maiúsculas)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- inspeção livre do JSON enviado ao Google
  const g = toGeminiSchema(ESQUEMA_RESPOSTA as unknown as Record<string, unknown>) as Record<string, any>;
  const txt = JSON.stringify(g);
  assert.ok(!txt.includes("additionalProperties") && !txt.includes("maxLength"));
  assert.equal(g.type, "OBJECT");
  assert.equal(g.properties.claims.items.properties.evidencia.type, "STRING");
  assert.deepEqual(g.properties.claims.items.properties.evidencia.enum, ["expresso", "interpretacao", "confirmar_apolice", "nao_localizado"]);
});

test("G-02 caso-ouro: cruza cobertura, exclusão geral e glossário; corta citação inventada; pendência sem citação", async () => {
  const m = mockGemini({
    status: "answered",
    summary: "Sim, desde que a cobertura de Danos por Água tenha sido contratada: ela inclui enchente e inundações, não só vazamentos.",
    claims: [
      { kind: "answer", secao: "coberturas", evidencia: "expresso", text: "Enchente e inundações estão entre os eventos cobertos.", chunk_id: "c-309", quote: "c. Desmoronamento causado por acúmulo de água; d. Transbordamento da caixa acoplada de vaso sanitário; e. Enchente e inundações" },
      { kind: "restriction", secao: "coberturas", evidencia: "interpretacao", text: "A exclusão geral de alagamento deixa de valer para quem contratou Danos por Água.", chunk_id: "c-411", quote: "exceto se contratada a cobertura de Danos por água" },
      { kind: "detail", secao: "entendendo", evidencia: "expresso", text: "Enchente inclui excesso de chuvas.", chunk_id: "c-def", quote: "grande abundância ou fluidez no volume de águas devido a excesso de chuvas" },
      { kind: "restriction", secao: "coberturas", evidencia: "expresso", text: "Infiltração está excluída.", chunk_id: "c-309", quote: "c. infiltração de água" },
      { kind: "detail", secao: "pratica", evidencia: "expresso", text: "Falta de manutenção está excluída.", chunk_id: "c-309", quote: "danos decorrentes de falta de manutenção do imóvel" },
      { kind: "detail", secao: "proceder", evidencia: "confirmar_apolice", text: "Confirme se Danos por Água foi contratada e qual o limite.", chunk_id: "", quote: "" },
    ],
  });
  try {
    const r = await withKey(() => answerQuestion(BASE));
    assert.equal(r.mode, "generative");
    assert.equal(r.model, "gemini-3.5-flash");
    // chave no cabeçalho, nunca na URL
    assert.ok(!m.calls[0]!.url.includes("chave-de-teste"));
    assert.equal(m.calls[0]!.headers["x-goog-api-key"], "chave-de-teste-123");
    assert.ok(m.calls[0]!.url.endsWith("/v1beta/models/gemini-3.5-flash:generateContent"));
    // os três trechos foram ao modelo
    const prompt = m.calls[0]!.body.contents[0]!.parts[0]!.text;
    for (const id of ["c-309", "c-411", "c-def"]) assert.ok(prompt.includes(`id="${id}"`), id);
    // "falta de manutenção" não existe no trecho → removida
    assert.equal(r.claims.length, 4);
    assert.ok(!r.claims.some((c) => /manuten/.test(c.text)));
    assert.ok(r.warnings.some((w) => w.kind === "trechos_removidos"));
    // restrição primeiro, seções e evidências preservadas
    assert.equal(r.claims[0]!.kind, "restriction");
    assert.ok(r.claims.some((c) => c.secao === "entendendo" && c.evidencia === "expresso"));
    assert.ok(r.claims.some((c) => c.evidencia === "interpretacao"));
    // pendência sem citação
    assert.equal(r.pending.length, 1);
    assert.equal(r.pending[0]!.evidencia, "confirmar_apolice");
    assert.match(r.summary, /desde que/);
    assert.equal(r.tokensIn, 1200);
    assert.equal(r.tokensOut, 400);
    assert.equal(new Set(r.cited.map((c) => c.chunk_id)).size, 3);
  } finally { m.restore(); }
});

test("G-03 cota estourada no Gemini cai no modo literal com aviso, sem quebrar", async () => {
  const m = mockGemini(null, 429);
  try {
    const r = await withKey(() => answerQuestion(BASE));
    assert.equal(r.mode, "extractive");
    assert.ok(r.warnings.some((w) => w.kind === "ia_indisponivel"));
    assert.equal(r.costBrl, 0);
  } finally { m.restore(); }
});

test("G-04 resposta sem nenhuma citação válida vira 'não encontrei' (resumo inventado não aparece)", async () => {
  const m = mockGemini({
    status: "answered",
    summary: "Sim, cobre tudo, inclusive vendaval com limite de R$ 50.000.",
    claims: [{ kind: "answer", secao: "coberturas", evidencia: "expresso", text: "Cobre vendaval até R$ 50.000.", chunk_id: "c-309", quote: "vendaval com limite máximo de R$ 50.000" }],
  });
  try {
    const r = await withKey(() => answerQuestion(BASE));
    assert.equal(r.confidence, "not_found");
    assert.ok(!r.summary.includes("50.000"));
    assert.equal(r.claims.length, 0);
  } finally { m.restore(); }
});

test("G-05 histórico da conversa vai como contexto delimitado, depois das regras", () => {
  const msg = montarMensagem("E se for enchente?", [], "", "trecho_abc", "Corretor: Existe cobertura para alagamento?\nVera: Só com Danos por Água.");
  assert.ok(msg.includes("<historico>"));
  assert.ok(msg.includes("Existe cobertura para alagamento?"));
  assert.ok(msg.indexOf("<historico>") < msg.indexOf("<pergunta>"));
  assert.ok(!montarMensagem("x", [], "", "d").includes("<historico>"));
});

test("G-06 Vertex AI tem prioridade, usa o endereço do Google Cloud e a chave só no cabeçalho", async () => {
  const saved = { ...process.env };
  try {
    process.env.GEMINI_API_KEY = "chave-ai-studio";
    process.env.VERTEX_API_KEY = "chave-vertex";
    delete process.env.VERTEX_PROJECT_ID;
    let e = geminiEndpoint("gemini-3.5-flash");
    assert.equal(e.url, "https://aiplatform.googleapis.com/v1/publishers/google/models/gemini-3.5-flash:generateContent");
    assert.equal(e.key, "chave-vertex");
    process.env.VERTEX_PROJECT_ID = "model-block-516401-g0";
    e = geminiEndpoint("gemini-3.5-flash");
    assert.equal(e.url, "https://aiplatform.googleapis.com/v1/projects/model-block-516401-g0/locations/global/publishers/google/models/gemini-3.5-flash:generateContent");
    const m = mockGemini({ status: "not_found", summary: "", claims: [] });
    try {
      await answerQuestion(BASE);
      assert.ok(m.calls[0]!.url.startsWith("https://aiplatform.googleapis.com/"));
      assert.equal(m.calls[0]!.headers["x-goog-api-key"], "chave-vertex");
      assert.ok(!m.calls[0]!.url.includes("chave"));
    } finally { m.restore(); }
    delete process.env.VERTEX_API_KEY;
    assert.ok(geminiEndpoint("x").url.startsWith("https://generativelanguage.googleapis.com/"));
  } finally {
    for (const k of ["GEMINI_API_KEY", "VERTEX_API_KEY", "VERTEX_PROJECT_ID"]) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  }
});

const WIF_ENV = {
  GCP_PROJECT_ID: "model-block-516401-g0",
  GCP_PROJECT_NUMBER: "403722411472",
  GCP_SERVICE_ACCOUNT_EMAIL: "vera-ia@model-block-516401-g0.iam.gserviceaccount.com",
  GCP_WORKLOAD_IDENTITY_POOL_ID: "vercel",
  GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID: "vercel",
};

function withWif<T>(fn: () => Promise<T>): Promise<T> {
  const keys = [...Object.keys(WIF_ENV), "VERCEL_OIDC_TOKEN", "VERTEX_API_KEY", "GEMINI_API_KEY", "ANTHROPIC_API_KEY"];
  const saved: Record<string, string | undefined> = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  Object.assign(process.env, WIF_ENV, { VERCEL_OIDC_TOKEN: "oidc-da-vercel", GEMINI_API_KEY: "chave-ai-studio" });
  delete process.env.VERTEX_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  resetGoogleAccessCache();
  return fn().finally(() => {
    resetGoogleAccessCache();
    for (const k of keys) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  });
}

/** Simula STS, IAM Credentials e Vertex, registrando cada chamada. */
function mockGoogle(opts: { stsStatus?: number } = {}) {
  const calls: Call[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    const u = String(url);
    calls.push({ url: u, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
    if (u.startsWith("https://sts.googleapis.com/")) {
      return opts.stsStatus ? json({ error: "invalid_grant", error_description: "attribute condition" }, opts.stsStatus) : json({ access_token: "federado-123", expires_in: 3600 });
    }
    if (u.startsWith("https://iamcredentials.googleapis.com/")) {
      return json({ accessToken: "acesso-sa-456", expireTime: new Date(Date.now() + 3600_000).toISOString() });
    }
    return json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ status: "not_found", summary: "", claims: [] }) }] } }], usageMetadata: {} });
  }) as typeof fetch;
  return { calls, restore: () => { globalThis.fetch = original; } };
}

test("G-07 sem chave: troca o OIDC da Vercel por acesso da conta de serviço e chama o Vertex com Bearer", () =>
  withWif(async () => {
    const m = mockGoogle();
    try {
      await answerQuestion(BASE);
      await answerQuestion(BASE);
      const [sts, iam, vertex] = m.calls;
      assert.equal(sts!.url, "https://sts.googleapis.com/v1/token");
      const stsBody = sts!.body as unknown as Record<string, string>;
      assert.equal(stsBody.subjectToken, "oidc-da-vercel");
      assert.equal(stsBody.audience, "//iam.googleapis.com/projects/403722411472/locations/global/workloadIdentityPools/vercel/providers/vercel");
      assert.equal(iam!.url, "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/vera-ia%40model-block-516401-g0.iam.gserviceaccount.com:generateAccessToken");
      assert.equal(iam!.headers.authorization, "Bearer federado-123");
      assert.equal(vertex!.url, "https://aiplatform.googleapis.com/v1/projects/model-block-516401-g0/locations/global/publishers/google/models/gemini-3.5-flash:generateContent");
      assert.equal(vertex!.headers.authorization, "Bearer acesso-sa-456");
      assert.equal(vertex!.headers["x-goog-api-key"], undefined, "a chave do AI Studio não vai junto");
      // Segunda pergunta reaproveita o acesso: 3 chamadas + só mais 1 ao Vertex.
      assert.equal(m.calls.length, 4);
      assert.ok(m.calls[3]!.url.startsWith("https://aiplatform.googleapis.com/"));
    } finally { m.restore(); }
  }));

test("G-08 recusa do Google vira erro claro, sem vazar o token", () =>
  withWif(async () => {
    const m = mockGoogle({ stsStatus: 400 });
    try {
      await assert.rejects(googleAccessToken(), (e: Error) => e.message.startsWith("Google STS 400") && !e.message.includes("oidc-da-vercel"));
      // A resposta ao usuário cai no modo literal em vez de quebrar.
      const r = await answerQuestion(BASE);
      assert.ok(r);
    } finally { m.restore(); }
  }));

test("G-09 sem OIDC disponível, falha antes de chamar o Google", () =>
  withWif(async () => {
    const m = mockGoogle();
    try {
      await assert.rejects(googleAccessToken(async () => ""), /OIDC/);
      assert.equal(m.calls.length, 0);
    } finally { m.restore(); }
  }));

test("G-10 configuração do Gemini 3.x: sem temperatura baixa, raciocínio limitado e teto de saída folgado", () =>
  withWif(async () => {
    const m = mockGoogle();
    try {
      await answerQuestion(BASE);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- inspeção livre do JSON enviado ao Google
      const gc = (m.calls[2]!.body as unknown as { generationConfig: Record<string, any> }).generationConfig;
      assert.equal(gc.temperature, undefined);
      assert.equal(gc.thinkingConfig.thinkingLevel, "medium");
      assert.ok(gc.maxOutputTokens >= 16_384);
    } finally { m.restore(); }
  }));

test("G-11 JSON dentro de bloco de código ou com texto em volta ainda é lido", () => {
  assert.deepEqual(parseJsonLoose('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseJsonLoose('Segue: {"a":2} fim'), { a: 2 });
  assert.equal(parseJsonLoose('{"a":'), undefined);
});
