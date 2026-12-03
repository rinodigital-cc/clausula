import { test } from "node:test";
import assert from "node:assert/strict";
import { decidirBusca, type Catalogo } from "../../services/ai/followup";

const cat: Catalogo = {
  insurers: [
    { id: "ins-aurora", name: "Seguradora Aurora" },
    { id: "ins-atlantica", name: "Seguradora Atlântica" },
    { id: "ins-boreal", name: "Seguradora Boreal" },
  ],
  products: [
    { id: "prd-res-aurora", name: "Residencial Essencial", line: "residencial", insurerId: "ins-aurora" },
    { id: "prd-casa-atl", name: "Casa Atlântica", line: "residencial", insurerId: "ins-atlantica" },
    { id: "prd-auto-boreal", name: "Auto Boreal", line: "automovel", insurerId: "ins-boreal" },
    { id: "prd-emp-aurora", name: "Empresarial Lojista", line: "empresarial", insurerId: "ins-aurora" },
  ],
};

const ANT = "Quais são as exclusões da cobertura de danos elétricos no residencial da Aurora?";

test("sem conversa: busca sozinha", () => {
  const d = decidirBusca("Tem carência para roubo?", null, cat);
  assert.equal(d.modo, "sozinha");
  assert.equal(d.motivo, "sem_conversa");
});

test("P30 original: pergunta completa de outro assunto não herda a anterior", () => {
  const d = decidirBusca("Tem carência para roubo no residencial?", ANT, cat);
  assert.equal(d.modo, "sozinha");
  assert.equal(d.textoBusca, "Tem carência para roubo no residencial?");
});

test("1. mudança explícita de assunto", () => {
  for (const q of ["Outra dúvida: tem carência?", "Mudando de assunto, e a franquia?", "Agora sobre o guincho, qual o limite?"]) {
    const d = decidirBusca(q, ANT, cat);
    assert.equal(d.modo, "sozinha", q);
    assert.equal(d.motivo, "mudanca_explicita", q);
  }
});

test("2. mudança de ramo numa continuação: tira o ramo antigo e exclui trechos dele", () => {
  const d = decidirBusca("E no empresarial?", "Tem carência para roubo no residencial?", cat);
  assert.equal(d.modo, "combinada");
  assert.equal(d.motivo, "continuacao_com_troca");
  assert.ok(!/residencial/i.test(d.textoBusca), d.textoBusca);
  assert.match(d.textoBusca, /carência para roubo/);
  assert.deepEqual(d.excluir.ramos, ["residencial"]);
});

test("3. mudança de seguradora numa continuação: Aurora sai da busca e dos trechos", () => {
  const d = decidirBusca("E na Atlântica?", ANT, cat);
  assert.equal(d.modo, "combinada");
  assert.ok(!/aurora/i.test(d.textoBusca), d.textoBusca);
  assert.deepEqual(d.excluir.insurerIds, ["ins-aurora"]);
});

test("3b. mudança de seguradora com pergunta completa: busca sozinha", () => {
  const d = decidirBusca("Quais as exclusões de danos elétricos da Atlântica?", ANT, cat);
  assert.equal(d.modo, "sozinha");
});

test("4. mudança de produto numa continuação", () => {
  const d = decidirBusca("E no Empresarial Lojista?", "Qual a franquia de danos elétricos do Residencial Essencial?", cat);
  assert.equal(d.modo, "combinada");
  assert.ok(d.excluir.productIds.includes("prd-res-aurora"), JSON.stringify(d.excluir));
  assert.ok(!/essencial/i.test(d.textoBusca), d.textoBusca);
});

test("5. mudança de versão contratual numa continuação", () => {
  const d = decidirBusca("E na versão 2024?", "Qual a carência de roubo na versão 2025?", cat);
  assert.equal(d.modo, "combinada");
  assert.equal(d.motivo, "continuacao_com_troca");
  assert.ok(!/2025/.test(d.textoBusca), d.textoBusca);
});

test("6. perguntas iniciadas por 'E' que não dependem da anterior", () => {
  for (const q of [
    "E qual a carência para roubo no residencial?",
    "E o guincho atende quantos quilômetros?",
    "E a franquia de danos elétricos com variação de tensão?",
  ]) {
    const d = decidirBusca(q, ANT, cat);
    assert.equal(d.modo, "sozinha", q);
    assert.equal(d.motivo, "pergunta_completa", q);
  }
});

test("6b. continuações verdadeiras dependem da anterior", () => {
  for (const q of ["E se for enchente?", "E a carência?", "Nesse caso tem franquia?", "E isso vale para aparelhos antigos?"]) {
    const d = decidirBusca(q, ANT, cat);
    assert.equal(d.modo, "combinada", q);
  }
});

test("7. pergunta sem resultado próprio não herda contexto se for completa", () => {
  const d = decidirBusca("Qual o prazo de portabilidade da previdência privada?", ANT, cat);
  assert.equal(d.modo, "sozinha");
  assert.equal(d.termosObrigatorios.length, 0);
});

test("7b. continuação com assunto próprio exige pertinência ao assunto novo", () => {
  const d = decidirBusca("E se for terremoto?", ANT, cat);
  assert.equal(d.modo, "combinada");
  assert.ok(d.termosObrigatorios.includes("terremoto"), JSON.stringify(d.termosObrigatorios));
});

test("8. continuação de conversa com múltiplos produtos mantém os dois e exige o assunto novo", () => {
  const d = decidirBusca("E a franquia?", "Compare danos elétricos da Aurora e da Atlântica", cat);
  assert.equal(d.modo, "combinada");
  assert.equal(d.motivo, "continuacao");
  assert.deepEqual(d.excluir, { insurerIds: [], productIds: [], ramos: [] });
  assert.ok(d.termosObrigatorios.includes("franquia"));
  assert.match(d.textoBusca, /Aurora/);
  assert.match(d.textoBusca, /Atlântica/);
});
