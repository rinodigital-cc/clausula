# Registro de contribuições do Claude — 08/12/2026

Papel: parceiro técnico independente (revisão, testes, segurança, isolamento, worker de PDF, OCR, integridade das citações).
Consolidação, integração e experiência do produto: ChatGPT. Nenhuma publicação; nada sobrescrito.

## Referências verificadas
- Versão funcional aprovada: `apoia/redesign-fluida@45e0133` (no ar em veraia., app. e apoiaseguro.com.br; `/api/saude` em 08/12 19h40).
- Base deste trabalho: `vera/estabilizacao-baseline@2c6dc3e`.
- Ambiente de teste: PostgreSQL 16 + pgvector local descartável (`apoia_codex_test`, porta 55432), Chromium 15/15 E2E.

## Branches entregues (em pilha sobre `vera/estabilizacao-baseline@2c6dc3e`)

| Branch | Commit | Conteúdo | Testes |
|---|---|---|---|
| `vera/claude-sugestoes` (sobre recuperação) | c903ae7 | Sugestões da página inicial derivadas dos títulos reais das cláusulas; descarta frases cortadas ("Para o Segurado:", "Esta Cobertura garante…", "(s)", sumário); perguntas gerais só completam. Moldura das sugestões vira stopword da busca, para responderem também no modo literal. | S-01..S-11 (títulos reais de 6 CGs públicas), S11/S12 na integração; integração 88/88, isolamento 50/50, unit 34+7, E2E 15/15 |
| `vera/claude-recuperacao-fila` | 0e5f08c | "Processar de novo" destrava versão parada (sem trabalho vivo há 15 min) com trava de linha, sem duplicar nem interromper; aviso na Biblioteca; fila esvazia em sequência (90 s); auditoria com metadados como objeto (corrige texto JSON desde 31/10); diagnóstico SQL somente leitura. | Q01–Q09, J02; integração 96/96, isolamento 50/50, E2E 15/15 |
| `vera/claude-ocr-piloto` (sobre sugestões) | último commit | Plano de integração do OCR/Piloto, conflito 0018 → 0021, medições do Tesseract e limites da Vercel Hobby, testes O21–O27. Aguarda o pacote de 09/11. | benchmark em `docs/evidencias/2026-12-08/ocr-benchmark.json` |

As branches estão em pilha (cada uma contém a anterior), para não haver conflito entre elas. Ordem de PR para a estabilização: `vera/claude-recuperacao-fila` → `vera/claude-sugestoes` → (depois do pacote) `vera/claude-ocr-piloto`. Bateria completa rodada no topo da pilha (ver "Evidências").

## Achados de revisão
1. **Sugestões genéricas (estabilização 217d609/c454cdc):** as três perguntas fixas removeram a sugestão derivada do documento, que fazia parte da versão aprovada. Proposta em `vera/claude-sugestoes`.
2. **Auditoria gravava metadados como texto JSON** (`::jsonb` sem `::text`, desde 31/10). Corrigido em `vera/claude-recuperacao-fila`; linhas antigas continuam como texto (sem leitura no produto hoje).
3. **Versão parada sem saída na interface:** `reprocessVersion` só aceitava pronta/falha. Corrigido.
4. **Fila processava um documento por aviso.** Corrigido com orçamento de tempo.
5. **P30 (memória contextual) intermitente** na 45e0133 e na estabilização: falha na 1ª execução em banco novo, passa nas seguintes. A correção está em `vera/p30-contexto` (PR #12 do ChatGPT).
6. **Typecheck da estabilização** quebrou 3 deploys de preview (2672b6e, 612c808, d4971be); corrigido pelo ChatGPT em 2c6dc3e.
7. **Ditado por voz** (053e9a7) usa a Web Speech API: no Chrome o áudio é processado pelo Google. Sem custo; registrar na página de privacidade.
8. **E-mail:** `/api/saude` mostra `email: pendente` em produção; `SMTP_PASS` não configurado. Não é regressão.

## Pendências que dependem do Marcelo
- Localizar o pacote `apoia-pendencias-2026-11-09.bundle` (conversa "ApoIA Seguro: OCR e piloto" ou PC Windows).
- Enviar estas branches ao GitHub (esta sessão não tem permissão de envio).

## Evidências (topo da pilha, banco local descartável)
Comandos: `node scripts/codex-cloud.mjs run npm run <lint|typecheck|test:unit|test:isolation|test:integration|build>` e `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/google-chrome node scripts/codex-cloud.mjs run npx playwright test`.
Topo da pilha: lint OK · typecheck OK · unitários 34/34 + 7/7 · isolamento 50/50 · integração 98/98 · build OK · E2E 15/15 (Chromium).
