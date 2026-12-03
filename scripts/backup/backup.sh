#!/usr/bin/env bash
# Backup criptografado da Vera.ia: banco (pg_dump) + PDFs originais (Storage).
#
# Somente leitura na origem. Nada é apagado nem alterado.
# A criptografia usa `age` com CHAVE PÚBLICA: quem roda o backup não consegue
# abrir o arquivo. A chave privada fica offline, com o responsável.
#
# Variáveis (nunca passe valores pela linha de comando nem pelo chat):
#   BACKUP_DATABASE_URL   conexão com papel que ignora RLS (postgres/admin).
#                         pg_dump falha (em vez de exportar pela metade) se a
#                         RLS esconder linhas, porque usa row_security=off.
#   BACKUP_AGE_RECIPIENT  chave pública age (age1...). Obrigatória.
#   BACKUP_OUT_DIR        pasta de saída (padrão ./backups).
#   STORAGE_DRIVER        local | supabase | none (padrão: none)
#   STORAGE_DIR           pasta dos PDFs quando local.
#   SUPABASE_URL, SUPABASE_STORAGE_KEY, SUPABASE_STORAGE_BUCKET  quando supabase.
#
# Saída: <out>/<timestamp>/{db.dump.age, storage.tar.age, manifest.json}
# Nenhum arquivo em texto claro permanece no disco ao final.
set -euo pipefail
umask 077

: "${BACKUP_DATABASE_URL:?defina BACKUP_DATABASE_URL}"
: "${BACKUP_AGE_RECIPIENT:?defina BACKUP_AGE_RECIPIENT (chave pública age1...)}"
[[ "$BACKUP_AGE_RECIPIENT" == age1* ]] || { echo "BACKUP_AGE_RECIPIENT não parece uma chave pública age" >&2; exit 2; }

here="$(cd "$(dirname "$0")" && pwd)"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
out="${BACKUP_OUT_DIR:-./backups}/$stamp"
mkdir -p "$out"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

sha() { sha256sum "$1" | cut -d' ' -f1; }

echo "1/4 contagem de linhas (para conferir na restauração)"
psql "$BACKUP_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -At -f "$here/contagens.sql" > "$work/contagens.tsv"

echo "2/4 dump do banco"
pg_dump "$BACKUP_DATABASE_URL" --format=custom --compress=6 \
  --schema=public --file="$work/db.dump"
age -r "$BACKUP_AGE_RECIPIENT" -o "$out/db.dump.age" "$work/db.dump"
# Supabase Auth: contas e vínculos de login ficam no schema auth (fora do public).
# Exportados só como dados, para restaurar num projeto Supabase.
auth_tables=""
if [[ "$(psql "$BACKUP_DATABASE_URL" -X -At -c "select to_regclass('auth.users') is not null")" == "t" ]]; then
  pg_dump "$BACKUP_DATABASE_URL" --format=custom --data-only --table=auth.users --table=auth.identities --file="$work/auth.dump"
  age -r "$BACKUP_AGE_RECIPIENT" -o "$out/auth.dump.age" "$work/auth.dump"
  auth_tables="$(sha "$work/auth.dump")"
fi

echo "3/4 arquivos (Storage: ${STORAGE_DRIVER:-none})"
files=0
case "${STORAGE_DRIVER:-none}" in
  none) ;;
  local|supabase)
    mkdir -p "$work/storage"
    files="$(node "$here/storage-export.mjs" "$work/storage")"
    tar -C "$work/storage" -cf "$work/storage.tar" .
    age -r "$BACKUP_AGE_RECIPIENT" -o "$out/storage.tar.age" "$work/storage.tar"
    ;;
  *) echo "STORAGE_DRIVER inválido" >&2; exit 2 ;;
esac

echo "4/4 manifesto"
node -e '
const fs = require("fs");
const [, out, dbSha, tarSha, files, stamp, authSha] = process.argv;
const tabelas = Object.fromEntries(fs.readFileSync(0, "utf8").trim().split("\n").filter(Boolean)
  .map(l => l.split("\t")).map(([t, n]) => [t, Number(n)]));
const m = { versao: 1, criado_em: stamp, banco: { sha256_texto_claro: dbSha, tabelas },
  auth_supabase: authSha ? { sha256_texto_claro: authSha } : null,
  arquivos: { quantidade: Number(files), sha256_tar_texto_claro: tarSha || null },
  criptografia: "age (X25519), chave pública" };
fs.writeFileSync(out + "/manifest.json", JSON.stringify(m, null, 2) + "\n");
' "$out" "$(sha "$work/db.dump")" "$( [[ -f "$work/storage.tar" ]] && sha "$work/storage.tar" || true)" "$files" "$stamp" "$auth_tables" < "$work/contagens.tsv"

( cd "$out" && sha256sum ./*.age > SHA256SUMS )
echo "ok: $out ($(du -sh "$out" | cut -f1), $files arquivo(s))"
