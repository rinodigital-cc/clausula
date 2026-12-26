import { randomUUID } from "node:crypto";
import type { PrivilegedSql, TenantSql } from "@/lib/db/client";

/**
 * Caixa de saída (padrão outbox). O e-mail é gravado na MESMA transação do
 * fato que o motiva e despachado logo após o commit (src/lib/email/deliver.ts);
 * a fila e o worker são a rede de segurança. Único caminho de envio: Resend.
 *
 * Templates: HTML em tabelas (Gmail/Outlook), sem JavaScript, sem imagens
 * externas, com versão em texto simples. Nunca contêm senha.
 */
export type EmailKind =
  | "invitation"
  | "brokerage_invitation"
  | "invitation_resend"
  | "password_reset"
  | "first_access"
  | "email_confirmation"
  | "welcome"
  | "password_changed"
  | "lead_received"
  | "gap_resolved";

export type OutgoingEmail = {
  orgId: string | null;
  to: string;
  kind: EmailKind;
  subject: string;
  text: string;
  html: string;
  invitationId?: string | null;
};

type Executor = TenantSql | PrivilegedSql;

/**
 * Grava na caixa de saída e devolve o id (para despacho imediato após o commit).
 * O id é gerado aqui: os papéis de aplicação só têm INSERT (sem RETURNING).
 */
export async function enqueueEmail(db: Executor, m: OutgoingEmail): Promise<string> {
  const id = randomUUID();
  await (db as TenantSql)`
    INSERT INTO email_outbox (id, org_id, to_email, kind, subject, body_text, body_html, invitation_id)
    VALUES (${id}, ${m.orgId}, ${m.to}, ${m.kind}, ${m.subject}, ${m.text}, ${m.html}, ${m.invitationId ?? null})
  `;
  return id;
}

// ------------------------------------------------------------------ marca

/**
 * Identidade Vera.ia no e-mail: mesmos valores de src/styles/tokens.css.
 * Vinho = marca e títulos; coral escuro = ação; coral + âmbar = o símbolo em V;
 * tons de papel/âmbar = o que vem de documento (trecho citado, fonte).
 */
export const EMAIL_BRAND = {
  name: "Vera.ia",
  signature: "Vera.ia — Conhecimento que dá segurança.",
  headline: "Conhecimento que dá segurança.",
  descriptor: "Inteligência para corretores de seguros",
  colors: {
    wine: "#401C28", action: "#A63829", coral: "#F26445", amber: "#F5B544",
    sand: "#F4EDE2", soft: "#FCF7F0", graphite: "#252220", muted: "#66534D",
    link: "#A63829", line: "#E6D5C8", accentBg: "#FAE6DC", sunken: "#F4E5D4",
    warnBg: "#FFF4DC", warnInk: "#5A3A00",
    evidence: "#67402E", evidenceDot: "#A65B32", evidenceBg: "#FCF6EE", highlight: "#F9DFAA",
  },
} as const;

const C = EMAIL_BRAND.colors;
const NAME = EMAIL_BRAND.name;
const SIGNATURE = EMAIL_BRAND.signature;
const DISCLAIMER =
  "A Vera.ia apoia a análise do corretor com base nos documentos da corretora e mostra a fonte; não substitui a apólice nem a seguradora.";
const SECURITY_NOTE = `A equipe da ${NAME} nunca pede sua senha por e-mail, telefone ou mensagem.`;
const SANS = "Inter,'Segoe UI',Helvetica,Arial,sans-serif";
const SERIF = "Newsreader,Georgia,'Times New Roman',serif";
const MONO = "'JetBrains Mono','SFMono-Regular',Menlo,Consolas,monospace";

/** Assunto em uma linha: quebra de linha num nome não vira cabeçalho novo. */
function oneLine(s: string): string {
  return s.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/ {2,}/g, " ").trim();
}

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function supportLine(): string | null {
  const s = process.env.SUPPORT_EMAIL?.trim();
  return s && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : null;
}

/**
 * Endereço do símbolo em V (PNG 3x em public/brand/vera). Só existe quando
 * APP_URL é https: em desenvolvimento o e-mail usa o ladrilho em texto.
 */
