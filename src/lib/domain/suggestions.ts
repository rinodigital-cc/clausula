/**
 * Sugestões de pergunta para a página inicial, derivadas dos TÍTULOS REAIS das
 * cláusulas indexadas (documentos ativos e prontos).
 *
 * Regras:
 * - Só vira pergunta o título que é um nome (ex.: "DANOS ELÉTRICOS"). Linhas de
 *   frase cortada ("Para o Segurado:", "Esta Cobertura garante os seguintes
 *   itens:", "A(s) Cobertura(s) contratada(s)...") são descartadas.
 * - Títulos genéricos ("Coberturas Adicionais", "Exclusões") não viram pergunta
 *   específica; no máximo alimentam a pergunta geral daquele tipo.
 * - O modelo da pergunta depende do que o título é: cobertura com nome de risco,
 *   lista de riscos excluídos ou assunto qualquer ("O que está previsto para…").
 * - Pergunta genérica só completa a lista quando faltam títulos aproveitáveis;
 *   nunca vem antes de uma pergunta derivada do documento.
 */

export type SuggestionSource = { clause_title: string | null; section_kind: string };

const MAX = 3;
const ACRONYMS = new Set(["APP", "RC", "RCF", "RCF-V", "FOA", "IPA", "IPTA", "IFPD", "DMH", "DIT", "DIH", "SUSEP", "CNPJ", "CPF", "UTI"]);

/** Palavras que, no início, indicam frase e não nome de cláusula. */
const SENTENCE_START = /^(para|esta|este|estas|estes|essa|esse|nas|nos|na|no|a|o|as|os|ao|aos|independentemente|quando|caso|se|em|de|da|do|das|dos|com|que|estar[aã]o|ser[aá]|ser[aã]o|fica|ficam|h[aá]|n[aã]o|sem|todo|toda|todos|todas|considera|entende|segurado|segurada)(?!\p{L})/iu;
/** Marcas de frase no meio do título. */
const SENTENCE_MARK = /\(s\)|\(ões\)|\(ão\)|\(m\)|(?<!\p{L})(é|garante|garantem|ser[aá]|ser[aã]o|começa|começam|dever[aá]|utilizad[ao]s?|express[ao]s?)(?!\p{L})|(?<!\p{L})contratad[ao]s?\s+(para|pelo|pela)(?!\p{L})|:\s*\S/iu;
/** Linha cortada no fim (termina em preposição, artigo ou conjunção). */
const DANGLING_END = /(?<!\p{L})(de|da|do|das|dos|para|e|ou|a|o|as|os|com|em|ao|à|na|no|por|pelo|pela)$/iu;
/** Títulos de agrupamento, sem assunto próprio. */
const GENERIC = /^(cobertura(s)?( b[aá]sica(s)?| adicion(al|ais)| do seguro| contratada(s)?)?|descri[cç][aã]o das coberturas( do seguro)?|contrata[cç][aã]o das coberturas|outras coberturas( adicionais)?|eventos cobertos|bens cobertos|riscos cobertos|garantias?|objeto( do seguro)?|objetivo|defini[cç][oõ]es|gloss[aá]rio|disposi[cç][oõ]es gerais|condi[cç][oõ]es gerais|[ií]ndice|sum[aá]rio|tabela.*|ano.*|segurado pessoa (f[ií]sica|jur[ií]dica)|exclus[oõ]es( gerais)?|riscos( e bens)? exclu[ií]dos|bens n[aã]o compreendidos.*|car[eê]ncias?|prazos? de car[eê]ncia)$/i;
/** Começo típico de nome de cobertura (risco ou benefício). */
const RISK_NAME = /^(danos?|roubo|furto|quebra|despesas?|responsabilidade|assist[eê]ncia|morte|invalidez|inc[eê]ndio|vendaval|alagamento|inunda[cç][aã]o|perda|pagamento|di[aá]rias?|vidros|ventos|fogo|raio|explos[aã]o|desmoronamento|impacto|colis[aã]o|lucros|aluguel|equipamentos|tumultos|derrame|vazamento|queda|funeral|aux[ií]lio|indeniza[cç][aã]o)(?!\p{L})/iu;

/** Limpa linha de sumário, numeração e pontuação final. */
export function cleanTitle(raw: string): string {
  return raw
    .replace(/\s*\.{3,}.*$/, "") // pontilhado de sumário
    .replace(/\s+\d{1,4}$/, "") // número de página no fim
    .replace(/^[\dIVXLC]+(\.\d+)*[.)\-–]?\s+/, "") // numeração no começo
    .replace(/[\s.:;,\-–]+$/, "")
    .replace(/(?<![\p{L}\d])24\s?H(\s?S|ORAS)?(?![\p{L}])/giu, "24 horas")
    .replace(/(?<![\p{L}\d])24 horas\s+horas/giu, "24 horas")
    .replace(/\s+/g, " ")
    .trim();
}

