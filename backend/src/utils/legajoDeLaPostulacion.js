// Lo que la persona cargó en su postulación pasa a su Legajo al incorporarla.
//
// **Qué se copia y adónde.**
// - Al Legajo mismo: nombre y apellido juntos, documento, DNI, género, teléfono, correo, fecha de
//   nacimiento, nacionalidad, obra social, situación fiscal, experiencia clínica, estudios,
//   experiencia laboral, distancia máxima, horarios y las tres disponibilidades.
// - Especialidades: una fila por cada una, sólo las del tipo de Asistente que eligió quien
//   incorpora. La base no deja anotar a una persona una especialidad de otro tipo.
// - Zonas: el Legajo no guarda zonas sino lugares. Cada zona elegida se abre en sus lugares, que
//   es lo mismo que hace la pantalla del Legajo cuando se marca una zona entera.
// - Referencias laborales: una fila por cada una que tenga nombre y teléfono.
// - Domicilio: el domicilio y la localidad que escribió, con su ubicación en el mapa si la hay.
// - Valor: el honorario que pretendió pasa a ser el valor del Legajo, con su moneda, desde el día
//   de la incorporación. La postulación no dice por qué unidad lo pidió, así que entra por hora,
//   que es la unidad con la que nace todo Legajo. Sin moneda no se anota: no se inventa.
// - Foto: se copia del depósito de las postulaciones al depósito de fotos del Legajo, en el lugar
//   donde la verificación de identidad busca la foto de la persona.
//
// **Con qué conexión.** Todo lo que se escribe entra con el trabajo de la Prestadora que recibe
// quien llama. La foto de la postulación se lee con la sesión de quien incorpora, porque es él
// quien tiene permiso de verla; el trabajo sólo sube fotos, no las lee de las postulaciones.
//
// **Nada queda a medias.** Cada función lanza el error apenas algo falla. La ruta que incorpora lo
// atrapa, borra el Legajo entero —las especialidades, el domicilio y el valor se borran con él— y
// después borra la foto copiada.

import { RESULTADO_PENDIENTE } from './referenciasLaborales.js';
import { guardarLugaresDe } from './lugaresDeCadaPersona.js';
import { FORMATOS_DE_FOTO, TAMANO_MAXIMO_DE_FOTO, TIPO_PERFIL, rutaEnElDeposito } from './fotosDeIdentidad.js';

export const DEPOSITO_FOTOS_DE_POSTULACIONES = 'fotos-de-postulaciones';
export const DEPOSITO_FOTOS_DEL_LEGAJO = 'fotos-identidad';

const textoLimpio = (valor) => (valor === null || valor === undefined ? '' : String(valor).trim());
const textoONulo = (valor) => textoLimpio(valor) || null;
const sinRepetir = (lista) => [...new Set((Array.isArray(lista) ? lista : []).filter(Boolean))];

/** El Legajo guarda el nombre completo en una sola columna. */
export function nombreCompleto(postulacion) {
  return [textoLimpio(postulacion?.nombre), textoLimpio(postulacion?.apellido)].filter(Boolean).join(' ');
}

/** Los horarios elegidos, sin repetir. Sin ninguno, nulo: el Legajo lo guarda así. */
export function clavesDeDisponibilidad(lista) {
  const claves = sinRepetir((Array.isArray(lista) ? lista : []).map(textoLimpio));
  return claves.length ? claves : null;
}

/**
 * Las columnas del Legajo que salen de la postulación, salvo la identidad, que pasa antes por
 * `identidadDelAsistente`, y lo que decide quien incorpora: tipo, estado y cuenta.
 */
export function datosDelLegajo(postulacion) {
  return {
    nombre: nombreCompleto(postulacion),
    telefono: textoONulo(postulacion.telefono),
    email: textoONulo(postulacion.email),
    fecha_nacimiento: postulacion.fecha_nacimiento ?? null,
    nacionalidad: textoONulo(postulacion.nacionalidad),
    obra_social: textoONulo(postulacion.obra_social),
    situacion_fiscal: textoONulo(postulacion.situacion_fiscal),
    experiencia_clinica: sinRepetir(postulacion.experiencia_clinica),
    estudios: Array.isArray(postulacion.estudios) ? postulacion.estudios : [],
    experiencia_laboral: Array.isArray(postulacion.experiencia_laboral) ? postulacion.experiencia_laboral : [],
    distancia_maxima_km: postulacion.distancia_maxima_km ?? null,
    disponibilidad: clavesDeDisponibilidad(postulacion.disponibilidad),
    disponible_urgencias: postulacion.disponible_urgencias === true,
    disponible_con_retiro: postulacion.disponible_con_retiro === true,
    disponible_sin_retiro: postulacion.disponible_sin_retiro === true,
  };
}

