/// <reference types="vite/client" />
// Fuentes del acta incrustadas como data URL en el paquete del Worker: el PDF no depende
// de que Browser Run pueda descargar archivos de la aplicación (ADR 0023).
import mono from "./fonts/atkinson-hyperlegible-mono-latin-wght-normal.woff2?inline";
import sans from "./fonts/atkinson-hyperlegible-next-latin-wght-normal.woff2?inline";

export const PDF_FONTS = { sans, mono };