/** Diz se o título limpo é um nome de cláusula aproveitável. */
export function isUsableTitle(title: string): boolean {
  if (title.length < 4 || title.length > 70) return false;
  const words = title.split(" ");
  if (words.length > 8) return false;
  if (/\d/.test(title.replace(/24 horas/i, ""))) return false;
  if (SENTENCE_START.test(title) || SENTENCE_MARK.test(title) || DANGLING_END.test(title)) return false;
  if (GENERIC.test(title)) return false;
  return true;
}

/** Caixa de frase, preservando siglas conhecidas. */
export function toPhrase(title: string): string {
  const letters = title.replace(/24 horas/gi, "");
  const allCaps = letters === letters.toUpperCase();
  return title
    .split(" ")
    .map((w) => {
      const bare = w.replace(/[^\p{L}\d-]/gu, "").toUpperCase();
      if (ACRONYMS.has(bare)) return w.toUpperCase();
      if (!allCaps && w.length <= 4 && w === w.toUpperCase() && /\p{L}/u.test(w)) return w; // sigla no meio de texto normal
      return w.toLowerCase();
    })
    .join(" ")
    .replace(/\s+-\s+/g, " – ");
}

function excludedQuestion(title: string): string | null {
  const m = title.match(/^riscos( e bens)? exclu[ií]dos\s+(para|das?|dos?|nas?|nos?)\s+(.+)$/i);
  if (!m || !m[3] || !isUsableTail(m[3])) return null;
  const tail = toPhrase(m[3]).replace(/^(as|os)\s+/, "");
  const prep = /^(as|os)\s/i.test(m[3]) || /s$/i.test(m[3].split(" ")[0] ?? "") ? "das" : "da";
  return `Quais riscos ficam excluídos ${prep} ${tail}?`;
}

function isUsableTail(tail: string): boolean {
  return tail.split(" ").length <= 8 && !DANGLING_END.test(tail) && !SENTENCE_MARK.test(tail);
}

/** Pergunta para um título já validado, conforme o tipo de seção. */
export function questionFor(title: string, kind: string): string | null {
  const excluded = excludedQuestion(title);
  if (excluded) return excluded;
  if (!isUsableTitle(title)) return null;
  const phrase = toPhrase(title);
  const grouped = title.match(/^(coberturas?)\s+(b[aá]sicas?|adicion(?:al|ais))?\s*(de|da|do|das|dos)\s+(.+)$/iu);
  if (grouped && grouped[4] && isUsableTail(grouped[4])) {
    const plural = /s$/i.test(grouped[1] ?? "");
    return plural ? `O que as ${phrase} garantem?` : `O que a ${phrase} garante?`;
  }
  if (kind === "coverage" && RISK_NAME.test(title)) return `O que a cobertura de ${phrase} garante?`;
  if (kind === "waiting_period" && RISK_NAME.test(title)) return `Qual é a carência para ${phrase}?`;
  const excludedName = title.match(/^(.+?)\s+(n[aã]o cobert[ao]s|exclu[ií]d[ao]s)$/iu);
  if (excludedName && excludedName[1] && isUsableTitle(excludedName[1])) return `O que fica excluído em ${toPhrase(excludedName[1])}?`;
  return `O que está previsto para ${phrase}?`;
}

const GENERAL: Record<string, string> = {
  coverage: "Quais coberturas estão previstas nos documentos da corretora?",
  exclusion: "Quais riscos estão excluídos segundo os documentos disponíveis?",
  waiting_period: "Quais prazos de carência estão previstos nos documentos?",
};

/**
 * Até 3 sugestões. Ordem de preferência: cobertura com nome de risco, riscos
 * excluídos, carência, outros assuntos; depois perguntas gerais dos tipos
 * presentes, só para completar.
 */
export function buildSuggestions(sources: SuggestionSource[]): string[] {
  const candidates: { q: string; rank: number; kind: string }[] = [];
  const seen = new Set<string>();
  for (const s of sources) {
    if (!s.clause_title) continue;
    const title = cleanTitle(s.clause_title);
    const q = questionFor(title, s.section_kind);
    if (!q) continue;
    const key = q.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const rank = /^O que as? (cobertura|coberturas) /.test(q) ? 0 : /^(Quais riscos|O que fica excluído)/.test(q) ? 1 : q.startsWith("Qual é a carência") ? 2 : 3;
    candidates.push({ q, rank, kind: s.section_kind });
  }
  // Diversidade: o melhor de cada grupo primeiro, depois o restante na ordem original.
  const picked: string[] = [];
  for (let rank = 0; rank <= 3 && picked.length < MAX; rank++) {
    const first = candidates.find((c) => c.rank === rank && !picked.includes(c.q));
    if (first) picked.push(first.q);
  }
  for (const c of candidates) {
    if (picked.length >= MAX) break;
    if (!picked.includes(c.q)) picked.push(c.q);
  }
  const kinds = new Set(sources.map((s) => s.section_kind));
  for (const [kind, q] of Object.entries(GENERAL)) {
    if (picked.length >= MAX) break;
    if (kinds.has(kind) && !picked.includes(q)) picked.push(q);
  }
  return picked.slice(0, MAX);
}
