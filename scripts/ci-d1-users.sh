#!/usr/bin/env bash
# Crea el administrador inicial o carga la semilla ficticia en la D1 de un entorno remoto.
# Las contraseñas se generan aquí y se guardan solo en el bucket R2 privado del entorno,
# nunca en el registro de la acción (el repositorio es público).
#
# Uso: scripts/ci-d1-users.sh <staging|preview> <administrador|datos-ficticios>
# Variables opcionales: USUARIO (admin), MESES (1), FECHA (hoy en Bogotá), DESDE (0).
set -euo pipefail
ENVIRONMENT="${1:?Indique el entorno}"
ACTION="${2:?Indique la acción}"
case "$ENVIRONMENT" in staging | preview) ;; *) echo "Entorno no permitido: $ENVIRONMENT" >&2; exit 2 ;; esac

NAME="gestion-desincrustacion-${ENVIRONMENT}"
ID="$(npx cf d1 list --name "$NAME" | jq -r --arg n "$NAME" '[.[] | select(.name == $n)][0].uuid // empty')"
if [ -z "$ID" ]; then
	echo "No existe la base D1 de ${ENVIRONMENT}. Despliegue el entorno primero." >&2
	exit 1
fi

OUT="$(mktemp -d)"
trap 'rm -rf "$OUT" db/seed/out/credenciales-demo.tsv' EXIT
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
SUMMARY="${GITHUB_STEP_SUMMARY:-/dev/stdout}"

save_credentials() {
	local file="$1" key="credenciales-${STAMP}-$2.tsv"
	npx cf r2 objects put "$key" --bucket-name "$NAME" --file "$file" --content-type "text/tab-separated-values; charset=utf-8" >/dev/null
	{
		echo "### Credenciales guardadas"
		echo "Descargue \`${key}\` del bucket R2 privado \`${NAME}\` en el panel de Cloudflare y bórrelo después de usarlo."
	} >>"$SUMMARY"
}

case "$ACTION" in
administrador)
	node --experimental-strip-types scripts/bootstrap-admin.ts --username "${USUARIO:-admin}" \
		--sql "$OUT/admin.sql" --credentials "$OUT/credenciales.tsv"
	node scripts/d1-load.mjs --file "$OUT/admin.sql" --remote "$ID"
	save_credentials "$OUT/credenciales.tsv" "administrador"
	echo "Administrador \`${USUARIO:-admin}\` listo en ${ENVIRONMENT}. Debe cambiar la contraseña en el primer ingreso." >>"$SUMMARY"
	;;
datos-ficticios)
	MESES="${MESES:-1}"
	FECHA="${FECHA:-$(TZ=America/Bogota date +%F)}"
	DESDE="${DESDE:-0}"
	# Límite del plan gratuito: 100 000 filas escritas por día en la cuenta (ADR 0014).
	# Con índices, 1 mes son ~35 000 filas y 2 meses ~67 000.
	[[ "$FECHA" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || { echo "La fecha debe tener el formato AAAA-MM-DD." >&2; exit 2; }
	[[ "$DESDE" =~ ^[0-9]+$ ]] || { echo "«desde» debe ser un número de bloque." >&2; exit 2; }
	case "$MESES" in 1 | 2) ;; *) echo "Solo se permiten 1 o 2 meses (límite de escrituras del plan gratuito)." >&2; exit 2 ;; esac
	echo "Semilla ficticia de ${MESES} mes(es) hasta ${FECHA} (para continuar tras un fallo, reutilice esta fecha)." >>"$SUMMARY"
	node --experimental-strip-types db/seed/generate.ts --today "$FECHA" --months "$MESES" --out "$OUT/seed.sql" >/dev/null
	if [ "$DESDE" = "0" ]; then
		set +e
		node scripts/d1-load.mjs --file "$OUT/seed.sql" --remote "$ID" --require-empty --from 0
		rc=$?
		set -e
		# Los usuarios van en el primer bloque: si se aplicó, sus contraseñas son estas.
		if [ "$rc" = "0" ]; then
			save_credentials db/seed/out/credenciales-demo.tsv "datos-ficticios"
		elif [ "$rc" = "4" ]; then
			save_credentials db/seed/out/credenciales-demo.tsv "datos-ficticios-incompletos"
		fi
		[ "$rc" = "0" ] || exit "$rc"
	else
		# Al continuar, los usuarios ya existen con las contraseñas del primer intento.
		node scripts/d1-load.mjs --file "$OUT/seed.sql" --remote "$ID" --from "$DESDE"
	fi
	rm -f db/seed/out/credenciales-demo.tsv
	echo "Datos ficticios cargados en ${ENVIRONMENT}." >>"$SUMMARY"
	;;
*)
	echo "Acción no permitida: $ACTION" >&2
	exit 2
	;;
esac
