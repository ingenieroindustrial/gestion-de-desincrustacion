#!/usr/bin/env bash
# Aplica las migraciones pendientes a la D1 remota de un entorno (CI).
# Si la base no existe aún, la crea. Uso: scripts/ci-d1-migrate.sh <staging|production|preview>
set -euo pipefail
ENVIRONMENT="${1:?Indique el entorno}"
NAME="gestion-desincrustacion-${ENVIRONMENT}"

ID="$(npx cf d1 list --name "$NAME" | jq -r --arg n "$NAME" '[.[] | select(.name == $n)][0].uuid // empty')"
if [ -z "$ID" ]; then
	echo "Creando la base D1 del entorno ${ENVIRONMENT}…"
	ID="$(npx cf d1 create --name "$NAME" | jq -r '.uuid')"
fi
npx cf d1 migrations apply "$ID" --dir db/migrations
