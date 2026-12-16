import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";

// Cada archivo de prueba arranca con la base local migrada a la última versión.
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
