#!/usr/bin/env bash
# Primera salida a producción: copia la configuración de staging a la D1 de producción
# (catálogo, histórico, parámetros y usuarios; sin órdenes de prueba). Después no hace nada.
set -euo pipefail
database_id() {
	npx cf d1 list --name "$1" | jq -r --arg n "$1" '[.[] | select(.name == $n)][0].uuid // empty'
}
FROM="$(database_id gestion-desincrustacion-staging)"
TO="$(database_id gestion-desincrustacion-production)"
[ -n "$FROM" ] && [ -n "$TO" ] || { echo "Falta la base de staging o la de producción." >&2; exit 1; }

OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"' EXIT
node --experimental-strip-types scripts/promote.ts --from "$FROM" --to "$TO" --sql "$OUT/promote.sql"
if [ -s "$OUT/promote.sql" ]; then
	node scripts/d1-load.mjs --file "$OUT/promote.sql" --remote "$TO"
fi
