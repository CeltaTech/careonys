import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { enLaPrestadora } from '../db/connection.js';
import { resolverPrestadoraPublica } from '../middleware/resolverPrestadoraPublica.js';
import { exigirFuncion } from '../middleware/exigirFuncion.js';
import { claveDeFuncion } from '../config/codigoEnCeltaTech.js';
import { responderError } from '../utils/errorConMotivo.js';
import { declaracionDeFormulario, validarContraLaDeclaracion } from '../utils/declaracionDeFormulario.js';
import { opcionesDeLasListas } from '../utils/opcionesDeLasListas.js';
import { edadMinimaNoAlcanzada } from '../utils/edadMinimaParaTrabajar.js';
import { topeDePedidosPublicos } from '../utils/topeDePedidosPublicos.js';
import { enMemoriaSiEsDelTipo, extensionDeArchivo } from '../utils/archivosSubidos.js';
import { IDIOMAS_SOPORTADOS, idiomaDePais, normalizarIdioma } from '../i18n/idiomas.js';
import { clavesCargadas, frase } from '../i18n/mensajesDelSistema.js';

/* La postulación de un Asistente desde el sitio público de una Prestadora.
   =======================================================================

   Una sola API para todas las Prestadoras. El sitio de cada una —hecho con lo que ella quiera, o una
   campaña en redes— pide la definición del formulario, lo dibuja, y manda la postulación acá.

   GET  la definición: el formulario `postulacion_asistente` que declaró esa Prestadora, o el de
        fábrica si no declaró uno, con las opciones de cada lista leídas de la base.
   POST la postulación: se controla contra esa misma definición y se guarda con la conexión del
        trabajo de esa Prestadora, y de ninguna otra.

   LA PRESTADORA SALE DE LA DIRECCIÓN (`resolverPrestadoraPublica`), nunca de un encabezado.

   QUÉ CONTESTA CUANDO ALGO ESTÁ MAL. Un código por casillero, nunca el texto de la base, y al lado
   de cada código la frase ya traducida al idioma del pedido, que sale de los mensajes del sistema
   (`postulacion_publica.<código>`). Los dos controles —el del servidor contra la definición, y el de la base al guardar—
   contestan con la misma forma, así el sitio los muestra igual.

   LA TABLA NO SE LEE DESPUÉS DE GUARDAR. El trabajo de la puerta pública puede agregar postulaciones
   y no leerlas: pedir la fila de vuelta haría fallar el alta entera. */

export const postulacionPublicaRouter = Router({ mergeParams: true });

/** El idioma en que se contesta: el que dice el pedido, el de la dirección, o el del navegador. */
function idiomaDeLaRespuesta(req) {
  if (IDIOMAS_SOPORTADOS.includes(req.body?.idioma)) return req.body.idioma;
  if (IDIOMAS_SOPORTADOS.includes(req.query?.idioma)) return req.query.idioma;
  return normalizarIdioma(req.acceptsLanguages(...IDIOMAS_SOPORTADOS) || null);
}

/** La frase de un código, en el idioma del pedido y con el texto propio de la Prestadora si lo tiene. */
function fraseDelMotivo(motivo, idioma, prestadoraId, datos = {}) {
  const clave = `postulacion_publica.${motivo}`;
  const conocida = clavesCargadas().includes(clave) ? clave : 'postulacion_publica.falla_del_sistema';
  return frase(conocida, idioma, datos, prestadoraId);
}

// Toda respuesta de error sale con la frase ya traducida al lado de cada código: la general y la de
// cada casillero. Se hace acá, en un solo lugar, para alcanzar también las que arman el tope de
// pedidos, el reconocimiento de la Prestadora y `responderError`. Los códigos siguen viajando.
postulacionPublicaRouter.use((req, res, next) => {
  const json = res.json.bind(res);
  res.json = (cuerpo) => {
    const motivo = cuerpo?.motivo ?? cuerpo?.error;
    if (res.statusCode < 400 || typeof motivo !== 'string') return json(cuerpo);
    const idioma = idiomaDeLaRespuesta(req);
    const prestadoraId = req.prestadoraPublica?.prestadora_id ?? null;
    return json({
      ...cuerpo,
      mensaje: fraseDelMotivo(motivo, idioma, prestadoraId, cuerpo.datos),
      ...(Array.isArray(cuerpo.campos)
        ? { campos: cuerpo.campos.map((campo) => ({ ...campo, mensaje: fraseDelMotivo(campo.motivo, idioma, prestadoraId) })) }
        : {}),
    });
  };
  next();
});

