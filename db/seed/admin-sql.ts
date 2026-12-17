/**
 * Sentencias que crean o restablecen el administrador inicial de un entorno
 * (scripts/bootstrap-admin.ts). Módulo puro para poder probarlo contra D1.
 */
import { ROLE_NAMES } from "./catalog-data.ts";

export interface BootstrapAdminInput {
	username: string;
	fullName: string;
	passwordHash: string;
	now: string;
	newId: () => string;
}

const q = (value: string) => `'${value.replaceAll("'", "''")}'`;

/**
 * - Crea los roles que falten (ids estables `role-<clave>`), para que el
 *   Administrador pueda crear usuarios desde la app.
 * - Si el usuario existe, le asigna la nueva contraseña, lo activa, lo desbloquea
 *   y cierra sus sesiones. En ambos casos obliga a cambiarla al ingresar.
 * - Asegura el rol de Administrador sin alcance y deja constancia en la bitácora.
 */
export function bootstrapAdminStatements(input: BootstrapAdminInput): string[] {
	const { username, fullName, passwordHash, now, newId } = input;
	const user = `(SELECT id FROM users WHERE username = ${q(username)})`;
	return [
		...Object.entries(ROLE_NAMES).map(
			([key, name]) =>
				`INSERT OR IGNORE INTO roles (id, key, name) VALUES (${q(`role-${key}`)}, ${q(key)}, ${q(name)});`,
		),
		`INSERT INTO users (id, username, full_name, job_title, password_hash, must_change_password, password_changed_at, failed_logins, locked_until, active, created_at, updated_at) VALUES (${q(newId())}, ${q(username)}, ${q(fullName)}, 'Administrador', ${q(passwordHash)}, 1, ${q(now)}, 0, NULL, 1, ${q(now)}, ${q(now)}) ON CONFLICT (username) DO UPDATE SET password_hash = excluded.password_hash, must_change_password = 1, password_changed_at = excluded.password_changed_at, failed_logins = 0, locked_until = NULL, active = 1, updated_at = excluded.updated_at;`,
		`DELETE FROM sessions WHERE user_id = ${user};`,
		`INSERT INTO user_roles (id, user_id, role_id) SELECT ${q(newId())}, ${user}, r.id FROM roles r WHERE r.key = 'admin' AND NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = ${user} AND ur.role_id = r.id AND ur.scope_site_id IS NULL AND ur.scope_unit_id IS NULL);`,
		`INSERT INTO audit_log (id, actor_id, action, entity, entity_id, diff_json, at) VALUES (${q(newId())}, NULL, 'user.bootstrap_admin', 'user', ${user}, ${q(JSON.stringify({ username, source: "github-actions" }))}, ${q(now)});`,
	];
}
