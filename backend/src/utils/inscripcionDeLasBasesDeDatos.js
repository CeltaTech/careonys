import { enLaPrestadora } from '../db/connection.js';
import { paisDeLaPrestadora } from './catalogoDeLugares.js';

/* La inscripción de las bases de datos personales ante el organismo de control del país.
   ==========================================================================

   QUÉ ES. En los países donde la ley lo pide, quien guarda datos personales de otras personas
   inscribe primero al responsable y después cada base. La Prestadora hace el trámite en el sitio
   oficial y acá anota lo que le entregaron: el código de responsable, la fecha, y cada base con su
   fecha de inscripción y la de su última modificación.

   A QUIÉN LE TOCA. Lo decide el país de la Prestadora contra el catálogo
   `inscripcion_de_bases_de_datos_por_pais`, que trae el enlace oficial y la norma. Un país sin
   fila en ese catálogo no tiene paso: sin documento del país, no se pide nada.

   NO VENCE. La inscripción no se renueva por plazo: cuando algo cambia se hace la modificación, y
   ninguna norma fija en cuántos días. Por eso acá no se calcula ningún vencimiento.

   NO BLOQUEA. Es un paso de la guía de primeros pasos y nada más: no entra en el candado de la
   carga de gente. El producto avisa; no frena por razones legales. */

/** Lo que tiene que tener una fecha guardada: año, mes y día, y que exista en el calendario. */
export function esFechaValida(valor) {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const fecha = new Date(`${valor}T00:00:00Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === valor;
}

function textoCargado(valor) {
  return typeof valor === 'string' && valor.trim().length > 0;
}

/** Hecha quiere decir: el responsable inscripto y al menos una base inscripta. */
export function inscripcionHecha({ responsable, bases }) {
  return Boolean(responsable?.codigo_de_responsable && responsable?.inscripto_el)
    && Array.isArray(bases) && bases.length > 0;
}

/** Los datos del responsable que se pueden guardar, o null si falta algo o algo está mal. */
export function responsableQueSePuedeGuardar(cuerpo) {
  const { codigo_de_responsable: codigo, inscripto_el: fecha } = cuerpo ?? {};
  if (!textoCargado(codigo) || !esFechaValida(fecha)) return null;
  return { codigo_de_responsable: codigo.trim(), inscripto_el: fecha };
}

/** Los datos de una base que se pueden guardar, o null si falta algo o algo está mal. */
export function baseQueSePuedeGuardar(cuerpo) {
  const { nombre, numero_de_inscripcion: numero, inscripta_el: inscripta, ultima_modificacion_el: modificada } = cuerpo ?? {};
  if (!textoCargado(nombre) || !esFechaValida(inscripta)) return null;
  if (numero !== undefined && numero !== null && numero !== '' && !textoCargado(numero)) return null;
  if (modificada !== undefined && modificada !== null && modificada !== '') {
    if (!esFechaValida(modificada) || modificada < inscripta) return null;
  }
  return {
    nombre: nombre.trim(),
    numero_de_inscripcion: textoCargado(numero) ? numero.trim() : null,
    inscripta_el: inscripta,
    ultima_modificacion_el: modificada ? modificada : null,
  };
}

/** El trámite del país, o null si ese país no pide inscripción. Si la base falla, tira el error. */
export async function tramiteDelPais(db, pais) {
  if (!pais) return null;
  const { data, error } = await db
    .from('inscripcion_de_bases_de_datos_por_pais')
    .select('pais, enlace_del_tramite')
    .eq('pais', pais)
    .maybeSingle();
  if (error) throw error;
  return data ?? null;
}

/** El responsable y las bases guardadas. Si la base falla, tira el error. */
export async function inscripcionGuardada(db, prestadoraId) {
  const [responsable, bases] = await Promise.all([
    db.from('inscripcion_del_responsable_de_las_bases')
      .select('codigo_de_responsable, inscripto_el')
      .eq('prestadora_id', prestadoraId)
      .maybeSingle(),
    db.from('bases_de_datos_inscriptas')
      .select('id, nombre, numero_de_inscripcion, inscripta_el, ultima_modificacion_el')
      .eq('prestadora_id', prestadoraId)
      .order('inscripta_el', { ascending: true }),
  ]);
  if (responsable.error) throw responsable.error;
  if (bases.error) throw bases.error;
  return { responsable: responsable.data ?? null, bases: bases.data ?? [] };
}

/**
 * Lo que la guía de primeros pasos necesita: `{ inscripta }` si el país de la Prestadora pide la
 * inscripción, o null si no la pide. Con el trabajo de la Prestadora, que alcanza sólo a ella:
 * la guía la ve también un Coordinador, y la base no le deja leer estas tablas.
 */
export async function estadoDeLaInscripcion(prestadoraId) {
  return enLaPrestadora(prestadoraId, 'inscripción de las bases de datos', async (db) => {
    const tramite = await tramiteDelPais(db, await paisDeLaPrestadora(db, prestadoraId));
    if (!tramite) return null;
    return { inscripta: inscripcionHecha(await inscripcionGuardada(db, prestadoraId)) };
  });
}