const FORMULARIO = 'postulacion_asistente';
const TRABAJO = 'Puerta pública';
const DEPOSITO = 'fotos-de-postulaciones';

// El depósito acepta estos dos tipos y hasta 5 MB. Se controla también acá porque un límite que vive
// sólo en el depósito actúa después de que el archivo ya ocupó la memoria.
const TIPOS_DE_FOTO = ['image/jpeg', 'image/png'];
const TAMANO_MAXIMO_DE_FOTO = 5 * 1024 * 1024;

// Lo que mide cada texto que viaja aparte del formulario, igual que en la base.
const LARGO_DEL_CANAL = 100;
const LARGO_DE_LA_CAMPANA = 200;
const CANAL_POR_OMISION = 'web';

// Los textos que la base acota. Se controlan antes de guardar para contestar por casillero.
const LARGOS_DE_LA_BASE = [
  { seccion: 'datos_personales', campo: 'nombre', maximo: 200 },
  { seccion: 'datos_personales', campo: 'apellido', maximo: 200 },
  { seccion: 'datos_personales', campo: 'email', maximo: 320 },
  { seccion: 'datos_personales', campo: 'telefono', maximo: 50 },
  { seccion: 'disponibilidad', campo: 'mensaje', maximo: 5000 },
];

// Las cinco listas de experiencia clínica van juntas a una sola columna.
const LISTAS_DE_EXPERIENCIA_CLINICA = [
  'experiencia_clinica_discapacidades',
  'experiencia_clinica_patologias',
  'experiencia_clinica_cuidado_directo',
  'experiencia_clinica_acompanamiento',
  'experiencia_clinica_tareas_domesticas',
];

// Lo que rechaza la base al guardar, por el casillero al que corresponde. El motivo es el que
// levanta la base, que ya es un código y no una frase.
const RECHAZOS_DE_LA_BASE = {
  falta_el_genero: { seccion: 'datos_personales', campo: 'genero' },
  genero_no_corresponde: { seccion: 'datos_personales', campo: 'genero' },
  falta_el_documento: { seccion: 'datos_personales', campo: 'documento_numero' },
  documento_no_corresponde: { seccion: 'datos_personales', campo: 'documento_tipo' },
  numero_no_valido: { seccion: 'datos_personales', campo: 'documento_numero' },
  falta_el_pais_del_documento: { seccion: 'datos_personales', campo: 'documento_pais' },
  falta_el_dni: { seccion: 'datos_personales', campo: 'dni' },
  dni_no_coincide: { seccion: 'datos_personales', campo: 'dni' },
  especialidad_no_valida: { seccion: 'formacion', campo: 'especialidades' },
  zona_no_valida: { seccion: 'zonas', campo: 'zonas' },
  disponibilidad_no_valida: { seccion: 'disponibilidad', campo: 'disponibilidad' },
  situacion_fiscal_no_valida: { seccion: 'situacion_fiscal', campo: 'situacion_fiscal' },
  experiencia_clinica_no_valida: { seccion: 'experiencia_clinica', campo: null },
  honorario_no_valido: { seccion: 'disponibilidad', campo: 'honorario_pretendido' },
};

