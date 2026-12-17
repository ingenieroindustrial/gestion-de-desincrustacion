/// <reference types="node" />
/**
 * Prepara el SQL que crea (o restablece) el administrador inicial de un entorno
 * remoto, para ejecutarlo con `scripts/d1-load.mjs`. La contraseña temporal se
 * genera con la regla de la app y se escribe solo en el archivo de credenciales,
 * nunca en la salida estándar. Debe cambiarse en el primer ingreso.
 *
 * Uso: node --experimental-strip-types scripts/bootstrap-admin.ts \
 *        --username admin --sql salida/admin.sql --credentials salida/credenciales.tsv
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import { bootstrapAdminStatements } from "../db/seed/admin-sql.ts";
import { USERNAME_PATTERN, generatePassword } from "../src/shared/auth/credentials.ts";
import { uuidv7 } from "../src/shared/ids.ts";
import { DEFAULT_ITERATIONS, hashSecret } from "../src/worker/security/password.ts";

const { values: args } = parseArgs({
	options: {
		username: { type: "string", default: "admin" },
		"full-name": { type: "string", default: "Administrador del sistema" },
		sql: { type: "string", default: "db/seed/out/admin.sql" },
		credentials: { type: "string", default: "db/seed/out/credenciales-admin.tsv" },
	},
});

const username = (args.username as string).trim().toLowerCase();
if (!USERNAME_PATTERN.test(username)) {
	console.error("El usuario solo admite minúsculas, números y . _ - entre ellos.");
	process.exit(2);
}

const password = generatePassword();
const statements = bootstrapAdminStatements({
	username,
	fullName: args["full-name"] as string,
	passwordHash: await hashSecret(password, DEFAULT_ITERATIONS),
	now: new Date().toISOString(),
	newId: () => uuidv7(),
});

for (const file of [args.sql as string, args.credentials as string]) {
	mkdirSync(dirname(file), { recursive: true });
}
writeFileSync(args.sql as string, `${statements.join("\n")}\n`);
writeFileSync(
	args.credentials as string,
	`usuario\tcontraseña temporal\troles\n${username}\t${password}\tadmin\n`,
	{ mode: 0o600 },
);
console.log(`SQL del administrador "${username}" listo (${statements.length} sentencias).`);
