# VERA-STATUS — acompanhamento da entrega

Atualizado: 27/11/2026, 22h20. Código em homologação: `apoia/redesign-fluida@6c7d679` (merge do PR #2).
Regras mantidas: custo R$ 0, produção intocada, sem merge na `main`, sem credenciais em chat/Git/log.

## 1. Auditoria (fatos verificados)

| Item | Achado | Evidência |
|---|---|---|
| Repositório | `main` só tem README; o app está em `apoia/redesign-fluida` (PR #1 aberto, 60 commits). | `git branch -a`, página do PR |
| Stack | Next.js 16 + React 19, Postgres/pgvector com 5 papéis e RLS, Supabase Auth opcional (homologação), Vercel Queue, Resend via API. 18 migrações. | `package.json`, `db/migrations` |
| Correções de 08/11 | **Nunca chegaram ao GitHub** (push bloqueado naquela sessão). Reaplicadas aqui. | ausência de `src/lib/http` e presença da rota insegura no remoto |
| Rota insegura | `GET /api/internal/send-admin-recovery` pública disparava recuperação para e-mail fixo. **Removida.** | commit `fix(security)` |
| Causa raiz dos convites | (1) sem `RESEND_API_KEY`/`EMAIL_FROM` na Vercel o despacho mantém tudo pendente; (2) despacho só ocorria quando a fila acordava; (3) recuperação dependia do SMTP interno do Supabase. | `services/worker/email.ts`, `src/lib/domain/account.ts` |
| DNS | NS Registro.br (`e/f.sec.dns.br`); MX `smtp.google.com` (preservar); TXT google-site-verification; **sem SPF, sem DMARC**; `homolog.apoiaseguro.com.br` **não existe** (NXDOMAIN). | consultas DNS públicas |
| Build | Next 16.4.3 bloqueava o build por vulnerabilidade conhecida → 16.4.6. | saída do `next build` |
| Linha de base | lint OK; 27+5+7 unitários; 47 isolamento; 68 integração. | execução local |
| Commit de 27/11 (`8149bd9`) | Trocou as cores dos e-mails para azul-marinho/verde, fora da paleta oficial. Esta branch mantém vinho/coral (igual às telas). | rebase |
| Push pela sessão | Negado pelo controle de segurança; feito pelo Marcelo no Terminal do Mac | 26 e 27/11 |

## 2. Decisões técnicas

- **Envio único:** caixa de saída → API do Resend, despacho imediato após o commit; fila como reserva. Recuperação gerada com `generateLink` e enviada pelo mesmo caminho (detalhes em `docs/EMAIL.md`).
- **Aceito ≠ entregue:** `status=sent` é aceite do provedor; entrega só com evento `delivered` (webhook assinado ou consulta).
- **Subdomínio de envio:** `mail.apoiaseguro.com.br`, remetente `Vera.ia <acesso@mail.apoiaseguro.com.br>`, para isolar a reputação do Google Workspace da raiz.
- **Falha parcial:** falha de envio nunca desfaz o cadastro; e-mail fica pendente com nova tentativa e o painel mostra o estado real.
- **Marca:** Vera.ia nas telas, títulos, e-mails e callbacks. Mantidos: nome do pacote, tabelas, papéis de banco, caminhos `public/brand/*` e o texto de consentimento LGPD dos leads (a ApoIA Seguro segue como entidade institucional/controladora).

## 3. Entregue no código

Migração 0018 (aditiva) · 9 templates + texto simples · webhook Resend assinado e idempotente · status de entrega no painel e página de histórico por corretora · reenvio com intervalo e teto diário · teto diário global (90) · recuperação e aviso de senha alterada · boas-vindas · página "Corretora criada" no design system · redirecionamentos relativos · diagnóstico em `/api/saude` · aviso de gateway não transacional · modelo de IA conforme transporte · documentação (`docs/AUTH.md`, `EMAIL.md`, `DEPLOY.md`, `QA.md`, `SECURITY.md`, `.env.example`).

## 3b. Evidências em homologação (27/11)

| Item | Resultado |
|---|---|
| Push | Branch enviada pelo Marcelo (Terminal do Mac, token `rinodigital-cc`) |
| PR #2 | Criado para `apoia/redesign-fluida`; CI verde em 2m37s: lint, testes, build, **E2E Playwright**, smoke |
| Banco | Migração 0018 aplicada no Supabase `cvhujdexzvtjlnqnffai` (registrada como `apoia_0018_email_delivery`). 0015–0017 já existiam sem registro. Dados preservados: 2 corretoras, 3 usuários, 3 vínculos, 2 convites, 2 e-mails |
| Merge | PR #2 → `apoia/redesign-fluida` (`6c7d679`). `main` intocada (`57636ea`) |
| `/api/saude` | `ok:true, db:ok, modo_banco:gateway, email:pendente, auth:supabase, ia:literal, versao:6c7d679`, ~1,9 s |
| Rotas | `/` 200 · `/entrar` 200 · `/privacidade` 200 · `/recuperar` 200 · `/admin`, `/plataforma`, `/app` → login · rota insegura antiga 404 · webhook sem segredo 404 |
| Visual | Login Vera.ia ok em 1440 px e 375 px |
| Vercel | Equipe RINODESIGN no **plano Hobby**; 21 variáveis só para `apoia/redesign-fluida`; faltam `RESEND_API_KEY`, `SUPABASE_AUTH_SECRET_KEY` e conexões diretas do banco |
| Desempenho | Gateway do banco ~1,8–2,1 s por consulta; funções rodavam em `iad1` (EUA) com banco em São Paulo. Região das funções mudada para **gru1 (São Paulo)** em 27/11 (vale a partir da próxima publicação). Próximo passo: conexões diretas |
| Defeito antigo | Upload de documento falhava: `gen_random_bytes(integer) does not exist`. Causa: 0017 liberou `extensions` só para bootstrap/platform. **0019** aplicada no Supabase (registrada) e no código; corrige também a produção, que usa o mesmo banco |
| Defeito antigo 2 | Processamento de PDF falhava na Vercel: `Cannot find module 'pdfjs-dist/legacy/build/pdf.worker.mjs'` (arquivo não ia no pacote). Corrigido com import estático; confirmado que o arquivo entra no pacote de `/api/queues/processar`; 78/78 integração. Upload em si já funciona (2 documentos recebidos às 22:52 e 22:58) |
| Domínios | `homolog.apoiaseguro.com.br` → branch de homologação (falta CNAME no Registro.br). `apoiaseguro.com.br` e `app.` → **Produção** (versão antiga, mesmo banco de homologação; não alterada) |

## 4. Bloqueios (dependem de autorização/login pessoal)

| Bloqueio | Situação | Ação necessária |
|---|---|---|
| Resend | Sem conta | Criar conta gratuita (login Google) |
| Registro.br (DNS) | Sem login | Login para SPF/DKIM/DMARC e CNAME `homolog` |
| Caixa de teste | Nenhuma definida | Uma caixa legível no navegador do app |

## 5. Status por critério (Definition of Done)

| Critério | Status |
|---|---|
| Domínio validado para envio | Bloqueado por dependência externa |
| Resend operacional | Bloqueado por dependência externa |
| Cadastro de corretora | Implementado, aguardando validação (testado localmente) |
| Convite automático | Implementado, aguardando validação (testado localmente sem provedor) |
| E-mail recebido | Bloqueado por dependência externa |
| Criar senha | Implementado, aguardando validação (testado localmente) |
| Entrar na plataforma | Implementado, aguardando validação (testado localmente) |
| Recuperação de senha | Implementado, aguardando validação |
| Reenvio pelo administrativo | Implementado, aguardando validação (testado localmente) |
| Permissões preservadas | Confirmado e testado (47 SQL + 78 integração, local) |
| Identidade visual aplicada | Parcialmente funcional (tokens e e-mails; revisão visual pendente) |
| Deploy de homologação acessível | Confirmado e testado (URL da Vercel; `homolog.apoiaseguro.com.br` ainda sem DNS) |
| Testes com evidências reais | Parcialmente funcional (CI + E2E verdes; fluxo de e-mail real pendente) |
| Dados existentes preservados | Confirmado (contagens iguais antes e depois da migração 0018) |
| Produção não alterada | Código de produção não alterado. Atenção: produção usa o mesmo banco da homologação, então recebeu as mudanças aditivas 0018/0019 (a 0019 corrige o upload lá também), e a região gru1 vale para a próxima publicação de qualquer ambiente |
| Custo adicional R$ 0 | Confirmado |

**Conclusão: 5 de 16 critérios confirmados e testados (31%).** A entrega NÃO está concluída: falta o e-mail real (Resend + DNS).

## 6. Custos e limites dos planos gratuitos

| Serviço | Limite relevante | Impacto |
|---|---|---|
| Vercel Hobby | Uso restrito a não comercial | Testes/protótipo ok; **uso comercial com corretoras pagantes exige Pro**. Equipe RINODESIGN confirmada no Hobby. |
| Supabase Free | 500 MB por projeto, pausa após 7 dias sem atividade, sem backup automático | Homologação ok; produção exige plano pago ou backup próprio |
| Resend Free | 100/dia, 3.000/mês; pausa ao atingir (sem cobrança) | Teto interno 90/dia e limites de reenvio |
| GitHub Actions | Cota gratuita do plano | CI atual cabe |
| IA (Anthropic/AI Gateway) | Pago por uso | Sem chave = modo literal (R$ 0); `DAILY_BUDGET_BRL` limita gasto |
