import { z } from "zod";

/**
 * Zod 4 prueba `new Function` para compilar validadores. La CSP de la app no permite
 * `eval`, así que esa prueba dejaba un error de CSP en la consola en cada carga.
 * Sin JIT, Zod valida igual sin intentarlo. Se importa antes que cualquier esquema.
 */
z.config({ jitless: true });
