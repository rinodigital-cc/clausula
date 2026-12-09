# Estabilização Vera.ia — 08/12/2026

Base publicada observada: 45e013349e54a6bec89dfd182a7b09a099b366fb. Branch de trabalho: vera/estabilizacao-baseline. Não é versão funcional certificada.

## Evidências atuais
- Interface vinho/coral, preservar tokens e navegação.
- 1 documento listado, 0 seguradoras identificadas, 2 falhas de processamento; vigência ausente; sugestões gramaticalmente inválidas; histórico vazio; microfone ausente.
- Domínios de homologação e produção associados ao mesmo deployment observado; verificar isolamento de banco e storage antes de testes.
- Histórico VERA-STATUS.md registra correções 0019 e empacotamento PDF.js; revalidar, não presumir regressão específica.
- Branch vera/p30-contexto possui commit exclusivo; revisar diff antes de integrar. main também diverge.

## Critérios de aceite (pendentes)
1. Upload PDF com progresso real, persistência, fila assíncrona, erro explícito e retry idempotente; testar PDF de 166 páginas e PDF escaneado, sem usar dados reais nos testes destrutivos.
2. Extração e indexação por página, metadados seguradora/produto/SUSEP/vigência com evidência ou desconhecido; revisão manual; isolamento por tenant.
3. Sugestões coerentes ancoradas em documentos prontos; não usar fragmentos como títulos de cobertura; ocultar sugestões sem evidência.
4. Voz: microfone, permissão, gravação/transcrição revisável, cancelar, fallback texto, compatibilidade e privacidade; sem novo serviço pago.
5. Consulta com fontes e páginas, ausência de evidência explícita, histórico persistente e contexto de seguimento isolado por tenant.
6. Preservar interface Fluida, marca atual, administração, convites, documentos e permissões; screenshots e regressão desktop/mobile.
7. Homologação isolada de produção; lint, typecheck, unit, integração, isolamento, build, E2E e smoke; testes destrutivos exclusivamente em banco local descartável.
8. Registrar commit, ambiente, testes, evidências, limitações e próximos passos; nenhuma publicação sem validação.

## Registro
08/12: branch criada, histórico recuperado, divergências identificadas. Nenhuma correção funcional ou teste novo confirmado. Sem mudança de produção ou banco.
