import { IDIOMAS_SOPORTADOS } from '../i18n/idiomas.js';

/* Las opciones de cada lista que usa un formulario declarado, leídas de la base.
   ===========================================================================

   Un casillero de lista dice de qué lista elige (`lista_de_opciones`), y nada más. Acá se resuelve
   qué opciones tiene esa lista para una Prestadora, con la conexión de esa Prestadora. Sirve a las
   dos puntas: a quien dibuja el formulario, que necesita la clave y el nombre de cada opción, y al
   control del servidor, que necesita saber qué valores se admiten.

   DE DÓNDE SALE CADA LISTA.
   - Las que viven en `listas_de_opciones`: las de fábrica más las propias de la Prestadora, sólo las
     activas, con sus opciones de fábrica más las propias. Es el mismo criterio que usa la base para
     aceptar una opción al guardar.
   - Cinco listas que no son listas de opciones sino tablas propias: las especialidades y las zonas
     de la Prestadora, y los países, los géneros y los documentos de identidad del país de la
     Prestadora.

   EL NOMBRE VA SIEMPRE EN LOS TRES IDIOMAS, en un objeto `{ 'es-AR', en, 'pt-BR' }`, para que quien
   dibuja no tenga que distinguir de dónde salió cada opción.
   - Las listas de opciones lo traen guardado así.
   - Las especialidades y las zonas las escribe la Prestadora en un solo texto: ese texto va en los
     tres idiomas, porque es como ella las nombra.
   - Los países se nombran con los nombres de región del propio motor de idiomas del servidor, en
     cada idioma.
   - Los documentos de identidad se nombran por su sigla, que es la que figura en el catálogo.
   - Los géneros traen su nombre guardado en los tres idiomas. */

const LISTAS_DE_TABLA = {
  especialidades: leerEspecialidades,
  zonas: leerZonas,
  paises: leerPaises,
  generos: leerGeneros,
  documentos_de_identidad: leerDocumentos,
};

function enLosTresIdiomas(texto) {
  return Object.fromEntries(IDIOMAS_SOPORTADOS.map((idioma) => [idioma, texto]));
}

function nombreDelPais(codigo) {
  return Object.fromEntries(IDIOMAS_SOPORTADOS.map((idioma) => {
    try {
      return [idioma, new Intl.DisplayNames([idioma], { type: 'region' }).of(codigo) ?? codigo];
    } catch {
      return [idioma, codigo];
    }
  }));
}

async function leerEspecialidades(db, prestadoraId) {
  const { data, error } = await db
    .from('especialidades')
    .select('id, nombre')
    .eq('prestadora_id', prestadoraId)
    .eq('activo', true)
    .order('orden');
  if (error) throw error;
  return (data ?? []).map((fila) => ({ valor: fila.id, nombre: enLosTresIdiomas(fila.nombre) }));
}

async function leerZonas(db, prestadoraId) {
  const { data, error } = await db
    .from('zonas_cobertura')
    .select('id, nombre')
    .eq('prestadora_id', prestadoraId)
    .eq('activa', true)
    .order('orden');
  if (error) throw error;
  return (data ?? []).map((fila) => ({ valor: fila.id, nombre: enLosTresIdiomas(fila.nombre) }));
}

async function leerPaises(db) {
  const { data, error } = await db
    .from('catalogo_paises')
    .select('codigo')
    .eq('activo', true)
    .order('codigo');
  if (error) throw error;
  return (data ?? []).map((fila) => ({ valor: fila.codigo, nombre: nombreDelPais(fila.codigo) }));
}

async function leerGeneros(db, prestadoraId, pais) {
  const { data, error } = await db
    .from('catalogo_generos')
    .select('codigo, nombre')
    .eq('pais', pais)
    .eq('activo', true)
    .order('orden');
  if (error) throw error;
  return (data ?? []).map((fila) => ({ valor: fila.codigo, nombre: fila.nombre }));
}