/** Las referencias que se pueden llamar: con nombre y con teléfono. Las demás no se copian. */
export function referenciasDelLegajo(postulacion, { prestadoraId, asistenteId }) {
  return (Array.isArray(postulacion.referencias_laborales) ? postulacion.referencias_laborales : [])
    .filter((una) => textoLimpio(una?.nombre) && textoLimpio(una?.telefono))
    .map((una) => ({
      prestadora_id: prestadoraId,
      asistente_id: asistenteId,
      nombre: textoLimpio(una.nombre),
      telefono: textoLimpio(una.telefono),
      vinculo: textoONulo(una.vinculo),
      resultado: RESULTADO_PENDIENTE,
    }));
}

/**
 * El domicilio del Legajo. La localidad llega escrita a mano y no se busca entre los lugares de
 * la Prestadora: elegir uno por parecido sería una coincidencia que nadie decidió. Va escrita junto
 * al domicilio, tal como la escribió la persona. Sin domicilio, sin localidad y sin ubicación, no
 * hay fila.
 */
export function domicilioDelLegajo(postulacion, { prestadoraId, asistenteId }) {
  const escrito = [textoLimpio(postulacion.domicilio), textoLimpio(postulacion.localidad)].filter(Boolean).join(', ');
  const conUbicacion = postulacion.lat !== null && postulacion.lat !== undefined
    && postulacion.lng !== null && postulacion.lng !== undefined;
  if (!escrito && !conUbicacion) return null;
  return {
    asistente_id: asistenteId,
    prestadora_id: prestadoraId,
    domicilio: escrito || null,
    lat: conUbicacion ? postulacion.lat : null,
    lng: conUbicacion ? postulacion.lng : null,
  };
}

/**
 * Dónde está la foto de la postulación, si está en la carpeta de esta Prestadora. Cualquier otra
 * cosa —una dirección, otra carpeta, una ruta que sube de carpeta— no se copia: falla cerrado.
 */
export function rutaDeLaFotoDePostulacion(postulacion, prestadoraId) {
  const ruta = textoLimpio(postulacion?.foto_perfil_url);
  if (!ruta || !prestadoraId) return null;
  const partes = ruta.split('/');
  if (partes.length < 2 || partes[0] !== String(prestadoraId)) return null;
  if (partes.some((parte) => !parte || parte === '.' || parte === '..')) return null;
  return ruta;
}

/**
 * El valor del Legajo que sale del honorario pretendido. Sin honorario, o sin moneda, no hay
 * fila. El día desde el que rige no se manda: la base pone el día de hoy de la Prestadora, que
 * es el día de la incorporación.
 */
export function valorDelLegajo(postulacion, { prestadoraId, asistenteId }) {
  const honorario = Number(postulacion?.honorario_pretendido);
  const moneda = textoLimpio(postulacion?.moneda);
  if (postulacion?.honorario_pretendido === null || postulacion?.honorario_pretendido === undefined) return null;
  if (!Number.isFinite(honorario) || honorario <= 0 || !moneda) return null;
  return {
    asistente_id: asistenteId,
    prestadora_id: prestadoraId,
    valor_hora: honorario,
    moneda,
  };
}

async function anotarEspecialidades(db, { postulacion, prestadoraId, asistenteId, tipoAsistenteId }) {
  const elegidas = sinRepetir(postulacion.especialidades);
  if (!elegidas.length) return;
  const { data, error } = await db
    .from('especialidades')
    .select('id')
    .eq('prestadora_id', prestadoraId)
    .eq('tipo_asistente_id', tipoAsistenteId)
    .in('id', elegidas);
  if (error) throw new Error(error.message);
  const delTipo = (data ?? []).map((fila) => fila.id);
  if (!delTipo.length) return;
  const { error: errorAlta } = await db
    .from('especialidades_asistente')
    .insert(delTipo.map((especialidadId) => ({
      prestadora_id: prestadoraId,
      asistente_id: asistenteId,
      especialidad_id: especialidadId,
    })));
  if (errorAlta) throw new Error(errorAlta.message);
}

async function anotarLugares(db, { postulacion, prestadoraId, asistenteId }) {
  const zonas = sinRepetir(postulacion.zonas);
  if (!zonas.length) return;
  const { data, error } = await db
    .from('zona_lugares')
    .select('lugar_id')
    .eq('prestadora_id', prestadoraId)
    .in('zona_id', zonas);
  if (error) throw new Error(error.message);
  const lugares = sinRepetir((data ?? []).map((fila) => fila.lugar_id));
  await guardarLugaresDe(db, 'asistente_lugares', 'asistente_id', asistenteId, prestadoraId, lugares);
}

