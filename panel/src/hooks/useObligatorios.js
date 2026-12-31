import { useState } from 'react';
import { useLocale } from '../i18n/LocaleContext';

const vacio = (valor) => String(valor ?? '').trim() === '';

/** El primer casillero sin completar, en el orden en que se ven, o `undefined` si están todos. */
export const primeroSinCompletar = (valores) => Object.keys(valores).find((nombre) => vacio(valores[nombre]));

/**
 * Los casilleros obligatorios de un formulario: al guardar se señalan todos los vacíos a la vez y
 * el cursor va al primero. Cada señal se va sola en cuanto el casillero se completa.
 *
 * @param {Record<string, unknown>} valores  el valor de cada obligatorio, por el `name` de su
 *                                           `FormField` y en el orden en que se ven.
 */
export function useObligatorios(valores) {
  const { t } = useLocale();
  const [intentado, setIntentado] = useState(false);

  return {
    errorDe: (nombre) => (intentado && vacio(valores[nombre]) ? t.formularios.falta_un_dato_obligatorio : undefined),
    estanCompletos() {
      setIntentado(true);
      const primero = primeroSinCompletar(valores);
      if (primero === undefined) return true;
      document.getElementById(`field-${primero}`)?.focus();
      return false;
    },
  };
}
