import { test } from "node:test";
import assert from "node:assert/strict";
import { aiPricesBrl, dailyBudgetBrl, DEFAULT_DAILY_BUDGET_BRL } from "../../services/ai/budget";
import { custoBRL } from "../../services/ai/nucleo";

test("B01 sem variável, o teto diário fica ligado no padrão", () => {
  assert.equal(dailyBudgetBrl({}), DEFAULT_DAILY_BUDGET_BRL);
});
test("B02 DAILY_BUDGET_BRL=0 ou vazio não desliga o teto por engano", () => {
  assert.equal(dailyBudgetBrl({ DAILY_BUDGET_BRL: "0" }), DEFAULT_DAILY_BUDGET_BRL);
  assert.equal(dailyBudgetBrl({ DAILY_BUDGET_BRL: "" }), DEFAULT_DAILY_BUDGET_BRL);
  assert.equal(dailyBudgetBrl({ DAILY_BUDGET_BRL: "abc" }), DEFAULT_DAILY_BUDGET_BRL);
});
test("B03 valor configurado vale, inclusive com vírgula", () => {
  assert.equal(dailyBudgetBrl({ DAILY_BUDGET_BRL: "12" }), 12);
  assert.equal(dailyBudgetBrl({ DAILY_BUDGET_BRL: "2,5" }), 2.5);
});
test("B04 só 'off' desliga o teto", () => {
  assert.equal(dailyBudgetBrl({ DAILY_BUDGET_BRL: "off" }), 0);
});
test("B05 preços zerados não zeram o custo (o teto precisa enxergar o gasto)", () => {
  const p = aiPricesBrl({ AI_PRICE_IN_BRL_PER_MTOK: "0", AI_PRICE_OUT_BRL_PER_MTOK: "0" });
  assert.ok(p.in > 0 && p.out > 0);
  assert.ok(custoBRL(8000, 1000, p.in, p.out) > 0.05, "uma consulta típica custa alguns centavos");
});
test("B06 preços configurados valem", () => {
  assert.deepEqual(aiPricesBrl({ AI_PRICE_IN_BRL_PER_MTOK: "7", AI_PRICE_OUT_BRL_PER_MTOK: "40" }), { in: 7, out: 40 });
});