// Las reglas de la tabla que no son de un disparador sino del esquema: se reconocen por su nombre,
// que viene en el mensaje del error, y se contestan con el código del motor de formularios.
const RESTRICCIONES_DE_LA_BASE = [
  { nombre: 'postulaciones_con_especialidades', seccion: 'formacion', campo: 'especialidades', motivo: 'falta_un_dato_obligatorio' },
  { nombre: 'postulaciones_con_zonas', seccion: 'zonas', campo: 'zonas', motivo: 'falta_un_dato_obligatorio' },
  { nombre: 'postulaciones_con_disponibilidad', seccion: 'disponibilidad', campo: 'disponibilidad', motivo: 'falta_un_dato_obligatorio' },
  { nombre: 'postulaciones_distancia_positiva', seccion: 'zonas', campo: 'distancia_maxima_km', motivo: 'numero_no_valido' },
  { nombre: 'postulaciones_honorario_positivo', seccion: 'disponibilidad', campo: 'honorario_pretendido', motivo: 'importe_no_valido' },
  { nombre: 'postulaciones_nacionalidad_fkey', seccion: 'datos_personales', campo: 'nacionalidad', motivo: 'opcion_fuera_de_la_lista' },
  { nombre: 'postulaciones_documento_pais_fkey', seccion: 'datos_personales', campo: 'documento_pais', motivo: 'opcion_fuera_de_la_lista' },
  { nombre: 'postulaciones_textos_acotados', seccion: null, campo: null, motivo: 'texto_demasiado_largo' },
];

/** El casillero al que corresponde un rechazo de la base, o nulo si es una falla del sistema. */
export function rechazoDeLaBase(error) {
  const mensaje = String(error?.message ?? '');
  const delDisparador = RECHAZOS_DE_LA_BASE[mensaje.trim()];
  if (delDisparador) return { ...delDisparador, indice: 0, motivo: mensaje.trim() };
  const restriccion = RESTRICCIONES_DE_LA_BASE.find((r) => mensaje.includes(r.nombre));
  if (restriccion) return { seccion: restriccion.seccion, indice: 0, campo: restriccion.campo, motivo: restriccion.motivo };
  return null;
}

function contestarCampos(res, campos, estado = 400, motivo = 'formulario_incompleto') {
  return res.status(estado).json({ error: motivo, motivo, campos });
}

const recibirFoto = multer({
  storage: enMemoriaSiEsDelTipo(),
  limits: { fileSize: TAMANO_MAXIMO_DE_FOTO, files: 1, fields: 10, fieldSize: 200 * 1024 },
  fileFilter(req, file, cb) {
    if (file.fieldname !== 'foto' || !TIPOS_DE_FOTO.includes(file.mimetype)) {
      req.fotoRechazada = true;
      return cb(null, false);
    }
    return cb(null, true);
  },
}).single('foto');

const CAMPO_DE_LA_FOTO = { seccion: 'datos_personales', indice: 0, campo: 'foto' };

function leerFoto(req, res, next) {
  recibirFoto(req, res, (error) => {
    if (!error) return next();
    if (error.code === 'LIMIT_FILE_SIZE') {
      return contestarCampos(res, [{ ...CAMPO_DE_LA_FOTO, motivo: 'archivo_demasiado_grande' }], 413, 'archivo_demasiado_grande');
    }
    if (error.motivo === 'archivo_ilegible') {
      return contestarCampos(res, [{ ...CAMPO_DE_LA_FOTO, motivo: 'formato_de_archivo_no_admitido' }]);
    }
    console.error('postulacionPublica: el pedido con archivo no se pudo leer:', error.code ?? error.message);
    return res.status(400).json({ error: 'faltan_datos', motivo: 'faltan_datos' });
  });
}

const topeDePostulaciones = topeDePedidosPublicos({
  nombre: 'postulacion_publica',
  variable: 'TOPE_POSTULACIONES_POR_HORA',
  porOmision: 10,
  ventanaMs: 60 * 60 * 1000,
});

/** Lo que se pide de la Prestadora para armar la definición: el país, para los catálogos. */
async function paisDeLaPrestadora(db, prestadoraId) {
  const { data, error } = await db.from('prestadoras').select('pais').eq('id', prestadoraId).maybeSingle();
  if (error) throw error;
  return data?.pais ?? null;
}

