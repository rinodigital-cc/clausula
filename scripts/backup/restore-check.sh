#!/usr/bin/env bash
# Teste de restauração: abre um backup, restaura num banco NOVO e confere.
#
# Nunca restaura por cima de um banco existente: o destino precisa ter nome
# começando com "restore_" e não pode existir. Não toca em produção.
#
#   ./restore-check.sh <pasta-do-backup>
# Variáveis:
#   RESTORE_ADMIN_URL   conexão de administração do servidor de TESTE
#                       (ex.: postgres local). O banco é criado ali.
#   RESTORE_DB          nome do banco novo (padrão restore_<timestamp>).
#   BACKUP_AGE_IDENTITY arquivo com a chave privada age (fica offline).
#   RESTORE_FILES_DIR   (opcional) onde extrair os PDFs restaurados.
set -euo pipefail
umask 077

dir="${1:?informe a pasta do backup}"
: "${RESTORE_ADMIN_URL:?defina RESTORE_ADMIN_URL}"
: "${BACKUP_AGE_IDENTITY:?defina BACKUP_AGE_IDENTITY (arquivo da chave privada)}"
db="${RESTORE_DB:-restore_$(date -u +%Y%m%d%H%M%S)}"
[[ "$db" =~ ^restore_[a-z0-9_]+$ ]] || { echo "RESTORE_DB precisa começar com restore_" >&2; exit 2; }
here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

echo "1/5 integridade dos arquivos cifrados"
( cd "$dir" && sha256sum -c --quiet SHA256SUMS )

echo "2/5 descriptografia"
age -d -i "$BACKUP_AGE_IDENTITY" -o "$work/db.dump" "$dir/db.dump.age"
want_db="$(node -p 'require(process.argv[1]).banco.sha256_texto_claro' "$dir/manifest.json")"
[[ "$(sha256sum "$work/db.dump" | cut -d' ' -f1)" == "$want_db" ]] || { echo "hash do dump não confere" >&2; exit 1; }

echo "3/5 restauração em $db (banco novo)"
exists="$(psql "$RESTORE_ADMIN_URL" -X -At -c "select 1 from pg_database where datname = '$db'")"
[[ -z "$exists" ]] || { echo "$db já existe; não restauro por cima" >&2; exit 2; }
psql "$RESTORE_ADMIN_URL" -X -q -v ON_ERROR_STOP=1 -c "create database \"$db\""
target="$(node -e 'const u=new URL(process.argv[1]); u.pathname="/"+process.argv[2]; console.log(u.toString())' "$RESTORE_ADMIN_URL" "$db")"
# O dump do schema public não leva as extensões; recria antes, no public.
# As políticas de RLS citam os papéis da aplicação: o servidor de teste
# precisa deles (npm run db:roles) antes da restauração.
psql "$target" -X -q -v ON_ERROR_STOP=1 -c "create extension if not exists vector; create extension if not exists unaccent; create extension if not exists pgcrypto; create extension if not exists citext; create extension if not exists pg_trgm;"
pg_restore -l "$work/db.dump" | grep -v ' SCHEMA - public ' > "$work/lista"
pg_restore --exit-on-error --use-list="$work/lista" --dbname="$target" "$work/db.dump"

echo "4/5 contagem de linhas"
psql "$target" -X -q -v ON_ERROR_STOP=1 -At -f "$here/contagens.sql" > "$work/depois.tsv"
node -e '
const fs = require("fs");
const antes = require(process.argv[1]).banco.tabelas;
const depois = Object.fromEntries(fs.readFileSync(process.argv[2], "utf8").trim().split("\n").map(l => l.split("\t")).map(([t, n]) => [t, Number(n)]));
const erros = Object.keys({ ...antes, ...depois }).filter(t => antes[t] !== depois[t]).map(t => `${t}: backup=${antes[t]} restaurado=${depois[t]}`);
if (erros.length) { console.error(erros.join("\n")); process.exit(1); }
console.log(`${Object.keys(antes).length} tabelas, ${Object.values(antes).reduce((a, b) => a + b, 0)} linhas iguais`);
' "$dir/manifest.json" "$work/depois.tsv"

echo "5/5 arquivos"
if [[ -f "$dir/storage.tar.age" ]]; then
  age -d -i "$BACKUP_AGE_IDENTITY" -o "$work/storage.tar" "$dir/storage.tar.age"
  want_tar="$(node -p 'require(process.argv[1]).arquivos.sha256_tar_texto_claro' "$dir/manifest.json")"
  [[ "$(sha256sum "$work/storage.tar" | cut -d' ' -f1)" == "$want_tar" ]] || { echo "hash dos arquivos não confere" >&2; exit 1; }
  n="$(tar -tf "$work/storage.tar" | grep -c '\.pdf$' || true)"
  want_n="$(node -p 'require(process.argv[1]).arquivos.quantidade' "$dir/manifest.json")"
  [[ "$n" == "$want_n" ]] || { echo "arquivos: esperado $want_n, encontrado $n" >&2; exit 1; }
  if [[ -n "${RESTORE_FILES_DIR:-}" ]]; then mkdir -p "$RESTORE_FILES_DIR" && tar -C "$RESTORE_FILES_DIR" -xf "$work/storage.tar"; fi
  echo "$n PDF(s) conferidos"
else
  echo "backup sem arquivos"
fi
echo "ok: restaurado em $db"