function symbolUrl(): string | null {
  const base = (process.env.APP_URL ?? "").trim().replace(/\/$/, "");
  return /^https:\/\/[^\s"'<>]+$/.test(base) ? `${base}/brand/vera/email-simbolo.png` : null;
}

/**
 * Assinatura da marca: símbolo em V + “vera.ia” em texto vivo (Inter 750,
 * “.ia” em coral escuro). O símbolo é imagem do próprio domínio; se o leitor
 * bloquear imagens, fica o ladrilho vinho com o “v” coral no mesmo lugar.
 */
function brandLockup(size: "md" | "sm" = "md"): string {
  const t = size === "md" ? 36 : 24;
  const f = size === "md" ? 24 : 16;
  const src = symbolUrl();
  const tile = src
    ? `<td width="${t}" height="${t}" valign="middle" bgcolor="${C.wine}" style="width:${t}px;height:${t}px;border-radius:${Math.round(t * 0.22)}px;background:${C.wine}"><img src="${esc(src)}" width="${t}" height="${t}" alt="v" style="display:block;width:${t}px;height:${t}px;border:0;border-radius:${Math.round(t * 0.22)}px;font-family:${SANS};font-size:${Math.round(t * 0.6)}px;font-weight:800;line-height:${t}px;text-align:center;color:${C.coral}"></td>`
    : `<td width="${t}" height="${t}" align="center" valign="middle" bgcolor="${C.wine}" style="width:${t}px;height:${t}px;border-radius:${Math.round(t * 0.22)}px;background:${C.wine};font-family:${SANS};font-size:${Math.round(t * 0.62)}px;line-height:${t}px;font-weight:800;color:${C.coral}">v</td>`;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
${tile}
<td style="padding-left:${size === "md" ? 10 : 8}px;font-family:${SANS};font-size:${f}px;line-height:1;font-weight:750;letter-spacing:-0.06em;color:${C.wine}">vera<span style="color:${C.action}">.ia</span></td>
</tr></table>`;
}

function p(text: string): string {
  return `<p style="margin:0 0 16px;font-size:16px;line-height:1.65;color:${C.graphite}">${text}</p>`;
}

function small(text: string): string {
  return `<p style="margin:0 0 12px;font-size:13px;line-height:1.55;color:${C.muted}">${text}</p>`;
}

function eyebrowLabel(text: string): string {
  return `<p style="margin:0 0 12px;font-family:${SANS};font-size:12px;line-height:1;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:${C.action}"><span style="color:${C.action}">&#9679;</span>&nbsp;${esc(text)}</p>`;
}

function sectionLabel(text: string): string {
  return `<p style="margin:8px 0 12px;font-family:${SANS};font-size:12px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:${C.muted}">${esc(text)}</p>`;
}

/** Botão "à prova de Outlook": tabela com bgcolor, sem imagens. Ocupa a largura toda no celular. */
function button(href: string, label: string): string {
  const h = esc(href);
  return `<table role="presentation" class="btn" cellpadding="0" cellspacing="0" border="0" style="margin:12px 0 16px"><tr>
<td bgcolor="${C.action}" style="border-radius:12px;background:${C.action};box-shadow:0 10px 22px -10px rgba(166,56,41,0.85)">
<a href="${h}" target="_blank" rel="noopener" style="display:inline-block;padding:15px 28px;font-family:${SANS};font-size:16px;line-height:1.2;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:12px">${esc(label)} &rarr;</a>
</td></tr></table>
<p style="margin:0 0 24px;font-size:12px;line-height:1.55;color:${C.muted}">Se o botão não funcionar, copie e cole no navegador:<br><a href="${h}" style="color:${C.link};word-break:break-all">${h}</a></p>`;
}

/** Caixa de avisos (validade, segurança): discreta, separada do conteúdo principal. */
function notice(lines: string[]): string {
  const items = lines.filter(Boolean).map((l, i) =>
    `<p style="margin:${i ? "8px" : "0"} 0 0;font-size:13px;line-height:1.55;color:${C.muted}">${l}</p>`).join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.soft}" style="margin:0 0 8px;background:${C.soft};border:1px solid ${C.line};border-radius:12px">
<tr><td style="padding:14px 16px;font-family:${SANS}">${items}</td></tr></table>`;
}

function security(extra?: string): string {
  return notice([extra ? esc(extra) : "", `<b style="color:${C.wine}">Segurança:</b> ${esc(SECURITY_NOTE)}`]);
}

function layout(o: { preheader: string; title: string; body: string; reason: string; eyebrow?: string }): string {
  const support = supportLine();
  return `<!doctype html>
<html lang="pt-BR" xmlns="http://www.w3.org/1999/xhtml"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<title>${esc(o.title)}</title>
<style>
@media (max-width:620px){
.card{width:100%!important}
.pad{padding:28px 22px 8px!important}
.padx{padding-left:22px!important;padding-right:22px!important}
.hide-sm{display:none!important}
.h1{font-size:25px!important}
.btn{width:100%!important}
.btn a{display:block!important;text-align:center!important}
}
</style>
</head>
<body style="margin:0;padding:0;background:${C.sand};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.sand}">${esc(o.preheader)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.sand}" style="background:${C.sand}">
<tr><td align="center" style="padding:28px 12px 32px">

<table role="presentation" class="card" width="580" cellpadding="0" cellspacing="0" border="0" style="width:580px;max-width:580px">
<tr><td class="padx" style="padding:0 8px 18px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td valign="middle">${brandLockup()}</td>
<td valign="middle" align="right" class="hide-sm" style="font-family:${SANS};font-size:12px;line-height:1.4;color:${C.muted}">${esc(EMAIL_BRAND.descriptor)}</td>
</tr></table>
</td></tr></table>

<table role="presentation" class="card" width="580" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFFFFF" style="width:580px;max-width:580px;background:#FFFFFF;border-radius:22px;border:1px solid ${C.line};overflow:hidden;border-collapse:separate;box-shadow:0 14px 34px -22px rgba(64,28,40,0.35)">
<tr><td class="pad" style="padding:40px 44px 12px;font-family:${SANS}">
${o.eyebrow ? eyebrowLabel(o.eyebrow) : ""}<h1 class="h1" style="margin:0 0 20px;font-family:${SANS};font-size:30px;line-height:1.15;font-weight:700;letter-spacing:-0.035em;color:${C.wine}">${esc(o.title)}</h1>
${o.body}
</td></tr>
<tr><td class="padx" style="padding:8px 44px 32px;font-family:${SANS}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid ${C.line}"><tr>
<td style="padding-top:20px;font-family:${SANS}">
<p style="margin:0;font-size:14px;line-height:1.5;font-weight:700;color:${C.wine}">Equipe ${esc(NAME)}</p>
<p style="margin:2px 0 0;font-size:13px;line-height:1.5;color:${C.muted}">${esc(EMAIL_BRAND.headline)}</p>
</td></tr></table>
</td></tr></table>

<table role="presentation" width="580" class="card" cellpadding="0" cellspacing="0" border="0" style="width:580px;max-width:580px">
<tr><td class="padx" style="padding:24px 8px 0;font-family:${SANS};font-size:12px;line-height:1.6;color:${C.muted}">
<p style="margin:0 0 8px">${esc(o.reason)}${support ? ` Dúvidas? Escreva para <a href="mailto:${esc(support)}" style="color:${C.link}">${esc(support)}</a>.` : ""}</p>
<p style="margin:0 0 16px">${esc(DISCLAIMER)}</p>
${brandLockup("sm")}
</td></tr></table>

</td></tr></table></body></html>`;
}

function textFooter(reason: string): string {
  const support = supportLine();
  return `\n—\n${SIGNATURE}\n${reason}${support ? `\nDúvidas? ${support}` : ""}\n${DISCLAIMER}\n`;
}

// --------------------------------------------------------------- templates

export function expiryLabel(days: number): string {
  return days === 1 ? "1 dia" : `${days} dias`;
}

/** Primeiro nome para a saudação ("Ana Paula Souza" → "Ana"). */
export function firstName(full?: string | null): string | null {
  const n = (full ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim().split(/\s+/)[0] ?? "";
  return n.length >= 2 && n.length <= 40 ? n : null;
}

/** Lista curta e legível: "A, B e C" ou "A, B, C e mais 4". */
function shortList(items: string[], max = 4): string {
  // "e mais 1" é pior que mostrar o nome: só resume quando sobram 2 ou mais.
  const xs = items.length === max + 1 ? items : items.slice(0, max);
  const rest = items.length - xs.length;
  if (rest > 0) return `${xs.join(", ")} e mais ${rest}`;
  return xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} e ${xs[xs.length - 1]}`;
}

