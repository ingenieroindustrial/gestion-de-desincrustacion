#!/usr/bin/env bash
# Exporta la D1 de producción a SQL (API de exportación de D1) y la sube a R2
# bajo backups/d1/AAAA/MM/DD.sql.gz. Requiere CLOUDFLARE_API_TOKEN y CLOUDFLARE_ACCOUNT_ID.
set -euo pipefail
: "${DB_NAME:?}" "${BUCKET:?}" "${CLOUDFLARE_API_TOKEN:?}" "${CLOUDFLARE_ACCOUNT_ID:?}"

ID="$(npx cf d1 list --name "$DB_NAME" | jq -r --arg n "$DB_NAME" '[.[] | select(.name == $n)][0].uuid // empty')"
[ -n "$ID" ] || { echo "No existe la base $DB_NAME"; exit 1; }

API="https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/d1/database/${ID}/export"
BODY='{"output_format":"polling"}'
URL=""
for _ in $(seq 1 60); do
	RESPONSE="$(curl -fsS -X POST "$API" -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" -H "Content-Type: application/json" -d "$BODY")"
	STATUS="$(jq -r '.result.status' <<<"$RESPONSE")"
	if [ "$STATUS" = "complete" ]; then
		URL="$(jq -r '.result.result.signed_url' <<<"$RESPONSE")"
		break
	fi
	[ "$STATUS" = "error" ] && { jq '.result.error' <<<"$RESPONSE"; exit 1; }
	BOOKMARK="$(jq -r '.result.at_bookmark' <<<"$RESPONSE")"
	BODY="$(jq -nc --arg b "$BOOKMARK" '{output_format:"polling",current_bookmark:$b}')"
	sleep 5
done
[ -n "$URL" ] || { echo "La exportación no terminó a tiempo"; exit 1; }

curl -fsS "$URL" -o backup.sql
gzip -9 backup.sql
KEY="${KEY:-backups/d1/$(date -u +%Y/%m/%d).sql.gz}"
npx cf r2 objects put "$KEY" --bucket-name "$BUCKET" --file backup.sql.gz --content-type application/gzip
echo "Respaldo guardado en r2://${BUCKET}/${KEY}" >> "$GITHUB_STEP_SUMMARY"