async function anotarReferencias(db, { postulacion, prestadoraId, asistenteId }) {
  const filas = referenciasDelLegajo(postulacion, { prestadoraId, asistenteId });
  if (!filas.length) return;
  const { error } = await db.from('referencias_laborales_asistente').insert(filas);
  if (error) throw new Error(error.message);
}

async function anotarDomicilio(db, { postulacion, prestadoraId, asistenteId }) {
  const fila = domicilioDelLegajo(postulacion, { prestadoraId, asistenteId });
  if (!fila) return;
  const { error } = await db.from('domicilio_asistente').insert(fila);
  if (error) throw new Error(error.message);
}

async function anotarValor(db, { postulacion, prestadoraId, asistenteId }) {
  const fila = valorDelLegajo(postulacion, { prestadoraId, asistenteId });
  if (!fila) return;
  const { error } = await db.from('remuneraciones_asistente').insert(fila);
  if (error) throw new Error(error.message);
}

/**
 * Las filas que cuelgan del Legajo recién creado: especialidades, lugares, referencias,
 * domicilio y valor. `db` es la conexión del trabajo de la Prestadora.
 */
export async function llevarAlLegajo(db, { postulacion, prestadoraId, asistenteId, tipoAsistenteId }) {
  const datos = { postulacion, prestadoraId, asistenteId, tipoAsistenteId };
  await anotarEspecialidades(db, datos);
  await anotarLugares(db, datos);
  await anotarReferencias(db, datos);
  await anotarDomicilio(db, datos);
  await anotarValor(db, datos);
}

/**
 * Copia la foto de la postulación al depósito de fotos del Legajo y la anota en el Legajo.
 *
 * `dbLectura` es la sesión de quien incorpora, que puede ver las fotos de las postulaciones de su
 * Prestadora. `dbTrabajo` es la conexión del trabajo, que sube la copia y la anota.
 *
 * `alCopiar(ruta)` se llama apenas la copia queda subida, antes de anotarla, para que quien llama
 * sepa qué borrar si lo que sigue falla. Devuelve la ruta de la copia, o nulo si no había foto.
 */
export async function copiarLaFoto({ dbLectura, dbTrabajo, postulacion, prestadoraId, asistenteId, alCopiar }) {
  const origen = rutaDeLaFotoDePostulacion(postulacion, prestadoraId);
  if (!origen) return null;

  const { data: archivo, error: errorLectura } = await dbLectura.storage
    .from(DEPOSITO_FOTOS_DE_POSTULACIONES)
    .download(origen);
  if (errorLectura || !archivo) throw new Error(errorLectura?.message ?? 'No se pudo leer la foto de la postulación');

  const formato = archivo.type;
  const contenido = Buffer.from(await archivo.arrayBuffer());
  if (!FORMATOS_DE_FOTO.includes(formato) || contenido.length > TAMANO_MAXIMO_DE_FOTO) {
    throw new Error('La foto de la postulación no tiene un formato o un tamaño aceptado');
  }

  const destino = rutaEnElDeposito(prestadoraId, asistenteId, TIPO_PERFIL);
  const { error: errorSubida } = await dbTrabajo.storage
    .from(DEPOSITO_FOTOS_DEL_LEGAJO)
    .upload(destino, contenido, { contentType: formato, upsert: false });
  if (errorSubida) throw new Error(errorSubida.message);
  alCopiar?.(destino);

  const { error: errorAnotacion } = await dbTrabajo
    .from('asistentes')
    .update({ foto_url: destino })
    .eq('id', asistenteId)
    .eq('prestadora_id', prestadoraId);
  if (errorAnotacion) throw new Error(errorAnotacion.message);
  return destino;
}

/**
 * Borra la copia de la foto de una incorporación que falló. Nunca lanza: si tropieza, lo anota en
 * el registro del servidor, igual que `deshacerAlta`, para que a la pantalla llegue el error de
 * verdad.
 */
export async function quitarLaFotoCopiada(db, ruta) {
  if (!ruta) return;
  try {
    const { error } = await db.storage.from(DEPOSITO_FOTOS_DEL_LEGAJO).remove([ruta]);
    if (error) console.error('quitarLaFotoCopiada: no se pudo borrar la copia', error.message);
  } catch (error) {
    console.error('quitarLaFotoCopiada: no se pudo borrar la copia', error?.message);
  }
}
