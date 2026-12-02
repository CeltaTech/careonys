import { llamarApiPagoAsistentes } from './apiDeLaPieza.js';
import { soloLoQueCorreDelPago } from './logica/reglaDePago.js';

/* Guardar cómo se le paga a los Asistentes.
   ==========================================================================

   La regla de pago dice si se prorratea el monto fijo y cómo se cuentan las horas contra las
   marcas. Viaja al backend junto con la frecuencia, en un solo guardado, y el backend la revisa y
   la guarda entera. El ajuste por índice del valor del Legajo no viaja acá: es del producto y se
   guarda aparte.

   - regla: las opciones de la regla de pago, como las devuelve el backend.
   - frecuencia: cada cuánto se paga y cuántos días después del cierre. */
export async function guardarConfiguracionDePago({ regla, frecuencia }) {
  await llamarApiPagoAsistentes('/configuracion', {
    method: 'PUT',
    body: JSON.stringify({ regla: soloLoQueCorreDelPago(regla), frecuencia }),
  });
}
