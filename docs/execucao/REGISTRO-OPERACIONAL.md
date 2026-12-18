# Registro operacional — Vera.ia (Fase 3: execução, confiança e validação)

Fonte única de verdade do andamento. Atualizado em **02/12/2026** (fim da Sprint 1).

**Status possíveis:** Implementado e testado · Implementado sem validação completa · Experimento · Proposta · Bloqueado · Não iniciado.

Base auditada: `ab3161d`. Homologação (`veraia.apoiaseguro.com.br`) roda `150b753`, que é o merge da PR #8 sobre `ab3161d`, **com diferença de código zero**.

## Sprint 1 — infraestrutura, e-mails e P30

| ID | Item | Prior. | Status | Evidência | Arquivos alterados | Commit | Testes executados | Resultado | Bloqueio | Próxima ação |
|---|---|---|---|---|---|---|---|---|---|---|
| S1-01 | Commit implantado = código auditado | P0 | Implementado e testado | `/api/saude` da homologação: `versao: 150b753`; `git diff ab3161d 150b753` vazio | — | — | consulta somente leitura (navegador) + git | idêntico ao auditado | — | repetir a checagem antes de cada piloto |
| S1-02 | Separação produção × homologação | P0 | Implementado sem validação completa | produção responde `/api/saude` no formato antigo (sem versão, sem modo); homologação responde no formato novo com `150b753` → deploys distintos | — | — | consulta somente leitura | deploys separados confirmados | não dá para ver se os **bancos/Supabase** são separados sem acesso ao painel | Marcelo: na Vercel, abrir *Settings → Environment Variables* e confirmar que Production e Preview apontam para projetos Supabase diferentes (só olhar, não copiar valores) |
| S1-03 | Auth, RLS, Storage e isolamento multiempresa | P0 | Implementado e testado (ambiente local) | isolamento 47/47; integração 89/89; unit storage e auth | — | — | `test:isolation`, `test:integration`, `test:unit`, E2E 11/11, E2E-IA 2/2 | tudo passa | teste na homologação real exige 2 contas fictícias de corretoras diferentes | criar 2 corretoras de teste na homologação (com autorização) e repetir R06 do roteiro |
| S1-04 | Backup criptografado + teste de restauração | P0 | Implementado e testado (local) · homologação **Bloqueado** | 33 tabelas/90 linhas iguais, 64 PDFs idênticos, isolamento 47/47 **no banco restaurado** | `scripts/backup/*`, `.github/workflows/backup.yml`, `docs/execucao/BACKUP.md` | `9837d20` | backup → restore-check → isolamento | passa | faltam chave `age` e segredos no GitHub | Marcelo: 6 passos em `BACKUP.md` |
| S1-05 | Conferir credenciais antigas antes de revogar | P0 | Bloqueado | — | — | — | — | — | exige login nos consoles (Anthropic, Railway, Supabase, Vercel); não peço nem vejo chaves | Marcelo: em cada console, listar chaves com **data do último uso**; revogar só as sem uso há 30+ dias e fora das variáveis da Vercel |
| S1-06 | Fluxos de e-mail (convite, criação de senha, recuperação, reenvio do admin) | P0 | Implementado e testado | integração P01, P02, P06–P11, R05, E04, E06, E09, E14 | — | — | `test:integration` 81/81 (branch de e-mail) | passa | — | — |
| S1-07 | Templates Gmail/Outlook | P1 | Implementado e testado | 10/10; prévias HTML em `evidencias/sprint1/email-previews/` | `tests/unit/email-templates.test.ts`, `src/lib/email/outbox.ts` | `ef3c5ed` | unit | passa; corrigido assunto com quebra de linha (defesa extra) | — | conferir visualmente no Gmail e no Outlook do celular depois de S1-08 |
| S1-08 | SPF, DKIM, DMARC | P0 | Bloqueado | DNS em 02/12: só MX Google e TXT de verificação; **sem SPF, sem DKIM, sem DMARC** | `docs/execucao/EMAIL-ENTREGA.md` | `ef3c5ed` | consulta DNS pública | causa confirmada de o e-mail não chegar | acesso ao Registro.br e ao Google Admin | Marcelo: passos 1–3 de `EMAIL-ENTREGA.md` |
| S1-09 | Entrega real no Gmail e no Outlook | P0 | Bloqueado | homologação: `email: "pendente"` (sem provedor) | — | — | — | — | depende de S1-08 + senha de app na Vercel (Preview) | Marcelo: passos 4–5; depois rodo o roteiro de 5 testes |
| S1-10 | P30: pergunta nova herdava contexto da anterior | P0 | Implementado e testado | 13 unitários + 8 integração (P30b–P30i); integração 89/89, E2E 11/11 e 2/2 | `services/ai/followup.ts`, `src/lib/domain/consult.ts`, testes | `923c473` | typecheck, lint, unit, isolamento, integração, build, E2E, E2E-IA | tudo passa | — | validar com perguntas reais da Mirian |
| S1-11 | PRs no GitHub | P0 | Bloqueado | `git fetch` funciona; push negado pela permissão desta sessão | — | — | — | branches entregues como *bundle* + texto da PR | permissão de escrita no repositório | Marcelo: autorizar o acesso de escrita quando eu pedir, ou rodar o `.bat` de envio |
| S1-12 | Achado: restaurar sem permissões abria a fila global (A25) | P0 | Implementado e testado | 1ª versão: isolamento falhou (sem acesso + A25 liberado); corrigido: 47/47 | `scripts/backup/*` | `9837d20` | isolamento no banco restaurado | resolvido | — | regra: restauração só vale com isolamento passando |
| S1-13 | Achado: pergunta longa com seguradora nomeada não acha nada (AUD-008) | P1 | Proposta | "Quais são as exclusões da cobertura de danos elétricos no residencial da Atlântica?" → vazio, mesmo com a cláusula 6.2 existindo | — | — | depuração local | causa: exige 3 de 6 termos; os trechos casam 2 | — | Sprint 2: entra no conjunto de avaliação do benchmark |

