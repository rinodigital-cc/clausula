# E-mails de acesso: o que está pronto e o que falta para chegar na caixa de entrada

**Status:**
- Fluxos e templates: **Implementado e testado** (testes automatizados).
- Entrega real no Gmail e no Outlook: **Bloqueado**. Faltam o DNS e a senha de app, abaixo.

## O que foi verificado (sem enviar e-mail real)

| Fluxo | Teste | Resultado |
|---|---|---|
| Convite de corretora (responsável) | integração P01, P02 | passa |
| Convite de usuário pela corretora | integração P06 a P11 | passa |
| Criação de senha no primeiro acesso | integração P11 e template "criação de senha" | passa |
| Recuperação de senha | integração R05 e template | passa |
| Reenvio pelo admin (um só convite válido) | integração E04 | passa |
| Painel nunca mostra "entregue" sem provedor | integração E06 | passa |
| SMTP com senha errada não perde a mensagem | integração E14 | passa |
| Aviso de senha alterada | integração E09 | passa |
| Compatibilidade Gmail/Outlook dos 8 templates | `tests/unit/email-templates.test.ts` | 10/10 |

O teste de templates confere:
- tamanho abaixo do corte do Gmail (102 KB);
- nada de script, formulário ou imagem externa;
- todos os links em https;
- o link de ação presente no HTML e no texto;
- botão em tabela com cor de fundo, porque o Outlook ignora fundo em link;
- nomes com HTML escapados.

**Correção feita:** um nome de corretora ou de quem convida com quebra de linha ia para o assunto do e-mail. Os dois provedores já limpam isso no envio, então não havia falha explorável. Mesmo assim, o assunto agora sai sempre em uma linha (defesa extra).

Prévias em HTML dos 8 e-mails: `evidencias/sprint1/email-previews/`.

## Por que o e-mail não chega hoje

DNS consultado em 02/12/2026 (Google Public DNS):

| Registro | Situação | Efeito |
|---|---|---|
| MX `apoiaseguro.com.br` | `smtp.google.com` ✅ | recebe e-mail normalmente |
| SPF (TXT na raiz) | **não existe** | Gmail e Outlook não sabem quem pode enviar pelo domínio |
| DKIM Google (`google._domainkey`) | **não existe** | mensagem sem assinatura |
| DMARC (`_dmarc`) | **não existe** | sem política; Gmail exige para envio em volume |
| DKIM Resend (`resend._domainkey.mail`) | não existe | caminho Resend não configurado |

Desde 2024, o Gmail recusa ou manda para spam mensagens sem SPF e sem DKIM. O Outlook (Hotmail) passou a exigir o mesmo de remetentes em volume em 2025 e já filtra com rigor quem não tem. Sem esses registros, nenhum ajuste no código resolve.

## Caminho escolhido: SMTP do Google Workspace

O domínio já usa o Workspace, então não há serviço novo nem custo. O limite é de cerca de 2.000 mensagens por dia por usuário, muito acima do teto de 90 por dia do app.

### Passo a passo (Marcelo; ~20 min + propagação)

1. **SPF** (Registro.br → DNS → novo registro TXT na raiz):
   `v=spf1 include:_spf.google.com ~all`
   Se um dia usar o Resend, ele fica no subdomínio `mail.` e não muda este registro.
2. **DKIM** (Google Admin → Apps → Google Workspace → Gmail → Autenticar e-mail → Gerar novo registro, 2048 bits, seletor `google`):
   - copie o TXT gerado para `google._domainkey` no Registro.br;
   - espere propagar (até 1 h) e clique em **Iniciar autenticação** no Admin.
3. **DMARC** (TXT `_dmarc`):
   `v=DMARC1; p=none; rua=mailto:<um e-mail seu do domínio>`
   Depois de 2 semanas sem falhas nos relatórios, troque para `p=quarantine`.
4. **Senha de app** da conta que vai enviar, por exemplo `acesso@apoiaseguro.com.br` (exige verificação em 2 etapas): Conta Google → Segurança → Senhas de app.
5. **Vercel, só no ambiente Preview (homologação):**
   - `EMAIL_TRANSPORT=smtp`
   - `SMTP_HOST=smtp.gmail.com`
   - `SMTP_PORT=465`
   - `SMTP_USER=<a conta>`
   - `SMTP_PASS=<senha de app>`
   - `EMAIL_FROM="Vera.ia <a conta>"`

   Cole direto na Vercel. **Não envie por chat.**

Produção fica intocada até autorização.

### Teste real de entrega (depois dos passos)

| # | Quando eu fizer | Quero ver |
|---|---|---|
| 1 | criar convite para um Gmail meu | e-mail na **Caixa de entrada** (não Spam) em até 2 min; em "Mostrar original": SPF PASS, DKIM PASS, DMARC PASS |
| 2 | criar convite para um Outlook/Hotmail meu | e-mail na Caixa de entrada; cabeçalho `Authentication-Results` com `spf=pass` e `dkim=pass` |
| 3 | clicar em "Reenviar convite" no admin | novo e-mail; o link antigo passa a dizer "convite substituído" |
| 4 | pedir "Esqueci minha senha" | e-mail de recuperação; o link funciona uma vez e expira em 1 h |
| 5 | abrir no celular (app Gmail e app Outlook) | botão legível e clicável; texto sem cortes |

Para cada item, anotar o resultado e um print (sem mostrar o link do convite, que é uma credencial).
