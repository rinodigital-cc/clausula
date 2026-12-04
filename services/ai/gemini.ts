/**
 * Geração com o Gemini (Google), pela API REST, sem dependência nova.
 *
 * Por que Gemini: a conta do Google Cloud da corretora tem faturamento ativo
 * (teste grátis), então os termos tratam todo o uso como "serviço pago" quanto
 * aos dados: o Google não usa perguntas, trechos e respostas para melhorar
 * produtos. O modelo padrão está na cota gratuita.
 *
 * Chave ou acesso temporário vão sempre no cabeçalho (nunca na URL, que pode
 * aparecer em log).
 */

export const GEMINI_DEFAULT_MODEL = "gemini-3.5-flash";
export const GEMINI_ECONOMY_MODEL = "gemini-3.1-flash-lite";

/**
 * Três caminhos para o mesmo Gemini:
 *  - Vertex AI sem chave ("vertex-oidc"): a Vercel prova quem é com o token OIDC
 *    do deploy, o Google troca por um acesso de 1 hora da conta de serviço
 *    (Workload Identity Federation). Nenhum segredo guardado. Pago pelo
 *    crédito/conta do Google Cloud, com os termos de dados do Cloud.
 *  - Vertex AI com chave: VERTEX_API_KEY.
 *  - Gemini API (AI Studio): GEMINI_API_KEY. Só para testes com documentos públicos.
 * A ordem acima é a prioridade.
 */
export type GeminiVia = "vertex-oidc" | "vertex" | "aistudio";

function env(name: string): string {
  return process.env[name]?.trim() ?? "";
}

function wifConfigured(): boolean {
  return Boolean(
    env("GCP_PROJECT_ID") &&
      env("GCP_PROJECT_NUMBER") &&
      env("GCP_SERVICE_ACCOUNT_EMAIL") &&
      env("GCP_WORKLOAD_IDENTITY_POOL_ID") &&
      env("GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID"),
  );
}

export function geminiVia(): GeminiVia | null {
  if (wifConfigured()) return "vertex-oidc";
  if (env("VERTEX_API_KEY")) return "vertex";
  if (env("GEMINI_API_KEY")) return "aistudio";
  return null;
}

export function geminiConfigured(): boolean {
  return geminiVia() !== null;
}

export function geminiEndpoint(model: string): { url: string; key: string } {
  const m = encodeURIComponent(model);
  const via = geminiVia();
  if (via === "vertex" || via === "vertex-oidc") {
    const base = (process.env.VERTEX_BASE_URL ?? "https://aiplatform.googleapis.com").replace(/\/$/, "");
    const project = via === "vertex-oidc" ? env("GCP_PROJECT_ID") : env("VERTEX_PROJECT_ID");
    const location = env("VERTEX_LOCATION") || "global";
    const path = project
      ? `/v1/projects/${encodeURIComponent(project)}/locations/${encodeURIComponent(location)}/publishers/google/models/${m}:generateContent`
      : `/v1/publishers/google/models/${m}:generateContent`;
    return { url: base + path, key: via === "vertex" ? env("VERTEX_API_KEY") : "" };
  }
  const base = (process.env.GEMINI_BASE_URL ?? "https://generativelanguage.googleapis.com").replace(/\/$/, "");
  return { url: `${base}/v1beta/models/${m}:generateContent`, key: env("GEMINI_API_KEY") };
}

/** Token OIDC do deploy na Vercel (cabeçalho da requisição ou variável). */
async function vercelOidcToken(): Promise<string> {
  try {
    const { headers } = await import("next/headers");
    const token = (await headers()).get("x-vercel-oidc-token");
    if (token) return token;
  } catch {}
  return env("VERCEL_OIDC_TOKEN");
}

let cachedAccess: { token: string; expiresAt: number } | null = null;

/** Para testes: esquece o acesso guardado. */
export function resetGoogleAccessCache(): void {
  cachedAccess = null;
}

