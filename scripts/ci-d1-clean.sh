#!/usr/bin/env bash
# Cuenta o vacía los registros de la operación de staging (ADR 0050). Nunca acepta producción.
# Uso: scripts/ci-d1-clean.sh <staging> <contar-registros|limpiar-registros>
set -euo pipefail
ENVIRONMENT="${1:?Indica el entorno}"
ACTION="${2:?Indica la acción}"
[ "$ENVIRONMENT" = "staging" ] || { echo "Solo se permite en staging." >&2; exit 2; }

NAME="gestion-desincrustacion-staging"
ID="$(npx cf d1 list --name "$NAME" | jq -r --arg n "$NAME" '[.[] | select(.name == $n)][0].uuid // empty')"
[ -n "$ID" ] || { echo "No existe la base D1 de staging." >&2; exit 1; }

case "$ACTION" in
contar-registros) node --experimental-strip-types scripts/clean.ts --database "$ID" ;;
limpiar-registros)
	# Si el respaldo falla, `set -e` corta aquí y no se borra nada.
	DB_NAME="$NAME" BUCKET="$NAME" KEY="backups/d1/antes-de-limpiar-$(date -u +%Y%m%dT%H%M%SZ).sql.gz" scripts/ci-d1-backup.sh
	node --experimental-strip-types scripts/clean.ts --database "$ID" --apply
	;;
*) echo "Acción no permitida: $ACTION" >&2; exit 2 ;;
esac