/** La definición con las opciones de cada lista adentro de su casillero. */
function definicionConOpciones(declaracion, opciones) {
  return {
    clave: declaracion.clave,
    titulo: declaracion.titulo,
    del_producto: declaracion.del_producto,
    secciones: declaracion.secciones.map((seccion) => ({
      clave: seccion.clave,
      titulo: seccion.titulo,
      repetible: seccion.repetible,
      maximo_repeticiones: seccion.maximo_repeticiones,
      obligatoria_cuando: seccion.obligatoria_cuando,
      campos: seccion.campos.map((campo) => ({
        clave: campo.clave,
        tipo: campo.tipo,
        etiqueta: campo.etiqueta,
        obligatorio: campo.obligatorio,
        obligatorio_si: campo.obligatorio_si,
        no_obligatorio_si: campo.no_obligatorio_si,
        repetible: seccion.repetible,
        maximo: campo.maximo,
        formatos: campo.formatos,
        ...(campo.lista_de_opciones
          ? { lista_de_opciones: campo.lista_de_opciones, opciones: opciones[campo.lista_de_opciones] ?? [] }
          : {}),
      })),
    })),
  };
}

// Sin reclutamiento contratado, la puerta de la postulación no existe para esa Prestadora.
const conReclutamiento = exigirFuncion(claveDeFuncion('reclutamiento.habilitado'));

postulacionPublicaRouter.get('/', resolverPrestadoraPublica, conReclutamiento, async (req, res) => {
  const prestadoraId = req.prestadoraPublica.prestadora_id;
  try {
    const definicion = await enLaPrestadora(prestadoraId, TRABAJO, async (db) => {
      const declaracion = await declaracionDeFormulario(FORMULARIO, prestadoraId, db);
      const opciones = await opcionesDeLasListas(declaracion, prestadoraId, db);
      return definicionConOpciones(declaracion, opciones);
    });
    res.json({ formulario: definicion, idiomas: IDIOMAS_SOPORTADOS });
  } catch (error) {
    responderError(res, error);
  }
});

/** La respuesta al formulario, venga como JSON o como campo de texto de un envío con archivo. */
function respuestaDelPedido(cuerpo) {
  const cruda = cuerpo?.respuesta;
  if (cruda && typeof cruda === 'object' && !Array.isArray(cruda)) return cruda;
  if (typeof cruda === 'string') {
    try {
      const leida = JSON.parse(cruda);
      if (leida && typeof leida === 'object' && !Array.isArray(leida)) return leida;
    } catch {
      return null;
    }
  }
  return null;
}

function textoAcotado(valor, largo) {
  if (typeof valor !== 'string') return null;
  const limpio = valor.trim();
  return limpio ? limpio.slice(0, largo) : null;
}

function texto(valor) {
  if (valor === null || valor === undefined) return null;
  const limpio = String(valor).trim();
  return limpio || null;
}

function lista(valor) {
  if (Array.isArray(valor)) return valor.map(String);
  return valor === null || valor === undefined || valor === '' ? [] : [String(valor)];
}

/** Lo que dice el contexto de las condiciones: la opción elegida en cada lista de un solo valor. */
function contextoDeLasListas(declaracion, respuesta, opciones) {
  const contexto = {};
  for (const seccion of declaracion.secciones) {
    if (seccion.repetible) continue;
    const bloque = respuesta?.[seccion.clave];
    if (!bloque || typeof bloque !== 'object') continue;
    for (const campo of seccion.campos) {
      if (campo.tipo !== 'lista' || !campo.lista_de_opciones) continue;
      const elegida = (opciones[campo.lista_de_opciones] ?? []).find((o) => String(o.valor) === String(bloque[campo.clave]));
      if (elegida) contexto[campo.clave] = elegida;
    }
  }
  return contexto;
}

/** Los textos que la base acota y vienen más largos. */
function textosDemasiadoLargos(respuesta) {
  return LARGOS_DE_LA_BASE
    .filter(({ seccion, campo, maximo }) => {
      const valor = respuesta?.[seccion]?.[campo];
      return typeof valor === 'string' && valor.trim().length > maximo;
    })
    .map(({ seccion, campo }) => ({ seccion, indice: 0, campo, motivo: 'texto_demasiado_largo' }));
}