/** Passos numerados: círculo vinho com número âmbar, como o símbolo (tabelas, sem imagens). */
function steps(items: { title: string; text: string }[]): string {
  const rows = items.map((it, i) => `<tr>
<td valign="top" width="44" style="padding:0 14px 18px 0"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${C.wine}" width="30" height="30" align="center" valign="middle" style="width:30px;height:30px;border-radius:15px;background:${C.wine};font-family:${SANS};font-size:14px;line-height:30px;font-weight:800;color:${C.amber}">${i + 1}</td></tr></table></td>
<td valign="top" style="padding:0 0 18px;font-family:${SANS}"><p style="margin:4px 0 3px;font-size:15px;line-height:1.35;font-weight:700;color:${C.wine}">${esc(it.title)}</p><p style="margin:0;font-size:14px;line-height:1.55;color:${C.muted}">${esc(it.text)}</p></td>
</tr>`).join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 8px">${rows}</table>`;
}

/** Selo em pílula (como os da plataforma): ponto + texto. */
function chip(text: string, o: { mono?: boolean; bg: string; color: string; dot?: string }): string {
  return `<span style="display:inline-block;margin:0 6px 6px 0;padding:5px 11px;border-radius:999px;background:${o.bg};font-family:${o.mono ? MONO : SANS};font-size:12px;line-height:1.3;font-weight:${o.mono ? 400 : 600};color:${o.color}">${o.dot ? `<span style="color:${o.dot}">&#9679;</span>&nbsp;` : ""}${text}</span>`;
}

