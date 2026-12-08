# OCR (Tesseract) e Plataforma → Piloto — plano de integração

Atualizado em 08/12/2026 pelo Claude. Branch: `vera/claude-ocr-piloto` (base: `vera/claude-recuperacao-fila` → `vera/estabilizacao-baseline@2c6dc3e`).
Referência funcional e visual: `apoia/redesign-fluida@45e0133`. Nada publicado.

## 1. Situação do pacote de 09/11

| Item | Situação |
|---|---|
| Pacote `apoia-pendencias-2026-11-09.bundle` (3 commits sobre `apoia/redesign-fluida` de 09/11) | **Não localizado** no Mac (Downloads, Mesa, Documentos). Entregue na conversa "ApoIA Seguro: OCR e piloto". Provável cópia no PC Windows (`Desktop\claude`). |
| Código no GitHub | Nenhum commit de OCR ou Piloto em nenhuma branch (`git log --all -S tesseract`: vazio). |
| Documentação | `claude/pendencias/01-ocr-documentos-escaneados.md` (Projeto): desenho, testes (O01–O20, 43/43 integração) e equivalência 21/23. |

Não reconstruir: a integração espera o pacote original.

## 2. Conflito de migração 0018

- No GitHub, `0018_email_delivery.sql` (27/11) já está aplicada no Supabase.
- O pacote traz `0018_ocr.sql` (09/11), **nunca aplicada** em nenhum banco remoto.
- `db/migrate.ts` registra o nome e o hash de cada arquivo aplicado. Renumerar um arquivo nunca aplicado é seguro; editar um aplicado, não.

**Resolução:** renomear `0018_ocr.sql` → `0021_ocr.sql`, sem mudar o conteúdo. Depois:
1. Conferir que nenhuma branch nova criou `0021_*` (hoje: nenhuma; `vera/estabilizacao-baseline` termina em 0020).
2. Revisar o SQL contra o esquema atual: colunas novas em `document_pages`/`source_versions` (`text_origin`, `ocr_confidence`), tipo `ocr` em `usage_events`, e permissões dos papéis criados depois de 09/11 (0015–0019: gateway, `extensions`, `apoia_runtime`). A 0021 precisa dar `USAGE`/`INSERT` também ao papel runtime usado na Vercel.
3. Rodar `db:migrate` duas vezes no banco local descartável (idempotência) e a suíte de isolamento.

## 3. Ordem do rebase (o pacote é de 09/11; a base andou 3 semanas)

Arquivos do pacote × mudanças posteriores que tocam os mesmos arquivos:

| Arquivo do pacote | Mudou depois em | Cuidado |
|---|---|---|
| `services/worker/ingest.ts` | 27/11 (pdf.js estático), 08/12 ChatGPT (evidências SUSEP/vigência, catálogo, lotes de 50, bloqueio sem trechos) | Encaixar o OCR **entre** a extração e a verificação "sem camada de texto". O bloqueio de 08/12 (`sem trechos indexáveis`) continua valendo depois do OCR. Detecção de SUSEP/vigência roda também no texto vindo do OCR, marcando a origem. |
| `services/ai/extract.ts` | 27/11 | Manter o import estático do worker do pdf.js. |
| `next.config.ts` | 27/11 | `outputFileTracingIncludes` precisa incluir motor WASM e modelo `por` **além** do worker do pdf.js. |
| Telas de documento, consulta, Biblioteca | 27/11 (marca vinho/coral), 03–04/12 (corretora ativa), 08/12 (classificação, microfone) | O pacote usa a paleta azul de novembro: refazer só os estilos com os tokens atuais, sem mudar a interface aprovada. |
| `/plataforma/piloto` | 04/12 (PDFs por corretora, "Entrar nesta corretora") | Rota nova; revisar o menu da plataforma. |
| `package.json` | vários | `tesseract.js`, `@tesseract.js-data/por`, canvas; manter o `overrides` de `wasm-feature-detect` 1.8.0 (quebrava no Node 22 em 09/11). Conferir se ainda é necessário. |
| Mensagem P22 ("Reconhecimento de texto em imagem ainda não está disponível") | — | O teste P22 muda: digitalizado legível fica pronto; ilegível falha com motivo. |

## 4. Tesseract na Vercel gratuita (Hobby) — medições de 08/12

