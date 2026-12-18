// Teto de gasto da IA para o piloto com corretoras externas.
//
// Antes, sem variáveis na Vercel, o teto ficava desligado (DAILY_BUDGET_BRL=0) e
// o custo de cada resposta era gravado como R$ 0 (preços = 0), então o limite
// nunca disparava. Agora há valores seguros por padrão:
// - teto diário por corretora: R$ 5 (70% → modelo econômico; 100% → só trechos literais);
// - preço de referência conservador (Gemini Flash no Vertex, US$ 1,50 / US$ 9,00 por
//   milhão de tokens, convertido a R$ 6/US$ para não subestimar o gasto).
// Para desligar o teto de propósito: DAILY_BUDGET_BRL=off.

export const DEFAULT_DAILY_BUDGET_BRL = 5;
export const DEFAULT_PRICE_IN_BRL_PER_MTOK = 9;
export const DEFAULT_PRICE_OUT_BRL_PER_MTOK = 54;

function positive(raw: string | undefined): number | null {
  const n = Number((raw ?? "").trim().replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Teto diário por corretora em reais; 0 só quando desligado de propósito ("off"). */
export function dailyBudgetBrl(env: Record<string, string | undefined> = process.env): number {
  const raw = (env.DAILY_BUDGET_BRL ?? "").trim().toLowerCase();
  if (raw === "off" || raw === "desligado") return 0;
  return positive(raw) ?? DEFAULT_DAILY_BUDGET_BRL;
}

/** Preços por milhão de tokens usados no controle de orçamento (nunca zero). */
export function aiPricesBrl(env: Record<string, string | undefined> = process.env): { in: number; out: number } {
  return {
    in: positive(env.AI_PRICE_IN_BRL_PER_MTOK) ?? DEFAULT_PRICE_IN_BRL_PER_MTOK,
    out: positive(env.AI_PRICE_OUT_BRL_PER_MTOK) ?? DEFAULT_PRICE_OUT_BRL_PER_MTOK,
  };
}