/**
 * Prévia da consulta, igual à simulação do site: pergunta, alerta de exclusão
 * em âmbar, resumo da IA (coral) e o trecho do documento com a fonte (papel/grifo).
 * Seguradora e documento são fictícios, e o rótulo diz isso.
 */
function productPreview(): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 28px">
<tr><td style="padding:0 0 10px;font-family:${SANS};font-size:11px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:${C.muted}">Simulação · seguradora e documento fictícios</td></tr>
<tr><td>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFFFFF" style="background:#FFFFFF;border:1px solid ${C.line};border-radius:18px;overflow:hidden;border-collapse:separate">
<tr><td style="padding:16px 18px;border-bottom:1px solid ${C.line};font-family:${SANS};font-size:15px;line-height:1.45;font-weight:600;color:${C.wine}">O residencial cobre queima de aparelho por oscilação de energia?</td></tr>
<tr><td style="padding:16px 18px 18px;font-family:${SANS}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.warnBg}" style="margin:0 0 14px;background:${C.warnBg};border-radius:12px"><tr>
<td style="padding:10px 14px;font-family:${SANS};font-size:13px;line-height:1.5;color:${C.warnInk}"><b>&#9888; Exclusão:</b> aparelhos com mais de 10 anos de fabricação.</td>
</tr></table>
<p style="margin:0 0 10px">${chip("Resumo da IA · confira nas fontes", { bg: C.accentBg, color: C.action, dot: C.action })}</p>
<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:${C.wine}">Sim, desde que a apólice tenha a cobertura adicional de <b>Danos Elétricos</b>. A cobertura básica não inclui esse risco.</p>
<p style="margin:0 0 8px;font-size:12px;font-weight:600;color:${C.evidence}"><span style="color:${C.evidenceDot}">&#9679;</span>&nbsp;Fonte: o que está escrito no documento</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.evidenceBg}" style="margin:0 0 12px;background:${C.evidenceBg};border-radius:12px"><tr>
<td style="padding:12px 16px;font-family:${SERIF};font-size:15px;line-height:1.6;color:${C.graphite}">“7.2 Estão cobertos os danos causados a aparelhos elétricos e eletrônicos por <span style="background:${C.highlight};padding:0 2px">variação de tensão, curto-circuito ou descarga elétrica</span>, desde que contratada a cobertura adicional…”</td>
</tr></table>
${chip("CG Seguradora Aurora · Residencial v4", { mono: true, bg: C.sunken, color: C.evidence, dot: C.evidenceDot })}${chip("cláusula 7.2 · p. 18", { mono: true, bg: C.sunken, color: C.evidence })}
</td></tr></table>
</td></tr></table>`;
}

/** Mensagem pessoal de quem cadastrou, em destaque (texto puro, sempre escapado). */
function personalNote(message: string, from: string | null): string {
  const lines = esc(message).replace(/\r?\n/g, "<br>");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.soft}" style="margin:4px 0 24px;background:${C.soft};border-radius:12px">
<tr><td width="4" bgcolor="${C.coral}" style="width:4px;background:${C.coral};border-radius:12px 0 0 12px"></td>
<td style="padding:14px 18px;font-family:${SANS}">
<p style="margin:0 0 6px;font-size:15px;line-height:1.6;color:${C.graphite}">${lines}</p>
${from ? `<p style="margin:0;font-size:13px;font-weight:700;color:${C.wine}">— ${esc(from)}</p>` : ""}
</td></tr></table>`;
}

