# 0031 · Una hoja por servicio y día, hora automática y colores en Seguimiento

- **Estado:** aceptada (22/12/2026). Ajusta los ADR 0028 y 0029
- **Origen:** pedidos de Andrés: «el informe se genera por servicio, […] deberían salir en el mismo informe del día», «coloca la hora automática pero le das la posibilidad al usuario de cambiarla, la ventana es de 7:00 a 17:00 de lunes a viernes» y «marca en naranja las órdenes pendientes que no están vencidas, en rojo las pendientes vencidas y en verde las realizadas»

## Decisión
1. **Una hoja por servicio y día.** Las visitas realizadas el mismo día en el mismo servicio salen juntas, cada una con su bloque de equipos y su bloque de luminometría. La hora de inicio es la primera y la final es la última. Una visita sin registrar aparece como «Sin registrar».
2. Cada visita conserva su propia ronda en la base. La hoja se arma al consultarla (`src/shared/round/daily.ts`), así que una visita marcada después entra sola.
3. **Se firma una vez por hoja.** La firma queda en todas las visitas que aún no la tienen, y cada una guarda la huella de su contenido. Para firmar la hoja, todas sus visitas deben estar completas. También se puede firmar una visita suelta desde su ronda.
4. Si después de firmar entra otra visita al mismo servicio y día, la hoja dice en cuáles falta la firma y permite firmar solo esas.
5. **Hora automática:** la ronda nueva termina a la hora en que se marcó la visita y empieza antes, según la duración estándar del tipo de activo. Siempre cae entre las 7:00 y las 17:00. La persona la puede cambiar. Si la fecha cae en fin de semana o la hora queda por fuera de la jornada, la pantalla avisa y deja guardar.
6. **Colores en Seguimiento Biomédica:** naranja para lo pendiente, rojo para lo vencido y verde para lo realizado, siempre con icono y texto. Se agregan los tokens `pending`, `pending-bright` y `pending-wash`.

## Consecuencias
- Si se corrige el día de una visita, pasa a la hoja de ese otro día.
- La jornada está en `src/shared/round/hours.ts`. Los festivos no generan aviso.
