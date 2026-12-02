import { useCallback, useEffect, useState } from 'react';
import { llamarApiPagoAsistentes } from './apiDeLaPieza.js';
import { FRECUENCIA_DE_PAGO, soloLoQueCorreDeLaFrecuencia } from './logica/frecuenciaDelPago.js';

/* Cada cuánto cobra un Asistente, cuando con él se arregló algo distinto de lo que cobra el resto.
   La ficha del Asistente lo muestra en su bloque de la relación laboral, pero lo lee y lo guarda
   esta pieza, por su propia dirección del backend.

   Vacío es lo normal y quiere decir «lo que diga la Prestadora». Se guarda solamente lo que se
   arregló distinto con esa persona. */

const ruta = (asistenteId) => `/frecuencia-del-asistente/${asistenteId}`;

/**
 * Lee y guarda la frecuencia propia de un Asistente.
 *
 * `activo` dice si quien mira puede verla. Sin permiso no se pide nada al backend.
 * `alCambiar` se llama en cada cambio, para que la ficha sepa que hay algo sin guardar.
 */
export function useFrecuenciaDelAsistente(asistenteId, activo, alCambiar) {
  const [estado, setEstado] = useState(activo ? 'cargando' : 'inactivo');
  const [error, setError] = useState(null);
  const [propia, setPropiaInterna] = useState(false);
  // Los campos arrancan en el valor de fábrica para que, al encender el arreglo propio, no haya
  // que completar de cero tres cosas para cambiar una.
  const [frecuencia, setFrecuenciaInterna] = useState(FRECUENCIA_DE_PAGO);

  const recargar = useCallback(async () => {
    if (!activo || !asistenteId) {
      setEstado('inactivo');
      return;
    }
    setEstado('cargando');
    setError(null);
    try {
      const respuesta = await llamarApiPagoAsistentes(ruta(asistenteId));
      const guardada = respuesta?.frecuencia_pago ?? {};
      setPropiaInterna(Object.keys(guardada).length > 0);
      setFrecuenciaInterna({ ...FRECUENCIA_DE_PAGO, ...guardada });
      setEstado('listo');
    } catch (err) {
      setError(err);
      setEstado('error');
    }
  }, [activo, asistenteId]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  function setPropia(valor) {
    setPropiaInterna(valor);
    alCambiar?.();
  }

  function setFrecuencia(clave, valor) {
    setFrecuenciaInterna((actual) => ({ ...actual, [clave]: valor }));
    alCambiar?.();
  }

  /** Guarda lo que está en pantalla. Devuelve el error, o null si salió bien. */
  async function guardar() {
    if (estado !== 'listo') return null;
    try {
      await llamarApiPagoAsistentes(ruta(asistenteId), {
        method: 'PUT',
        // Sin arreglo propio, vacío: hereda lo de la Prestadora y sigue heredándolo el día que
        // ella lo cambie. Con arreglo propio, sólo lo que difiere de fábrica.
        body: JSON.stringify({ frecuencia_pago: propia ? soloLoQueCorreDeLaFrecuencia(frecuencia) : {} }),
      });
      return null;
    } catch (err) {
      return err;
    }
  }

  return { estado, error, recargar, propia, frecuencia, setPropia, setFrecuencia, guardar };
}

