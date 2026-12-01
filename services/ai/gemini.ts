/**
 * Geração com o Gemini (Google), pela API REST, sem dependência nova.
 *
 * Por que Gemini: a conta do Google Cloud da corretora tem faturamento ativo
 * (teste grátis), então os termos tratam todo o uso como "serviço pago" quanto
 * aos dados: o Google não usa perguntas, trechos e respostas para melhorar
 * produtos. O modelo padrão está na cota gratuita.
 *
 * A chave vem de GEMINI_API_KEY e vai no cabeçalho (nunca na URL, que pode
 * aparecer em log).
 */

export const GEMINI_DEFAULT_MODEL = "gemini-3.5-flash";
export const GEMINI_ECONOMY_MODEL = "gemini-3.1-flash-lite";

export function geminiConfigured(): boolean {
  return !!process.env.GEMINI_API_KEY?.trim();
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
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) throw new GeminiError("GEMINI_API_KEY ausente");
  const base = (process.env.GEMINI_BASE_URL ?? "https://generativelanguage.googleapis.com").replace(/\/$/, "");
  const url = `${base}/v1beta/models/${encodeURIComponent(input.model)}:generateContent`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), input.timeoutMs ?? 45_000);
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      signal: controller.signal,
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: input.system }] },
        contents: [{ role: "user", parts: [{ text: input.user }] }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: input.maxOutputTokens ?? 4096,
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
  if (!text) throw new GeminiError(`Gemini sem texto (motivo: ${body.candidates?.[0]?.finishReason ?? "desconhecido"})`);
  let out: T;
  try {
    out = JSON.parse(text) as T;
  } catch {
    throw new GeminiError("Gemini devolveu JSON inválido");
  }
  const u = body.usageMetadata ?? {};
  return {
    out,
    tokensIn: u.promptTokenCount ?? 0,
    tokensOut: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0),
  };
}
