/**
 * Compatibilidade dos e-mails de acesso com Gmail e Outlook (verificação estática).
 * Não substitui o teste de entrega real (ver docs/execucao/EMAIL-ENTREGA.md).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdirSync } from "node:fs";
import {
  brokerageInvitationEmail, invitationEmail, passwordResetEmail, emailConfirmationEmail,
  welcomeEmail, passwordChangedEmail, type OutgoingEmail,
} from "@/lib/email/outbox";

const LINK = "https://homolog.exemplo.com.br/convite/abc123?x=1&y=2";
const ORG = `Corretora <script>alert("x")</script> & Filhos Ltda — Unidade Centro-Oeste Expandida`;
const ORG_ID = "00000000-0000-4000-8000-000000000001";

const casos: Array<[string, OutgoingEmail, string]> = [
  ["convite de corretora", brokerageInvitationEmail({ orgId: ORG_ID, to: "dona@exemplo.com.br", orgName: ORG, link: LINK, expiresDays: 7 }), LINK],
  ["convite personalizado", brokerageInvitationEmail({ orgId: ORG_ID, to: "dona@exemplo.com.br", orgName: ORG, link: LINK, expiresDays: 7, ownerName: "Ana <b> Souza", message: "Oi Ana!\nQualquer dúvida <script>x</script> me chama.", inviterName: "Marcelo <i>", insurers: ["Porto", "Tokio Marine", "Allianz", "HDI", "Mapfre", "Sompo"] }), LINK],
  ["reenvio pelo admin", brokerageInvitationEmail({ orgId: ORG_ID, to: "dona@exemplo.com.br", orgName: ORG, link: LINK, expiresDays: 7, resend: true }), LINK],
  ["convite de usuário", invitationEmail({ orgId: ORG_ID, to: "corretor@exemplo.com.br", orgName: ORG, inviterName: "Ana <b>", roleLabel: "corretor", link: LINK, expiresDays: 7 }), LINK],
  ["criação de senha", passwordResetEmail({ to: "corretor@exemplo.com.br", link: LINK, firstAccess: true }), LINK],
  ["recuperação de senha", passwordResetEmail({ to: "corretor@exemplo.com.br", link: LINK, firstAccess: false }), LINK],
  ["confirmação de e-mail", emailConfirmationEmail({ to: "corretor@exemplo.com.br", link: LINK, expiresHours: 24 }), LINK],
  ["boas-vindas", welcomeEmail({ orgId: ORG_ID, to: "corretor@exemplo.com.br", name: "Ana", orgName: ORG, link: LINK }), LINK],
  ["senha alterada", passwordChangedEmail({ to: "corretor@exemplo.com.br", recoverLink: LINK, when: new Date("2026-12-02T15:00:00Z") }), LINK],
];

const linkHtml = LINK.replace(/&/g, "&amp;");

for (const [nome, m, link] of casos) {
  test(`e-mail "${nome}" é compatível com Gmail e Outlook`, () => {
    // Gmail corta mensagens acima de 102 KB ("Mensagem cortada").
    assert.ok(Buffer.byteLength(m.html, "utf8") < 102 * 1024, "HTML acima de 102 KB");
    assert.ok(m.subject.length > 0, "assunto vazio");
    assert.match(m.html, /<html lang="pt-BR"/);
    assert.match(m.html, /<meta charset="utf-8">/);
    // Nada que clientes de e-mail bloqueiam ou que pareça phishing.
    assert.doesNotMatch(m.html, /<script|javascript:|\son[a-z]+=|<form|<iframe/i, "conteúdo ativo no HTML");
    // Única imagem permitida: o símbolo da marca, no próprio domínio (ver teste abaixo).
    for (const [, src] of m.html.matchAll(/<img[^>]+src="([^"]+)"/gi)) assert.match(src!, /^https:\/\/[^/]+\/brand\/vera\/email-simbolo\.png$/, `imagem fora da marca: ${src}`);
    // Todo link é https (ou mailto) e o link de ação aparece no HTML e no texto.
    for (const [, href] of m.html.matchAll(/href="([^"]+)"/g)) assert.match(href!, /^(https:|mailto:)/, `link inseguro: ${href}`);
    assert.ok(m.html.includes(`href="${linkHtml}"`), "link de ação ausente no HTML");
    assert.ok(m.text.includes(link), "link de ação ausente na versão texto");
    // Botão em tabela com bgcolor (Outlook ignora background em <a>).
    assert.match(m.html, /<td bgcolor="#[0-9A-F]{6}"[^>]*>\s*<a href=/);
    // Nome vindo de usuário sempre escapado.
    assert.doesNotMatch(m.html, /<script>alert|Ana <b>/);
    // Nunca envia senha.
    assert.doesNotMatch(m.text, /sua senha (é|e):/i);
  });
}

test("nome com quebra de linha não injeta cabeçalho no assunto", () => {
  const org = "Corretora X\r\nBcc: alvo@exemplo.com";
  for (const m of [
    brokerageInvitationEmail({ orgId: ORG_ID, to: "a@exemplo.com.br", orgName: org, link: LINK, expiresDays: 7, resend: true }),
    invitationEmail({ orgId: ORG_ID, to: "a@exemplo.com.br", orgName: org, inviterName: "Ana\nBcc: x@y.z", roleLabel: "corretor", link: LINK, expiresDays: 7 }),
  ]) assert.doesNotMatch(m.subject, /[\r\n]/, `assunto com quebra de linha: ${JSON.stringify(m.subject)}`);
});

test("gera prévias HTML para revisão manual", () => {
  const dir = process.env.EMAIL_PREVIEW_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  for (const [nome, m] of casos) writeFileSync(`${dir}/${nome.replace(/\W+/g, "-")}.html`, m.html);
});

test("convite de corretora é personalizado: nome, mensagem assinada, seguradoras e prévia da plataforma", () => {
  const m = brokerageInvitationEmail({
    orgId: ORG_ID, to: "ana@exemplo.com.br", orgName: "Rino Seguros", link: LINK, expiresDays: 7,
    ownerName: "  Ana Paula Souza ", message: "Ana, preparei tudo para você.", inviterName: "Marcelo Rino",
    insurers: ["Porto", "Tokio Marine", "Allianz", "HDI", "Mapfre", "Sompo"],
  });
  assert.equal(m.subject, "Ana, a Rino Seguros já está na Vera.ia");
  for (const corpo of [m.html, m.text]) {
    assert.ok(corpo.includes("Olá, Ana!"));
    assert.ok(corpo.includes("Ana, preparei tudo para você."));
    assert.ok(corpo.includes("— Marcelo Rino"));
    assert.ok(corpo.includes("Porto, Tokio Marine, Allianz, HDI e mais 2"));
    assert.ok(corpo.includes("Crie sua senha"));
  }
  assert.ok(m.html.includes("Simulação · seguradora e documento fictícios"), "prévia da plataforma ausente");
  assert.ok(m.html.includes("Inteligência para corretores de seguros"));
});

test("convite sem nome nem mensagem continua correto e sem buracos", () => {
  const m = brokerageInvitationEmail({ orgId: ORG_ID, to: "a@exemplo.com.br", orgName: "Rino Seguros", link: LINK, expiresDays: 7 });
  assert.equal(m.subject, "A Rino Seguros já está na Vera.ia");
  assert.ok(m.html.includes("Olá!"));
  assert.doesNotMatch(m.html + m.text, /undefined|null|Olá, !|— \n|Já deixamos cadastradas/);
});

test("mensagem pessoal e nomes nunca viram HTML", () => {
  const m = brokerageInvitationEmail({ orgId: ORG_ID, to: "a@exemplo.com.br", orgName: "X", link: LINK, expiresDays: 7,
    ownerName: "<img src=x onerror=alert(1)>", message: '<a href="https://golpe.example">clique</a>', inviterName: "<b>Eu</b>" });
  assert.doesNotMatch(m.html, /<img src=x|<a href="https:\/\/golpe|<b>Eu<\/b>/);
  assert.ok(m.html.includes("&lt;a href=&quot;https://golpe.example&quot;&gt;"));
});

test("reenvio usa o nome quando há, e nunca repete a mensagem pessoal", () => {
  const m = brokerageInvitationEmail({ orgId: ORG_ID, to: "a@exemplo.com.br", orgName: "Rino Seguros", link: LINK, expiresDays: 7, resend: true, ownerName: "Ana", message: "segredo" });
  assert.equal(m.subject, "Ana, seu novo link de acesso à Vera.ia");
  assert.equal(m.kind, "invitation_resend");
  assert.ok(!m.html.includes("segredo") && !m.text.includes("segredo"));
});

test("símbolo da marca vem do próprio domínio, com tamanho, alt e ladrilho por trás", () => {
  const antes = process.env.APP_URL;
  try {
    process.env.APP_URL = "https://veraia.exemplo.com.br/";
    const m = passwordResetEmail({ to: "a@exemplo.com.br", link: LINK, firstAccess: false });
    assert.ok(m.html.includes('src="https://veraia.exemplo.com.br/brand/vera/email-simbolo.png"'));
    assert.match(m.html, /<td[^>]+bgcolor="#401C28"[^>]*><img src="[^"]+" width="36" height="36" alt="v"/);
    process.env.APP_URL = "http://localhost:3000";
    const dev = passwordResetEmail({ to: "a@exemplo.com.br", link: LINK, firstAccess: false });
    assert.doesNotMatch(dev.html, /<img/i, "sem https, o e-mail não aponta para imagem");
  } finally {
    if (antes === undefined) delete process.env.APP_URL; else process.env.APP_URL = antes;
  }
});