**Totais da Sprint 1:**
- Implementado e testado: 7 (S1-01, S1-03, S1-06, S1-07, S1-10 e S1-12, mais S1-04 no ambiente local).
- Implementado sem validação completa: 1.
- Bloqueado: 4 (S1-05, S1-08, S1-09, S1-11).
- Proposta: 1.

## Sprints seguintes

| ID | Item | Prior. | Status | Próxima ação |
|---|---|---|---|---|
| S2-01 | Benchmark de IA sem custo primeiro (busca lexical; conjuntos dev e avaliação separados) | P0 | Não iniciado | montar conjunto com perguntas reais + S1-13 |
| S2-02 | Camada de confiança (experimental) | P1 | Não iniciado | — |
| S3-01 | Governança do Knowledge | P1 | Não iniciado | — |
| S3-02 | Analytics/FinOps com limites seguros sob concorrência | P1 | Não iniciado | — |
| S4-01 | UX incremental | P2 | Não iniciado | — |
| S4-02 | Protótipos do Radar | P2 | Não iniciado | — |
| S4-03 | Agentes operacionais | P2 | Não iniciado | — |
| S5-01 | Preparação do piloto | P0 | Não iniciado | depende de S1-08/S1-09 |
| S5-02 | Correção do modelo financeiro (custo/consulta ~R$ 0,085) | P1 | Não iniciado | — |

## Validação do conjunto (as 4 branches juntas)

Merge das 4 branches sobre `ab3161d`, sem conflito:
- typecheck e lint limpos;
- unitários 46 + 7;
- isolamento 47/47;
- integração 89/89;
- build OK;
- E2E 11/11 e E2E-IA 2/2.

Logs em `evidencias/sprint1/final/`.

## Branches (a partir de `ab3161d`)

| Branch | Commit | Conteúdo |
|---|---|---|
| `vera/p30-contexto` | `923c473` | P30 |
| `vera/sprint1-backup` | `9837d20` | backup + restauração |
| `vera/sprint1-email` | `ef3c5ed` | templates, assunto, guia de entrega (**empilhada sobre a P30**: mesma linha do `package.json`; mesclar a P30 primeiro) |
| `vera/sprint1-registro` | este | este registro |

Ordem de merge sugerida: P30 → e-mail → backup → registro. A correção de lint em `tests/unit/gemini.test.ts` é idêntica nas branches e não gera conflito.

## 18/12/2026 — preparação do piloto com corretoras externas (`vera/piloto-externos`)

| Item | Implementado | Validado |
|---|---|---|
| Privacidade reescrita (responsável, dados, IA no Vertex, fornecedores, transferência, retenção de 30 dias, cookies, direitos LGPD) e nova página `/termos` | Sim | Local: build, E2E 17/17 (rota `/termos` incluída). Texto **não** revisado por advogado |
| Aviso de concordância com termos e privacidade no cadastro por convite | Sim | E2E 17/17 |
| Teto diário de IA ligado por padrão (R$ 5 por corretora; `off` desliga) e preço de referência conservador (antes o custo era gravado como R$ 0 e o teto nunca disparava) | Sim | Unitários B01–B06; integração 106/106 |
| Backup diário agendado (só roda com `BACKUP_ENABLED=true`) e passo a passo em `BACKUP.md` | Sim | Não executado no GitHub: faltam a chave e os segredos (ação do responsável) |

Bateria local (banco descartável): lint OK · typecheck OK · unitários 33 + 69 + 7 · isolamento 50/50 · integração 106/106 · build OK · E2E 17/17.
