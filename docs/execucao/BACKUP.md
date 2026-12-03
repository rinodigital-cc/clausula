# Backup criptografado e teste de restauração

**Status:** Implementado e testado localmente. Execução na homologação real: **Bloqueado** (faltam segredos; ver "O que falta").

## Como funciona

| O que | Como | Onde fica |
|---|---|---|
| Banco (schema `public`) | `pg_dump` formato custom, com donos e permissões | `db.dump.age` |
| Contas do Supabase Auth | `auth.users` e `auth.identities`, só dados | `auth.dump.age` (se existir) |
| PDFs originais | cópia do bucket privado (ou da pasta local) | `storage.tar.age` |
| Conferência | contagem de linhas por tabela, hashes, quantidade de PDFs | `manifest.json`, `SHA256SUMS` |

- Criptografia com `age` usando **chave pública**. Quem roda o backup não consegue abrir o arquivo. A chave privada fica **offline**, com o responsável (gerenciador de senhas ou pendrive).
- Nada em texto claro fica no disco: os arquivos temporários são apagados ao final.
- Só leitura na origem. O backup não altera nem apaga nada.
- `pg_dump` desliga a RLS para a leitura e **falha** se a RLS fosse esconder linhas. Um backup pela metade não passa como se estivesse completo.

## Teste de restauração (`restore-check.sh`)

1. Confere o hash dos arquivos cifrados.
2. Abre com a chave privada e confere o hash do conteúdo com o manifesto.
3. Restaura num banco **novo** (nome obrigatório `restore_*`). Recusa se o banco já existir.
4. Compara a contagem de linhas de todas as tabelas com o manifesto.
5. Abre os PDFs e confere quantidade e hash.

Depois disso, a suíte de isolamento roda contra o banco restaurado.

### Evidência (02/12/2026, ambiente local de teste)

- Backup: 33 tabelas, 90 linhas e 64 PDFs (`s1-backup.log`).
- Restauração: 33 tabelas e 90 linhas iguais, 64 PDFs conferidos, **PDFs idênticos aos originais** (`s1-restore.log`).
- Isolamento no banco restaurado: **47 de 47** (`s1-restore-isolation.log`).
- O arquivo `.age` não contém texto legível do banco: busca por `insert`, `create table` e nomes de seguradoras deu 0.

### Achado durante o teste (importante)

A primeira versão restaurava **sem permissões** (`--no-privileges`). O banco subia e as contagens batiam, mas a suíte de isolamento falhou:

- os papéis da aplicação perderam acesso às tabelas (o sistema pararia);
- o caso A25 passou a **permitir** o que deveria bloquear: a aplicação conseguia reservar trabalho da fila global. Isso aconteceu porque o `REVOKE` das funções sumiu e elas voltaram a ser executáveis por todos.

Correção: o dump e a restauração mantêm donos e permissões. Em consequência, o servidor de restauração precisa ter os papéis da aplicação criados antes (`npm run db:roles`). Lição: **"restaurou e as contagens batem" não basta**. A restauração só vale depois que o isolamento passa no banco restaurado.

## Uso

```bash
# backup (variáveis no ambiente, nunca na linha de comando)
npm run backup
# teste de restauração num Postgres de teste
RESTORE_ADMIN_URL=... BACKUP_AGE_IDENTITY=/caminho/chave.txt npm run backup:restore-check -- backups/<data>
```

Gerar o par de chaves (uma vez, no computador do responsável):

```bash
age-keygen -o vera-backup-chave-privada.txt   # guardar offline; NÃO enviar a ninguém
# a linha "public key: age1..." é a chave pública, que pode ir para o GitHub
```

## Agendamento

O arquivo `.github/workflows/backup.yml` está **desligado**: só roda com `BACKUP_ENABLED=true`, e o agendamento diário está comentado. O backup cifrado fica como artefato do GitHub Actions por 14 dias. Não usa serviço pago: Actions e artefatos cabem na cota gratuita. Hoje o backup tem ~330 KB.

## O que falta (bloqueado; ação do responsável)

| # | Ação | Onde |
|---|---|---|
| 1 | Gerar o par de chaves `age` e guardar a privada offline | computador do Marcelo |
| 2 | Criar a variável `BACKUP_AGE_RECIPIENT` com a chave pública | GitHub → Settings → Variables |
| 3 | Criar o segredo `BACKUP_DATABASE_URL`, do **pooler em modo sessão** (porta 5432) com o usuário `postgres`, do projeto de **homologação** | Supabase → Connect; GitHub → Secrets |
| 4 | Criar os segredos `BACKUP_SUPABASE_URL`, `BACKUP_SUPABASE_STORAGE_KEY` e a variável `BACKUP_SUPABASE_STORAGE_BUCKET` | GitHub |
| 5 | `BACKUP_ENABLED=true`, rodar uma vez pelo botão e baixar o artefato | GitHub → Actions |
| 6 | Rodar `restore-check` com esse artefato num Postgres local; depois descomentar o agendamento | local |

Ainda não testado: a exportação do bucket Supabase (`storage-export.mjs`, modo `supabase`), porque depende da chave real. A pasta local foi testada.
