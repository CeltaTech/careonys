// Punto único de verdad de CUÁNTO VALE UN ACCESO DE EMERGENCIA a la información de salud.
// ============================================================================
//
// Cada Prestadora elige cuántos minutos queda abierto un acceso de emergencia desde que se abre.
// Lo de fábrica es el `DEFAULT` de la columna de `configuracion_de_hce`, y no se escribe acá.
//
// Lo que vive acá son los bordes de lo que se puede guardar, que usan el casillero del Panel y la
// ruta del backend. La base los repite en su `CHECK`, porque no puede leer este archivo.
//
// Original en el Panel; la copia del backend la mantiene `scripts/sincronizar_copias.mjs`.

export const MINUTOS_DE_ACCESO_DE_EMERGENCIA = { minimo: 5, maximo: 480 };

export function minutosDeAccesoDeEmergenciaValidos(minutos) {
  return Number.isInteger(minutos)
    && minutos >= MINUTOS_DE_ACCESO_DE_EMERGENCIA.minimo
    && minutos <= MINUTOS_DE_ACCESO_DE_EMERGENCIA.maximo;
}
