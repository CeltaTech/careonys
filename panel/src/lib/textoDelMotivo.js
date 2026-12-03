import { con } from './textos';
import { fechaVisible } from './fechaVisible';

/**
 * El texto de un motivo de las sugerencias de Asistentes, con su fecha escrita como la escribe el
 * idioma de quien mira. La lógica deja la fecha como la guarda la base, y en pantalla se veía así.
 * Devuelve null si el motivo no tiene texto: no se inventa una frase.
 */
export function textoDelMotivo(textos, motivo, locale) {
  const plantilla = textos?.[motivo.clave];
  if (typeof plantilla !== 'string') return null;
  const valores = motivo.valores?.fecha
    ? { ...motivo.valores, fecha: fechaVisible(motivo.valores.fecha, locale) }
    : motivo.valores;
  return con(plantilla, valores);
}