// Sólo los de persona física: es el único que la base acepta en una postulación. Cada uno lleva las
// dos propiedades que cambian qué más hay que pedir: si lleva el país que lo emitió y si contiene el
// DNI adentro.
async function leerDocumentos(db, prestadoraId, pais) {
  const { data, error } = await db
    .from('catalogo_documentos_de_identidad')
    .select('codigo, sigla, lleva_pais, contiene_dni')
    .eq('pais', pais)
    .eq('clase', 'fisica')
    .eq('activo', true)
    .order('orden');
  if (error) throw error;
  return (data ?? []).map((fila) => ({
    valor: fila.codigo,
    nombre: enLosTresIdiomas(fila.sigla),
    lleva_pais: fila.lleva_pais,
    contiene_dni: fila.contiene_dni,
  }));
}

async function leerListasDeOpciones(db, prestadoraId, claves) {
  if (claves.length === 0) return {};
  const { data: listas, error } = await db
    .from('listas_de_opciones')
    .select('id, clave')
    .in('clave', claves)
    .eq('activa', true)
    .or(`prestadora_id.is.null,prestadora_id.eq.${prestadoraId}`);
  if (error) throw error;
  if (!listas?.length) return Object.fromEntries(claves.map((clave) => [clave, []]));

  const { data: opciones, error: errorOpciones } = await db
    .from('opciones_de_lista')
    .select('lista_id, clave, i18n, orden')
    .in('lista_id', listas.map((lista) => lista.id))
    .eq('activa', true)
    .or(`prestadora_id.is.null,prestadora_id.eq.${prestadoraId}`)
    .order('orden');
  if (errorOpciones) throw errorOpciones;

  const claveDeLaLista = new Map(listas.map((lista) => [lista.id, lista.clave]));
  const porLista = Object.fromEntries(claves.map((clave) => [clave, []]));
  for (const opcion of opciones ?? []) {
    const lista = claveDeLaLista.get(opcion.lista_id);
    if (!lista) continue;
    // Una opción propia con la misma clave que una de fábrica es la misma opción: va una sola vez.
    if (porLista[lista].some((ya) => ya.valor === opcion.clave)) continue;
    porLista[lista].push({ valor: opcion.clave, nombre: opcion.i18n ?? null });
  }
  return porLista;
}

/** Las claves de lista que usa una declaración, sin repetir. */
export function listasDeLaDeclaracion(declaracion) {
  const claves = new Set();
  for (const seccion of declaracion?.secciones ?? []) {
    for (const campo of seccion.campos ?? []) {
      if (campo.lista_de_opciones) claves.add(campo.lista_de_opciones);
    }
  }
  return [...claves];
}

/**
 * Las opciones de cada lista que usa la declaración, para esa Prestadora.
 *
 * @param declaracion   la que devolvió `declaracionDeFormulario`.
 * @param prestadoraId  la Organización.
 * @param db            la conexión de esa Organización.
 * @returns {Promise<Record<string, Array<{valor: string, nombre: object|null}>>>}
 */
export async function opcionesDeLasListas(declaracion, prestadoraId, db) {
  const claves = listasDeLaDeclaracion(declaracion);
  const deTabla = claves.filter((clave) => LISTAS_DE_TABLA[clave]);
  const deOpciones = claves.filter((clave) => !LISTAS_DE_TABLA[clave]);

  let pais = null;
  if (deTabla.some((clave) => clave === 'generos' || clave === 'documentos_de_identidad')) {
    const { data, error } = await db.from('prestadoras').select('pais').eq('id', prestadoraId).maybeSingle();
    if (error) throw error;
    pais = data?.pais ?? null;
  }

  const [deLasTablas, deLasListas] = await Promise.all([
    Promise.all(deTabla.map(async (clave) => [clave, await LISTAS_DE_TABLA[clave](db, prestadoraId, pais)])),
    leerListasDeOpciones(db, prestadoraId, deOpciones),
  ]);
  return { ...Object.fromEntries(deLasTablas), ...deLasListas };
}