/** La distancia máxima, como número positivo, o nulo si no se cargó. Indefinido si está mal escrita. */
function distanciaMaxima(valor) {
  const escrito = texto(valor);
  if (escrito === null) return null;
  const numero = Number(escrito.replace(',', '.'));
  return Number.isFinite(numero) && numero > 0 ? numero : undefined;
}

// Un importe escrito: cifras, y si lleva decimales, una coma o un punto con una o dos cifras detrás.
// Sin separador de miles: «15.000» se rechaza en vez de leerse como quince.
const IMPORTE_ESCRITO = /^\d+(?:[.,]\d{1,2})?$/;

/** Un importe mayor que cero, o nulo si no se cargó. Indefinido si no es un importe válido. */
function importe(valor) {
  if (valor === null || valor === undefined || valor === '') return null;
  if (typeof valor === 'number') return Number.isFinite(valor) && valor > 0 ? valor : undefined;
  if (typeof valor !== 'string') return undefined;
  const escrito = valor.trim();
  if (escrito === '') return null;
  if (!IMPORTE_ESCRITO.test(escrito)) return undefined;
  const numero = Number(escrito.replace(',', '.'));
  return numero > 0 ? numero : undefined;
}

/** Lo controlado, en las columnas de la postulación. */
function filaDeLaPostulacion(limpia, { prestadoraId, canal, campana, idioma, foto }) {
  const personales = limpia.datos_personales ?? {};
  const experienciaClinica = [...new Set(LISTAS_DE_EXPERIENCIA_CLINICA.flatMap((clave) => lista(limpia.experiencia_clinica?.[clave])))];
  return {
    id: randomUUID(),
    prestadora_id: prestadoraId,
    nombre: texto(personales.nombre),
    apellido: texto(personales.apellido),
    documento_tipo: texto(personales.documento_tipo),
    documento_numero: texto(personales.documento_numero),
    documento_pais: texto(personales.documento_pais),
    dni: texto(personales.dni),
    genero: texto(personales.genero),
    fecha_nacimiento: texto(personales.fecha_nacimiento),
    nacionalidad: texto(personales.nacionalidad),
    telefono: texto(personales.telefono),
    email: texto(personales.email),
    domicilio: texto(personales.domicilio),
    localidad: texto(personales.localidad),
    cuil: texto(personales.cuil),
    foto_perfil_url: foto,
    situacion_fiscal: texto(limpia.situacion_fiscal?.situacion_fiscal),
    obra_social: texto(limpia.situacion_fiscal?.obra_social),
    especialidades: lista(limpia.formacion?.especialidades),
    estudios: Array.isArray(limpia.estudios) ? limpia.estudios : [],
    experiencia_laboral: Array.isArray(limpia.experiencia_laboral) ? limpia.experiencia_laboral : [],
    referencias_laborales: Array.isArray(limpia.referencias) ? limpia.referencias : [],
    experiencia_clinica: experienciaClinica,
    zonas: lista(limpia.zonas?.zonas),
    distancia_maxima_km: distanciaMaxima(limpia.zonas?.distancia_maxima_km) ?? null,
    disponibilidad: lista(limpia.disponibilidad?.disponibilidad),
    disponible_urgencias: limpia.disponibilidad?.disponible_urgencias === true,
    disponible_con_retiro: limpia.disponibilidad?.disponible_con_retiro === true,
    disponible_sin_retiro: limpia.disponibilidad?.disponible_sin_retiro === true,
    honorario_pretendido: importe(limpia.disponibilidad?.honorario_pretendido) ?? null,
    mensaje: texto(limpia.disponibilidad?.mensaje),
    canal,
    campana,
    idioma,
  };
}

