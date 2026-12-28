import { useLocale } from '../i18n/LocaleContext';
import { useFrasesDelSistema } from './useFrasesDelSistema';

/* El nombre visible de una situación de emergencia o de urgencia: el que escribió la Prestadora si
   la agregó ella, o la frase del sistema, en el idioma de quien mira, si es de fábrica. */

const PREFIJO = 'situacion_de_alarma.';

/** @param {({clave: string|null, nombre: string|null}|null)[]} situaciones */
export function useNombresDeSituaciones(situaciones) {
  const { locale } = useLocale();
  const claves = [...new Set(situaciones.filter((s) => s?.clave).map((s) => `${PREFIJO}${s.clave}`))].sort();
  const { frases, estado, error } = useFrasesDelSistema(claves, locale);
  const nombreDe = (situacion) => situacion?.nombre || frases[`${PREFIJO}${situacion?.clave}`] || '—';
  return { nombreDe, estado, error };
}
