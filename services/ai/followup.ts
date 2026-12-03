/**
 * Decide se uma pergunta numa conversa depende da anterior para a BUSCA de trechos.
 *
 * Regra de ouro (regressão P30): pergunta completa busca sozinha. Só herda a pergunta
 * anterior quando claramente depende dela ("E se for enchente?", "E a carência?",
 * "Nesse caso tem franquia?"). Quando herda, o que foi trocado (seguradora, produto,
 * ramo ou versão) sai da busca, e os trechos precisam provar pertinência à pergunta
 * atual (ver `termosObrigatorios` e `excluir`).
 *
 * Funções puras: sem banco, sem rede. O consult.ts aplica o filtro de pertinência.
 */
import { normalizeWord, queryTerms } from "./retrieval";

export type Catalogo = {
  insurers: { id: string; name: string }[];
  products: { id: string; name: string; line: string; insurerId: string }[];
};

export type DecisaoBusca = {
  modo: "sozinha" | "combinada";
  motivo:
    | "sem_conversa"
    | "mudanca_explicita"
    | "pergunta_completa"
    | "continuacao"
    | "continuacao_com_troca";
  textoBusca: string;
  /** Palavras de assunto da pergunta atual (com sinônimos). Em modo combinado, todo trecho precisa casar com ao menos uma. */
  termosObrigatorios: string[];
  /** Em modo combinado: entidades da pergunta anterior que foram trocadas e não podem voltar nos trechos. */
  excluir: { insurerIds: string[]; productIds: string[]; ramos: string[] };
  /** Em modo combinado: a pergunta atual nomeia uma única seguradora/produto ("E na Atlântica?") — a busca fica restrita a ela. */
  restringir: { insurerId: string | null; productId: string | null };
};

const MUDANCA_EXPLICITA =
  /\b(outra (duvida|pergunta|coisa|questao)|outro assunto|mudando de assunto|trocando de assunto|agora (sobre|uma|outra)|nova pergunta|sem relacao|deixa (isso|pra la))\b/;

// Começo típico de pergunta que pega carona na anterior.
const CONECTIVO_INICIAL = /^(e|mas|e se|e quanto|e no|e na|e nos|e nas|e para|e pra|e o|e a|e os|e as|tambem|ainda|entao)\b/;

// Referência ao que já foi dito.
const ANAFORA =
  /\b(isso|isto|disso|nisso|desse|dessa|deste|desta|nesse|nessa|neste|nesta|dele|dela|o mesmo|a mesma|nesse caso|neste caso|nessa situacao|nessa hipotese)\b/;

// Palavras que não dizem o assunto e o queryTerms ainda deixa passar.
const SEM_ASSUNTO = new Set([
  "for", "fosse", "caso", "vez", "tambem", "entao", "ainda", "mesmo", "mesma", "situacao", "hipotese",
  "agora", "outra", "outro", "duvida", "pergunta", "assunto", "nesse", "nessa", "neste", "nesta",
  "desse", "dessa", "deste", "desta", "nisso", "disso", "versao",
]);

const RAMOS: Record<string, string> = {
  residencial: "residencial", residencia: "residencial", casa: "residencial", apartamento: "residencial", imovel: "residencial",
  empresarial: "empresarial", empresa: "empresarial", comercial: "empresarial", loja: "empresarial", escritorio: "empresarial",
  condominio: "condominio",
  auto: "automovel", automovel: "automovel", carro: "automovel", veiculo: "automovel", moto: "automovel",
  vida: "vida", prestamista: "vida",
  viagem: "viagem",
  saude: "saude",
  previdencia: "previdencia",
};

// Palavras genéricas em nomes de seguradoras e produtos: não identificam ninguém.
const GENERICAS_NOME = new Set([
  "seguradora", "seguros", "seguro", "companhia", "cia", "brasil",
  "assistencia", "teste", ...Object.keys(RAMOS),
]);

function palavras(texto: string): string[] {
  return texto.split(/[\s,;:.!?()/-]+/).map(normalizeWord).filter(Boolean);
}

function chavesDoNome(nome: string): string[] {
  return palavras(nome).filter((w) => w.length >= 4 && !GENERICAS_NOME.has(w));
}

type Contexto = {
  insurerIds: Set<string>;
  productIds: Set<string>;
  ramos: Set<string>;
  versoes: Set<string>;
  /** Palavras que só servem para identificar entidade (removidas ao trocar de entidade). */
  palavrasDeEntidade: Map<string, string>;
};