/** 1. Convite de corretora (responsável) e 7. reenvio do convite. */
export function brokerageInvitationEmail(p_: {
  orgId: string; to: string; orgName: string; link: string; expiresDays: number; resend?: boolean; invitationId?: string;
  /** Nome do responsável, se informado no cadastro. */
  ownerName?: string | null;
  /** Mensagem pessoal de quem cadastrou (opcional, até 600 caracteres). */
  message?: string | null;
  /** Nome de quem cadastrou, para assinar a mensagem pessoal. */
  inviterName?: string | null;
  /** Seguradoras já cadastradas para a corretora. */
  insurers?: string[];
}): OutgoingEmail {
  const nome = firstName(p_.ownerName);
  const hello = nome ? `Olá, ${nome}!` : "Olá!";
  const message = (p_.message ?? "").trim().slice(0, 600);
  const inviter = (p_.inviterName ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 80) || null;
  const insurers = (p_.insurers ?? []).map((s) => s.trim()).filter(Boolean);
  const reason = `Você recebeu este e-mail porque este endereço foi indicado como responsável pela ${p_.orgName}.`;
  const expiry = `O link vale por ${expiryLabel(p_.expiresDays)}, funciona uma única vez e só com este e-mail (${p_.to}).`;

  if (p_.resend) {
    const subject = oneLine(`${nome ? `${nome}, seu` : "Seu"} novo link de acesso à ${NAME}`);
    const intro = `Geramos um novo convite para a ${p_.orgName}. O link anterior deixou de valer.`;
    const text = `${hello}

${intro}

Para entrar, crie sua senha de acesso neste link:
${p_.link}

${expiry}
${SECURITY_NOTE}
${textFooter(reason)}`;
    const html = layout({
      preheader: "Seu novo link para criar a senha e entrar na Vera.ia.",
      title: "Seu novo link de acesso",
      eyebrow: "Novo link",
      body: `${p(`<b>${esc(hello)}</b>`)}${p(esc(intro))}${button(p_.link, "Criar minha senha")}${security(expiry)}`,
      reason,
    });
    return { orgId: p_.orgId, to: p_.to, kind: "invitation_resend", subject, text, html, invitationId: p_.invitationId };
  }

  const subject = oneLine(`${nome ? `${nome}, a` : "A"} ${p_.orgName} já está na ${NAME}`);
  const title = `A ${p_.orgName} já está na ${NAME}`;
  const intro = "A Vera é a assistente que lê as condições gerais dos seguros com que sua corretora trabalha e responde suas dúvidas em segundos, sempre mostrando o trecho e a página de onde tirou a resposta.";
  const passos = [
    { title: "Crie sua senha", text: "Leva um minuto. Você entra como responsável pela corretora." },
    { title: "Envie seus PDFs", text: "Condições gerais, manuais e apólices modelo das seguradoras com que você trabalha." },
    { title: "Pergunte como falaria com um colega", text: "A Vera responde em português simples e mostra a fonte para você conferir." },
  ];
  const insurersLine = insurers.length ? `Já deixamos cadastradas: ${shortList(insurers)}.` : "";
  const text = `${hello}

${title}.

${message ? `${message}${inviter ? `\n— ${inviter}` : ""}\n\n` : ""}${intro}

Como começar:
${passos.map((s, i) => `${i + 1}. ${s.title} — ${s.text}`).join("\n")}
${insurersLine ? `\n${insurersLine}\n` : ""}
Crie sua senha de acesso neste link:
${p_.link}

${expiry}
${SECURITY_NOTE}
${textFooter(reason)}`;
  const html = layout({
    preheader: `${nome ? `${nome}, crie` : "Crie"} sua senha e comece a consultar os documentos da ${p_.orgName}.`,
    title,
    eyebrow: "Convite",
    body: `${p(`<b>${esc(hello)}</b>`)}${message ? personalNote(message, inviter) : ""}${p(esc(intro))}
${productPreview()}
${sectionLabel("Como começar")}
${steps(passos)}${insurersLine ? small(esc(insurersLine)) : ""}
${button(p_.link, "Criar minha senha")}${security(expiry)}`,
    reason,
  });
  return { orgId: p_.orgId, to: p_.to, kind: "brokerage_invitation", subject, text, html, invitationId: p_.invitationId };
}