Benchmark local (Xeon 2,3 GHz, 1 núcleo por página; `tesseract.js` 6.0.1, modelo `por` 4.0.0): 5 páginas reais das condições gerais Santander Casa, rasterizadas a 200 dpi em cinza, inclinação de 0,4° e ruído (simulação de digitalização).

| Medida | Resultado |
|---|---|
| Tempo por página | 3,6–4,7 s (média 4,2 s); carga do motor 0,3 s |
| Confiança do Tesseract | 92–93% por página |
| Palavras reconhecidas que existem no texto original | 97,8% |
| Vocabulário do original recuperado | 100% |
| Memória do processo | ~170–280 MB |
| Tamanho em disco | motor 30 MB + modelo 8 MB + canvas 35 MB ≈ 73 MB |

Limites da Vercel Hobby (documentação, consultada em 08/12):

| Limite | Valor | Impacto no OCR |
|---|---|---|
| Duração máxima da função | 300 s | ~50–60 páginas por execução, com folga para extrair, indexar e gravar. **O teto de 120 páginas do pacote não cabe** neste ritmo. |
| Memória | 2 GB | Folgado. |
| Pacote da função | 250 MB descompactado | Cabe (≈ 73 MB + o que já existe). Conferir no build. |
| CPU ativa incluída | 4 h/mês para o projeto inteiro | ≈ 3.400 páginas de OCR por mês, dividindo com todo o resto. Acima disso, o Hobby pausa até o mês seguinte (sem cobrança). |
| Uso comercial | Proibido no Hobby | Igual ao resto do produto: piloto pode; cobrança exige Pro. |

**Conclusão:** compatível para o piloto, com 3 ajustes obrigatórios na integração:
1. `OCR_MAX_PAGES_POR_EXECUCAO` ≈ 40. Documento maior é retomado na execução seguinte a partir da última página lida, com o progresso gravado na própria versão. Sem isso, um PDF escaneado de 166 páginas estoura os 300 s e fica parado.
2. Fila: um documento com OCR por execução (o esvaziamento em sequência de `vera/claude-recuperacao-fila` já para quando o orçamento de 90 s acaba).
3. Contador mensal de páginas de OCR no painel da plataforma, com aviso em 70% da cota estimada.

Alternativas gratuitas avaliadas:
- **Tesseract nativo (binário) na Vercel:** não há binário do sistema; precisaria empacotar libs nativas. Sem ganho claro sobre o WASM.
- **Gemini (Vertex), que já está em uso:** lê PDF escaneado direto. Consome o crédito do teste do Google Cloud, não é gratuito depois, e não dá confiança por página. Bom como segunda opinião para páginas abaixo de 70%, não como motor principal.
- **OCR no navegador do administrador** (tesseract.js no upload): zero CPU na Vercel, mas depende da máquina do usuário e trava a tela durante minutos. Descartado.

## 5. Testes de PDF digitalizado (a criar sobre o pacote)

Os testes O01–O20 do pacote voltam. Acrescentar, para a base atual:

| ID | Cenário | Esperado |
|---|---|---|
| O21 | Escaneado legível (fixture gerada da CG fictícia, 200 dpi, ruído) | Pronto; páginas marcadas OCR; citação abre a página certa |
| O22 | Escaneado com 1 página ilegível | Pronto com ressalvas; página fora das respostas; motivo visível |
| O23 | Escaneado com mais páginas que o teto por execução | Retoma na execução seguinte; nenhuma página lida duas vezes |
| O24 | Misto (texto + imagem) | Só as páginas sem texto passam pelo OCR |
| O25 | Isolamento: custo de OCR da corretora A não conta para B | — |
| O26 | Evidências SUSEP/vigência (08/12) também a partir de texto OCR | Evidência marcada com origem OCR |
| O27 | Recuperação (Q01–Q09) de documento escaneado que falhou antes do OCR | "Processar de novo" leva a pronto |
| P22 (revisado) | Imagem sem texto legível nenhum | Falha com motivo claro |

## 6. Documentos antigos da homologação

Ver `scripts/diagnostico/fila-somente-leitura.sql` (somente leitura) e o commit de `vera/claude-recuperacao-fila`. Ordem segura:
1. Rodar o diagnóstico e guardar o resultado.
2. Publicar a recuperação na homologação (depois da consolidação).
3. Na Biblioteca de cada corretora: "Processar de novo" nas versões paradas. Falhas "digitalizado" esperam o OCR.
4. Rodar o diagnóstico de novo e comparar.