function contexto(texto: string, cat: Catalogo): Contexto {
  const ws = palavras(texto);
  const set = new Set(ws);
  const c: Contexto = { insurerIds: new Set(), productIds: new Set(), ramos: new Set(), versoes: new Set(), palavrasDeEntidade: new Map() };
  for (const i of cat.insurers) {
    const ks = chavesDoNome(i.name).filter((k) => set.has(k));
    if (ks.length) { c.insurerIds.add(i.id); ks.forEach((k) => c.palavrasDeEntidade.set(k, `insurer:${i.id}`)); }
  }
  for (const p of cat.products) {
    const ks = chavesDoNome(p.name).filter((k) => set.has(k));
    if (ks.length) { c.productIds.add(p.id); ks.forEach((k) => c.palavrasDeEntidade.set(k, `product:${p.id}`)); }
  }
  for (const w of ws) {
    const r = RAMOS[w];
    if (r) { c.ramos.add(r); c.palavrasDeEntidade.set(w, `ramo:${r}`); }
  }
  for (const m of texto.matchAll(/\b(?:vers[aã]o\s*|v)(\d{1,4})\b|\b((?:19|20)\d{2})\b/gi)) {
    const v = m[1] ?? m[2] ?? "";
    if (!v) continue;
    c.versoes.add(v);
    c.palavrasDeEntidade.set(v, `versao:${v}`);
  }
  return c;
}

/** Palavras de assunto da pergunta: sem stopwords, sem nomes de entidade, sem ramo/versão. */
export function palavrasDeAssunto(pergunta: string, cat: Catalogo): string[] {
  const ctx = contexto(pergunta, cat);
  return palavras(pergunta).filter(
    (w) => w.length >= 3 && !SEM_ASSUNTO.has(w) && !ctx.palavrasDeEntidade.has(w) && queryTerms(w).length > 0,
  );
}

function diferenca<T>(a: Set<T>, b: Set<T>): T[] {
  return [...a].filter((x) => !b.has(x));
}

export function decidirBusca(atual: string, anterior: string | null | undefined, cat: Catalogo): DecisaoBusca {
  const vazio = { insurerIds: [], productIds: [], ramos: [] };
  const sozinha = (motivo: DecisaoBusca["motivo"]): DecisaoBusca => ({
    modo: "sozinha", motivo, textoBusca: atual, termosObrigatorios: [], excluir: vazio,
    restringir: { insurerId: null, productId: null },
  });
  if (!anterior) return sozinha("sem_conversa");

  const norm = palavras(atual).join(" ");
  if (MUDANCA_EXPLICITA.test(norm)) return sozinha("mudanca_explicita");

  const assunto = palavrasDeAssunto(atual, cat);
  const dependente =
    ANAFORA.test(norm) ||
    assunto.length === 0 ||
    (CONECTIVO_INICIAL.test(norm) && assunto.length <= 1);
  if (!dependente) return sozinha("pergunta_completa");

  const a = contexto(atual, cat);
  const p = contexto(anterior, cat);
  // Troca só conta se a pergunta atual nomeia algo do mesmo tipo e diferente do anterior.
  const trocaInsurer = a.insurerIds.size > 0 ? diferenca(p.insurerIds, a.insurerIds) : [];
  const trocaProduct = a.productIds.size > 0 || a.insurerIds.size > 0 ? diferenca(p.productIds, a.productIds) : [];
  const trocaRamo = a.ramos.size > 0 ? diferenca(p.ramos, a.ramos) : [];
  const trocaVersao = a.versoes.size > 0 ? diferenca(p.versoes, a.versoes) : [];
  const houveTroca = trocaInsurer.length + trocaProduct.length + trocaRamo.length + trocaVersao.length > 0;

  // Tira da pergunta anterior as palavras das entidades trocadas.
  const trocadas = new Set([
    ...trocaInsurer.map((i) => `insurer:${i}`),
    ...trocaProduct.map((i) => `product:${i}`),
    ...trocaRamo.map((r) => `ramo:${r}`),
    ...trocaVersao.map((v) => `versao:${v}`),
  ]);
  const anteriorLimpa = anterior
    .split(/\s+/)
    .filter((tok) => {
      const k = p.palavrasDeEntidade.get(normalizeWord(tok));
      return !(k && trocadas.has(k));
    })
    .join(" ");

  return {
    modo: "combinada",
    motivo: houveTroca ? "continuacao_com_troca" : "continuacao",
    textoBusca: `${anteriorLimpa} ${atual}`,
    termosObrigatorios: [...new Set(assunto.flatMap((w) => queryTerms(w)))],
    excluir: { insurerIds: trocaInsurer, productIds: trocaProduct, ramos: trocaRamo },
    restringir: {
      insurerId: a.insurerIds.size === 1 ? [...a.insurerIds][0] ?? null : null,
      productId: a.productIds.size === 1 ? [...a.productIds][0] ?? null : null,
    },
  };
}
