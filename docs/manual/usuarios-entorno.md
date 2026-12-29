# Usuarios para entrar a staging y a los previews

Las bases D1 de staging y de preview solo reciben migraciones al desplegar: no traen usuarios.
La acción manual **Usuarios del entorno** (`.github/workflows/usuarios-entorno.yml`) los crea.

## Cómo se ejecuta

1. En GitHub, abre **Actions → Usuarios del entorno → Run workflow**.
2. Elige el **entorno** (`staging` o `preview`) y la **acción**:
   - `administrador`: crea el usuario `admin` (o el que indiques) con una contraseña temporal generada.
     Si ya existe, le asigna una contraseña nueva, lo activa, lo desbloquea y cierra sus sesiones.
     Sirve también para recuperar el acceso.
   - `datos-ficticios`: carga la semilla de demostración (sedes, catálogo, usuarios de cada rol y
     órdenes inventadas). Solo corre si la base no tiene sedes.
   - `contar-registros`: muestra cuántas filas hay en cada tabla de staging. No cambia nada.
   - `limpiar-registros`: guarda un respaldo de staging y borra la operación (ciclos, órdenes, rondas,
     mediciones y firmas de las rondas). Conserva catálogo, usuarios, ajustes e histórico (ADR 0050).
3. Al terminar, el resumen de la ejecución dice qué archivo descargar.

## Dónde quedan las contraseñas

El repositorio es público, así que las contraseñas nunca van al registro ni a un artefacto de la
acción. Se guardan como `credenciales-<fecha>-<acción>.tsv` en el bucket R2 **privado** del entorno
(`gestion-desincrustacion-staging` o `gestion-desincrustacion-preview`):

Panel de Cloudflare → **R2 Object Storage** → bucket del entorno → objeto → **Download**.
Bórralo después de usarlo.

- El administrador debe cambiar su contraseña en el primer ingreso.
- Los usuarios ficticios (`admin.demo`, `laura.gomez`, …) se pueden cambiar desde
  **Administración → Usuarios** (ADR 0016).

## Límites del plan gratuito (ADR 0014)

La cuenta admite 100 000 filas escritas por día entre todas sus bases. Contando índices, un mes de
historia ficticia escribe unas 35 000 filas y dos meses unas 67 000; por eso la acción solo
permite 1 o 2 meses. No cargues dos meses en staging y en preview el mismo día.

Si la carga falla a mitad de camino, el resumen indica el bloque y la fecha usada: vuelve a
ejecutar con la misma **fecha** y **desde** = ese bloque. Las contraseñas del primer intento
quedan en el archivo `…-datos-ficticios-incompletos.tsv`.