/** 2. Convite de usuário para uma corretora (feito por quem administra). */
export function invitationEmail(p_: {
  orgId: string; to: string; orgName: string; inviterName: string; roleLabel: string; link: string; expiresDays: number;
  resend?: boolean; invitationId?: string;
}): OutgoingEmail {
  const subject = oneLine(p_.resend ? `Novo convite para a ${p_.orgName} na ${NAME}` : `${p_.inviterName} convidou você para a ${p_.orgName} na ${NAME}`);
  const intro = `${p_.inviterName} convidou você para participar da ${p_.orgName} como ${p_.roleLabel}. Na ${NAME}, você consulta condições gerais e documentos da corretora, e cada resposta mostra o trecho de onde veio.`;
  const expiry = `O convite vale por ${expiryLabel(p_.expiresDays)} e só pode ser usado com o e-mail ${p_.to}.`;
  const text = `${intro}

Para aceitar o convite e criar sua senha, use o link:
${p_.link}

${expiry}
${SECURITY_NOTE}
${textFooter(`Você recebeu este e-mail porque ${p_.inviterName} convidou este endereço para a ${p_.orgName}.`)}`;
  const html = layout({
    preheader: `Convite para a ${p_.orgName} na ${NAME}.`,
    title: `Você foi convidado para a ${p_.orgName}`,
    eyebrow: "Convite da equipe",
    body: `${p(esc(intro))}${button(p_.link, "Aceitar convite")}${security(expiry)}`,
    reason: `Você recebeu este e-mail porque ${p_.inviterName} convidou este endereço para a ${p_.orgName}.`,
  });
  return { orgId: p_.orgId, to: p_.to, kind: p_.resend ? "invitation_resend" : "invitation", subject, text, html, invitationId: p_.invitationId };
}

/** 5. Recuperação de senha · 3/4. Primeiro acesso / criação de senha. */
export function passwordResetEmail(p_: { to: string; link: string; firstAccess: boolean; ttlMinutes?: number }): OutgoingEmail {
  const ttl = p_.ttlMinutes ?? 60;
  const ttlLabel = ttl >= 60 && ttl % 60 === 0 ? `${ttl / 60} hora${ttl === 60 ? "" : "s"}` : `${ttl} minutos`;
  const subject = oneLine(p_.firstAccess ? `Crie sua senha da ${NAME}` : `Redefinição de senha da ${NAME}`);
  const title = p_.firstAccess ? "Crie sua senha de acesso" : "Redefina sua senha";
  const intro = p_.firstAccess
    ? "Seu acesso está pronto. Use o botão abaixo para criar sua senha."
    : "Recebemos um pedido para redefinir sua senha. Se não foi você, ignore este e-mail: sua senha atual continua valendo.";
  const expiry = `O link vale por ${ttlLabel} e só pode ser usado uma vez.`;
  const text = `${title}

${intro}

${p_.link}

${expiry}
${SECURITY_NOTE}
${textFooter("Você recebeu este e-mail porque houve um pedido de acesso para este endereço.")}`;
  const html = layout({
    preheader: p_.firstAccess ? "Crie sua senha para entrar na Vera.ia." : "Link para redefinir sua senha.",
    title,
    eyebrow: p_.firstAccess ? "Primeiro acesso" : "Segurança da conta",
    body: `${p(esc(intro))}${button(p_.link, p_.firstAccess ? "Criar minha senha" : "Redefinir senha")}${security(expiry)}`,
    reason: "Você recebeu este e-mail porque houve um pedido de acesso para este endereço.",
  });
  return { orgId: null, to: p_.to, kind: p_.firstAccess ? "first_access" : "password_reset", subject, text, html };
}

