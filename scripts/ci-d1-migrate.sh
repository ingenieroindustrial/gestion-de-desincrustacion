#!/usr/bin/env bash
# Prepara los recursos de un entorno en CI y aplica las migraciones pendientes de D1.
# Crea la base D1 y el bucket R2 si aún no existen. Uso: scripts/ci-d1-migrate.sh <staging|production|preview>
set -euo pipefail
ENVIRONMENT="${1:?Indique el entorno}"
NAME="gestion-desincrustacion-${ENVIRONMENT}"

if ! npx cf r2 buckets get "$NAME" >/dev/null 2>&1; then
	echo "Creando el bucket R2 del entorno ${ENVIRONMENT}…"
	npx cf r2 buckets create --name "$NAME" >/dev/null
fi

ID="$(npx cf d1 list --name "$NAME" | jq -r --arg n "$NAME" '[.[] | select(.name == $n)][0].uuid // empty')"
if [ -z "$ID" ]; then
	echo "Creando la base D1 del entorno ${ENVIRONMENT}…"
	ID="$(npx cf d1 create --name "$NAME" | jq -r '.uuid')"
fi
npx cf d1 migrations apply "$ID" --dir db/migrations