postulacionPublicaRouter.post('/', resolverPrestadoraPublica, conReclutamiento, topeDePostulaciones, leerFoto, async (req, res) => {
  const prestadoraId = req.prestadoraPublica.prestadora_id;

  if (req.fotoRechazada) {
    return contestarCampos(res, [{ ...CAMPO_DE_LA_FOTO, motivo: 'formato_de_archivo_no_admitido' }]);
  }

  const respuesta = respuestaDelPedido(req.body);
  if (!respuesta) return res.status(400).json({ error: 'faltan_datos', motivo: 'faltan_datos' });

  // La foto sale sólo del archivo que llegó: un valor escrito a mano en el formulario no la reemplaza.
  const personales = respuesta.datos_personales && typeof respuesta.datos_personales === 'object'
    ? { ...respuesta.datos_personales }
    : {};
  delete personales.foto;
  if (req.file) personales.foto = { nombre: `foto.${extensionDeArchivo(req.file.mimetype)}` };
  respuesta.datos_personales = personales;

  const canal = textoAcotado(req.body?.canal, LARGO_DEL_CANAL) ?? CANAL_POR_OMISION;
  const campana = textoAcotado(req.body?.campana, LARGO_DE_LA_CAMPANA);

  try {
    return await enLaPrestadora(prestadoraId, TRABAJO, async (db) => {
      const declaracion = await declaracionDeFormulario(FORMULARIO, prestadoraId, db);
      const opciones = await opcionesDeLasListas(declaracion, prestadoraId, db);
      const opcionesPorLista = Object.fromEntries(
        Object.entries(opciones).map(([clave, lista]) => [clave, lista.map((o) => o.valor)]),
      );

      let limpia;
      try {
        ({ respuesta: limpia } = await validarContraLaDeclaracion(FORMULARIO, respuesta, prestadoraId, {
          db,
          opcionesPorLista,
          contexto: contextoDeLasListas(declaracion, respuesta, opciones),
        }));
      } catch (error) {
        if (error?.motivo !== 'formulario_incompleto') throw error;
        return contestarCampos(res, [
          ...(error.faltantes ?? []),
          ...textosDemasiadoLargos(respuesta),
        ]);
      }

      const malCargados = textosDemasiadoLargos(limpia);
      if (distanciaMaxima(limpia.zonas?.distancia_maxima_km) === undefined) {
        malCargados.push({ seccion: 'zonas', indice: 0, campo: 'distancia_maxima_km', motivo: 'numero_no_valido' });
      }
      if (malCargados.length > 0) return contestarCampos(res, malCargados);

      const edad = await edadMinimaNoAlcanzada(db, prestadoraId, texto(limpia.datos_personales?.fecha_nacimiento));
      if (edad !== null) {
        const motivo = 'edad_minima_no_alcanzada';
        return res.status(400).json({ error: motivo, motivo, datos: { edad } });
      }

      const idioma = IDIOMAS_SOPORTADOS.includes(req.body?.idioma)
        ? req.body.idioma
        : idiomaDePais(await paisDeLaPrestadora(db, prestadoraId));

      let foto = null;
      if (req.file) {
        foto = `${prestadoraId}/${randomUUID()}.${extensionDeArchivo(req.file.mimetype)}`;
        const { error: errorSubida } = await db.storage
          .from(DEPOSITO)
          .upload(foto, req.file.buffer, { contentType: req.file.mimetype, upsert: false });
        if (errorSubida) throw errorSubida;
      }

      // Sin `.select()`: el trabajo de la puerta pública agrega y no lee.
      const { error } = await db
        .from('postulaciones')
        .insert(filaDeLaPostulacion(limpia, { prestadoraId, canal, campana, idioma, foto }));

      if (error) {
        if (foto) {
          const { error: errorAlBorrar } = await db.storage.from(DEPOSITO).remove([foto]);
          if (errorAlBorrar) console.error('postulacionPublica: la foto de una postulación rechazada quedó en el depósito:', errorAlBorrar.message);
        }
        const rechazo = rechazoDeLaBase(error);
        if (rechazo) {
          console.warn('postulacionPublica: la base rechazó la postulación:', rechazo.motivo);
          return contestarCampos(res, [rechazo]);
        }
        throw error;
      }

      return res.status(201).json({ ok: true });
    });
  } catch (error) {
    return responderError(res, error);
  }
});