/** 6. Confirmação de e-mail. */
export function emailConfirmationEmail(p_: { to: string; link: string; expiresHours: number }): OutgoingEmail {
  const subject = oneLine(`Confirme seu e-mail na ${NAME}`);
  const expiry = `O link vale por ${p_.expiresHours} hora${p_.expiresHours === 1 ? "" : "s"}.`;
  const text = `Confirme que este endereço é seu para concluir o acesso:\n\n${p_.link}\n\n${expiry}\n${textFooter("Você recebeu este e-mail porque este endereço foi cadastrado na Vera.ia.")}`;
  const html = layout({
    preheader: "Confirme seu endereço de e-mail.",
    title: "Confirme seu e-mail",
    eyebrow: "Confirmação",
    body: `${p("Confirme que este endereço é seu para concluir o acesso.")}${button(p_.link, "Confirmar e-mail")}${notice([esc(expiry)])}`,
    reason: "Você recebeu este e-mail porque este endereço foi cadastrado na Vera.ia.",
  });
  return { orgId: null, to: p_.to, kind: "email_confirmation", subject, text, html };
}

/** 8. Boas-vindas (após o primeiro acesso). */
export function welcomeEmail(p_: { orgId: string; to: string; name: string; orgName: string; link: string }): OutgoingEmail {
  const subject = oneLine(`Boas-vindas à ${NAME}`);
  const first = p_.name.split(/\s+/)[0] || p_.name;
  const intro = `${first}, seu acesso à ${p_.orgName} está ativo. Pergunte sobre coberturas, exclusões, franquias e carências: cada resposta mostra o documento, a página e o trecho de onde veio.`;
  const text = `${intro}\n\nEntrar: ${p_.link}\n\n${SECURITY_NOTE}\n${textFooter(`Você recebeu este e-mail porque concluiu o primeiro acesso na ${p_.orgName}.`)}`;
  const html = layout({
    preheader: "Seu acesso está ativo.",
    title: `Boas-vindas à ${NAME}`,
    eyebrow: "Acesso ativo",
    body: `${p(esc(intro))}${productPreview()}${button(p_.link, "Entrar na Vera.ia")}${security()}`,
    reason: `Você recebeu este e-mail porque concluiu o primeiro acesso na ${p_.orgName}.`,
  });
  return { orgId: p_.orgId, to: p_.to, kind: "welcome", subject, text, html };
}

/** 9. Confirmação de alteração de senha. */
export function passwordChangedEmail(p_: { to: string; recoverLink: string; when: Date }): OutgoingEmail {
  const subject = oneLine(`Sua senha da ${NAME} foi alterada`);
  const when = p_.when.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
  const intro = `A senha da sua conta foi alterada em ${when} (horário de Brasília) e as outras sessões foram encerradas.`;
  const warn = "Se não foi você, peça uma nova senha agora mesmo pelo link abaixo e avise quem administra a sua corretora.";
  const text = `${intro}\n\n${warn}\n${p_.recoverLink}\n${textFooter("Você recebeu este e-mail por segurança, após uma alteração na sua conta.")}`;
  const html = layout({
    preheader: "Aviso de segurança da sua conta.",
    title: "Sua senha foi alterada",
    eyebrow: "Aviso de segurança",
    body: `${p(esc(intro))}${p(esc(warn))}${button(p_.recoverLink, "Não fui eu")}${security()}`,
    reason: "Você recebeu este e-mail por segurança, após uma alteração na sua conta.",
  });
  return { orgId: null, to: p_.to, kind: "password_changed", subject, text, html };
}

export function gapResolvedEmail(p_: { orgId: string; to: string; question: string; link: string }): OutgoingEmail {
  const subject = oneLine(`Sua dúvida agora tem resposta na ${NAME}`);
  const text = `A dúvida "${p_.question}" foi respondida por quem administra a corretora e já aparece nas consultas, com a fonte: ${p_.link}\n${textFooter("Você recebeu este e-mail porque fez esta pergunta na plataforma.")}`;
  const html = layout({
    preheader: "Uma dúvida sua foi respondida.",
    title: "Sua dúvida tem resposta",
    eyebrow: "Nova resposta",
    body: `${p(`A dúvida <b>“${esc(p_.question)}”</b> foi respondida por quem administra a corretora e já aparece nas consultas, com a fonte.`)}${button(p_.link, "Consultar agora")}`,
    reason: "Você recebeu este e-mail porque fez esta pergunta na plataforma.",
  });
  return { orgId: p_.orgId, to: p_.to, kind: "gap_resolved", subject, text, html };
}

export function appUrl(path: string): string {
  const base = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  return `${base}${path}`;
}