/**
 * Troca o token OIDC da Vercel por um acesso da conta de serviço do Google.
 * Dois passos REST: STS (federação) e IAM Credentials (personificação).
 * O acesso fica em memória até 5 minutos antes de vencer.
 */
export async function googleAccessToken(getOidc: () => Promise<string> = vercelOidcToken): Promise<string> {
  const now = Date.now();
  if (cachedAccess && cachedAccess.expiresAt - 5 * 60_000 > now) return cachedAccess.token;

  const oidc = await getOidc();
  if (!oidc) throw new GeminiError("Token OIDC da Vercel indisponível");

  const audience =
    `//iam.googleapis.com/projects/${env("GCP_PROJECT_NUMBER")}/locations/global/` +
    `workloadIdentityPools/${env("GCP_WORKLOAD_IDENTITY_POOL_ID")}/providers/${env("GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID")}`;
  const stsUrl = (process.env.GCP_STS_URL ?? "https://sts.googleapis.com").replace(/\/$/, "") + "/v1/token";
  const sts = await fetch(stsUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    signal: AbortSignal.timeout(10_000),
    body: JSON.stringify({
      grantType: "urn:ietf:params:oauth:grant-type:token-exchange",
      audience,
      scope: "https://www.googleapis.com/auth/cloud-platform",
      requestedTokenType: "urn:ietf:params:oauth:token-type:access_token",
      subjectToken: oidc,
      subjectTokenType: "urn:ietf:params:oauth:token-type:jwt",
    }),
  });
  const stsBody = (await sts.json().catch(() => ({}))) as { access_token?: string; error?: string; error_description?: string };
  if (!sts.ok || !stsBody.access_token) {
    throw new GeminiError(`Google STS ${sts.status}: ${stsBody.error ?? ""} ${stsBody.error_description ?? ""}`.trim().slice(0, 300), sts.status);
  }

  const iamBase = (process.env.GCP_IAM_CREDENTIALS_URL ?? "https://iamcredentials.googleapis.com").replace(/\/$/, "");
  const sa = encodeURIComponent(env("GCP_SERVICE_ACCOUNT_EMAIL"));
  const iam = await fetch(`${iamBase}/v1/projects/-/serviceAccounts/${sa}:generateAccessToken`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${stsBody.access_token}` },
    signal: AbortSignal.timeout(10_000),
    body: JSON.stringify({ scope: ["https://www.googleapis.com/auth/cloud-platform"], lifetime: "3600s" }),
  });
  const iamBody = (await iam.json().catch(() => ({}))) as { accessToken?: string; expireTime?: string; error?: { status?: string; message?: string } };
  if (!iam.ok || !iamBody.accessToken) {
    throw new GeminiError(`Google IAM ${iam.status}: ${iamBody.error?.status ?? ""} ${iamBody.error?.message ?? ""}`.trim().slice(0, 300), iam.status);
  }
  const expiresAt = Date.parse(iamBody.expireTime ?? "") || now + 55 * 60_000;
  cachedAccess = { token: iamBody.accessToken, expiresAt };
  return iamBody.accessToken;
}

/** Cabeçalho de autenticação conforme o caminho (chave ou acesso temporário). */
export async function geminiAuthHeaders(key: string): Promise<Record<string, string>> {
  if (geminiVia() === "vertex-oidc") return { authorization: `Bearer ${await googleAccessToken()}` };
  return { "x-goog-api-key": key };
}

export function geminiModel(economy: boolean): string {
  if (economy) return process.env.GEMINI_MODEL_ECONOMY?.trim() || GEMINI_ECONOMY_MODEL;
  return process.env.GEMINI_MODEL?.trim() || GEMINI_DEFAULT_MODEL;
}

type JsonSchema = { [k: string]: unknown };

/**
 * O Gemini aceita um subconjunto do OpenAPI em `responseSchema`: sem
 * additionalProperties nem maxLength, e com o tipo em maiúsculas.
 */
export function toGeminiSchema(schema: JsonSchema): JsonSchema {
  const out: JsonSchema = {};
  for (const [k, v] of Object.entries(schema)) {
    if (k === "additionalProperties" || k === "maxLength") continue;
    if (k === "type" && typeof v === "string") out.type = v.toUpperCase();
    else if (k === "properties" && v && typeof v === "object") {
      out.properties = Object.fromEntries(
        Object.entries(v as Record<string, JsonSchema>).map(([name, sub]) => [name, toGeminiSchema(sub)]),
      );
    } else if (k === "items" && v && typeof v === "object") out.items = toGeminiSchema(v as JsonSchema);
    else out[k] = v;
  }
  return out;
}

/** Nível de raciocínio do Gemini 3.x: minimal, low, medium (padrão do Google) ou high. */
export function geminiThinkingLevel(): string {
  const v = env("GEMINI_THINKING_LEVEL").toLowerCase();
  return ["minimal", "low", "medium", "high"].includes(v) ? v : "medium";
}

/**
 * Lê o JSON mesmo se vier dentro de ```json ... ``` ou com texto em volta.
 * Devolve undefined se não houver objeto JSON válido.
 */
export function parseJsonLoose<T>(text: string): T | undefined {
  const tries = [text];
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) tries.push(fence[1]!.trim());
  const a = text.indexOf("{");
  const b = text.lastIndexOf("}");
  if (a >= 0 && b > a) tries.push(text.slice(a, b + 1));
  for (const t of tries) {
    try {
      return JSON.parse(t) as T;
    } catch {}
  }
  return undefined;
}

export class GeminiError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message);
    this.name = "GeminiError";
  }
}

type GeminiResponse = {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
  error?: { message?: string; status?: string };
};

export async function geminiGenerateJson<T>(input: {
  model: string;
  system: string;
  user: string;
  schema: JsonSchema;
  timeoutMs?: number;
  maxOutputTokens?: number;
}): Promise<{ out: T; tokensIn: number; tokensOut: number }> {
  if (!geminiConfigured()) throw new GeminiError("Gemini não configurado");
  const { url, key } = geminiEndpoint(input.model);
  const auth = await geminiAuthHeaders(key);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), input.timeoutMs ?? 45_000);
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      signal: controller.signal,
      headers: { "content-type": "application/json", ...auth },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: input.system }] },
        contents: [{ role: "user", parts: [{ text: input.user }] }],
        generationConfig: {
          // Gemini 3.x: manter a temperatura padrão (valores baixos degradam a
          // saída) e limitar o "pensamento", que consome o mesmo teto de saída.
          maxOutputTokens: input.maxOutputTokens ?? 16_384,
          thinkingConfig: { thinkingLevel: geminiThinkingLevel() },
          responseMimeType: "application/json",
          responseSchema: toGeminiSchema(input.schema),
        },
      }),
    });
  } catch (e) {
    const aborted = (e as Error).name === "AbortError";
    throw new GeminiError(aborted ? "Gemini demorou demais para responder" : `Falha de rede com o Gemini: ${(e as Error).message}`);
  } finally {
    clearTimeout(timer);
  }

  const body = (await res.json().catch(() => ({}))) as GeminiResponse;
  if (!res.ok) {
    // Mensagem do Google sem a chave (ela nunca vai na URL nem no corpo).
    throw new GeminiError(`Gemini ${res.status}: ${body.error?.status ?? ""} ${body.error?.message ?? ""}`.trim().slice(0, 300), res.status);
  }
  const parts = body.candidates?.[0]?.content?.parts ?? [];
  const text = parts.filter((p) => !p.thought && typeof p.text === "string").map((p) => p.text).join("").trim();
  const motivo = body.candidates?.[0]?.finishReason ?? "desconhecido";
  if (!text) throw new GeminiError(`Gemini sem texto (motivo: ${motivo})`);
  const out = parseJsonLoose<T>(text);
  if (out === undefined) throw new GeminiError(`Gemini devolveu JSON inválido (motivo: ${motivo}, ${text.length} caracteres)`);
  const u = body.usageMetadata ?? {};
  return {
    out,
    tokensIn: u.promptTokenCount ?? 0,
    tokensOut: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0),
  };
}
