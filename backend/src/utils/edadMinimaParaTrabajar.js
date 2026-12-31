/* La edad mínima para trabajar, al recibir una postulación.
   =========================================================

   El número es un valor legal de cada país y vive en `escalas_legales`. Se resuelve a la fecha de la
   postulación, que es el día de hoy de la Prestadora, y en el país de la Prestadora.

   SIN ESCALA VIGENTE NO SE RECHAZA A NADIE: la postulación entra con su fecha de nacimiento y decide
   quien la revisa. Tampoco se rechaza si el formulario de esa Prestadora no pide la fecha. Otra cosa
   es no haber podido leer la escala: ahí se corta, para no recibir a quien quizás no corresponde. */

import { obtenerValorEscala, resolverEscalasVigentes } from '../pagoAsistentes/index.js';
import { diaEnLaZona } from './relojDeLaPrestadora.js';

const TIPO = 'edad_minima_para_trabajar';
const CATEGORIA = 'general';

/** Si en ese día la persona todavía no cumplió esa cantidad de años. Las dos fechas, `aaaa-mm-dd`. */
export function noCumplio(anios, fechaNacimiento, dia) {
  const anioLimite = String(Number(dia.slice(0, 4)) - anios).padStart(4, '0');
  return fechaNacimiento > `${anioLimite}${dia.slice(4)}`;
}

/**
 * La edad mínima que esa persona no alcanza el día de la postulación, o nulo si no hay rechazo.
 *
 * @param {object} db  la conexión del trabajo de esa Prestadora
 * @param {string|null} fechaNacimiento  `aaaa-mm-dd`, o nulo si el formulario no la pide
 */
export async function edadMinimaNoAlcanzada(db, prestadoraId, fechaNacimiento, ahora = new Date()) {
  if (!fechaNacimiento) return null;

  const { data: prestadora, error } = await db
    .from('prestadoras')
    .select('pais, zona_horaria')
    .eq('id', prestadoraId)
    .maybeSingle();
  if (error) throw error;
  if (!prestadora?.pais) return null;

  const { data: escalas, error: errorEscalas } = await db
    .from('escalas_legales')
    .select('tipo, categoria, valor, vigencia_desde, vigencia_hasta, jurisdiccion')
    .eq('tipo', TIPO)
    .eq('unidad', 'anios')
    .eq('jurisdiccion', prestadora.pais);
  if (errorEscalas) throw errorEscalas;

  const dia = diaEnLaZona(ahora, prestadora.zona_horaria);
  const minima = obtenerValorEscala(resolverEscalasVigentes(escalas ?? [], dia, prestadora.pais), TIPO, CATEGORIA);
  if (minima === null) return null;
  return noCumplio(minima, fechaNacimiento, dia) ? minima : null;
}
