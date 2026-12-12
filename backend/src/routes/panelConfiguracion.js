import { Router } from 'express';
import multer from 'multer';
import { requiereRolPanel } from '../middleware/requiereRolPanel.js';
import { exigirOrganizacionActiva } from '../middleware/alcancePrestadora.js';
import { exigirFuncion, funcionHabilitada } from '../middleware/exigirFuncion.js';
import { claveDeFuncion } from '../config/codigoEnCeltaTech.js';
import { clienteDelPedido, enLaPrestadora } from '../db/connection.js';
import { accionesDePermisos } from '../utils/permisos.js';
import { exigirAdministracion, exigirAdminDePrestadora } from '../middleware/exigirAdministracion.js';
import { ErrorConMotivo, responderError } from '../utils/errorConMotivo.js';
import { extensionDeArchivo } from '../utils/archivosSubidos.js';
import {
  DEPOSITO_DE_LOGOS_PARA_IMPRESION,
  TAMANO_MAXIMO_DEL_LOGO_PARA_IMPRESION,
  TIPOS_DE_LOGO_PARA_IMPRESION,
  enlaceDelLogoParaImpresion,
} from '../utils/logoParaImpresion.js';
import { prestadoraVisible, prestadoraVisibleOContestar } from '../utils/prestadoraVisible.js';
import { CLAVES_DE_LAS_CONDICIONES, condicionesDe, condicionesQueSePuedenGuardar } from '../utils/condicionesDelCliente.js';
import { personasDelPanel, responsableDelReclutamiento } from '../utils/responsableDelReclutamiento.js';
import {
  ACCION_BORRADO_DE_DATOS,
  ACCION_CAMBIO_DE_MONEDA,
  ACCION_CAMBIO_DE_PERMISOS,
  ACCION_MODIFICACION_CRITICA,
  registrarActividad,
} from '../utils/registroDeActividad.js';
import { mensajeDelCatalogo, mezclarMensajesConCatalogo, sePuedeApagar, VALORES_POR_DEFECTO_MENSAJE } from '../utils/catalogoAvisos.js';
import { cosaDelCatalogo, mezclarVisibilidadConCatalogo } from '../utils/catalogoVisibilidad.js';
import { mensajeDeTextoQueSeGuarda } from '../utils/viaMensajeDeTexto.js';
import { USO, estadoDelErrorDeSecreto, guardarSecretoDeTercero, secretosCargados } from '../utils/secretosDeTerceros.js';
import { hayProveedorDeMensajeDeTexto, proveedorDeMensajeDeTexto } from '../utils/mensajeDeTexto.js';
import { LIMITES_ALERTAS_IA, VALORES_POR_DEFECTO_ALERTAS_IA } from '../utils/revisarAlertasIA.js';
import { validarUmbralesPremura, validarMinutosEmergencia } from '../utils/umbralesPremura.js';
import { MINUTOS_QUE_SE_PUEDEN_TOCAR } from '../utils/ordenDeLaEscalada.js';
import { MINUTOS_DE_INACTIVIDAD, minutosValidos } from '../utils/cierrePorInactividad.js';
import { MINUTOS_DE_ACCESO_DE_EMERGENCIA, minutosDeAccesoDeEmergenciaValidos } from '../utils/duracionDelAccesoDeEmergencia.js';
import {
  PERFIL_POR_DEFECTO,
  pesosYTopesDe,
  revisarCambios,
  soloLoQueCorreDelPerfil,
} from '../utils/perfilesDeCandidatos.js';
import {
  reglaDeEquipoDe,
  revisarRegla,
  soloLoQueCorreDeLaRegla,
} from '../utils/equipoDelServicio.js';
// Con alias porque las tres funciones de configuración se llaman igual en los dos archivos: el
// molde es el mismo a propósito, y renombrarlas en el original para que no choquen acá escondería
// que son la misma clase de cosa.
import {
  reglaDeAvisoDe,
  revisarRegla as revisarReglaDeAviso,
  soloLoQueCorreDeLaRegla as soloLoQueCorreDelAviso,
} from '../utils/avisoDeAusencia.js';
import {
  reglaDelIncidenteDe,
  revisarRegla as revisarReglaDelIncidente,
  soloLoQueCorreDeLaRegla as soloLoQueCorreDelIncidente,
} from '../utils/incidenteTurnoGuardiaSinCubrir.js';
import {
  reglaDeLaTomaDe,
  revisarRegla as revisarReglaDeLaToma,
  soloLoQueCorreDeLaRegla as soloLoQueCorreDeLaToma,
} from '../utils/alarmasTomadas.js';
import { darDeAltaEnMeta, traerEstadosDeMeta } from '../utils/plantillasWhatsapp.js';
import { redactarPlantillaWhatsapp, corregirPlantillaWhatsapp } from '../utils/iaPlantillasWhatsapp.js';
import { buscarLugares, listarProvincias } from '../geocodificacion/index.js';
import { agregarLugar, lugaresDeLaPrestadora, paisDeLaPrestadora } from '../utils/catalogoDeLugares.js';
import {
  baseQueSePuedeGuardar,
  inscripcionGuardada,
  inscripcionHecha,
  responsableQueSePuedeGuardar,
  tramiteDelPais,
} from '../utils/inscripcionDeLasBasesDeDatos.js';
import { idiomaDeLaPrestadora } from '../i18n/idiomaDeLaPrestadora.js';
import { IDIOMAS_SOPORTADOS } from '../i18n/idiomas.js';
import { direccionDeEnvioDe, esDireccionDeCorreo } from '../utils/email.js';
import {
  apuntarReenvioDeRespuestas,
  hayReenvioConfigurado,
  respuestasConfirmadas,
} from '../utils/reenvioDeRespuestas.js';
import { LIMITES_PREAVISO_TURNO_GUARDIA, LIMITES_RECORDATORIO_REPORTE, LIMITES_INSISTENCIA_REPORTE } from '../utils/revisarRecordatoriosPush.js';
import { LIMITES_CONFIRMACION_PREVIA, MINUTOS_CONFIRMACION_PREVIA } from '../utils/confirmacionPrevia.js';
import { ajusteDelPagoDe, ajusteDelPagoQueSePuedeGuardar } from '../utils/ajusteDelPagoPorIndice.js';
import {
  LARGO_MINIMO_DEL_SECRETO_DEL_AVISO,
  entregaLaFactura,
  plazoQueSePuedeGuardar,
  sigueLaCobranza,
} from '../utils/facturacionDeClientes.js';
import { METROS_TOLERANCIA_POR_OMISION, MINUTOS_TOLERANCIA_POR_OMISION } from '../utils/toleranciaCheckin.js';
import {
  SEGUNDOS_EN_PANTALLA_POR_OMISION,
  SEGUNDOS_EN_PANTALLA_MINIMO,
  SEGUNDOS_EN_PANTALLA_MAXIMO,
} from '../utils/comprobacionDePresencia.js';
import { cuerpoVigente } from '../utils/consentimientoPagador.js';
import { IDIOMA_DEL_DOCUMENTO, MARCADORES } from '../utils/documentoConsentimientoPagador.js';
import { textosDeFabrica } from '../utils/textosDeFabrica.js';
import {
  IDIOMAS_DEL_TEXTO as IDIOMAS_DEL_TEXTO_DE_MEDICACION,
  MARCADORES as MARCADORES_DE_MEDICACION,
  cuerpoVigente as cuerpoDeMedicacionVigente,
  pideLaFirma as pideLaFirmaDeLaMedicacion,
} from '../utils/consentimientoMedicacion.js';

export const panelConfiguracionRouter = Router();

// Módulo 8 (Configuración) es a nivel de toda la empresa — Coordinador no entra acá,
// solo Admin/Superadmin (misma restricción que precios y escalas legales).
const soloAdministracion = exigirAdministracion('Solo Admin o Superadmin puede editar la configuración');

// El corte por "no hay Organización activa" lo pone exigirOrganizacionActiva, compartido con el
// resto de los routers (CLAUDE.md §7.12) — antes esta misma condición estaba escrita acá a mano.
panelConfiguracionRouter.use(requiereRolPanel, soloAdministracion, exigirOrganizacionActiva);

// La configuración general queda abierta para toda Prestadora. Lo que configura una función
// contratada se cierra con esa función: apagada, no hay nada que configurar. Va ruta por ruta.
const conReclutamiento = exigirFuncion(claveDeFuncion('reclutamiento.habilitado'));
const conWhatsapp = exigirFuncion(claveDeFuncion('whatsapp.habilitado'));
const conPlantillasConIa = exigirFuncion(claveDeFuncion('whatsapp.plantillas_con_ia'));
const conUbicacion = exigirFuncion(claveDeFuncion('directa.ubicacion'));
const conCheckIn = exigirFuncion(claveDeFuncion('directa.check_in'));
const CLAVE_SALIDA_CON_EL_PACIENTE = claveDeFuncion('directa.salida_con_el_paciente');
const CLAVE_AUSENCIA_AUTOMATICA = claveDeFuncion('directa.ausente_sin_relevo');

// CON LA CREDENCIAL DE QUIEN PIDE. Lo de esta ruta entra a la base con `clienteDelPedido(req)`, no
// con la llave maestra: la base sabe quién pide y le contesta sólo lo de su Prestadora. Por eso las
// consultas no llevan el filtro de la Prestadora de la sesión, y la Prestadora con la que nace una
// fila nueva es la que la base ya dejó ver (`prestadoraVisible`), no un dato de la sesión ni del
// pedido.
//
// Lo que la base no le deja hacer a la Administración de la Prestadora (cambiar su fila de
// `prestadoras`, escribir la forma de pago de los Asistentes, las conexiones con software externo),
// las funciones que guardan secretos o reordenan, y la lista de Coordinadores, que sale de
// `usuarios`, van con el trabajo de la Prestadora, que alcanza sólo esa.

// --- Datos de la Prestadora ---
//
// Salen de dos tablas. Los canales de contacto viven en `configuracion_prestadora`. El nombre con
// el que opera —el nombre de fantasía— y el logo viven en `prestadoras`, porque son la marca que
// leen las aplicaciones, los correos y los avisos (`utils/marcaPrestadora.js`), y se guardan una
// sola vez. La razón social, el número fiscal y el país no se cambian desde acá: son datos del
// contrato y los informa CeltaTech en el alta (`CLAUDE.md` §1).
//
// El nombre viaja como `nombre` aunque la columna se llame `nombre_fantasia`: es el nombre que el
// Panel muestra en su encabezado.
panelConfiguracionRouter.get('/empresa', async (req, res) => {
  const db = clienteDelPedido(req);
  const [{ data, error }, { data: prestadora, error: errorPrestadora }] = await Promise.all([
    db.from('configuracion_prestadora').select('*').single(),
    db.from('prestadoras').select('nombre_fantasia, logo_url, logo_impresion_ruta').single(),
  ]);
  if (error || errorPrestadora) return responderError(res, error || errorPrestadora);
  // El logo para impresión vive en un depósito privado: viaja con enlace temporal, para verlo.
  let logoImpresionUrl = null;
  try {
    logoImpresionUrl = await enlaceDelLogoParaImpresion(db, prestadora.logo_impresion_ruta);
  } catch (errorDelEnlace) {
    return responderError(res, errorDelEnlace);
  }
  res.json({
    empresa: {
      ...data,
      nombre: prestadora.nombre_fantasia,
      logo_url: prestadora.logo_url,
      logo_impresion_url: logoImpresionUrl,
    },
  });
});

panelConfiguracionRouter.patch('/empresa', async (req, res) => {
  try {
    // `dominio` no entra acá aunque venga en el pedido: es el código de esta Prestadora, lo elige
    // CeltaTech al darla de alta y no cambia nunca (`utils/direccionDeLaPrestadora.js`). Cambiarlo
    // dejaría sin entrar a toda su coordinación, que lo lleva en el nombre de usuario. La base lo
    // impide igual, con un disparador.
    const { telefono, telefono_emergencias, whatsapp_numero, email, zona_cobertura_texto } = req.body;
    const nombre = String(req.body?.nombre ?? '').trim();
    if (!nombre) {
      return responderError(res, new ErrorConMotivo('faltan_datos', 'datos de la Prestadora sin nombre de fantasía'));
    }

    const db = clienteDelPedido(req);
    const { data: antes } = await db.from('prestadoras').select('id, nombre_fantasia').maybeSingle();
    if (!antes) return responderError(res, new ErrorConMotivo('no_encontrado', 'la base no deja ver la Prestadora de quien pide'));

    // A diferencia de los datos que viven en `prestadoras`, esta fila puede no existir: se crea
    // en el alta y una Prestadora dada de alta a mano puede quedarse sin ella. Sin esta
    // comprobación, la pantalla de Configuración guarda, dice que guardó, y al recargar está todo
    // como antes. El filtro nombra la fila que se cambia —la base no acepta un cambio sin
    // ninguno—; que sea de quien pide lo decide ella.
    const { data, error } = await db
      .from('configuracion_prestadora')
      .update({ telefono, telefono_emergencias, whatsapp_numero, email, zona_cobertura_texto, updated_at: new Date().toISOString() })
      .eq('prestadora_id', antes.id)
      .select('prestadora_id');
    if (error) throw error;
    if (!data?.length) return res.status(404).json({ error: 'Esta Prestadora todavía no tiene configuración cargada' });

    if (nombre !== antes.nombre_fantasia) {
      // Con el trabajo de la Prestadora: la base sólo le deja cambiar `prestadoras` al Superadmin.
      // La fila que se cambia es la que la base acaba de dejar ver con la credencial de quien pide.
      const { error: errorNombre } = await enLaPrestadora(antes.id, 'cambio del nombre de fantasía', (dbDelTrabajo) =>
        dbDelTrabajo.from('prestadoras').update({ nombre_fantasia: nombre }).eq('id', antes.id));
      if (errorNombre) throw errorNombre;
      // Es el nombre que ven todos sus Clientes y Asistentes: queda registrado quién lo cambió.
      await registrarActividad(req.usuarioPanel, ACCION_MODIFICACION_CRITICA, {
        tablaAfectada: 'prestadoras',
        registroId: antes.id,
        camposCambiados: ['nombre_fantasia'],
      });
    }
    res.json({ ok: true });
  } catch (error) {
    responderError(res, error);
  }
});

// --- El logo de la Prestadora ---
//
// Vive en el depósito `marca-prestadoras`, en la carpeta de la Prestadora, y se lee con dirección
// pública: lo pone ella para que se vea en todos los lugares donde el producto pone su marca
// (`celtatech/CLAUDE.md` §6). Escribirlo sólo puede su Administración, en su carpeta: lo hace
// cumplir el depósito, y por eso la subida va con la credencial de quien pide.
//
// El depósito no tiene tope de tamaño ni de tipo, así que los dos se comprueban acá. SVG no
// entra: es un archivo que puede llevar programas adentro, y se sirve con dirección pública.
const DEPOSITO_DE_MARCA = 'marca-prestadoras';
const TIPOS_DE_LOGO = ['image/png', 'image/jpeg', 'image/webp'];
const TAMANO_MAXIMO_DEL_LOGO = 2 * 1024 * 1024; // 2 MB

const subidaDelLogo = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: TAMANO_MAXIMO_DEL_LOGO, files: 1 },
  fileFilter(req, file, cb) {
    cb(null, TIPOS_DE_LOGO.includes(file.mimetype));
  },
}).single('logo');

// Saca los archivos que haya en la carpeta: un logo nuevo puede tener otra extensión que el
// anterior, y el anterior no puede quedar suelto.
async function borrarLogosDeLaCarpeta(db, prestadoraId) {
  const { data: archivos, error } = await db.storage.from(DEPOSITO_DE_MARCA).list(prestadoraId);
  if (error) throw error;
  const rutas = (archivos ?? []).filter((a) => a.name?.startsWith('logo.')).map((a) => `${prestadoraId}/${a.name}`);
  if (!rutas.length) return;
  const { error: errorAlBorrar } = await db.storage.from(DEPOSITO_DE_MARCA).remove(rutas);
  if (errorAlBorrar) throw errorAlBorrar;
}

async function anotarLogo(req, prestadoraId, logoUrl) {
  const { error } = await enLaPrestadora(prestadoraId, 'cambio del logo', (dbDelTrabajo) =>
    dbDelTrabajo.from('prestadoras').update({ logo_url: logoUrl }).eq('id', prestadoraId));
  if (error) throw error;
  await registrarActividad(req.usuarioPanel, ACCION_MODIFICACION_CRITICA, {
    tablaAfectada: 'prestadoras',
    registroId: prestadoraId,
    camposCambiados: ['logo_url'],
  });
}

panelConfiguracionRouter.put('/empresa/logo', (req, res) => {
  subidaDelLogo(req, res, async (errorDeSubida) => {
    try {
      if (errorDeSubida || !req.file) {
        return responderError(res, new ErrorConMotivo('logo_invalido', errorDeSubida?.message ?? 'logo sin imagen o de otro tipo'));
      }
      const db = clienteDelPedido(req);
      const prestadoraId = await prestadoraVisibleOContestar(db, res);
      if (!prestadoraId) return;

      await borrarLogosDeLaCarpeta(db, prestadoraId);
      const ruta = `${prestadoraId}/logo.${extensionDeArchivo(req.file.mimetype)}`;
      const { error: errorAlSubir } = await db.storage
        .from(DEPOSITO_DE_MARCA)
        .upload(ruta, req.file.buffer, { contentType: req.file.mimetype, upsert: true });
      if (errorAlSubir) throw errorAlSubir;

      // La dirección lleva el momento de la subida: es siempre el mismo archivo, y sin eso el
      // navegador y el teléfono seguirían mostrando el logo anterior que ya tienen guardado.
      const { data: publica } = db.storage.from(DEPOSITO_DE_MARCA).getPublicUrl(ruta);
      const logoUrl = `${publica.publicUrl}?v=${Date.now()}`;
      await anotarLogo(req, prestadoraId, logoUrl);
      res.json({ logo_url: logoUrl });
    } catch (error) {
      responderError(res, error);
    }
  });
});

panelConfiguracionRouter.delete('/empresa/logo', async (req, res) => {
  try {
    const db = clienteDelPedido(req);
    const prestadoraId = await prestadoraVisibleOContestar(db, res);
    if (!prestadoraId) return;
    await borrarLogosDeLaCarpeta(db, prestadoraId);
    await anotarLogo(req, prestadoraId, null);
    res.json({ logo_url: null });
  } catch (error) {
    responderError(res, error);
  }
});

// --- El logo para impresión ---
//
// El que va en los documentos que se imprimen: presupuestos, facturas, correspondencia. Acepta PNG
// o JPG, y vive en el depósito privado `logos-para-impresion`, en la carpeta de la Prestadora.
// Qué logo lleva cada documento lo decide `utils/logoParaImpresion.js`. Escribirlo sólo puede su
// Administración, en su carpeta: lo hace cumplir el depósito.
const subidaDelLogoParaImpresion = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: TAMANO_MAXIMO_DEL_LOGO_PARA_IMPRESION, files: 1 },
  fileFilter(req, file, cb) {
    cb(null, TIPOS_DE_LOGO_PARA_IMPRESION.includes(file.mimetype));
  },
}).single('logo');

async function borrarLogosParaImpresion(db, prestadoraId) {
  const deposito = db.storage.from(DEPOSITO_DE_LOGOS_PARA_IMPRESION);
  const { data: archivos, error } = await deposito.list(prestadoraId);
  if (error) throw error;
  const rutas = (archivos ?? []).filter((a) => a.name?.startsWith('logo.')).map((a) => `${prestadoraId}/${a.name}`);
  if (!rutas.length) return;
  const { error: errorAlBorrar } = await deposito.remove(rutas);
  if (errorAlBorrar) throw errorAlBorrar;
}

async function anotarLogoParaImpresion(req, prestadoraId, ruta) {
  const { error } = await enLaPrestadora(prestadoraId, 'cambio del logo para impresión', (dbDelTrabajo) =>
    dbDelTrabajo.from('prestadoras').update({ logo_impresion_ruta: ruta }).eq('id', prestadoraId));
  if (error) throw error;
  await registrarActividad(req.usuarioPanel, ACCION_MODIFICACION_CRITICA, {
    tablaAfectada: 'prestadoras',
    registroId: prestadoraId,
    camposCambiados: ['logo_impresion_ruta'],
  });
}

panelConfiguracionRouter.put('/empresa/logo-impresion', (req, res) => {
  subidaDelLogoParaImpresion(req, res, async (errorDeSubida) => {
    try {
      if (errorDeSubida || !req.file) {
        return responderError(res, new ErrorConMotivo('logo_para_impresion_invalido', errorDeSubida?.message ?? 'logo sin imagen o de otro tipo'));
      }
      const db = clienteDelPedido(req);
      const prestadoraId = await prestadoraVisibleOContestar(db, res);
      if (!prestadoraId) return;

      await borrarLogosParaImpresion(db, prestadoraId);
      const ruta = `${prestadoraId}/logo.${extensionDeArchivo(req.file.mimetype)}`;
      const { error: errorAlSubir } = await db.storage
        .from(DEPOSITO_DE_LOGOS_PARA_IMPRESION)
        .upload(ruta, req.file.buffer, { contentType: req.file.mimetype, upsert: true });
      if (errorAlSubir) throw errorAlSubir;

      await anotarLogoParaImpresion(req, prestadoraId, ruta);
      res.json({ logo_impresion_url: await enlaceDelLogoParaImpresion(db, ruta) });
    } catch (error) {
      responderError(res, error);
    }
  });
});

panelConfiguracionRouter.delete('/empresa/logo-impresion', async (req, res) => {
  try {
    const db = clienteDelPedido(req);
    const prestadoraId = await prestadoraVisibleOContestar(db, res);
    if (!prestadoraId) return;
    await borrarLogosParaImpresion(db, prestadoraId);
    await anotarLogoParaImpresion(req, prestadoraId, null);
    res.json({ logo_impresion_url: null });
  } catch (error) {
    responderError(res, error);
  }
});

// --- La moneda en la que trabaja esta Prestadora ---
//
// El dato vive en `prestadoras.moneda` y nace del país que se eligió al darla de alta. Desde
// acá se cambia, que es lo que la columna venía prometiendo desde que se escribió
// (lo dice el comentario de `prestadoras.moneda` en la base) y todavía no tenía
// pantalla.
//
// QUÉ ALCANZA EL CAMBIO. Sólo a lo que se cargue de acá en adelante: cada importe ya guardado
// lleva su propia columna `moneda`, completada por el disparador el día que se insertó, y esa
// no se toca. Un importe anotado en pesos sigue siendo en pesos aunque la Prestadora pase a
// trabajar en otra moneda, que es justamente para lo que se guarda al lado de cada cifra.
// Careonys no convierte importes ni guarda cotizaciones (`CLAUDE.md` §6).
//
// DE DÓNDE SALE LA LISTA. Del catálogo `monedas_por_pais`, que es el mismo del que sale la
// moneda al dar de alta una Prestadora. No está escrita en la pantalla ni acá: se amplía
// agregándole una fila al catálogo.

// Las monedas que el producto conoce, sin repetir y en orden. Un solo punto de verdad para las
// dos rutas de abajo: la que muestra la lista y la que comprueba lo que se eligió.
async function monedasDelCatalogo(db) {
  const { data, error } = await db.from('monedas_por_pais').select('moneda');
  if (error) throw error;
  return [...new Set((data ?? []).map((fila) => fila.moneda))].sort();
}

panelConfiguracionRouter.get('/moneda', async (req, res) => {
  try {
    const db = clienteDelPedido(req);
    const { data, error } = await db
      .from('prestadoras')
      .select('moneda')
      .single();
    if (error) throw error;

    const monedas = await monedasDelCatalogo(db);

    // La que está guardada va en la lista aunque el catálogo ya no la tenga: si no, la pantalla
    // mostraría el casillero vacío y el primer guardado cambiaría la moneda sin que nadie lo
    // pidiera.
    if (data.moneda && !monedas.includes(data.moneda)) monedas.push(data.moneda);

    res.json({ moneda: data.moneda, monedas: monedas.sort() });
  } catch (error) {
    responderError(res, error);
  }
});

panelConfiguracionRouter.patch('/moneda', async (req, res) => {
  try {
    const moneda = String(req.body?.moneda ?? '').trim().toUpperCase();
    if (!moneda) {
      return responderError(res, new ErrorConMotivo('faltan_datos', 'cambio de moneda sin moneda'));
    }

    // Se comprueba contra el catálogo antes de escribir. Sin esto, una moneda inventada la
    // rechazaría el dominio `moneda_iso` de la base, y ese error nombra el dominio y la columna.
    const db = clienteDelPedido(req);
    const monedas = await monedasDelCatalogo(db);
    if (!monedas.includes(moneda)) {
      return responderError(res, new ErrorConMotivo('moneda_desconocida', `moneda ${moneda} fuera del catálogo`));
    }

    // Cuál era la moneda antes, leída antes de pisarla: sin esto el registro puede decir que se
    // cambió la moneda pero no de cuál a cuál, y la mitad de «qué cambió» se pierde.
    const { data: antes } = await db
      .from('prestadoras')
      .select('id, moneda')
      .maybeSingle();
    if (!antes) return responderError(res, new ErrorConMotivo('no_encontrado', 'la base no deja ver la Prestadora de quien pide'));

    // Con el trabajo de la Prestadora: la base sólo le deja cambiar `prestadoras` al Superadmin, y
    // la moneda la cambia la Administración de la Prestadora. La fila que se cambia es la que la
    // base acaba de dejar ver con la credencial de quien pide.
    const { data, error } = await enLaPrestadora(antes.id, 'cambio de moneda', (dbDelTrabajo) =>
      dbDelTrabajo.from('prestadoras').update({ moneda }).eq('id', antes.id).select('moneda')
    );
    if (error) throw error;
    if (!data?.length) return responderError(res, new ErrorConMotivo('no_encontrado', 'la Prestadora de la sesión no existe'));

    // Cambiar la moneda de una Prestadora tiene consecuencia económica sobre todo lo que se
    // cargue de ahí en adelante, así que queda registrado: quién, cuándo, y de qué moneda a qué
    // moneda. **Ningún importe.** El código de la moneda no es un importe: dice en qué se
    // trabaja, no cuánto.
    await registrarActividad(req.usuarioPanel, ACCION_CAMBIO_DE_MONEDA, {
      tablaAfectada: 'prestadoras',
      registroId: req.usuarioPanel.prestadoraId,
      camposCambiados: ['moneda'],
      detalle: { moneda_anterior: antes?.moneda ?? null, moneda_nueva: data[0].moneda },
    });

    res.json({ moneda: data[0].moneda });
  } catch (error) {
    responderError(res, error);
  }
});

// --- El Responsable del reclutamiento ---
//
// Quién agenda las entrevistas de los postulantes y elige quién las hace. La regla —la persona
// elegida, y sin elección el Administrador— vive en `utils/responsableDelReclutamiento.js`, y acá
// sólo se lee y se guarda. La lista sale con el trabajo de la Prestadora, porque `usuarios` sólo
// le deja a cada persona leer su propia fila.
//
// El casillero muestra al Responsable que rige hoy, aunque nadie haya elegido. Al guardar, si la
// persona elegida es el Administrador se guarda vacío: así sigue siendo «el Administrador» aunque
// la cuenta cambie.

panelConfiguracionRouter.get('/reclutamiento', conReclutamiento, async (req, res) => {
  try {
    const db = clienteDelPedido(req);
    const prestadoraId = await prestadoraVisibleOContestar(db, res);
    if (!prestadoraId) return;
    const personas = await personasDelPanel(prestadoraId);
    const responsable = await responsableDelReclutamiento(prestadoraId, personas);
    res.json({
      responsable_id: responsable,
      personas: personas.map(({ id, nombre }) => ({ id, nombre })),
    });
  } catch (error) {
    responderError(res, error);
  }
});

panelConfiguracionRouter.put('/reclutamiento', conReclutamiento, async (req, res) => {
  try {
    const elegido = String(req.body?.responsable_id ?? '').trim();
    if (!elegido) {
      return responderError(res, new ErrorConMotivo('faltan_datos', 'Responsable del reclutamiento sin elegir'));
    }

    const db = clienteDelPedido(req);
    const prestadoraId = await prestadoraVisibleOContestar(db, res);
    if (!prestadoraId) return;

    const personas = await personasDelPanel(prestadoraId);
    const persona = personas.find((p) => p.id === elegido);
    if (!persona) {
      return responderError(res, new ErrorConMotivo('faltan_datos', 'El Responsable elegido no es del Panel de la Prestadora'));
    }
    const administradores = personas.filter((p) => p.rol === 'admin_prestadora');
    const responsableId = administradores.length === 1 && administradores[0].id === elegido ? null : elegido;

    const anterior = await responsableDelReclutamiento(prestadoraId, personas);

    // La fila la escribe la credencial de quien pide: la base sólo se lo deja a la Administración
    // de esa Prestadora.
    const { error } = await db
      .from('configuracion_reclutamiento')
      .upsert(
        { prestadora_id: prestadoraId, responsable_id: responsableId, updated_at: new Date().toISOString() },
        { onConflict: 'prestadora_id' },
      );
    if (error) throw error;

    // Quién agenda las entrevistas es un permiso: queda registrado quién lo cambió y de quién a
    // quién.
    await registrarActividad(req.usuarioPanel, ACCION_CAMBIO_DE_PERMISOS, {
      tablaAfectada: 'configuracion_reclutamiento',
      registroId: prestadoraId,
      camposCambiados: ['responsable_id'],
      detalle: { responsable_anterior: anterior, responsable_nuevo: elegido },
    });

    res.json({ responsable_id: elegido });
  } catch (error) {
    responderError(res, error);
  }
});

// --- Zonas de cobertura ---
panelConfiguracionRouter.get('/zonas', async (req, res) => {
  const db = clienteDelPedido(req);
  const { data, error } = await db.from('zonas_cobertura').select('*').order('orden');
  if (error) return responderError(res, error);
  res.json({ zonas: data });
});

panelConfiguracionRouter.post('/zonas', async (req, res) => {
  const { codigo, nombre, categoria, orden } = req.body;
  if (!codigo || !nombre || !categoria) {
    return res.status(400).json({ error: 'Faltan código, nombre o categoría' });
  }
  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;
  const { error } = await db
    .from('zonas_cobertura')
    .insert({ codigo, nombre, categoria, orden: orden ?? 0, prestadora_id: prestadoraId });
  if (error) return responderError(res, error);
  res.json({ ok: true });
});

panelConfiguracionRouter.patch('/zonas/:id', async (req, res) => {
  const { nombre, categoria, activa, orden } = req.body;
  const db = clienteDelPedido(req);
  const { data, error } = await db
    .from('zonas_cobertura')
    .update({ nombre, categoria, activa, orden })
    .eq('id', req.params.id)
    .select('id');
  if (error) return responderError(res, error);
  if (!data?.length) return res.status(404).json({ error: 'No se encontró esa zona de cobertura' });
  res.json({ ok: true });
});

panelConfiguracionRouter.delete('/zonas/:id', async (req, res) => {
  const db = clienteDelPedido(req);
  const { data, error } = await db.from('zonas_cobertura').delete().eq('id', req.params.id).select('id');
  if (error) return responderError(res, error);
  if (!data?.length) return res.status(404).json({ error: 'No se encontró esa zona de cobertura' });
  res.json({ ok: true });
});

// --- Los lugares donde trabaja la Prestadora ---
//
// La lista de localidades y barrios de la que salen después el domicilio del Paciente, el de la
// Asistente, los lugares donde cada una acepta trabajar y qué abarca cada zona de cobertura. Es de
// un solo nivel: un barrio se distingue de una localidad nada más que por colgar de ella.

panelConfiguracionRouter.get('/lugares', async (req, res) => {
  try {
    res.json({ lugares: await lugaresDeLaPrestadora(clienteDelPedido(req), req.usuarioPanel.prestadoraId) });
  } catch (error) {
    responderError(res, error);
  }
});

// Lo que sugiere el organismo oficial del país de esta Prestadora. Es para cargar la lista, no
// para usarlo en vivo: lo que se elige acá queda guardado y de ahí en más el producto trabaja
// contra su propia lista.
panelConfiguracionRouter.get('/lugares/sugerencias', async (req, res) => {
  try {
    const lugares = await buscarLugares({
      prestadoraId: req.usuarioPanel.prestadoraId,
      texto: req.query.texto,
      provincia: req.query.provincia,
    });
    res.json({ lugares });
  } catch {
    // Si el servicio del organismo no contestó se dice eso, y no una lista vacía: vacía haría
    // creer que el lugar no existe y cargarlo a mano, duplicado. El error no se copia tal cual
    // porque llegó de un tercero (CLAUDE.md §6).
    res.status(502).json({ error: 'No se pudo consultar el servicio de direcciones. Vuelva a intentarlo.' });
  }
});

panelConfiguracionRouter.get('/lugares/provincias', async (req, res) => {
  try {
    res.json({ provincias: await listarProvincias({ prestadoraId: req.usuarioPanel.prestadoraId }) });
  } catch {
    res.status(502).json({ error: 'No se pudo consultar el servicio de direcciones. Vuelva a intentarlo.' });
  }
});

panelConfiguracionRouter.post('/lugares', async (req, res) => {
  const { nombre, provincia, municipio, id_oficial, localidad_censal, parte_de, lat, lng } = req.body;
  if (!String(nombre ?? '').trim()) {
    return res.status(400).json({ error: 'Falta el nombre del lugar' });
  }
  // El país es el de la Prestadora y no viaja en el pedido: un lugar de una Prestadora argentina
  // es argentino, y un valor que llega de afuera lo escribe quien llama.
  const db = clienteDelPedido(req);
  let pais;
  let prestadoraId;
  try {
    prestadoraId = await prestadoraVisible(db);
    pais = await paisDeLaPrestadora(db, prestadoraId);
  } catch (error) {
    return responderError(res, error);
  }
  if (!pais) return res.status(400).json({ error: 'La Prestadora todavía no tiene país configurado' });

  try {
    const id = await agregarLugar(db, {
      prestadoraId, pais, nombre, provincia, municipio,
      idOficial: id_oficial, localidadCensal: localidad_censal, parteDe: parte_de, lat, lng,
    });
    res.json({ ok: true, id });
  } catch (error) {
    responderError(res, error);
  }
});

// Un lugar donde se dejó de trabajar se apaga y no se borra: hay fichas, domicilios y zonas que lo
// nombran, y borrarlo dejaría a esas filas sin poder decir dónde estaban.
panelConfiguracionRouter.patch('/lugares/:id', async (req, res) => {
  const { nombre, activo, parte_de } = req.body;
  const cambios = {};
  if (nombre !== undefined) cambios.nombre = String(nombre).trim();
  if (activo !== undefined) cambios.activo = Boolean(activo);
  if (parte_de !== undefined) cambios.parte_de = parte_de ?? null;
  if (!Object.keys(cambios).length) return res.status(400).json({ error: 'No hay nada para cambiar' });
  cambios.updated_at = new Date().toISOString();

  const db = clienteDelPedido(req);
  let query = db.from('lugares').update(cambios).eq('id', req.params.id);
  // El nombre de un lugar oficial es el del organismo y no se edita a mano: si se pudiera, dos
  // Prestadoras terminarían llamando distinto a la misma localidad y el identificador diría una
  // cosa y la pantalla otra.
  if (cambios.nombre !== undefined) query = query.eq('fuente', 'propio');
  const { data, error } = await query.select('id');
  if (error) return responderError(res, error);
  if (!data?.length) return res.status(404).json({ error: 'No se encontró ese lugar, o su nombre lo pone el organismo oficial' });
  res.json({ ok: true });
});

// --- Qué lugares abarca cada zona de cobertura ---
//
// Agrupar es decisión de cada Prestadora: el organismo oficial sirve de referencia para sugerir,
// nunca para imponer. Un mismo lugar puede estar en más de una zona.

panelConfiguracionRouter.get('/zonas/:id/lugares', async (req, res) => {
  const db = clienteDelPedido(req);
  const { data, error } = await db.from('zona_lugares').select('lugar_id').eq('zona_id', req.params.id);
  if (error) return responderError(res, error);
  res.json({ lugares: (data ?? []).map((fila) => fila.lugar_id) });
});

panelConfiguracionRouter.put('/zonas/:id/lugares', async (req, res) => {
  const lugares = Array.isArray(req.body?.lugares) ? req.body.lugares : null;
  if (!lugares) return res.status(400).json({ error: 'Falta la lista de lugares' });

  const db = clienteDelPedido(req);
  // Que la zona sea de esta Organización se comprueba antes de borrar nada: si la base no la deja
  // ver, es de otra Prestadora y no se toca ningún renglón.
  const { data: zona, error: errorZona } = await db
    .from('zonas_cobertura')
    .select('id, prestadora_id')
    .eq('id', req.params.id)
    .maybeSingle();
  if (errorZona) return responderError(res, errorZona);
  if (!zona) return res.status(404).json({ error: 'No se encontró esa zona de cobertura' });

  const { error: errorBorrado } = await db
    .from('zona_lugares')
    .delete()
    .eq('zona_id', zona.id);
  if (errorBorrado) return responderError(res, errorBorrado);

  if (lugares.length) {
    // Los renglones nacen con la Prestadora de la zona que la base dejó ver.
    const { error } = await db.from('zona_lugares').insert(
      lugares.map((lugarId) => ({ zona_id: zona.id, lugar_id: lugarId, prestadora_id: zona.prestadora_id })),
    );
    // Si alguno de los lugares no es de esta Organización, la clave foránea compuesta lo rechaza y
    // no entra ninguno.
    if (error) return responderError(res, error);
  }
  res.json({ ok: true });
});

// --- Servicios: escalada de relevo (protocolo de continuidad de guardia) ---
panelConfiguracionRouter.get('/escalada-relevo', async (req, res) => {
  const db = clienteDelPedido(req);
  const { data, error } = await db.from('configuracion_escalada_relevo').select('*').order('nivel');
  if (error) return responderError(res, error);
  res.json({ niveles: data });
});

// Los minutos de demora de un nivel, si vienen, son un entero de minutos dentro de un día. El más
// chico de todos los niveles es el margen de espera al titular que avisó que llega tarde.
const minutosDeDemoraValidos = (valor) => valor === null || valor === undefined || esMinutoValido(valor);

/** Si a los niveles de la Prestadora, cambiando `idQueCambia` por `minutosNuevos`, les queda margen. */
async function quedaConMargen(db, idQueCambia, minutosNuevos) {
  const { data, error } = await db.from('configuracion_escalada_relevo').select('id, minutos_demora');
  if (error) return { error };
  const quedan = (data ?? []).filter((n) => n.id !== idQueCambia).map((n) => n.minutos_demora);
  if (minutosNuevos !== undefined) quedan.push(minutosNuevos);
  return { conMargen: quedan.some((m) => Number.isInteger(m) && m > 0) };
}

/** Si el relevo ya está confirmado, el cambio no puede dejar a la Prestadora sin margen de espera. */
async function margenQueSeConservaOContestar(db, res, idQueCambia, minutosNuevos) {
  const { data: relevo, error } = await db
    .from('configuracion_escalada_coordinador').select('relevo_confirmado_at').maybeSingle();
  if (error) { responderError(res, error); return false; }
  if (!relevo?.relevo_confirmado_at) return true;
  const { conMargen, error: errorNiveles } = await quedaConMargen(db, idQueCambia, minutosNuevos);
  if (errorNiveles) { responderError(res, errorNiveles); return false; }
  if (!conMargen) {
    responderError(res, new ErrorConMotivo('faltan_los_minutos_de_demora', 'el cambio deja al relevo sin margen de espera'));
    return false;
  }
  return true;
}

panelConfiguracionRouter.post('/escalada-relevo', async (req, res) => {
  const { nivel, minutos_demora, orden_prioridad, plantilla_mensaje } = req.body;
  if (!nivel || !plantilla_mensaje) {
    return res.status(400).json({ error: 'Faltan nivel o plantilla de mensaje' });
  }
  if (!minutosDeDemoraValidos(minutos_demora)) {
    return responderError(res, new ErrorConMotivo('faltan_datos', 'minutos de demora fuera de rango'));
  }
  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;
  const { error } = await db
    .from('configuracion_escalada_relevo')
    .insert({ nivel, minutos_demora, orden_prioridad, plantilla_mensaje, prestadora_id: prestadoraId });
  if (error) return responderError(res, error);
  res.json({ ok: true });
});

panelConfiguracionRouter.patch('/escalada-relevo/:id', async (req, res) => {
  const { nivel, minutos_demora, orden_prioridad, plantilla_mensaje } = req.body;
  if (!minutosDeDemoraValidos(minutos_demora)) {
    return responderError(res, new ErrorConMotivo('faltan_datos', 'minutos de demora fuera de rango'));
  }
  const db = clienteDelPedido(req);
  // Sin los minutos en el pedido, el nivel conserva los suyos y el margen no cambia.
  if (minutos_demora !== undefined && !(await margenQueSeConservaOContestar(db, res, req.params.id, minutos_demora))) return;
  const { data, error } = await db
    .from('configuracion_escalada_relevo')
    .update({ nivel, minutos_demora, orden_prioridad, plantilla_mensaje })
    .eq('id', req.params.id)
    .select('id');
  if (error) return responderError(res, error);
  if (!data?.length) return res.status(404).json({ error: 'No se encontró ese nivel de la escalada de relevo' });
  res.json({ ok: true });
});

panelConfiguracionRouter.delete('/escalada-relevo/:id', async (req, res) => {
  const db = clienteDelPedido(req);
  if (!(await margenQueSeConservaOContestar(db, res, req.params.id))) return;
  const { data, error } = await db.from('configuracion_escalada_relevo').delete().eq('id', req.params.id).select('id');
  if (error) return responderError(res, error);
  if (!data?.length) return res.status(404).json({ error: 'No se encontró ese nivel de la escalada de relevo' });
  res.json({ ok: true });
});

// --- Servicios: etapas del Proceso de Incorporación de Asistentes, configurables por
//     prestadora (pendiente #18 candidato 7, docs/PLAN_HASTA_PRODUCCION.md — ver
//     supabase/migrations/). Alta/edición/reordenamiento
//     desde el Panel; sin DELETE — se discontinúa con el toggle "activa" para no romper
//     verificaciones_asistente ya existentes que referencian esa etapa. ---
panelConfiguracionRouter.get('/etapas-incorporacion', async (req, res) => {
  const db = clienteDelPedido(req);
  const { data, error } = await db
    .from('etapas_incorporacion_asistente')
    .select('*')
    .order('orden');
  if (error) return responderError(res, error);
  res.json({ etapas: data });
});

panelConfiguracionRouter.post('/etapas-incorporacion', async (req, res) => {
  const { clave, nombre } = req.body;
  if (!clave || !nombre) return res.status(400).json({ error: 'Faltan clave o nombre' });
  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;
  const { data: maxOrden, error: errorMax } = await db
    .from('etapas_incorporacion_asistente')
    .select('orden')
    .order('orden', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (errorMax) return responderError(res, errorMax);
  const { error } = await db
    .from('etapas_incorporacion_asistente')
    .insert({ clave, nombre, orden: (maxOrden?.orden ?? 0) + 1, prestadora_id: prestadoraId });
  if (error) return responderError(res, error);
  res.json({ ok: true });
});

panelConfiguracionRouter.patch('/etapas-incorporacion/:id', async (req, res) => {
  const { nombre, activa } = req.body;
  const db = clienteDelPedido(req);
  const { data, error } = await db
    .from('etapas_incorporacion_asistente')
    .update({ nombre, activa })
    .eq('id', req.params.id)
    .select('id');
  if (error) return responderError(res, error);
  if (!data?.length) return res.status(404).json({ error: 'No se encontró esa etapa del Proceso de Incorporación de Asistentes' });
  res.json({ ok: true });
});

// Reordena una etapa moviéndola una posición hacia arriba o abajo — intercambia su
// "orden" con el de la etapa vecina (misma prestadora).
panelConfiguracionRouter.patch('/etapas-incorporacion/:id/mover', async (req, res) => {
  const { direccion } = req.body;
  if (direccion !== 'arriba' && direccion !== 'abajo') {
    return res.status(400).json({ error: 'direccion debe ser "arriba" o "abajo"' });
  }
  const db = clienteDelPedido(req);
  const { data: etapas, error: errorEtapas } = await db
    .from('etapas_incorporacion_asistente')
    .select('*')
    .order('orden');
  if (errorEtapas) return responderError(res, errorEtapas);

  const indice = etapas.findIndex((e) => e.id === req.params.id);
  if (indice === -1) return res.status(404).json({ error: 'Etapa no encontrada' });
  const indiceVecino = direccion === 'arriba' ? indice - 1 : indice + 1;
  if (indiceVecino < 0 || indiceVecino >= etapas.length) return res.json({ ok: true });

  const actual = etapas[indice];
  const vecino = etapas[indiceVecino];
  // Con el trabajo de la Prestadora: la función que intercambia el orden no se le dio a quien
  // inicia sesión. Las dos etapas que recibe son las que la base acaba de dejar ver con la
  // credencial de quien pide, y la función comprueba que sean de esa Prestadora.
  if (!actual.prestadora_id) return res.status(404).json({ error: 'Etapa no encontrada' });
  const { error: errorSwap } = await enLaPrestadora(actual.prestadora_id, 'orden de las etapas de incorporación', (dbDelTrabajo) =>
    dbDelTrabajo.rpc('intercambiar_orden_etapas_incorporacion', {
      p_id_a: actual.id, p_orden_a: vecino.orden, p_id_b: vecino.id, p_orden_b: actual.orden,
    })
  );
  if (errorSwap) return responderError(res, errorSwap);
  res.json({ ok: true });
});

// --- Servicios: personal de emergencia (roster de suplentes/franqueros/emergencia
//     disponibles para el protocolo de continuidad de guardia, Parte 2 de Módulo 6) ---
panelConfiguracionRouter.get('/personal-emergencia', async (req, res) => {
  const { data, error } = await clienteDelPedido(req)
    .from('personal_emergencia')
    .select('id, asistente_id, tipo, activo, created_at, asistentes(nombre)')
    .order('created_at', { ascending: false });
  if (error) return responderError(res, error);
  // El Asistente importado que todavía espera conformidad no es de la Prestadora: la base no lo
  // muestra en ningún lado del Panel, y acá tampoco.
  res.json({ personal: (data || []).filter((fila) => fila.asistentes) });
});

panelConfiguracionRouter.post('/personal-emergencia', async (req, res) => {
  const { asistente_id, tipo } = req.body;
  if (!asistente_id || !tipo) {
    return res.status(400).json({ error: 'Faltan asistente_id o tipo' });
  }
  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;
  const { error } = await db
    .from('personal_emergencia')
    .insert({ asistente_id, tipo, prestadora_id: prestadoraId });
  // La base no anota a un Asistente con la cuenta desactivada.
  if (error?.message === 'asistente_no_encontrado') return responderError(res, new ErrorConMotivo(error.message));
  if (error) return responderError(res, error);
  res.json({ ok: true });
});

panelConfiguracionRouter.patch('/personal-emergencia/:id', async (req, res) => {
  const { activo } = req.body;
  const db = clienteDelPedido(req);
  const { data, error } = await db.from('personal_emergencia').update({ activo }).eq('id', req.params.id).select('id');
  if (error) return responderError(res, error);
  if (!data?.length) return res.status(404).json({ error: 'No se encontró a esa persona en el personal de emergencia' });
  res.json({ ok: true });
});

panelConfiguracionRouter.delete('/personal-emergencia/:id', async (req, res) => {
  const db = clienteDelPedido(req);
  const { data, error } = await db.from('personal_emergencia').delete().eq('id', req.params.id).select('id');
  if (error) return responderError(res, error);
  if (!data?.length) return res.status(404).json({ error: 'No se encontró a esa persona en el personal de emergencia' });
  res.json({ ok: true });
});

// --- Configuración de notificaciones ---
// configuracion_notificaciones pasó a ser por prestadora el 2026-07-13
// (supabase/migrations/) — antes era una fila global por
// evento, compartida sin darse cuenta por todas las prestadoras licenciatarias.
//
// La pantalla muestra SIEMPRE los ocho mensajes del catálogo (utils/catalogoAvisos.js), tenga
// o no tenga fila guardada cada uno. Antes devolvía solo las filas existentes, así que un
// mensaje sin sembrar era invisible y no se podía apagar aunque se siguiera mandando.
//
// Y la vía «mensaje de texto» sale siempre en la lista, con o sin proveedor contratado. Sin
// proveedor viaja marcada como no disponible, y la pantalla la muestra sin dejar elegirla: el
// producto no esconde una vía que existe, y tampoco ofrece una que hoy no manda nada.
panelConfiguracionRouter.get('/notificaciones', async (req, res) => {
  const db = clienteDelPedido(req);
  const { data, error } = await db
    .from('configuracion_notificaciones')
    .select('evento, descripcion, emails, activo, whatsapp_activo, mensaje_de_texto_activo, notificar_cliente, plantilla_whatsapp_id');
  if (error) return responderError(res, error);

  const hayProveedor = await hayProveedorDeMensajeDeTexto(req.usuarioPanel.prestadoraId);
  res.json({ notificaciones: mezclarMensajesConCatalogo(data, { hayProveedorDeMensajeDeTexto: hayProveedor }) });
});

// Cómo está la vía del mensaje de texto en esta Prestadora. Es lo que la pantalla necesita para
// decir si hay proveedor, y el único lugar donde se le cuenta a quien configura que ésta es la vía
// débil. No hay PATCH: cargar un proveedor es cargar datos —una fila en el catálogo y otra en la
// configuración—, y no hay ninguno contratado que ofrecer en una pantalla.
panelConfiguracionRouter.get('/mensaje-de-texto', async (req, res) => {
  const db = clienteDelPedido(req);
  const { data, error } = await db
    .from('catalogo_proveedores_de_mensaje_de_texto')
    .select('proveedor')
    .eq('activo', true);
  if (error) return responderError(res, error);

  const proveedor = await proveedorDeMensajeDeTexto(req.usuarioPanel.prestadoraId);
  res.json({
    mensaje_de_texto: {
      hay_proveedor: proveedor !== null,
      proveedor: proveedor?.proveedor ?? null,
      // Cuántos conoce el producto. Con el catálogo vacío no hay nada que elegir en ninguna
      // Prestadora, y eso no es lo mismo que esta Prestadora todavía no haber elegido.
      proveedores_conocidos: (data ?? []).length,
    },
  });
});

// Inserción-o-actualización, no actualización a secas: la primera vez que la Prestadora toca
// un mensaje, la fila todavía no existe y un UPDATE no hacía nada (guardaba en silencio y no
// guardaba nada). La descripción sale del catálogo, nunca del navegador.
panelConfiguracionRouter.patch('/notificaciones/:evento', async (req, res) => {
  const mensaje = mensajeDelCatalogo(req.params.evento);
  if (!mensaje) return res.status(400).json({ error: 'Mensaje desconocido' });

  const { emails, activo, whatsapp_activo, mensaje_de_texto_activo, notificar_cliente, plantilla_whatsapp_id } = req.body;

  // Si la vía del mensaje de texto se puede encender no lo decide el navegador: sin proveedor
  // cargado se guarda apagada aunque venga encendida. La pantalla ya no deja elegirla, pero la
  // pantalla no es la que manda: el pedido se puede armar a mano.
  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;
  const hayProveedor = await hayProveedorDeMensajeDeTexto(prestadoraId);

  // La plantilla se guarda sólo si la base la deja ver, que es lo mismo que decir que es de esta
  // Prestadora. El identificador viene del navegador: sin esta comprobación, una Prestadora podría
  // mandar sus mensajes con la plantilla de otra.
  let plantillaId = null;
  if (mensaje.admite_whatsapp && plantilla_whatsapp_id) {
    const { data: plantilla } = await db
      .from('plantillas_whatsapp')
      .select('id')
      .eq('id', plantilla_whatsapp_id)
      .maybeSingle();
    if (!plantilla) return res.status(400).json({ error: 'Plantilla desconocida' });
    plantillaId = plantilla.id;
  }

  const { error } = await db.from('configuracion_notificaciones').upsert(
    {
      prestadora_id: prestadoraId,
      evento: mensaje.evento,
      descripcion: mensaje.descripcion,
      emails: Array.isArray(emails) ? emails.map((correo) => String(correo).trim()).filter(Boolean) : [...VALORES_POR_DEFECTO_MENSAJE.emails],
      // Un mensaje que la persona está esperando para poder seguir no se apaga aunque el navegador
      // lo mande apagado: la pantalla no ofrece esa casilla, y el emisor tampoco la obedecería.
      activo: sePuedeApagar(mensaje) ? (activo === undefined ? VALORES_POR_DEFECTO_MENSAJE.activo : Boolean(activo)) : true,
      // Un canal que este mensaje no usa se guarda apagado aunque el navegador lo mande
      // encendido: dejarlo prendido haría creer que el mensaje sale por ahí, y no sale.
      whatsapp_activo: mensaje.admite_whatsapp ? Boolean(whatsapp_activo) : false,
      mensaje_de_texto_activo: mensajeDeTextoQueSeGuarda({
        mensaje,
        hayProveedor,
        pedido: mensaje_de_texto_activo,
      }),
      notificar_cliente: mensaje.admite_cliente ? Boolean(notificar_cliente) : false,
      plantilla_whatsapp_id: plantillaId,
    },
    { onConflict: 'evento,prestadora_id' }
  );
  if (error) return responderError(res, error);
  res.json({ ok: true });
});

// --- Cuánto antes se le recuerda a la Asistente su próximo turno de guardia. Estaba escrito fijo en
//     una hora para todas las Prestadoras (utils/revisarRecordatoriosPush.js), y una hora no
//     le sirve a todas: quien trabaja con turnos de guardia de doce horas quiere avisar la noche
//     anterior. Mismo patrón que /turnos-guardia/horizonte-generacion: el valor vive en
//     "prestadoras" y se expone acá para reusar el acotado por Prestadora de este router. ---
panelConfiguracionRouter.get('/aviso-previo-turno-guardia', async (req, res) => {
  const db = clienteDelPedido(req);
  const { data, error } = await db
    .from('prestadoras')
    .select('minutos_aviso_previo_turno_guardia')
    .single();
  if (error) return responderError(res, error);
  res.json({ minutos_aviso_previo_turno_guardia: data.minutos_aviso_previo_turno_guardia });
});

panelConfiguracionRouter.patch('/aviso-previo-turno-guardia', async (req, res) => {
  const { minutos } = req.body;
  if (
    !Number.isInteger(minutos)
    || minutos < LIMITES_PREAVISO_TURNO_GUARDIA.minimo
    || minutos > LIMITES_PREAVISO_TURNO_GUARDIA.maximo
  ) {
    return res.status(400).json({
      error: `La anticipación tiene que ser un número entero de minutos, entre ${LIMITES_PREAVISO_TURNO_GUARDIA.minimo} y ${LIMITES_PREAVISO_TURNO_GUARDIA.maximo}.`,
    });
  }
  const prestadoraId = await prestadoraVisibleOContestar(clienteDelPedido(req), res);
  if (!prestadoraId) return;
  // Con el trabajo de la Prestadora: la base sólo le deja cambiar `prestadoras` al Superadmin. La
  // fila es la que la base acaba de dejar ver con la credencial de quien pide.
  const { error } = await enLaPrestadora(prestadoraId, 'aviso previo de guardia', (dbDelTrabajo) =>
    dbDelTrabajo.from('prestadoras').update({ minutos_aviso_previo_turno_guardia: minutos }).eq('id', prestadoraId)
  );
  if (error) return responderError(res, error);
  res.json({ ok: true });
});

// --- Cuánto antes del fin del turno de guardia se le recuerda al Asistente que presente el
//     Reporte Diario. Mismo patrón que /aviso-previo-turno-guardia. ---
panelConfiguracionRouter.get('/recordatorio-reporte', async (req, res) => {
  const db = clienteDelPedido(req);
  const { data, error } = await db
    .from('prestadoras')
    .select('minutos_recordatorio_reporte')
    .single();
  if (error) return responderError(res, error);
  res.json({ minutos_recordatorio_reporte: data.minutos_recordatorio_reporte });
});

panelConfiguracionRouter.patch('/recordatorio-reporte', async (req, res) => {
  const { minutos } = req.body;
  if (
    !Number.isInteger(minutos)
    || minutos < LIMITES_RECORDATORIO_REPORTE.minimo
    || minutos > LIMITES_RECORDATORIO_REPORTE.maximo
  ) {
    return res.status(400).json({
      error: `La anticipación tiene que ser un número entero de minutos, entre ${LIMITES_RECORDATORIO_REPORTE.minimo} y ${LIMITES_RECORDATORIO_REPORTE.maximo}.`,
    });
  }
  const prestadoraId = await prestadoraVisibleOContestar(clienteDelPedido(req), res);
  if (!prestadoraId) return;
  // Con el trabajo de la Prestadora, igual que el aviso previo: la base sólo le deja cambiar
  // `prestadoras` al Superadmin.
  const { error } = await enLaPrestadora(prestadoraId, 'recordatorio del Reporte', (dbDelTrabajo) =>
    dbDelTrabajo.from('prestadoras').update({ minutos_recordatorio_reporte: minutos }).eq('id', prestadoraId)
  );
  if (error) return responderError(res, error);
  res.json({ ok: true });
});

// --- Cada cuántas horas se le repite al Asistente el aviso de que falta su Reporte Diario,
//     mientras no lo presente. Mismo patrón que /recordatorio-reporte. ---
panelConfiguracionRouter.get('/insistencia-reporte', async (req, res) => {
  const db = clienteDelPedido(req);
  const { data, error } = await db
    .from('prestadoras')
    .select('horas_entre_avisos_reporte_pendiente')
    .single();
  if (error) return responderError(res, error);
  res.json({ horas_entre_avisos_reporte_pendiente: data.horas_entre_avisos_reporte_pendiente });
});

panelConfiguracionRouter.patch('/insistencia-reporte', async (req, res) => {
  const { horas } = req.body;
  if (
    !Number.isInteger(horas)
    || horas < LIMITES_INSISTENCIA_REPORTE.minimo
    || horas > LIMITES_INSISTENCIA_REPORTE.maximo
  ) {
    return res.status(400).json({
      error: `Las horas tienen que ser un número entero, entre ${LIMITES_INSISTENCIA_REPORTE.minimo} y ${LIMITES_INSISTENCIA_REPORTE.maximo}.`,
    });
  }
  const prestadoraId = await prestadoraVisibleOContestar(clienteDelPedido(req), res);
  if (!prestadoraId) return;
  const { error } = await enLaPrestadora(prestadoraId, 'insistencia del Reporte', (dbDelTrabajo) =>
    dbDelTrabajo.from('prestadoras').update({ horas_entre_avisos_reporte_pendiente: horas }).eq('id', prestadoraId)
  );
  if (error) return responderError(res, error);
  res.json({ ok: true });
});

// --- Si se le factura al Cliente el turno de guardia en el que el Asistente salió sin presentar el
//     Reporte Diario. Mismo patrón que /recordatorio-reporte. ---
panelConfiguracionRouter.get('/facturar-turnos-sin-reporte', async (req, res) => {
  const db = clienteDelPedido(req);
  const { data, error } = await db
    .from('prestadoras')
    .select('factura_turnos_sin_reporte')
    .single();
  if (error) return responderError(res, error);
  res.json({ factura_turnos_sin_reporte: data.factura_turnos_sin_reporte });
});

panelConfiguracionRouter.patch('/facturar-turnos-sin-reporte', async (req, res) => {
  const { factura } = req.body;
  if (typeof factura !== 'boolean') {
    return res.status(400).json({ error: 'Indique si se facturan o no los turnos sin Reporte.' });
  }
  const prestadoraId = await prestadoraVisibleOContestar(clienteDelPedido(req), res);
  if (!prestadoraId) return;
  const { error } = await enLaPrestadora(prestadoraId, 'facturación de los turnos sin Reporte', (dbDelTrabajo) =>
    dbDelTrabajo.from('prestadoras').update({ factura_turnos_sin_reporte: factura }).eq('id', prestadoraId)
  );
  if (error) return responderError(res, error);
  res.json({ ok: true });
});

// --- Cómo se toma la ubicación del Asistente. En las dos formas el viaje se sigue de forma
//     continua; la Prestadora elige si además se controla cada tantos minutos durante la
//     turno de guardia. Mismo patrón que /aviso-previo-turno-guardia. ---
export const LIMITES_MINUTOS_CONTROL_UBICACION = { minimo: 1, maximo: 60 };
// Los días que tiene el Asistente para aceptar el control durante el turno.
export const LIMITES_DIAS_PARA_ACEPTAR_LA_UBICACION = { minimo: 1, maximo: 365 };
// Los minutos que puede estar cerrada la aplicación del Asistente durante el turno antes de la alarma.
export const LIMITES_MINUTOS_APLICACION_CERRADA = { minimo: 1, maximo: 120 };
// Los minutos que puede durar una Salida con el Paciente antes de la alarma.
export const LIMITES_MINUTOS_SALIDA_CON_EL_PACIENTE = { minimo: 10, maximo: 720 };

const dentroDe = (valor, { minimo, maximo }) => Number.isInteger(valor) && valor >= minimo && valor <= maximo;

// La ubicación del Asistente es una función contratada, y la Salida con el Paciente otra que
// depende de ella. Con la ubicación apagada no hay nada que configurar acá; con la Salida apagada,
// su casillero no sale y no se guarda.
panelConfiguracionRouter.get('/ubicacion-del-asistente', conUbicacion, async (req, res) => {
  const { data, error } = await clienteDelPedido(req)
    .from('prestadoras')
    .select('control_de_ubicacion_en_el_turno_guardia, minutos_entre_controles_de_ubicacion, dias_para_aceptar_la_ubicacion, minutos_de_aplicacion_cerrada_tolerados, minutos_maximos_de_salida_con_el_paciente')
    .single();
  if (error) return responderError(res, error);
  if (!(await funcionHabilitada(req, CLAVE_SALIDA_CON_EL_PACIENTE))) {
    const { minutos_maximos_de_salida_con_el_paciente: _salida, ...sinSalida } = data;
    return res.json(sinSalida);
  }
  res.json(data);
});

panelConfiguracionRouter.patch('/ubicacion-del-asistente', conUbicacion, async (req, res) => {
  const {
    control_de_ubicacion_en_el_turno_guardia: controlEnElTurnoGuardia,
    minutos_entre_controles_de_ubicacion: minutos,
    dias_para_aceptar_la_ubicacion: dias,
    minutos_de_aplicacion_cerrada_tolerados: minutosCerrada,
    minutos_maximos_de_salida_con_el_paciente: minutosSalida,
  } = req.body ?? {};
  const conSalida = await funcionHabilitada(req, CLAVE_SALIDA_CON_EL_PACIENTE);
  if (
    typeof controlEnElTurnoGuardia !== 'boolean'
    || !dentroDe(minutos, LIMITES_MINUTOS_CONTROL_UBICACION)
    || !dentroDe(dias, LIMITES_DIAS_PARA_ACEPTAR_LA_UBICACION)
    || !dentroDe(minutosCerrada, LIMITES_MINUTOS_APLICACION_CERRADA)
    || (conSalida && !dentroDe(minutosSalida, LIMITES_MINUTOS_SALIDA_CON_EL_PACIENTE))
  ) {
    return responderError(res, new ErrorConMotivo('faltan_datos', 'ubicación del asistente: datos inválidos'));
  }
  const prestadoraId = await prestadoraVisibleOContestar(clienteDelPedido(req), res);
  if (!prestadoraId) return;
  const { error } = await enLaPrestadora(prestadoraId, 'ubicación del asistente', (dbDelTrabajo) =>
    dbDelTrabajo
      .from('prestadoras')
      .update({
        control_de_ubicacion_en_el_turno_guardia: controlEnElTurnoGuardia,
        minutos_entre_controles_de_ubicacion: minutos,
        dias_para_aceptar_la_ubicacion: dias,
        minutos_de_aplicacion_cerrada_tolerados: minutosCerrada,
        ...(conSalida ? { minutos_maximos_de_salida_con_el_paciente: minutosSalida } : {}),
      })
      .eq('id', prestadoraId)
  );
  if (error) return responderError(res, error);
  res.json({ ok: true });
});

// --- Revisión con IA de los reportes (IA Nivel 2): palabras clave que disparan la revisión
//     inmediata, cuántos reportes se miran y a quién se entera de cada nivel de alerta.
//     Hasta ahora las palabras clave solo se podían cambiar por SQL directo contra la base, y
//     el resto estaba escrito fijo en utils/revisarAlertasIA.js — las dos cosas en contra de
//     "Configuración sobre programación" (CLAUDE.md §2). Mismo patrón que /ausencia-automatica. ---
panelConfiguracionRouter.get('/alertas-ia', async (req, res) => {
  const prestadoraId = req.usuarioPanel.prestadoraId;
  if (!prestadoraId) return responderError(res, new ErrorConMotivo('no_encontrado', 'el pedido no tiene Prestadora'));
  // Con el trabajo de la Prestadora y no con la credencial de quien pide: en
  // `configuracion_alertas_ia` la única política del Panel que alcanza al administrador,
  // `admin_gestiona_configuracion_alertas_ia`, exige rol admin_prestadora, y no hay ninguna para
  // superadmin; con su credencial no vería la fila y la pantalla le mostraría los valores de fábrica.
  const { data, error } = await enLaPrestadora(prestadoraId, 'revisión con IA de los reportes', (dbDelTrabajo) =>
    dbDelTrabajo
      .from('configuracion_alertas_ia')
      .select('palabras_clave, reportes_a_analizar, roja_avisa_cliente, amarilla_avisa_cliente, amarilla_avisa_coordinador')
      .eq('prestadora_id', prestadoraId)
      .maybeSingle()
  );
  if (error) return responderError(res, error);
  res.json({ configuracion: data || { ...VALORES_POR_DEFECTO_ALERTAS_IA } });
});

panelConfiguracionRouter.patch('/alertas-ia', async (req, res) => {
  const {
    palabras_clave, reportes_a_analizar,
    roja_avisa_cliente, amarilla_avisa_cliente, amarilla_avisa_coordinador,
  } = req.body;

  if (!Array.isArray(palabras_clave)) {
    return res.status(400).json({ error: 'palabras_clave debe ser una lista de textos' });
  }
  if (
    !Number.isInteger(reportes_a_analizar)
    || reportes_a_analizar < LIMITES_ALERTAS_IA.reportes_a_analizar_minimo
    || reportes_a_analizar > LIMITES_ALERTAS_IA.reportes_a_analizar_maximo
  ) {
    return res.status(400).json({
      error: `reportes_a_analizar debe ser un entero entre ${LIMITES_ALERTAS_IA.reportes_a_analizar_minimo} y ${LIMITES_ALERTAS_IA.reportes_a_analizar_maximo}`,
    });
  }

  // "Fiebre", " fiebre" y "FIEBRE" son la misma palabra: el disparo inmediato compara en
  // minúsculas (routes/appAsistentes.js), así que se guardan ya normalizadas y sin repetir.
  const palabrasNormalizadas = [
    ...new Set(
      palabras_clave
        .map((palabra) => String(palabra).trim().toLowerCase())
        .filter(Boolean)
    ),
  ];

  // Con el trabajo de la Prestadora y no con la credencial de quien pide: la política de escritura
  // de `configuracion_alertas_ia`, `admin_gestiona_configuracion_alertas_ia`, exige rol
  // admin_prestadora, y superadmin, que llega a esta ruta, dejaría de poder guardar.
  const prestadoraId = req.usuarioPanel.prestadoraId;
  if (!prestadoraId) return responderError(res, new ErrorConMotivo('no_encontrado', 'el pedido no tiene Prestadora'));
  const { error } = await enLaPrestadora(prestadoraId, 'revisión con IA de los reportes', (dbDelTrabajo) =>
    dbDelTrabajo.from('configuracion_alertas_ia').upsert({
      prestadora_id: prestadoraId,
      palabras_clave: palabrasNormalizadas,
      reportes_a_analizar,
      roja_avisa_cliente: Boolean(roja_avisa_cliente),
      amarilla_avisa_cliente: Boolean(amarilla_avisa_cliente),
      amarilla_avisa_coordinador: Boolean(amarilla_avisa_coordinador),
      updated_at: new Date().toISOString(),
    })
  );
  if (error) return responderError(res, error);
  res.json({ ok: true });
});

// --- Qué muestran las dos aplicaciones de teléfono. La lista completa sale del catálogo del
//     backend (utils/catalogoVisibilidad.js) y la pantalla la muestra entera, tenga o no fila
//     guardada cada interruptor; la tabla solo guarda lo que la Prestadora cambió. Mismo patrón
//     que /notificaciones. ---
panelConfiguracionRouter.get('/visibilidad-app', async (req, res) => {
  // Con el trabajo de la Prestadora y no con la credencial de quien pide: en
  // `configuracion_visibilidad_app` la única política del Panel que alcanza al administrador,
  // `admin_gestiona_visibilidad_app`, exige rol admin_prestadora, y no hay ninguna para superadmin;
  // con su credencial no vería lo guardado y la pantalla le mostraría el catálogo de fábrica.
  const prestadoraId = req.usuarioPanel.prestadoraId;
  if (!prestadoraId) return responderError(res, new ErrorConMotivo('no_encontrado', 'el pedido no tiene Prestadora'));
  const { data, error } = await enLaPrestadora(prestadoraId, 'qué muestran las aplicaciones', (dbDelTrabajo) =>
    dbDelTrabajo.from('configuracion_visibilidad_app').select('clave, visible').eq('prestadora_id', prestadoraId)
  );
  if (error) return responderError(res, error);
  res.json({ visibilidad: mezclarVisibilidadConCatalogo(data) });
});

// Inserción-o-actualización, no actualización a secas: la primera vez que la Prestadora toca
// un interruptor la fila todavía no existe, y un UPDATE guardaría en silencio sin guardar nada.
// La clave se valida contra el catálogo: lo que mande el navegador que no esté en la lista no
// se guarda, para que no queden filas de interruptores que no existen.
panelConfiguracionRouter.patch('/visibilidad-app/:clave', async (req, res) => {
  const cosa = cosaDelCatalogo(req.params.clave);
  if (!cosa) return res.status(400).json({ error: 'Esa opción no existe' });

  const { visible } = req.body || {};
  if (typeof visible !== 'boolean') {
    return res.status(400).json({ error: 'Falta decir si se muestra o no' });
  }

  // Con el trabajo de la Prestadora y no con la credencial de quien pide: la política de escritura
  // de `configuracion_visibilidad_app`, `admin_gestiona_visibilidad_app`, exige rol
  // admin_prestadora, y superadmin, que llega a esta ruta, dejaría de poder guardar.
  const prestadoraId = req.usuarioPanel.prestadoraId;
  if (!prestadoraId) return responderError(res, new ErrorConMotivo('no_encontrado', 'el pedido no tiene Prestadora'));
  const { error } = await enLaPrestadora(prestadoraId, 'qué muestran las aplicaciones', (dbDelTrabajo) =>
    dbDelTrabajo.from('configuracion_visibilidad_app').upsert(
      {
        prestadora_id: prestadoraId,
        clave: cosa.clave,
        visible,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'prestadora_id,clave' }
    )
  );
  if (error) return responderError(res, error);
  res.json({ ok: true });
});

// --- Cómo se ordena la lista de candidatos para un hueco. Tres formas armadas y, para quien
//     quiera, el detalle abierto número por número. Las tres formas, los valores de fábrica y el
//     borde de cada número están en utils/perfilesDeCandidatos.js, que es copia del original del
//     Panel: así el backend comprueba contra la misma lista con la que el Panel dibuja la pantalla.
//
//     Se guarda solamente lo que corre respecto del perfil elegido, nunca la tabla entera:
//     guardar los cuarenta números congelaría los valores de fábrica apenas alguien abriera la
//     pantalla y le diera a guardar sin tocar nada. ---
panelConfiguracionRouter.get('/calculo-candidatos', async (req, res) => {
  const db = clienteDelPedido(req);
  const { data, error } = await db
    .from('configuracion_calculo_candidatos')
    .select('perfil, pesos, topes')
    .maybeSingle();
  if (error) return responderError(res, error);

  // La fila puede no existir —una Prestadora que nunca entró acá—, y eso no es un error: es la
  // configuración de fábrica. La pantalla necesita las tres capas para poder mostrar cada número
  // con su valor efectivo y saber cuáles fueron corridos a mano.
  const guardado = data ?? { perfil: PERFIL_POR_DEFECTO, pesos: {}, topes: {} };
  const efectivo = pesosYTopesDe(guardado);
  res.json({
    configuracion: {
      perfil: efectivo.perfil,
      pesos: efectivo.pesos,
      topes: efectivo.topes,
      corridos: { pesos: guardado.pesos ?? {}, topes: guardado.topes ?? {} },
    },
  });
});

panelConfiguracionRouter.put('/calculo-candidatos', async (req, res) => {
  const { perfil, pesos, topes } = req.body || {};

  // Llega la tabla completa desde la pantalla; acá se queda solamente lo que difiere del perfil.
  const corridos = soloLoQueCorreDelPerfil(perfil, pesos, topes);
  const revision = revisarCambios(perfil, corridos.pesos, corridos.topes);
  if (!revision.ok) {
    return res.status(400).json({ error: `El valor de «${revision.clave}» está fuera de lo permitido` });
  }

  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;
  const { error } = await db.from('configuracion_calculo_candidatos').upsert(
    {
      prestadora_id: prestadoraId,
      perfil: perfil ?? PERFIL_POR_DEFECTO,
      pesos: corridos.pesos,
      topes: corridos.topes,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'prestadora_id' }
  );
  if (error) return responderError(res, error);
  res.json({ ok: true });
});

// --- Con cuántos turnos se entra solo al equipo de un Paciente ---
//
// El equipo se arma solo y lo corrige la Coordinadora. Acá se guarda nada más que con cuántos
// turnos, y en qué ventana de días, alguien entra sin que nadie la ponga.

panelConfiguracionRouter.get('/equipo-paciente', async (req, res) => {
  const db = clienteDelPedido(req);
  const { data, error } = await db
    .from('configuracion_equipo_paciente')
    .select('regla')
    .maybeSingle();
  if (error) return responderError(res, error);

  // Que la fila no exista no es un error: es la configuración de fábrica.
  const corrido = data?.regla ?? {};
  res.json({ configuracion: { regla: reglaDeEquipoDe(corrido), corridos: corrido } });
});

panelConfiguracionRouter.put('/equipo-paciente', async (req, res) => {
  // Llega la regla completa desde la pantalla; acá se queda solamente lo que difiere de fábrica.
  const corridos = soloLoQueCorreDeLaRegla(req.body?.regla);
  const revision = revisarRegla(corridos);
  if (!revision.ok) {
    return res.status(400).json({ error: `El valor de «${revision.clave}» está fuera de lo permitido` });
  }

  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;
  const { error } = await db.from('configuracion_equipo_paciente').upsert(
    {
      prestadora_id: prestadoraId,
      regla: corridos,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'prestadora_id' }
  );
  if (error) return responderError(res, error);
  res.json({ ok: true });
});

// --- Con cuánta anticipación una ausencia se considera avisada con tiempo ---
//
// De acá sale si una falta le llega a la Coordinadora como tarea o como alarma. Es la misma forma
// que la configuración del equipo: se guarda solamente lo que esta Prestadora corrió, y la
// pantalla recibe además los valores que están rigiendo.

panelConfiguracionRouter.get('/ausencias', async (req, res) => {
  const db = clienteDelPedido(req);
  const { data, error } = await db
    .from('configuracion_ausencias')
    .select('regla')
    .maybeSingle();
  if (error) return responderError(res, error);

  // Que la fila no exista no es un error: es la configuración de fábrica.
  const corrido = data?.regla ?? {};
  res.json({ configuracion: { regla: reglaDeAvisoDe(corrido), corridos: corrido } });
});

panelConfiguracionRouter.put('/ausencias', async (req, res) => {
  const corridos = soloLoQueCorreDelAviso(req.body?.regla);
  const revision = revisarReglaDeAviso(corridos);
  if (!revision.ok) {
    return res.status(400).json({ error: `El valor de «${revision.clave}» está fuera de lo permitido` });
  }

  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;
  const { error } = await db.from('configuracion_ausencias').upsert(
    {
      prestadora_id: prestadoraId,
      regla: corridos,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'prestadora_id' }
  );
  if (error) return responderError(res, error);
  res.json({ ok: true });
});

// --- A cuántas horas un turno sin nadie se vuelve un incidente grave ---
//
// Los dos números con los que el backend abre el incidente y le insiste a quien coordina. Lo que no
// se configura acá es el destino ni si el recordatorio se manda: un defecto grave no se apaga, y
// el destinatario es quien coordina a ese Paciente, no una dirección elegible.

panelConfiguracionRouter.get('/incidentes-turno-guardia-sin-cubrir', async (req, res) => {
  const db = clienteDelPedido(req);
  const { data, error } = await db
    .from('configuracion_incidentes_turno_guardia_sin_cubrir')
    .select('regla')
    .maybeSingle();
  if (error) return responderError(res, error);

  // Que la fila no exista no es un error: es la configuración de fábrica.
  const corrido = data?.regla ?? {};
  res.json({ configuracion: { regla: reglaDelIncidenteDe(corrido), corridos: corrido } });
});

panelConfiguracionRouter.put('/incidentes-turno-guardia-sin-cubrir', async (req, res) => {
  const corridos = soloLoQueCorreDelIncidente(req.body?.regla);
  const revision = revisarReglaDelIncidente(corridos);
  if (!revision.ok) {
    return res.status(400).json({ error: `El valor de «${revision.clave}» está fuera de lo permitido` });
  }

  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;
  const { error } = await db.from('configuracion_incidentes_turno_guardia_sin_cubrir').upsert(
    {
      prestadora_id: prestadoraId,
      regla: corridos,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'prestadora_id' }
  );
  if (error) return responderError(res, error);
  res.json({ ok: true });
});

// --- Cuánto dura hacerse cargo de una alarma ---
//
// El único número del «la tomo yo»: cuántos minutos una alarma deja de insistir desde que alguien
// dice que la está atendiendo. No apaga nada para siempre, y ésa es la razón por la que se
// configura: cuando el rato se cumple, la alarma vuelve como si nadie la hubiera tomado.

panelConfiguracionRouter.get('/alarmas-tomadas', async (req, res) => {
  const db = clienteDelPedido(req);
  const { data, error } = await db
    .from('configuracion_alarmas_tomadas')
    .select('regla')
    .maybeSingle();
  if (error) return responderError(res, error);

  // Que la fila no exista no es un error: es la configuración de fábrica.
  const corrido = data?.regla ?? {};
  res.json({ configuracion: { regla: reglaDeLaTomaDe(corrido), corridos: corrido } });
});

panelConfiguracionRouter.put('/alarmas-tomadas', async (req, res) => {
  const corridos = soloLoQueCorreDeLaToma(req.body?.regla);
  const revision = revisarReglaDeLaToma(corridos);
  if (!revision.ok) {
    return res.status(400).json({ error: `El valor de «${revision.clave}» está fuera de lo permitido` });
  }

  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;
  const { error } = await db.from('configuracion_alarmas_tomadas').upsert(
    {
      prestadora_id: prestadoraId,
      regla: corridos,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'prestadora_id' }
  );
  if (error) return responderError(res, error);
  res.json({ ok: true });
});

// --- El ajuste por índice del valor del Legajo ---
//
// Cómo se actualiza solo lo que cobra cada Asistente según su Legajo cuando sube un índice de
// precios. Es de Careonys y no de la pieza del pago a los Asistentes: el Legajo es de Careonys, y
// la pieza sólo lee el valor que ya quedó ajustado. Las claves son las mismas que las de las
// condiciones de cobro al Cliente, y se guarda sólo lo que difiere de fábrica.

panelConfiguracionRouter.get('/ajuste-del-legajo', async (req, res) => {
  const db = clienteDelPedido(req);
  const { data, error } = await db
    .from('configuracion_ajuste_del_legajo')
    .select('condiciones')
    .maybeSingle();
  if (error) return responderError(res, error);

  // Que la fila no exista no es un error: es la configuración de fábrica.
  res.json({ condiciones: ajusteDelPagoDe(data?.condiciones ?? {}) });
});

panelConfiguracionRouter.put('/ajuste-del-legajo', async (req, res) => {
  const ajuste = ajusteDelPagoQueSePuedeGuardar(req.body?.condiciones);
  if (!ajuste.ok) {
    return res
      .status(400)
      .json({ error: `El valor de «${ajuste.clave}» está fuera de lo permitido`, motivo: 'dato_invalido', clave: ajuste.clave });
  }

  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;
  const { error } = await db.from('configuracion_ajuste_del_legajo').upsert(
    {
      prestadora_id: prestadoraId,
      condiciones: ajuste.valor,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'prestadora_id' }
  );
  if (error) return responderError(res, error);
  res.json({ ok: true });
});

// --- A qué plazo pagan los Clientes ---
//
// Es el plazo que se acordó, y es uno de los tres datos que Careonys le manda al software de
// facturación: cuántas unidades, a qué precio, y a qué plazo. De él sale la fecha de vencimiento
// de cada factura, que hasta ahora se escribía a mano para toda la tanda.
//
// NO HAY VALOR DE FÁBRICA. Una factura con un vencimiento que inventó el sistema se vería
// vencida sin que nadie lo haya acordado. Vacío quiere decir que no se acordó ninguno, y
// entonces la pantalla sigue pidiendo la fecha como hasta ahora.

panelConfiguracionRouter.get('/facturacion-clientes', async (req, res) => {
  const db = clienteDelPedido(req);
  const { data, error } = await db
    .from('configuracion_facturacion_clientes')
    .select('regla')
    .maybeSingle();
  if (error) return responderError(res, error);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;
  // Qué secretos hay cargados se pregunta con el trabajo de la Prestadora: la tabla donde viven,
  // cifrados, no tiene ningún permiso para quien inicia sesión.
  let cargados;
  try {
    cargados = await enLaPrestadora(prestadoraId, 'secretos cargados de la facturación', (dbDelTrabajo) =>
      secretosCargados(dbDelTrabajo, prestadoraId));
  } catch (errorDeLectura) {
    return responderError(res, errorDeLectura);
  }

  res.json({
    configuracion: {
      dias_hasta_el_vencimiento: data?.regla?.dias_hasta_el_vencimiento ?? null,
      // Las condiciones de fábrica con las que se le cobra a cada Cliente: forma de precio,
      // frecuencia, medición y actualización. Lo que la regla no dice sale con el valor de fábrica,
      // así la pantalla muestra siempre lo que rige.
      ...condicionesDe(data?.regla, null),
      sigue_la_cobranza: sigueLaCobranza(data?.regla),
      entrega_la_factura: entregaLaFactura(data?.regla),
      // Del secreto sale de acá si está cargado o no, nunca su contenido: ni en claro ni cifrado.
      aviso_de_restriccion_conectado: cargados.has(USO.AVISO_DE_COBRANZA),
      // Lo mismo para el secreto con el que firma el software de facturación, que es otro: son dos
      // software distintos y pueden ser de dos proveedores que no se conocen.
      aviso_de_facturacion_conectado: cargados.has(USO.AVISO_DE_FACTURACION),
      // Para que la pantalla pueda mostrar a qué dirección tiene que escribir el otro
      // software. No es un secreto: sin el secreto de firma, conocerla no sirve de nada.
      prestadora_id: prestadoraId,
    },
  });
});

panelConfiguracionRouter.put('/facturacion-clientes', async (req, res) => {
  const revision = plazoQueSePuedeGuardar(req.body?.dias_hasta_el_vencimiento);
  if (!revision.ok) {
    return res.status(400).json({ error: 'El plazo de pago está fuera de lo permitido' });
  }

  if (req.body?.sigue_la_cobranza !== undefined && typeof req.body.sigue_la_cobranza !== 'boolean') {
    return res.status(400).json({ error: 'El seguimiento de la cobranza se enciende o se apaga' });
  }

  if (req.body?.entrega_la_factura !== undefined && typeof req.body.entrega_la_factura !== 'boolean') {
    return res.status(400).json({ error: 'La entrega de la factura se enciende o se apaga' });
  }

  // Las condiciones con las que se le cobra a cada Cliente. Se guarda sólo lo que difiere de
  // fábrica, por lo mismo que el seguimiento de la cobranza: lo que repite el valor de fábrica hace
  // creer que alguien lo decidió.
  const entradaDeCondiciones = Object.fromEntries(
    CLAVES_DE_LAS_CONDICIONES.filter((clave) => req.body?.[clave] !== undefined).map((clave) => [clave, req.body[clave]])
  );
  const condiciones = condicionesQueSePuedenGuardar(entradaDeCondiciones);
  if (!condiciones.ok) {
    return res.status(400).json({ error: 'Una de las condiciones de cobro no es válida. Revise los valores e intente nuevamente.' });
  }

  // Vacío se guarda como objeto vacío y no como un cero: cero es «paga el mismo día» y vacío es
  // «no se acordó nada». Son dos cosas distintas y la pantalla se comporta distinto con cada una.
  const regla = revision.valor === null ? {} : { dias_hasta_el_vencimiento: revision.valor };

  // Encendido es lo de fábrica, así que sólo se guarda el apagado: una regla que repite el valor
  // de fábrica hace creer que alguien lo decidió.
  if (req.body?.sigue_la_cobranza === false) regla.sigue_la_cobranza = false;

  // Lo mismo con la entrega de la factura, que es otra decisión: hay Prestadoras que reparten las
  // facturas por su cuenta y siguen llevando el saldo acá.
  if (req.body?.entrega_la_factura === false) regla.entrega_la_factura = false;

  Object.assign(regla, condiciones.valor);

  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;
  const { error } = await db.from('configuracion_facturacion_clientes').upsert(
    {
      prestadora_id: prestadoraId,
      regla,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'prestadora_id' }
  );
  if (error) return responderError(res, error);
  res.json({ ok: true });
});

// Los índices públicos con los que se puede actualizar un precio. Es un catálogo de la base, igual
// para todas las Prestadoras: la pantalla no escribe ninguna lista propia.
panelConfiguracionRouter.get('/facturacion-clientes/indices', async (req, res) => {
  const { data, error } = await clienteDelPedido(req)
    .from('indices_de_actualizacion')
    .select('codigo, nombre, fuente')
    .order('nombre');
  if (error) return responderError(res, error);
  res.json({ indices: data || [] });
});

// El secreto con el que el otro software de créditos y cobranzas firma lo que entrega.
//
// Se cierra más que el resto de la configuración, por lo mismo que las credenciales de WhatsApp:
// es una llave de la Prestadora, y Superadmin es un rol técnico de CeltaTech. Quien lo carga es
// Admin, y una vez cargado no vuelve a mostrarse: se guarda cifrado con la clave de la Prestadora
// y no sale nada hacia el navegador. Para cambiarlo se escribe uno nuevo, que reemplaza al anterior.
const soloAdminParaElSecretoDelAviso = exigirAdminDePrestadora(
  'La clave del software de cobranzas es de la Prestadora: solo Admin puede cambiarla'
);

panelConfiguracionRouter.put(
  '/facturacion-clientes/secreto-del-aviso',
  soloAdminParaElSecretoDelAviso,
  async (req, res) => {
    const secreto = String(req.body?.secreto ?? '').trim();
    if (secreto.length < LARGO_MINIMO_DEL_SECRETO_DEL_AVISO) {
      return res.status(400).json({ error: 'El secreto es demasiado corto' });
    }

    const prestadoraId = await prestadoraVisibleOContestar(clienteDelPedido(req), res);
    if (!prestadoraId) return;
    // Con el trabajo de la Prestadora: la tabla de los secretos no tiene ningún permiso para quien
    // inicia sesión. La Prestadora es la que la base acaba de dejar ver.
    try {
      await enLaPrestadora(prestadoraId, 'secreto del aviso de cobranza', (dbDelTrabajo) =>
        guardarSecretoDeTercero(dbDelTrabajo, prestadoraId, USO.AVISO_DE_COBRANZA, secreto));
    } catch (error) {
      return responderError(res, error, estadoDelErrorDeSecreto(error));
    }
    res.json({ ok: true });
  }
);

// El secreto con el que el software de facturación firma lo que emitió.
//
// Es otro secreto, y no el mismo de arriba a propósito: el que factura y el que sigue la cobranza
// pueden ser dos software de dos proveedores que no se conocen, y compartir el secreto haría que
// rotar el de uno rompiera el del otro.
//
// Se cierra igual que aquél: lo carga Admin, no se muestra nunca más, y para cambiarlo se escribe
// uno nuevo que reemplaza al anterior.
const soloAdminParaElSecretoDeFacturacion = exigirAdminDePrestadora(
  'La clave del software de facturación es de la Prestadora: solo Admin puede cambiarla'
);

panelConfiguracionRouter.put(
  '/facturacion-clientes/secreto-del-aviso-de-facturacion',
  soloAdminParaElSecretoDeFacturacion,
  async (req, res) => {
    const secreto = String(req.body?.secreto ?? '').trim();
    if (secreto.length < LARGO_MINIMO_DEL_SECRETO_DEL_AVISO) {
      return res.status(400).json({ error: 'El secreto es demasiado corto' });
    }

    const prestadoraId = await prestadoraVisibleOContestar(clienteDelPedido(req), res);
    if (!prestadoraId) return;
    // Con el trabajo de la Prestadora, por lo mismo que el secreto de arriba.
    try {
      await enLaPrestadora(prestadoraId, 'secreto del aviso de facturación', (dbDelTrabajo) =>
        guardarSecretoDeTercero(dbDelTrabajo, prestadoraId, USO.AVISO_DE_FACTURACION, secreto));
    } catch (error) {
      return responderError(res, error, estadoDelErrorDeSecreto(error));
    }
    res.json({ ok: true });
  }
);

// --- WhatsApp: credenciales de Meta Cloud API. Se guardan cifradas con la clave de la
//     Prestadora (`utils/secretosDeTerceros.js`) y nunca vuelven a mostrarse en el Panel ---
//
// Acá se cierra más que en el resto del router. El candado de arriba
// (`soloAdministracion`) deja pasar a Superadmin, y para casi toda la configuración está bien:
// Superadmin es quien da soporte. Pero estas tres claves son con las que la Prestadora habla
// con Meta, y Superadmin es un rol técnico de CeltaTech: no tiene por qué poder leer si están
// cargadas ni, mucho menos, reemplazarlas. El permiso de acceso tampoco lo habilita —
// existe para mirar los datos de una Organización por vez y queda auditada, no para alcanzar
// sus credenciales (`panel/src/lib/roles.js`, `esAdminDePrestadora`).
//
// Se agrega encima del de router en vez de tocar aquél, porque aquél protege bien al resto de
// la configuración y ahí Superadmin sí tiene que entrar. Sumar un candado nunca abre nada.
const soloAdminDePrestadora = exigirAdminDePrestadora(
  'Las credenciales de WhatsApp son de la Prestadora: solo Admin puede verlas y cambiarlas'
);

panelConfiguracionRouter.get('/whatsapp', soloAdminDePrestadora, conWhatsapp, async (req, res) => {
  const db = clienteDelPedido(req);
  const { data, error } = await db
    .from('configuracion_whatsapp_prestadora')
    .select('prestadora_id, activo, numero_telefono, waba_id, phone_number_id, verificado_at, updated_at')
    .maybeSingle();
  if (error) return responderError(res, error);
  const prestadoraId = data?.prestadora_id ?? await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;
  // De los tres secretos sale de acá si están cargados o no, nunca su contenido: ni en claro ni
  // cifrado. La tabla donde viven no tiene permiso para quien inicia sesión: se pregunta con el
  // trabajo de la Prestadora.
  let cargados;
  try {
    cargados = await enLaPrestadora(prestadoraId, 'secretos cargados de WhatsApp', (dbDelTrabajo) =>
      secretosCargados(dbDelTrabajo, prestadoraId));
  } catch (errorDeLectura) {
    return responderError(res, errorDeLectura);
  }
  res.json({
    whatsapp: data
      ? {
          ...data,
          token_cargado: cargados.has(USO.WHATSAPP_TOKEN_DE_ACCESO),
          app_secret_cargado: cargados.has(USO.WHATSAPP_SECRETO_DE_LA_APLICACION),
          verify_token_cargado: cargados.has(USO.WHATSAPP_TOKEN_DEL_SALUDO),
        }
      : {
          prestadora_id: prestadoraId,
          activo: false,
          numero_telefono: null,
          waba_id: null,
          phone_number_id: null,
          verificado_at: null,
          token_cargado: false,
          app_secret_cargado: false,
          verify_token_cargado: false,
        },
  });
});

panelConfiguracionRouter.patch('/whatsapp', soloAdminDePrestadora, conWhatsapp, async (req, res) => {
  const { activo, numero_telefono, waba_id, phone_number_id, token, app_secret, verify_token } = req.body;
  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;

  const { error } = await db
    .from('configuracion_whatsapp_prestadora')
    .upsert({
      prestadora_id: prestadoraId,
      activo,
      numero_telefono,
      waba_id,
      phone_number_id,
      updated_at: new Date().toISOString(),
    });
  if (error) return responderError(res, error);

  // Con el trabajo de la Prestadora, las tres claves: la tabla donde se guardan, cifradas con la
  // clave de la Prestadora, no tiene permiso para quien inicia sesión. La Prestadora es la que la
  // base acaba de dejar ver. Son el token de acceso, el secreto de la aplicación —con el que se
  // comprueba la firma de cada mensaje que entra de Meta— y el token del saludo inicial.
  const claves = [
    [USO.WHATSAPP_TOKEN_DE_ACCESO, token],
    [USO.WHATSAPP_SECRETO_DE_LA_APLICACION, app_secret],
    [USO.WHATSAPP_TOKEN_DEL_SALUDO, verify_token],
  ].filter(([, texto]) => texto);
  try {
    for (const [uso, texto] of claves) {
      await enLaPrestadora(prestadoraId, 'claves de WhatsApp', (dbDelTrabajo) =>
        guardarSecretoDeTercero(dbDelTrabajo, prestadoraId, uso, texto));
    }
  } catch (errorAlGuardar) {
    return responderError(res, errorAlGuardar, estadoDelErrorDeSecreto(errorAlGuardar));
  }

  res.json({ ok: true });
});

// --- El correo de esta Prestadora: desde dónde sale y adónde vuelven las respuestas ---
//
// Acá no se pide ningún servidor de correo ni ninguna contraseña, y no es un olvido. Cada
// Prestadora manda desde una dirección propia bajo el dominio del producto, que le fija el alta
// (`utils/casillaDeEnvio.js`) y que despacha el mismo servicio para todas. Lo único que la
// Prestadora elige es **adónde quiere que le lleguen las respuestas**, porque esa dirección sólo
// manda: quien le conteste un mensaje le estaría escribiendo a un buzón que no existe
// (`utils/reenvioDeRespuestas.js`).
//
// Y por eso tampoco lleva el candado angosto que llevaba la contraseña: la casilla de respuestas
// no es un secreto, es el mismo `configuracion_prestadora.email` que ya se edita desde la
// pantalla de datos de la empresa. Dos puertas sobre el mismo dato con cerraduras distintas es
// una sola puerta mal cerrada.

// Lo que la pantalla necesita saber para explicar en qué estado está el correo de esta
// Prestadora. Son cuatro cosas distintas y ninguna se deduce de otra, así que se arman juntas y
// las devuelven tanto la lectura como el guardado.
async function estadoDelCorreoDe(db) {
  const { data } = await db
    .from('configuracion_prestadora')
    .select('email')
    .maybeSingle();

  const { data: prestadora } = await db
    .from('prestadoras')
    .select('regla_reenvio')
    .maybeSingle();

  const emailRespuestas = data?.email ?? null;

  return {
    // La dirección desde la que sale el correo no viaja hasta acá a propósito. Es un recurso
    // del sistema, no de la Prestadora: ella nunca la usa, nunca entra a esa casilla y no
    // necesita saber que existe. Lo suyo es adónde quiere que le lleguen las respuestas.
    email_respuestas: emailRespuestas,
    reenvio_abierto: Boolean(prestadora?.regla_reenvio),
    // Se pregunta en el momento: el clic con el que se confirma la casilla lo da una persona
    // cuando quiere, así que un valor guardado diría «sin confirmar» para siempre.
    respuestas_confirmadas: await respuestasConfirmadas(emailRespuestas),
    // Sin el servicio configurado no hay reenvío posible, y la pantalla lo dice en vez de
    // mostrar un reenvío cerrado como si fuera una falla de esta Prestadora.
    servicio_configurado: hayReenvioConfigurado(),
  };
}

panelConfiguracionRouter.get('/correo', async (req, res) => {
  try {
    res.json({ correo: await estadoDelCorreoDe(clienteDelPedido(req)) });
  } catch (error) {
    responderError(res, error);
  }
});

panelConfiguracionRouter.patch('/correo', async (req, res) => {
  const { email_respuestas: emailRespuestas } = req.body;

  if (!esDireccionDeCorreo(emailRespuestas)) {
    // Mismo motivo que la casilla mal escrita en el alta: es el mismo dato y se arregla igual.
    return responderError(res, new ErrorConMotivo('correo_invalido'));
  }

  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;

  const { data, error } = await db
    .from('configuracion_prestadora')
    .update({ email: emailRespuestas, updated_at: new Date().toISOString() })
    .eq('prestadora_id', prestadoraId)
    .select('prestadora_id');
  if (error) return responderError(res, error);
  if (!data?.length) return res.status(404).json({ error: 'Esta Prestadora todavía no tiene configuración cargada' });

  // El reenvío tiene que seguir a la casilla. Si se guardara la casilla nueva sin mover el
  // reenvío, las respuestas seguirían yendo a la vieja y nadie se enteraría.
  const { data: prestadora } = await db
    .from('prestadoras')
    .select('regla_reenvio')
    .maybeSingle();

  await apuntarReenvioDeRespuestas({
    prestadoraId,
    direccionDeEnvio: await direccionDeEnvioDe(prestadoraId),
    emailRespuestas,
    reglaAnterior: prestadora?.regla_reenvio ?? null,
  });

  res.json({ correo: await estadoDelCorreoDe(db) });
});

// --- WhatsApp: plantillas de mensaje (requieren aprobación de Meta antes de poder
//     usarse para un mensaje que la prestadora inicia) ---
panelConfiguracionRouter.get('/whatsapp/plantillas', conWhatsapp, async (req, res) => {
  const { data, error } = await clienteDelPedido(req)
    .from('plantillas_whatsapp')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) return responderError(res, error);
  res.json({ plantillas: data });
});

panelConfiguracionRouter.post('/whatsapp/plantillas', conWhatsapp, async (req, res) => {
  const { nombre_interno, categoria, idioma, cuerpo_texto } = req.body;
  if (!nombre_interno || !categoria || !cuerpo_texto) {
    return res.status(400).json({ error: 'Faltan nombre_interno, categoria o cuerpo_texto' });
  }
  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;
  const { error } = await db.from('plantillas_whatsapp').insert({
    nombre_interno,
    categoria,
    idioma: idioma || 'es-AR',
    cuerpo_texto,
    prestadora_id: prestadoraId,
    created_by: req.usuarioPanel.id,
  });
  if (error) return responderError(res, error);
  res.json({ ok: true });
});

// Lo único que se edita a mano es el texto, y solamente mientras la plantilla es un borrador. El
// estado y el identificador de Meta los escribe el alta de acá abajo con lo que Meta contesta:
// puestos a mano decían que la plantilla estaba aprobada sin que nadie lo hubiera preguntado.
panelConfiguracionRouter.patch('/whatsapp/plantillas/:id', conWhatsapp, async (req, res) => {
  const { cuerpo_texto } = req.body;
  if (!cuerpo_texto) return responderError(res, new ErrorConMotivo('faltan_datos', 'Falta cuerpo_texto'));

  const { data, error } = await clienteDelPedido(req)
    .from('plantillas_whatsapp')
    .update({ cuerpo_texto, updated_at: new Date().toISOString() })
    .eq('id', req.params.id)
    .eq('estado', 'borrador')
    .select('id');
  if (error) return responderError(res, error);
  // La que no existe, la de otra Prestadora y la que ya salió hacia Meta contestan lo mismo: el
  // texto de una plantilla que ya se mandó no se cambia de este lado sin que Meta se entere.
  if (!data?.length) return responderError(res, new ErrorConMotivo('no_encontrado', 'Plantilla inexistente, de otra Prestadora o ya enviada'));
  res.json({ ok: true });
});

// La IA escribe el texto, y quien coordina decide. Las dos rutas que siguen no guardan nada ni le
// mandan nada a Meta: devuelven una propuesta, que se ve en la pantalla antes de usarla. Guardarla
// sola sería escribir en nombre de la Prestadora un texto que nadie leyó
// (`docs/PRD_06_WhatsApp_IA.md:49`).
panelConfiguracionRouter.post('/whatsapp/plantillas/redactar', conWhatsapp, conPlantillasConIa, async (req, res) => {
  const { proposito, categoria } = req.body ?? {};
  try {
    const prestadoraId = await prestadoraVisible(clienteDelPedido(req));
    // El idioma no se le pregunta a la pantalla: es el de la Prestadora, resuelto donde ya se
    // resuelve para todos los mensajes.
    const propuesta = await redactarPlantillaWhatsapp({
      proposito,
      categoria,
      idioma: await idiomaDeLaPrestadora(clienteDelPedido(req), prestadoraId),
      prestadoraId,
    });
    res.json({ propuesta });
  } catch (err) {
    responderError(res, err);
  }
});

// Corregir la que Meta rechazó, leyendo lo que Meta objetó. Lo que hoy queda escrito en la fila es
// la sigla con la que Meta nombra su objeción, en inglés; acá se convierte en otro texto.
panelConfiguracionRouter.post('/whatsapp/plantillas/:id/corregir', conWhatsapp, conPlantillasConIa, async (req, res) => {
  const { data: filas, error } = await clienteDelPedido(req)
    .from('plantillas_whatsapp')
    .select('id, prestadora_id, categoria, idioma, cuerpo_texto, motivo_rechazo')
    .eq('id', req.params.id);
  if (error) return responderError(res, error);
  const fila = filas?.[0];
  if (!fila) return responderError(res, new ErrorConMotivo('no_encontrado', 'Plantilla inexistente o de otra Prestadora'));
  // La Prestadora sale de la fila que la base dejó ver; a la IA le llega la plantilla sin ella,
  // como antes.
  const { prestadora_id: prestadoraId, ...plantilla } = fila;

  try {
    const propuesta = await corregirPlantillaWhatsapp({
      plantilla,
      prestadoraId,
    });
    res.json({ propuesta });
  } catch (err) {
    responderError(res, err);
  }
});

// Dar de alta la plantilla en Meta. Hasta que esto existió, el botón del Panel cambiaba el estado
// guardado y nada más.
panelConfiguracionRouter.post('/whatsapp/plantillas/:id/enviar-a-meta', conWhatsapp, async (req, res) => {
  const db = clienteDelPedido(req);
  const { data: filas, error } = await db.from('plantillas_whatsapp').select('*').eq('id', req.params.id);
  if (error) return responderError(res, error);
  const plantilla = filas?.[0];
  if (!plantilla) return responderError(res, new ErrorConMotivo('no_encontrado', 'Plantilla inexistente o de otra Prestadora'));
  if (plantilla.estado !== 'borrador') {
    return responderError(res, new ErrorConMotivo('plantilla_ya_enviada', `Estado ${plantilla.estado}`));
  }

  let resultado;
  try {
    resultado = await darDeAltaEnMeta(plantilla);
  } catch (err) {
    // Lo que Meta objetó queda guardado en la fila: es lo que hay que corregir para volver a
    // intentarlo, y la plantilla se queda en borrador justamente para poder corregirla.
    if (err.motivo === 'meta_no_acepto') {
      await db
        .from('plantillas_whatsapp')
        .update({ motivo_rechazo: err.message, updated_at: new Date().toISOString() })
        .eq('id', plantilla.id);
    }
    return responderError(res, err);
  }

  const { error: errorGuardado } = await db
    .from('plantillas_whatsapp')
    .update({
      meta_template_id: resultado.metaTemplateId,
      estado: resultado.estado,
      motivo_rechazo: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', plantilla.id);
  if (errorGuardado) return responderError(res, errorGuardado);

  res.json({ ok: true, estado: resultado.estado });
});

// Preguntarle a Meta cómo quedaron las plantillas que ya salieron. El camino normal es lo que
// Meta manda sola, que entra por `whatsappWebhook.js` y no le pide nada a nadie; esto es la
// otra puerta, para cuando esa entrada no está conectada o se perdió una. Se pregunta por todas en
// un solo pedido y se escriben únicamente las que cambiaron.
panelConfiguracionRouter.post('/whatsapp/plantillas/consultar-a-meta', conWhatsapp, async (req, res) => {
  const db = clienteDelPedido(req);
  const { data: plantillas, error } = await db
    .from('plantillas_whatsapp')
    .select('id, meta_template_id, estado, motivo_rechazo')
    .not('meta_template_id', 'is', null);
  if (error) return responderError(res, error);

  let estados;
  try {
    estados = await traerEstadosDeMeta(await prestadoraVisible(db));
  } catch (err) {
    return responderError(res, err);
  }

  let cambiadas = 0;
  for (const plantilla of plantillas ?? []) {
    const enMeta = estados.get(String(plantilla.meta_template_id));
    if (!enMeta) continue;
    if (enMeta.estado === plantilla.estado && (enMeta.motivo ?? null) === (plantilla.motivo_rechazo ?? null)) continue;

    const { error: errorGuardado } = await db
      .from('plantillas_whatsapp')
      .update({
        estado: enMeta.estado,
        motivo_rechazo: enMeta.motivo,
        updated_at: new Date().toISOString(),
      })
      .eq('id', plantilla.id);
    if (errorGuardado) return responderError(res, errorGuardado);
    cambiadas += 1;
  }

  res.json({ ok: true, cambiadas });
});

panelConfiguracionRouter.delete('/whatsapp/plantillas/:id', conWhatsapp, async (req, res) => {
  const { data, error } = await clienteDelPedido(req)
    .from('plantillas_whatsapp')
    .delete()
    .eq('id', req.params.id)
    .select('id');
  if (error) return responderError(res, error);
  if (!data?.length) return res.status(404).json({ error: 'No se encontró esa plantilla de WhatsApp' });
  res.json({ ok: true });
});

// --- Los tipos de documento que la Prestadora le pide a sus Asistentes, con a quién se le pide
//     cada uno («Se pide a»: tipos de Asistente) y quién lo otorga («Otorgado por»: organismos),
//     más el plazo de preaviso de vencimiento.
//
//     Los tipos y sus dos listas se escriben con la credencial de quien pide: la base sólo deja
//     gestionarlos a la administración, y sólo los de su Prestadora. El plazo vive en la tabla
//     "prestadoras", que por RLS sólo modifica superadmin: se lee con la credencial de quien pide,
//     y el cambio va con el trabajo de la Prestadora que la base deja ver. ---

const COLUMNAS_DEL_TIPO_DE_DOCUMENTO =
  'id, nombre, activo, vencimiento, periodo_cantidad, periodo_unidad, lleva_numero, requisitos, ' +
  'enlace_para_obtenerlo, impide_trabajar, dias_de_gracia';

// Los tres valores los fija una restricción de la base; acá se repiten como validación de
// entrada, para contestar un motivo en vez de un error de la base.
const FORMAS_DE_VENCER = ['no_vence', 'fecha_del_documento', 'plazo_desde_emision'];

function textoOpcional(valor) {
  if (valor === undefined) return undefined;
  if (valor === null) return null;
  if (typeof valor !== 'string') throw new ErrorConMotivo('tipo_de_documento_invalido');
  return valor.trim() || null;
}

function booleanoOpcional(valor) {
  if (valor === undefined) return undefined;
  if (typeof valor !== 'boolean') throw new ErrorConMotivo('tipo_de_documento_invalido');
  return valor;
}

function listaDeIds(valor) {
  if (valor === undefined) return undefined;
  if (!Array.isArray(valor) || valor.some((id) => typeof id !== 'string' || !id)) {
    throw new ErrorConMotivo('tipo_de_documento_invalido');
  }
  return [...new Set(valor)];
}

/**
 * Las columnas del tipo que vinieron en el cuerpo, validadas. `actual` es la fila de hoy cuando se
 * modifica: el vencimiento y su plazo se validan juntos, con lo que llega encima de lo que había.
 */
function columnasDelTipo(cuerpo, actual = null) {
  const cambios = {};

  if (cuerpo.nombre !== undefined) {
    const nombre = textoOpcional(cuerpo.nombre);
    if (!nombre) throw new ErrorConMotivo('faltan_datos');
    cambios.nombre = nombre;
  }
  for (const campo of ['requisitos', 'enlace_para_obtenerlo']) {
    const valor = textoOpcional(cuerpo[campo]);
    if (valor !== undefined) cambios[campo] = valor;
  }
  for (const campo of ['activo', 'lleva_numero', 'impide_trabajar']) {
    const valor = booleanoOpcional(cuerpo[campo]);
    if (valor !== undefined) cambios[campo] = valor;
  }
  if (cuerpo.dias_de_gracia !== undefined) {
    if (!Number.isInteger(cuerpo.dias_de_gracia) || cuerpo.dias_de_gracia < 0) {
      throw new ErrorConMotivo('tipo_de_documento_invalido');
    }
    cambios.dias_de_gracia = cuerpo.dias_de_gracia;
  }

  const tocaElVencimiento = ['vencimiento', 'periodo_cantidad', 'periodo_unidad'].some((c) => cuerpo[c] !== undefined);
  if (tocaElVencimiento || !actual) {
    const vencimiento = cuerpo.vencimiento ?? actual?.vencimiento ?? 'no_vence';
    if (!FORMAS_DE_VENCER.includes(vencimiento)) throw new ErrorConMotivo('tipo_de_documento_invalido');
    cambios.vencimiento = vencimiento;
    if (vencimiento === 'plazo_desde_emision') {
      const cantidad = cuerpo.periodo_cantidad !== undefined ? cuerpo.periodo_cantidad : actual?.periodo_cantidad;
      const unidad = cuerpo.periodo_unidad !== undefined ? cuerpo.periodo_unidad : actual?.periodo_unidad;
      if (!Number.isInteger(cantidad) || cantidad <= 0 || typeof unidad !== 'string' || !unidad) {
        throw new ErrorConMotivo('tipo_de_documento_invalido');
      }
      cambios.periodo_cantidad = cantidad;
      cambios.periodo_unidad = unidad;
    } else {
      // Sin plazo desde la emisión no hay plazo: la base exige que los dos queden vacíos.
      cambios.periodo_cantidad = null;
      cambios.periodo_unidad = null;
    }
  }

  return cambios;
}

/** Los ids de tipos de Asistente que esta Prestadora puede elegir: los generales y los suyos. */
async function tiposDeAsistenteElegibles(db, prestadoraId) {
  const { data, error } = await db
    .from('tipos_asistente')
    .select('id')
    .or(`prestadora_id.is.null,prestadora_id.eq.${prestadoraId}`);
  if (error) throw error;
  return (data ?? []).map((fila) => fila.id);
}

async function organismosElegibles(db) {
  const { data, error } = await db.from('organismos_otorgantes').select('id').eq('activo', true);
  if (error) throw error;
  return (data ?? []).map((fila) => fila.id);
}

/**
 * Reemplaza la lista entera de una de las dos tablas que cuelgan del tipo. Cada id se comprueba
 * contra lo que la Prestadora puede elegir: uno que no está es un dato mal cargado.
 */
async function reemplazarLista(db, { tabla, columna, prestadoraId, tipoDocumentoId, ids, elegibles }) {
  if (ids.some((id) => !elegibles.includes(id))) throw new ErrorConMotivo('tipo_de_documento_invalido');
  const { data: anteriores, error: errorAnteriores } = await db
    .from(tabla)
    .select(columna)
    .eq('tipo_documento_id', tipoDocumentoId);
  if (errorAnteriores) throw errorAnteriores;
  const filas = (lista) =>
    lista.map((id) => ({ prestadora_id: prestadoraId, tipo_documento_id: tipoDocumentoId, [columna]: id }));

  const { error: errorBorrado } = await db.from(tabla).delete().eq('tipo_documento_id', tipoDocumentoId);
  if (errorBorrado) throw errorBorrado;
  if (!ids.length) return;
  const { error } = await db.from(tabla).insert(filas(ids));
  if (error) {
    // La lista no queda vacía a mitad de camino: vuelve la que estaba.
    const previa = (anteriores ?? []).map((f) => f[columna]);
    if (previa.length) {
      const { error: errorReponer } = await db.from(tabla).insert(filas(previa));
      if (errorReponer) console.error(`No se pudo reponer ${tabla} del tipo ${tipoDocumentoId}:`, errorReponer.message);
    }
    throw error;
  }
}

/** Las dos listas del cuerpo, si vinieron, guardadas. Devuelve qué listas cambió. */
async function guardarListas(db, { prestadoraId, tipoDocumentoId, tipoAsistenteIds, organismoIds }) {
  const cambiadas = [];
  if (tipoAsistenteIds !== undefined) {
    await reemplazarLista(db, {
      tabla: 'tipos_documento_por_tipo_asistente',
      columna: 'tipo_asistente_id',
      prestadoraId,
      tipoDocumentoId,
      ids: tipoAsistenteIds,
      elegibles: await tiposDeAsistenteElegibles(db, prestadoraId),
    });
    cambiadas.push('tipo_asistente_ids');
  }
  if (organismoIds !== undefined) {
    await reemplazarLista(db, {
      tabla: 'organismos_por_tipo_documento',
      columna: 'organismo_id',
      prestadoraId,
      tipoDocumentoId,
      ids: organismoIds,
      elegibles: await organismosElegibles(db),
    });
    cambiadas.push('organismo_ids');
  }
  return cambiadas;
}

/** Los tipos con las dos listas que cuelgan de cada uno. */
async function tiposConSusListas(db, filtroId = null) {
  let consulta = db.from('tipos_documento_asistente').select(COLUMNAS_DEL_TIPO_DE_DOCUMENTO).order('nombre');
  if (filtroId) consulta = consulta.eq('id', filtroId);
  const { data: tipos, error } = await consulta;
  if (error) throw error;
  if (!tipos?.length) return [];

  const ids = tipos.map((t) => t.id);
  const [{ data: porTipoAsistente, error: e1 }, { data: porOrganismo, error: e2 }] = await Promise.all([
    db.from('tipos_documento_por_tipo_asistente').select('tipo_documento_id, tipo_asistente_id').in('tipo_documento_id', ids),
    db.from('organismos_por_tipo_documento').select('tipo_documento_id, organismo_id').in('tipo_documento_id', ids),
  ]);
  if (e1) throw e1;
  if (e2) throw e2;

  return tipos.map((tipo) => ({
    ...tipo,
    tipo_asistente_ids: (porTipoAsistente ?? []).filter((f) => f.tipo_documento_id === tipo.id).map((f) => f.tipo_asistente_id),
    organismo_ids: (porOrganismo ?? []).filter((f) => f.tipo_documento_id === tipo.id).map((f) => f.organismo_id),
  }));
}

// La unidad del plazo es una clave del catálogo de períodos: una que no existe la frena la base.
function errorDelTipo(error) {
  if (error?.code === '23503' || error?.code === '23514') return new ErrorConMotivo('tipo_de_documento_invalido', error.message);
  return error;
}

panelConfiguracionRouter.get('/documentos-tipo', async (req, res) => {
  try {
    const db = clienteDelPedido(req);
    const [tipos, { data: prestadora, error: errorPrestadora }] = await Promise.all([
      tiposConSusListas(db),
      db.from('prestadoras').select('dias_aviso_vencimiento_documentos').single(),
    ]);
    if (errorPrestadora) throw errorPrestadora;
    res.json({ tipos, dias_aviso_vencimiento_documentos: prestadora.dias_aviso_vencimiento_documentos });
  } catch (error) {
    return responderError(res, error);
  }
});

panelConfiguracionRouter.post('/documentos-tipo', async (req, res) => {
  const db = clienteDelPedido(req);
  try {
    const cuerpo = req.body ?? {};
    if (!textoOpcional(cuerpo.nombre ?? null)) throw new ErrorConMotivo('faltan_datos');
    const columnas = columnasDelTipo(cuerpo);
    const tipoAsistenteIds = listaDeIds(cuerpo.tipo_asistente_ids);
    const organismoIds = listaDeIds(cuerpo.organismo_ids);

    const prestadoraId = await prestadoraVisible(db);

    const { data: tipo, error } = await db
      .from('tipos_documento_asistente')
      .insert({ ...columnas, prestadora_id: prestadoraId })
      .select('id')
      .single();
    if (error) throw errorDelTipo(error);

    try {
      // Sin «Se pide a», se le pide a todos los tipos de Asistente que la Prestadora puede elegir.
      await guardarListas(db, {
        prestadoraId,
        tipoDocumentoId: tipo.id,
        tipoAsistenteIds: tipoAsistenteIds ?? await tiposDeAsistenteElegibles(db, prestadoraId),
        organismoIds,
      });
    } catch (errorListas) {
      // Un tipo sin sus listas no queda a medias: se borra y se contesta el error de las listas.
      await db.from('tipos_documento_asistente').delete().eq('id', tipo.id);
      throw errorListas;
    }

    await registrarActividad(req.usuarioPanel, ACCION_MODIFICACION_CRITICA, {
      tablaAfectada: 'tipos_documento_asistente',
      registroId: tipo.id,
      camposCambiados: [...Object.keys(columnas), 'tipo_asistente_ids', ...(organismoIds ? ['organismo_ids'] : [])],
    });

    const [creado] = await tiposConSusListas(db, tipo.id);
    res.status(201).json({ tipo: creado });
  } catch (error) {
    return responderError(res, error);
  }
});

panelConfiguracionRouter.patch('/documentos-tipo/plazo-aviso', async (req, res) => {
  const { dias } = req.body;
  if (!Number.isInteger(dias) || dias <= 0) {
    return res.status(400).json({ error: 'dias debe ser un entero positivo' });
  }
  const prestadoraId = await prestadoraVisibleOContestar(clienteDelPedido(req), res);
  if (!prestadoraId) return;
  // Con el trabajo de la Prestadora: la fila de la Prestadora sólo la modifica superadmin por RLS.
  const { error } = await enLaPrestadora(prestadoraId, 'configuración de la Prestadora', (dbDelTrabajo) =>
    dbDelTrabajo.from('prestadoras').update({ dias_aviso_vencimiento_documentos: dias }).eq('id', prestadoraId)
  );
  if (error) return responderError(res, error);
  res.json({ ok: true });
});

// Declarada después de `/documentos-tipo/plazo-aviso`, para que «plazo-aviso» no se lea como un id.
panelConfiguracionRouter.patch('/documentos-tipo/:id', async (req, res) => {
  const db = clienteDelPedido(req);
  try {
    const cuerpo = req.body ?? {};
    const { data: actual, error: errorActual } = await db
      .from('tipos_documento_asistente')
      .select('id, prestadora_id, vencimiento, periodo_cantidad, periodo_unidad')
      .eq('id', req.params.id)
      .maybeSingle();
    if (errorActual) throw errorActual;
    if (!actual) throw new ErrorConMotivo('documento_no_encontrado');

    const columnas = columnasDelTipo(cuerpo, actual);
    const tipoAsistenteIds = listaDeIds(cuerpo.tipo_asistente_ids);
    const organismoIds = listaDeIds(cuerpo.organismo_ids);

    if (Object.keys(columnas).length) {
      const { error } = await db.from('tipos_documento_asistente').update(columnas).eq('id', actual.id);
      if (error) throw errorDelTipo(error);
    }
    const listas = await guardarListas(db, {
      prestadoraId: actual.prestadora_id,
      tipoDocumentoId: actual.id,
      tipoAsistenteIds,
      organismoIds,
    });

    const camposCambiados = [...Object.keys(columnas), ...listas];
    if (camposCambiados.length) {
      await registrarActividad(req.usuarioPanel, ACCION_MODIFICACION_CRITICA, {
        tablaAfectada: 'tipos_documento_asistente',
        registroId: actual.id,
        camposCambiados,
      });
    }

    const [tipo] = await tiposConSusListas(db, actual.id);
    res.json({ tipo });
  } catch (error) {
    return responderError(res, error);
  }
});

// Borrar un tipo borra sus dos listas. Si ya hay documentos cargados de ese tipo, la base no lo
// deja borrar —son del Legajo de alguien—, y se contesta que está en uso: se apaga con `activo`.
panelConfiguracionRouter.delete('/documentos-tipo/:id', async (req, res) => {
  try {
    const { data, error } = await clienteDelPedido(req)
      .from('tipos_documento_asistente')
      .delete()
      .eq('id', req.params.id)
      .select('id');
    if (error) {
      if (error.code === '23503') throw new ErrorConMotivo('tipo_de_documento_en_uso', error.message);
      throw error;
    }
    if (!data?.length) throw new ErrorConMotivo('documento_no_encontrado');
    await registrarActividad(req.usuarioPanel, ACCION_BORRADO_DE_DATOS, {
      tablaAfectada: 'tipos_documento_asistente',
      registroId: req.params.id,
    });
    res.json({ ok: true });
  } catch (error) {
    return responderError(res, error);
  }
});

// Los organismos que pueden otorgar un documento: un catálogo del producto, igual para todas las
// Prestadoras, que la base deja leer a cualquiera con sesión.
panelConfiguracionRouter.get('/organismos-otorgantes', async (req, res) => {
  try {
    const { data, error } = await clienteDelPedido(req)
      .from('organismos_otorgantes')
      .select('id, nombre, pais, enlace_comprobacion')
      .eq('activo', true)
      .order('orden');
    if (error) throw error;
    res.json({ organismos: data ?? [] });
  } catch (error) {
    return responderError(res, error);
  }
});

// --- Catálogo de motivos de aviso previo de guardia, configurable por prestadora. Mismo patrón
//     que /documentos-tipo. ---
panelConfiguracionRouter.get('/motivos-aviso-previo', async (req, res) => {
  const { data, error } = await clienteDelPedido(req)
    .from('motivos_aviso_previo_turno_guardia')
    .select('*')
    .order('nombre');
  if (error) return responderError(res, error);
  res.json({ motivos: data });
});

panelConfiguracionRouter.post('/motivos-aviso-previo', async (req, res) => {
  const { nombre } = req.body;
  if (!nombre) return res.status(400).json({ error: 'Falta nombre' });
  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;
  const { error } = await db
    .from('motivos_aviso_previo_turno_guardia')
    .insert({ nombre, prestadora_id: prestadoraId });
  if (error) return responderError(res, error);
  res.json({ ok: true });
});

panelConfiguracionRouter.patch('/motivos-aviso-previo/:id', async (req, res) => {
  const { nombre, activo } = req.body;
  const { data, error } = await clienteDelPedido(req)
    .from('motivos_aviso_previo_turno_guardia')
    .update({ nombre, activo })
    .eq('id', req.params.id)
    .select('id');
  if (error) return responderError(res, error);
  if (!data?.length) return res.status(404).json({ error: 'No se encontró ese motivo de aviso previo' });
  res.json({ ok: true });
});

// --- Catálogo de motivos de cierre de la atención de un Paciente, configurable por prestadora.
//     Dos niveles: las filas que trae el producto guardan "clave" y su texto sale de las
//     traducciones; las que agrega la prestadora guardan "nombre", escrito por ella. Cada
//     prestadora nace con las siete de fábrica y a partir de ahí la lista es suya: puede
//     apagarlas, borrarlas y agregar las que quiera. La base lo controla en el disparador
//     "validar_motivo_cierres_servicio_paciente", no acá. ---
panelConfiguracionRouter.get('/motivos-cierre-servicio', async (req, res) => {
  const { data, error } = await clienteDelPedido(req)
    .from('motivos_cierre_servicio')
    .select('*')
    .order('orden');
  if (error) return responderError(res, error);
  res.json({ motivos: data });
});

/* Sólo se crean motivos propios: los de fábrica ya vienen sembrados y su clave no la elige
   nadie desde afuera —el texto visible de una clave sale de las traducciones, así que una clave
   inventada acá se mostraría con un guion—. Por eso esta ruta no acepta "clave". */
panelConfiguracionRouter.post('/motivos-cierre-servicio', async (req, res) => {
  const { nombre, pide_detalle } = req.body;
  if (!nombre) return res.status(400).json({ error: 'Falta nombre' });
  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;
  const { error } = await db
    .from('motivos_cierre_servicio')
    .insert({
      nombre,
      pide_detalle: pide_detalle === true,
      prestadora_id: prestadoraId,
    });
  if (error) return responderError(res, error);
  res.json({ ok: true });
});

/* Lo que se puede cambiar de una fila ya creada es si está encendida y si pide detalle. El
   nombre no: es lo que quedó escrito en los cierres que ya se hicieron con ese motivo, y
   cambiarlo acá los dejaría diciendo una cosa distinta de la que se eligió ese día. Para
   corregir un nombre se apaga el motivo y se crea otro. */
panelConfiguracionRouter.patch('/motivos-cierre-servicio/:id', async (req, res) => {
  const { activo, pide_detalle } = req.body;
  const cambios = {};
  if (activo !== undefined) cambios.activo = activo === true;
  if (pide_detalle !== undefined) cambios.pide_detalle = pide_detalle === true;
  if (Object.keys(cambios).length === 0) {
    return res.status(400).json({ error: 'No hay nada que cambiar' });
  }
  cambios.updated_at = new Date().toISOString();
  const { data, error } = await clienteDelPedido(req)
    .from('motivos_cierre_servicio')
    .update(cambios)
    .eq('id', req.params.id)
    .select('id');
  if (error) return responderError(res, error);
  if (!data?.length) return res.status(404).json({ error: 'No se encontró ese motivo de cierre' });
  res.json({ ok: true });
});

/* Borrar no rompe la historia: el cierre guarda el texto del motivo, no una referencia a esta
   fila, así que los cierres viejos siguen diciendo lo que decían. */
panelConfiguracionRouter.delete('/motivos-cierre-servicio/:id', async (req, res) => {
  const { data, error } = await clienteDelPedido(req)
    .from('motivos_cierre_servicio')
    .delete()
    .eq('id', req.params.id)
    .select('id');
  if (error) return responderError(res, error);
  if (!data?.length) return res.status(404).json({ error: 'No se encontró ese motivo de cierre' });
  res.json({ ok: true });
});

// --- La Lista de comprobación para la baja de un Servicio y los motivos de reactivación. Las dos
//     las arma cada Prestadora desde cero, con el mismo molde: un nombre escrito por ella, encendido
//     o apagado, y en los motivos si piden detalle. El nombre no se cambia por lo mismo que el del
//     motivo de cierre: la baja y la reactivación guardan el texto de ese día. ---
function catalogoDeLaPrestadora(ruta, tabla, { conDetalle }) {
  panelConfiguracionRouter.get(ruta, async (req, res) => {
    const { data, error } = await clienteDelPedido(req)
      .from(tabla)
      .select('*')
      .order('orden')
      .order('created_at');
    if (error) return responderError(res, error);
    res.json({ filas: data });
  });

  panelConfiguracionRouter.post(ruta, async (req, res) => {
    const nombre = String(req.body?.nombre ?? '').trim();
    if (!nombre) return responderError(res, new ErrorConMotivo('faltan_datos'));
    const db = clienteDelPedido(req);
    const prestadoraId = await prestadoraVisibleOContestar(db, res);
    if (!prestadoraId) return;
    const fila = { nombre, prestadora_id: prestadoraId };
    if (conDetalle) fila.pide_detalle = req.body?.pide_detalle === true;
    const { error } = await db.from(tabla).insert(fila);
    if (error) return responderError(res, error);
    res.json({ ok: true });
  });

  panelConfiguracionRouter.patch(`${ruta}/:id`, async (req, res) => {
    const { activo, pide_detalle } = req.body ?? {};
    const cambios = {};
    if (activo !== undefined) cambios.activo = activo === true;
    if (conDetalle && pide_detalle !== undefined) cambios.pide_detalle = pide_detalle === true;
    if (Object.keys(cambios).length === 0) return responderError(res, new ErrorConMotivo('faltan_datos'));
    cambios.updated_at = new Date().toISOString();
    const { data, error } = await clienteDelPedido(req)
      .from(tabla)
      .update(cambios)
      .eq('id', req.params.id)
      .select('id');
    if (error) return responderError(res, error);
    if (!data?.length) return responderError(res, new ErrorConMotivo('no_encontrado'));
    res.json({ ok: true });
  });

  panelConfiguracionRouter.delete(`${ruta}/:id`, async (req, res) => {
    const { data, error } = await clienteDelPedido(req)
      .from(tabla)
      .delete()
      .eq('id', req.params.id)
      .select('id');
    if (error) return responderError(res, error);
    if (!data?.length) return responderError(res, new ErrorConMotivo('no_encontrado'));
    res.json({ ok: true });
  });
}

catalogoDeLaPrestadora('/lista-de-comprobacion-baja', 'lista_de_comprobacion_baja_servicio', { conDetalle: false });
catalogoDeLaPrestadora('/motivos-reactivacion-servicio', 'motivos_reactivacion_servicio', { conDetalle: true });
catalogoDeLaPrestadora('/relaciones-laborales', 'relaciones_laborales', { conDetalle: false });
// Los motivos de los viáticos al cubrir un turno de guardia. Nacen con los de fábrica (con clave),
// y la Prestadora agrega, apaga o borra: el viático guarda el motivo, no la fila.
catalogoDeLaPrestadora('/motivos-viatico-turno-guardia', 'motivos_viatico_turno_guardia', { conDetalle: false });

// --- Horizonte de generación de guardias de series abiertas — cron
//     backend/src/utils/generacionSeriesTurnoGuardia.js. Mismo patrón que
//     /documentos-tipo/plazo-aviso: valor en "prestadoras", expuesto acá para reusar el
//     scoping por prestadora ya resuelto en este router. ---
panelConfiguracionRouter.get('/turnos-guardia/horizonte-generacion', async (req, res) => {
  const { data, error } = await clienteDelPedido(req)
    .from('prestadoras')
    .select('dias_generacion_series_turno_guardia')
    .single();
  if (error) return responderError(res, error);
  res.json({ dias_generacion_series_turno_guardia: data.dias_generacion_series_turno_guardia });
});

panelConfiguracionRouter.patch('/turnos-guardia/horizonte-generacion', async (req, res) => {
  const { dias } = req.body;
  if (!Number.isInteger(dias) || dias <= 0) {
    return res.status(400).json({ error: 'dias debe ser un entero positivo' });
  }
  const prestadoraId = await prestadoraVisibleOContestar(clienteDelPedido(req), res);
  if (!prestadoraId) return;
  // Con el trabajo de la Prestadora: la fila de la Prestadora sólo la modifica superadmin por RLS.
  const { error } = await enLaPrestadora(prestadoraId, 'configuración de la Prestadora', (dbDelTrabajo) =>
    dbDelTrabajo.from('prestadoras').update({ dias_generacion_series_turno_guardia: dias }).eq('id', prestadoraId)
  );
  if (error) return responderError(res, error);
  res.json({ ok: true });
});

// --- Si un Servicio programa turnos de guardia sólo con la firma vigente del Responsable de pagos. Lo
//     decide cada Prestadora; de fábrica no se exige. La base lo hace cumplir al programar. Mismo
//     patrón que /turnos-guardia/horizonte-generacion. ---
panelConfiguracionRouter.get('/turnos-guardia/firma-del-pagador', async (req, res) => {
  const { data, error } = await clienteDelPedido(req)
    .from('prestadoras')
    .select('turnos_guardia_solo_con_firma_del_pagador')
    .single();
  if (error) return responderError(res, error);
  res.json({ turnos_guardia_solo_con_firma_del_pagador: data.turnos_guardia_solo_con_firma_del_pagador });
});

panelConfiguracionRouter.patch('/turnos-guardia/firma-del-pagador', async (req, res) => {
  const { turnos_guardia_solo_con_firma_del_pagador: soloConFirma } = req.body ?? {};
  if (typeof soloConFirma !== 'boolean') {
    return responderError(res, new ErrorConMotivo('faltan_datos', 'firma del pagador: datos inválidos'));
  }
  const prestadoraId = await prestadoraVisibleOContestar(clienteDelPedido(req), res);
  if (!prestadoraId) return;
  const { error } = await enLaPrestadora(prestadoraId, 'firma del pagador', (dbDelTrabajo) =>
    dbDelTrabajo
      .from('prestadoras')
      .update({ turnos_guardia_solo_con_firma_del_pagador: soloConFirma })
      .eq('id', prestadoraId)
  );
  if (error) return responderError(res, error);
  res.json({ ok: true });
});

// --- Ausencia automática por falta de check-in GPS (Etapa 3, pendiente #63): antes solo
//     editable por SQL directo contra Supabase, violando "Configuración sobre programación"
//     (CLAUDE.md §2). Ver backend/src/routes/appAsistentes.js (uso de metros_tolerancia_checkin
//     al validar el check-in) y backend/src/utils/ausenciaAutomatica.js (uso de
//     minutos_tolerancia_checkin y activo). ---
panelConfiguracionRouter.get('/ausencia-automatica', conCheckIn, async (req, res) => {
  const { data, error } = await clienteDelPedido(req)
    .from('configuracion_ausencia_automatica')
    .select(
      'activo, minutos_tolerancia_checkin, metros_tolerancia_checkin, ' +
      'segundos_codigo_en_pantalla',
    )
    .maybeSingle();
  if (error) return responderError(res, error);
  const configuracion = data || {
    activo: true,
    minutos_tolerancia_checkin: MINUTOS_TOLERANCIA_POR_OMISION,
    metros_tolerancia_checkin: METROS_TOLERANCIA_POR_OMISION,
    segundos_codigo_en_pantalla: SEGUNDOS_EN_PANTALLA_POR_OMISION,
  };
  // El interruptor de la detección automática es de otra función, la de ausente sin relevo
  // previo. Apagada, no sale.
  if (!(await funcionHabilitada(req, CLAVE_AUSENCIA_AUTOMATICA))) {
    const { activo: _activo, ...sinDeteccion } = configuracion;
    return res.json({ configuracion: sinDeteccion });
  }
  res.json({ configuracion });
});

/* La decisión del pase de guardia (pendiente #113) viaja por acá y no por una ruta propia porque
   vive en la misma fila: cada cuánto se renueva el código QR que alguien muestra en su pantalla.
   Los topes son los de las restricciones de la base; se comprueban también acá para que el rechazo
   llegue con un mensaje que la pantalla pueda explicar y no con el texto crudo de la base. */
panelConfiguracionRouter.patch('/ausencia-automatica', conCheckIn, async (req, res) => {
  const {
    activo,
    minutos_tolerancia_checkin,
    metros_tolerancia_checkin,
    segundos_codigo_en_pantalla,
  } = req.body;
  if (!Number.isInteger(minutos_tolerancia_checkin) || minutos_tolerancia_checkin <= 0) {
    return res.status(400).json({ error: 'minutos_tolerancia_checkin debe ser un entero positivo' });
  }
  if (!Number.isInteger(metros_tolerancia_checkin) || metros_tolerancia_checkin <= 0) {
    return res.status(400).json({ error: 'metros_tolerancia_checkin debe ser un entero positivo' });
  }
  if (
    !Number.isInteger(segundos_codigo_en_pantalla) ||
    segundos_codigo_en_pantalla < SEGUNDOS_EN_PANTALLA_MINIMO ||
    segundos_codigo_en_pantalla > SEGUNDOS_EN_PANTALLA_MAXIMO
  ) {
    return res.status(400).json({
      error: `segundos_codigo_en_pantalla debe estar entre ${SEGUNDOS_EN_PANTALLA_MINIMO} y ${SEGUNDOS_EN_PANTALLA_MAXIMO}`,
    });
  }
  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;
  // Con la detección automática apagada, su interruptor no se toca: queda como estaba.
  const conDeteccion = await funcionHabilitada(req, CLAVE_AUSENCIA_AUTOMATICA);
  const { error } = await db
    .from('configuracion_ausencia_automatica')
    .upsert({
      prestadora_id: prestadoraId,
      ...(conDeteccion ? { activo: Boolean(activo) } : {}),
      minutos_tolerancia_checkin,
      metros_tolerancia_checkin,
      segundos_codigo_en_pantalla,
    });
  if (error) return responderError(res, error);
  res.json({ ok: true });
});

// --- Motor de permisos configurable por Prestadora — quién, además de un Admin, puede dar de
//     alta a mano, editar datos de Asistentes/Clientes/Pacientes, importar en masa, validar un
//     informe de Obra Social o ver lo que se le paga a un Asistente.
//
//     Qué acciones existen y qué pasa con cada una cuando la Prestadora no configuró nada NO se
//     decide acá: sale del catálogo de la base, que es el único lugar donde está escrito. Hasta
//     el 2026-08-19 esta pantalla tenía su propia lista de tres acciones y mostraba un estado
//     que el backend no aplicaba (pendiente #127). Ver backend/src/utils/permisos.js. ---

// Los Coordinadores de una Prestadora, para las pantallas de Configuración que hacen elegir uno
// de una lista. Sale del backend y no del navegador porque la tabla `usuarios` sólo deja que cada
// persona lea su propia fila: pedida desde el Panel, la lista vuelve vacía y el desplegable
// aparece sin nadie adentro. El backend la pide con el trabajo de la Prestadora, que alcanza las
// cuentas de esa Prestadora y ninguna otra. Todo el router está reservado a Admin y Superadmin de
// la Organización activa (ver el `use` de arriba), así que esta lista no llega a más gente de la
// que ya podía verla. La Prestadora que recibe es la que la base dejó ver a quien pide, y si no
// dejó ver ninguna, no hay Coordinadores que listar.
async function coordinadoresDeLaPrestadora(prestadoraId) {
  if (!prestadoraId) return { data: [], error: null };
  return enLaPrestadora(prestadoraId, 'Coordinadores de la Prestadora', (dbDelTrabajo) =>
    dbDelTrabajo
      .from('usuarios')
      .select('id, nombre')
      .eq('prestadora_id', prestadoraId)
      .eq('rol', 'coordinador')
      .is('desactivada_en', null)
      .order('nombre')
  );
}

panelConfiguracionRouter.get('/permisos', async (req, res) => {
  const db = clienteDelPedido(req);
  try {
    const prestadoraId = await prestadoraVisible(db);
    const [acciones, { data: filas, error: errorFilas }, { data: coordinadores, error: errorCoordinadores }] = await Promise.all([
      accionesDePermisos(db),
      db.from('permisos_prestadora').select('*'),
      coordinadoresDeLaPrestadora(prestadoraId),
    ]);
    if (errorFilas) return responderError(res, errorFilas);
    if (errorCoordinadores) return responderError(res, errorCoordinadores);

    const porAccion = Object.fromEntries((filas || []).map((f) => [f.accion, f]));
    const permisos = acciones.map(({ accion, default_solo_admin }) => porAccion[accion] || {
      accion,
      alcance: default_solo_admin ? 'solo_admin' : 'admin_y_coordinador',
      excepciones_permitir: [],
      excepciones_denegar: [],
    });

    res.json({ permisos, coordinadores });
  } catch (e) {
    responderError(res, e);
  }
});

panelConfiguracionRouter.patch('/permisos/:accion', async (req, res) => {
  const { accion } = req.params;
  const db = clienteDelPedido(req);
  let acciones;
  try {
    acciones = await accionesDePermisos(db);
  } catch (e) {
    return responderError(res, e);
  }
  if (!acciones.some((a) => a.accion === accion)) {
    return res.status(400).json({ error: 'Acción desconocida' });
  }
  const { alcance, excepciones_permitir, excepciones_denegar } = req.body;
  if (!['solo_admin', 'admin_y_coordinador'].includes(alcance)) {
    return res.status(400).json({ error: 'Alcance inválido' });
  }
  // Cuál era el alcance antes, leído antes de pisarlo. Puede no haber fila: ahí el alcance que
  // regía era el de fábrica del catálogo, y eso se anota tal cual.
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;
  const { data: antes } = await db
    .from('permisos_prestadora')
    .select('alcance')
    .eq('accion', accion)
    .maybeSingle();

  const { error } = await db.from('permisos_prestadora').upsert(
    {
      prestadora_id: prestadoraId,
      accion,
      alcance,
      excepciones_permitir: excepciones_permitir || [],
      excepciones_denegar: excepciones_denegar || [],
      actualizado_por: req.usuarioPanel.id,
      actualizado_en: new Date().toISOString(),
    },
    { onConflict: 'prestadora_id,accion' }
  );
  if (error) return responderError(res, error);

  // Un cambio de permisos cambia quién puede hacer qué: es de lo que la regla de la empresa pide
  // auditar sin excepción. Se anota qué permiso y de qué alcance a qué alcance —las tres son
  // claves opacas—, y qué columnas se tocaron. Quiénes quedaron como excepción no se anotan acá:
  // son cuentas de personas, y para eso se mira el permiso.
  await registrarActividad(req.usuarioPanel, ACCION_CAMBIO_DE_PERMISOS, {
    tablaAfectada: 'permisos_prestadora',
    camposCambiados: ['alcance', 'excepciones_permitir', 'excepciones_denegar'],
    detalle: {
      accion_permiso: accion,
      alcance_anterior: antes?.alcance ?? null,
      alcance_nuevo: alcance,
    },
  });

  res.json({ ok: true });
});

panelConfiguracionRouter.get('/politica-verificacion', async (req, res) => {
  const { data, error } = await clienteDelPedido(req)
    .from('prestadoras')
    .select('politica_verificacion_alta_manual')
    .single();
  if (error) return responderError(res, error);
  res.json({ politica_verificacion_alta_manual: data.politica_verificacion_alta_manual });
});

panelConfiguracionRouter.patch('/politica-verificacion', async (req, res) => {
  const { politica } = req.body;
  if (!['omitir', 'pendiente', 'aprobado'].includes(politica)) {
    return res.status(400).json({ error: 'Política inválida' });
  }
  const prestadoraId = await prestadoraVisibleOContestar(clienteDelPedido(req), res);
  if (!prestadoraId) return;
  // Con el trabajo de la Prestadora: la fila de la Prestadora sólo la modifica superadmin por RLS.
  const { error } = await enLaPrestadora(prestadoraId, 'configuración de la Prestadora', (dbDelTrabajo) =>
    dbDelTrabajo.from('prestadoras').update({ politica_verificacion_alta_manual: politica }).eq('id', prestadoraId)
  );
  if (error) return responderError(res, error);
  res.json({ ok: true });
});

// --- Cierre del Panel por inactividad (lib/cierrePorInactividad.js) ---

panelConfiguracionRouter.get('/cierre-por-inactividad', async (req, res) => {
  const { data, error } = await clienteDelPedido(req)
    .from('prestadoras')
    .select('cierre_por_inactividad_activo, cierre_por_inactividad_minutos')
    .single();
  if (error) return responderError(res, error);
  res.json({
    activo: data.cierre_por_inactividad_activo,
    minutos: data.cierre_por_inactividad_minutos,
    bordes: MINUTOS_DE_INACTIVIDAD,
  });
});

panelConfiguracionRouter.patch('/cierre-por-inactividad', async (req, res) => {
  const { activo, minutos } = req.body ?? {};
  if (typeof activo !== 'boolean' || !minutosValidos(minutos)) {
    return res.status(400).json({ error: 'Cierre por inactividad inválido' });
  }
  const prestadoraId = await prestadoraVisibleOContestar(clienteDelPedido(req), res);
  if (!prestadoraId) return;
  // Con el trabajo de la Prestadora: la fila de la Prestadora sólo la modifica superadmin por RLS.
  const { error } = await enLaPrestadora(prestadoraId, 'configuración de la Prestadora', (dbDelTrabajo) =>
    dbDelTrabajo.from('prestadoras').update({ cierre_por_inactividad_activo: activo, cierre_por_inactividad_minutos: minutos }).eq('id', prestadoraId)
  );
  if (error) return responderError(res, error);
  // Cambia cuánto queda abierta una sesión sin nadie delante: es una modificación crítica.
  await registrarActividad(req.usuarioPanel, ACCION_MODIFICACION_CRITICA, {
    tablaAfectada: 'prestadoras',
    registroId: prestadoraId,
    camposCambiados: ['cierre_por_inactividad_activo', 'cierre_por_inactividad_minutos'],
  });
  res.json({ ok: true });
});

// --- Restricción de HCE: si la información de salud la ve sólo quien atiende al Paciente ---
//
// Todo se hace con la sesión de quien pide. Cuánto rige y si el país la exige lo contesta la base
// (`la_restriccion_de_hce_de_la_sesion`); quién puede cambiarla lo decide la RLS de
// `configuracion_de_hce`, y el disparador de esa tabla niega apagarla donde el país la exige y
// anota cada cambio con quién lo hizo.

panelConfiguracionRouter.get('/restriccion-de-hce', async (req, res) => {
  const { data, error } = await clienteDelPedido(req).rpc('la_restriccion_de_hce_de_la_sesion').single();
  if (error) return responderError(res, error);
  res.json({ rige: data.rige, la_exige_el_pais: data.la_exige_el_pais });
});

panelConfiguracionRouter.patch('/restriccion-de-hce', async (req, res) => {
  const { rige } = req.body ?? {};
  if (typeof rige !== 'boolean') {
    return res.status(400).json({ error: 'Restricción de HCE inválida' });
  }
  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;
  const { error } = await db
    .from('configuracion_de_hce')
    .upsert({ prestadora_id: prestadoraId, restriccion_de_hce: rige }, { onConflict: 'prestadora_id' });
  if (error) return responderError(res, error);
  res.json({ ok: true });
});

// --- Cuántos minutos vale un acceso de emergencia a la información de salud ---
//
// Lo usa la base al abrir el acceso (`abrir_acceso_de_emergencia`). Se lee y se cambia con la
// sesión de quien pide, y quién puede cambiarlo lo decide la RLS de `configuracion_de_hce`. Lo de
// fábrica es el `DEFAULT` de la columna y no se escribe acá: si la Prestadora todavía no tiene su
// fila, se le pide a la base que la cree con sus valores y se vuelve a leer. Los bordes salen de
// `utils/duracionDelAccesoDeEmergencia.js`, copia del original del Panel.

async function minutosDeAccesoDeEmergenciaDe(db) {
  return db.from('configuracion_de_hce').select('minutos_de_acceso_de_emergencia').maybeSingle();
}

panelConfiguracionRouter.get('/duracion-del-acceso-de-emergencia', async (req, res) => {
  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;
  let { data, error } = await minutosDeAccesoDeEmergenciaDe(db);
  if (error) return responderError(res, error);
  if (!data) {
    const { error: errorAlCrear } = await db
      .from('configuracion_de_hce')
      .upsert({ prestadora_id: prestadoraId }, { onConflict: 'prestadora_id', ignoreDuplicates: true });
    if (errorAlCrear) return responderError(res, errorAlCrear);
    ({ data, error } = await minutosDeAccesoDeEmergenciaDe(db));
    if (error) return responderError(res, error);
    if (!data) return responderError(res, new Error('Sin configuración de HCE tras crearla'));
  }
  res.json({ minutos: data.minutos_de_acceso_de_emergencia, bordes: MINUTOS_DE_ACCESO_DE_EMERGENCIA });
});

panelConfiguracionRouter.patch('/duracion-del-acceso-de-emergencia', async (req, res) => {
  const { minutos } = req.body ?? {};
  if (!minutosDeAccesoDeEmergenciaValidos(minutos)) {
    return res.status(400).json({ error: 'Duración del acceso de emergencia inválida' });
  }
  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;
  const { error } = await db
    .from('configuracion_de_hce')
    .upsert({ prestadora_id: prestadoraId, minutos_de_acceso_de_emergencia: minutos }, { onConflict: 'prestadora_id' });
  if (error) return responderError(res, error);
  // Cambia cuánto tiempo queda abierta la información de salud de un Paciente a quien no lo
  // atiende: es una modificación crítica.
  await registrarActividad(req.usuarioPanel, ACCION_MODIFICACION_CRITICA, {
    tablaAfectada: 'configuracion_de_hce',
    registroId: prestadoraId,
    camposCambiados: ['minutos_de_acceso_de_emergencia'],
    detalle: { minutos_de_acceso_de_emergencia: minutos },
  });
  res.json({ ok: true });
});

// --- Escalada a Coordinador: respaldo + intervalos de insistencia según premura
//     (punto 5 de docs/PRD_06_WhatsApp_IA.md) ---

// NINGÚN VALOR DE ARRANQUE SE ESCRIBE ACÁ. Los que valen mientras la Prestadora no tocó nada
// son los `DEFAULT` de cada columna, y esa es la única fuente. Si la fila llegara a faltar se
// la pide a la base, que la crea con esos mismos valores; copiarlos acá haría que el formulario
// prometa un número y el backend use otro apenas alguien cambie la migración.
// Lo que sí vive acá son los dos bordes de lo que se puede guardar.
const MINUTOS_DE_UN_DIA = 24 * 60;
const HORAS_DE_TRES_DIAS = 72;

panelConfiguracionRouter.get('/escalada-coordinador', async (req, res) => {
  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;
  // La lista de Coordinadores viaja con la configuración, y no la pide el navegador por su
  // cuenta: es el mismo reparto que ya usa `/permisos`, con la misma consulta escrita una sola
  // vez más arriba.
  const [{ data, error }, { data: coordinadores, error: errorCoordinadores }] = await Promise.all([
    db
      .from('configuracion_escalada_coordinador')
      .select('*')
      .maybeSingle(),
    coordinadoresDeLaPrestadora(prestadoraId),
  ]);
  if (error) return responderError(res, error);
  if (errorCoordinadores) return responderError(res, errorCoordinadores);

  // Toda Prestadora nace con esta fila: la crea el disparador del alta
  // (`trg_sembrar_configuracion_prestadora`), y las que existían antes quedaron completadas. Si
  // igual faltara, se la pide a la misma función que usa el alta y se vuelve a leer. Así lo
  // que el formulario muestra es lo que la base va a usar de verdad, y no una copia.
  let escalada = data;
  if (!escalada) {
    // Con el trabajo de la Prestadora: la función que siembra la configuración no se le dio a
    // quien inicia sesión. La Prestadora es la que la base acaba de dejar ver.
    const { error: errorSiembra } = await enLaPrestadora(prestadoraId, 'siembra de la configuración', (dbDelTrabajo) =>
      dbDelTrabajo.rpc('sembrar_configuracion_prestadora', { p_prestadora_id: prestadoraId })
    );
    if (errorSiembra) return responderError(res, errorSiembra);
    const { data: recien, error: errorRelectura } = await db
      .from('configuracion_escalada_coordinador')
      .select('*')
      .maybeSingle();
    if (errorRelectura) return responderError(res, errorRelectura);
    escalada = recien;
  }

  res.json({ coordinadores: coordinadores || [], escalada });
});

panelConfiguracionRouter.patch('/escalada-coordinador', async (req, res) => {
  const {
    coordinador_backup_id, minutos_antes_backup, umbrales_premura,
    fase_automatica_activa, minutos_antes_fase_automatica,
    minutos_gracia_cierre_turno_guardia, horas_antes_aviso_grave_sin_cerrar,
    minutos_antes_todos_los_coordinadores,
  } = req.body;
  // La insistencia de la emergencia no tiene valor de fábrica: vacía significa que no se toca.
  const minutos_insistencia_emergencia = [null, ''].includes(req.body.minutos_insistencia_emergencia)
    ? undefined
    : req.body.minutos_insistencia_emergencia;

  // Lo mismo que los minutos de abajo: la base rechazaría el valor fuera de borde con un error
  // suyo, y esto contesta uno que se entiende.
  if (minutos_insistencia_emergencia !== undefined) {
    const problemaEmergencia = validarMinutosEmergencia(minutos_insistencia_emergencia);
    if (problemaEmergencia) return res.status(400).json({ error: problemaEmergencia });
  }

  // Los tramos deciden cada cuánto se le vuelve a insistir al Coordinador. Antes se guardaban
  // sin mirarlos, y una lista mal armada no rompía nada acá: rompía después, callada, en
  // intervaloParaPremura() — que ante un tramo raro cae a su intervalo de respaldo y le
  // termina avisando cada una hora a alguien que había pedido que le avisen cada diez minutos.
  const problema = validarUmbralesPremura(umbrales_premura);
  if (problema) return res.status(400).json({ error: problema });

  // El Panel ya lo revisa antes de mandarlo, pero la revisión de allá es para que la
  // Coordinadora se entere sin esperar la respuesta del servidor — no es la que protege el
  // dato. Esta es la que protege: la base rechazaría un valor fuera de rango con un error
  // suyo, ilegible, y cualquiera puede llamar a esta dirección sin pasar por la pantalla.
  if (minutos_gracia_cierre_turno_guardia !== undefined) {
    const minutos = Number(minutos_gracia_cierre_turno_guardia);
    if (!Number.isInteger(minutos) || minutos <= 0 || minutos > MINUTOS_DE_UN_DIA) {
      return res.status(400).json({
        error: `Los minutos de espera para avisar que un turno de guardia quedó sin cerrar tienen que ser un número entero entre 1 y ${MINUTOS_DE_UN_DIA}`,
      });
    }
  }

  if (horas_antes_aviso_grave_sin_cerrar !== undefined) {
    const horas = Number(horas_antes_aviso_grave_sin_cerrar);
    if (!Number.isInteger(horas) || horas <= 0 || horas > HORAS_DE_TRES_DIAS) {
      return res.status(400).json({
        error: `Las horas antes de escalar un turno de guardia sin cerrar tienen que ser un número entero entre 1 y ${HORAS_DE_TRES_DIAS}`,
      });
    }
  }

  // El aviso a todos los Coordinadores se apaga dejando el campo vacío, así que el nulo es un
  // valor válido y no un dato que falta. Lo que no puede pasar es que el número quede fuera de
  // los bordes, que son los mismos que mira el Panel antes de mandar.
  if (![undefined, null, ''].includes(minutos_antes_todos_los_coordinadores)) {
    const { minimo, maximo } = MINUTOS_QUE_SE_PUEDEN_TOCAR.minutos_antes_todos_los_coordinadores;
    const minutos = Number(minutos_antes_todos_los_coordinadores);
    if (!Number.isInteger(minutos) || minutos < minimo || minutos > maximo) {
      return res.status(400).json({
        error: `Los minutos antes de escalar tienen que ser un número entero entre ${minimo} y ${maximo}`,
      });
    }
  }

  const enMinutosOApagado = (valor) =>
    valor === undefined || valor === null || valor === '' ? null : Number(valor);

  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;

  // CON EL RELEVO YA CONFIRMADO, ESTE FORMULARIO NO LO PUEDE DEJAR INCOMPLETO. Desde acá se puede
  // quitar el Coordinador de respaldo, encender la convocatoria automática o borrar uno de sus
  // tiempos, que son parte de la configuración del relevo. La base rechazaría el cambio con un
  // error suyo; esto contesta uno que se entiende.
  const cambiosDelRelevo = Object.fromEntries(Object.entries({
    coordinador_backup_id, fase_automatica_activa, minutos_antes_backup, minutos_antes_fase_automatica,
  }).filter(([, valor]) => valor !== undefined));
  if (Object.keys(cambiosDelRelevo).length) {
    const { data: actual, error: errorActual } = await db
      .from('configuracion_escalada_coordinador')
      .select(COLUMNAS_DEL_RELEVO)
      .maybeSingle();
    if (errorActual) return responderError(res, errorActual);
    if (actual?.relevo_confirmado_at) {
      const resultado = { ...actual, ...cambiosDelRelevo };
      if (loQueFaltaDelRelevo(resultado).length) {
        return responderError(res, new ErrorConMotivo('faltan_datos', 'el cambio deja incompleta la configuración del relevo'));
      }
    }
  }

  const { error } = await db
    .from('configuracion_escalada_coordinador')
    .upsert({
      prestadora_id: prestadoraId,
      coordinador_backup_id,
      minutos_antes_backup,
      umbrales_premura,
      fase_automatica_activa,
      minutos_antes_fase_automatica,
      // Sin valor no se pisa nada: el campo que no viene se omite, así que la fila que ya
      // existe conserva lo que la Prestadora había configurado y la que se crea toma el
      // `DEFAULT` de la columna. Antes acá se forzaba un número escrito en este archivo, que
      // borraba en silencio una configuración guardada.
      ...(minutos_gracia_cierre_turno_guardia === undefined
        ? {}
        : { minutos_gracia_cierre_turno_guardia }),
      ...(horas_antes_aviso_grave_sin_cerrar === undefined
        ? {}
        : { horas_antes_aviso_grave_sin_cerrar }),
      ...(minutos_insistencia_emergencia === undefined
        ? {}
        : { minutos_insistencia_emergencia: Number(minutos_insistencia_emergencia) }),
      minutos_antes_todos_los_coordinadores: enMinutosOApagado(minutos_antes_todos_los_coordinadores),
      updated_at: new Date().toISOString(),
    });
  if (error) return responderError(res, error);
  res.json({ ok: true });
});

// --- La configuración del relevo: obligatoria antes de asignar turnos ---
//
// QUÉ RESUELVE. Cuando el relevo no llega, el sistema arma la lista de quién puede cubrir y, si la
// Prestadora lo encendió, sale a preguntar solo. Para eso necesita saber a quién se escala, en qué
// orden se llama, si se pregunta de a uno o a todos juntos, y cuánto se espera. Nada de eso tiene
// valor de fábrica: lo decide la Prestadora, y mientras no lo confirme la base no deja asignar
// ningún turno de guardia.
//
// LA SUGERENCIA NO SE GUARDA. Se calcula en cada lectura con lo que la Prestadora ya tiene guardado
// y el resto de lo sugerido, y sólo cuenta cuando ella la confirma tal cual o cambiada.
//
// UNA VEZ CONFIRMADA, QUEDA CONFIRMADA. Cada cambio posterior vuelve a pasar por la misma
// validación y se guarda como confirmado, con quién lo hizo.
//
// SÓLO ADMINISTRACIÓN, como todo este router, y cada cambio queda auditado como modificación
// crítica.

// Los valores que admite la base para cada elección: los mismos que exige su restricción.
const MODOS_DE_CONVOCATORIA = ['de_a_uno', 'todos_juntos'];
const ARRANQUES_DE_CONVOCATORIA = ['siempre', 'si_no_actua'];
const GRUPOS_DEL_ORDEN_DE_LLAMADO = ['emergencia', 'franquero', 'padron'];

// Lo sugerido que no sale de lo que la Prestadora ya tiene guardado: preguntar de a uno, y llamar
// primero al personal de emergencia, después a quien cubre francos y después al resto del Padrón.
// El arranque sugerido es el que rige hoy: la convocatoria automática empieza cuando vence el plazo
// sin que el Coordinador haya actuado.
// Los tiempos sugeridos son los que antes ponía la base sola en cada Prestadora nueva. Ya no los
// pone: se muestran como sugerencia y sólo quedan guardados cuando la Prestadora confirma.
const SUGERENCIA_DEL_RELEVO = {
  convocatoria_modo: 'de_a_uno',
  orden_de_llamado: ['emergencia', 'franquero', 'padron'],
  convocatoria_arranque: 'si_no_actua',
  minutos_antes_backup: 15,
  minutos_antes_fase_automatica: 120,
  minutos_confirmacion_previa: MINUTOS_CONFIRMACION_PREVIA,
};

// Los tiempos del sonido de alarma del Panel: cada cuántos segundos suena al principio, cuántos
// minutos tarda en llegar al ritmo más rápido y cada cuántos segundos suena a ese ritmo. Siempre
// tienen valor: la base los siembra con cada Prestadora.
const TIEMPOS_DEL_SONIDO_DE_ALARMA = [
  'segundos_entre_sonidos_al_principio', 'minutos_hasta_el_sonido_mas_rapido', 'segundos_entre_sonidos_mas_rapido',
];

// Los dos plazos del aviso al Cliente: cuántos minutos esperan, sin que el Coordinador resuelva,
// el Asistente que no vino y el que se fue antes de que el Cliente reciba el aviso. No tienen valor
// de fábrica, son obligatorios para confirmar y pueden ser cero: avisar en el momento.
export const PLAZOS_DEL_AVISO_AL_CLIENTE = ['minutos_aviso_cliente_no_vino', 'minutos_aviso_cliente_se_fue'];
const esPlazoDelClienteValido = (valor) => Number.isInteger(valor) && valor >= 0 && valor <= MINUTOS_DE_UN_DIA;

const COLUMNAS_DEL_RELEVO = [
  'coordinador_backup_id', 'minutos_antes_backup', 'convocatoria_modo', 'orden_de_llamado',
  'convocatoria_minutos_por_persona', 'fase_automatica_activa', 'convocatoria_arranque',
  'minutos_antes_fase_automatica', 'minutos_confirmacion_previa', 'relevo_confirmado_at', 'relevo_confirmado_por',
  ...TIEMPOS_DEL_SONIDO_DE_ALARMA, ...PLAZOS_DEL_AVISO_AL_CLIENTE,
].join(', ');

/** Qué le falta a una configuración del relevo para poder confirmarse. Vacío: está completa. */
export function loQueFaltaDelRelevo(relevo) {
  const falta = [];
  if (!relevo?.coordinador_backup_id) falta.push('coordinador_backup_id');
  if (!esMinutoValido(relevo?.minutos_antes_backup)) falta.push('minutos_antes_backup');
  if (!MODOS_DE_CONVOCATORIA.includes(relevo?.convocatoria_modo)) falta.push('convocatoria_modo');
  if (!Array.isArray(relevo?.orden_de_llamado) || relevo.orden_de_llamado.length === 0) falta.push('orden_de_llamado');
  if (relevo?.convocatoria_modo === 'de_a_uno' && !relevo?.convocatoria_minutos_por_persona) {
    falta.push('convocatoria_minutos_por_persona');
  }
  if (relevo?.fase_automatica_activa === true && !ARRANQUES_DE_CONVOCATORIA.includes(relevo?.convocatoria_arranque)) {
    falta.push('convocatoria_arranque');
  }
  // La búsqueda automática que espera al Coordinador necesita saber cuánto esperar.
  if (
    relevo?.fase_automatica_activa === true && relevo?.convocatoria_arranque === 'si_no_actua'
    && !esMinutoValido(relevo?.minutos_antes_fase_automatica)
  ) {
    falta.push('minutos_antes_fase_automatica');
  }
  if (!esConfirmacionPreviaValida(relevo?.minutos_confirmacion_previa)) falta.push('minutos_confirmacion_previa');
  for (const campo of PLAZOS_DEL_AVISO_AL_CLIENTE) {
    if (!esPlazoDelClienteValido(relevo?.[campo])) falta.push(campo);
  }
  return falta;
}

/** La sugerencia, armada con lo que la Prestadora ya tiene guardado. No se escribe en ningún lado. */
export function sugerenciaDelRelevo(guardado) {
  return {
    coordinador_backup_id: guardado?.coordinador_backup_id ?? null,
    minutos_antes_backup: guardado?.minutos_antes_backup ?? SUGERENCIA_DEL_RELEVO.minutos_antes_backup,
    convocatoria_modo: SUGERENCIA_DEL_RELEVO.convocatoria_modo,
    orden_de_llamado: [...SUGERENCIA_DEL_RELEVO.orden_de_llamado],
    convocatoria_minutos_por_persona: guardado?.convocatoria_minutos_por_persona ?? null,
    fase_automatica_activa: guardado?.fase_automatica_activa ?? false,
    convocatoria_arranque: guardado?.convocatoria_arranque ?? SUGERENCIA_DEL_RELEVO.convocatoria_arranque,
    minutos_antes_fase_automatica: guardado?.minutos_antes_fase_automatica ?? SUGERENCIA_DEL_RELEVO.minutos_antes_fase_automatica,
    minutos_confirmacion_previa: guardado?.minutos_confirmacion_previa ?? SUGERENCIA_DEL_RELEVO.minutos_confirmacion_previa,
    ...Object.fromEntries(TIEMPOS_DEL_SONIDO_DE_ALARMA.map((campo) => [campo, guardado?.[campo] ?? null])),
    // Sin sugerencia: los decide la Prestadora.
    ...Object.fromEntries(PLAZOS_DEL_AVISO_AL_CLIENTE.map((campo) => [campo, guardado?.[campo] ?? null])),
  };
}

const esMinutoValido = (valor) => Number.isInteger(valor) && valor > 0 && valor <= MINUTOS_DE_UN_DIA;
const esConfirmacionPreviaValida = (valor) => Number.isInteger(valor)
  && valor >= LIMITES_CONFIRMACION_PREVIA.minimo && valor <= LIMITES_CONFIRMACION_PREVIA.maximo;

// El tope de los segundos es el del número entero que guarda la base, nada más.
const MAYOR_ENTERO_DE_LA_BASE = 2147483647;
const esSegundoValido = (valor) => Number.isInteger(valor) && valor > 0 && valor <= MAYOR_ENTERO_DE_LA_BASE;

/**
 * Revisa lo que llega para confirmar el relevo. Devuelve la fila a guardar, o `null` si algo vino
 * mal o falta. Los tiempos que no vienen conservan lo guardado.
 */
export function relevoQueSePuedeGuardar(cuerpo, guardado, coordinadorIds) {
  const {
    coordinador_backup_id, convocatoria_modo, orden_de_llamado, convocatoria_minutos_por_persona,
    fase_automatica_activa, convocatoria_arranque, minutos_antes_fase_automatica, minutos_antes_backup,
    minutos_confirmacion_previa, segundos_entre_sonidos_al_principio, minutos_hasta_el_sonido_mas_rapido, segundos_entre_sonidos_mas_rapido,
  } = cuerpo ?? {};

  // Los dos plazos del aviso al Cliente viajan siempre: no tienen valor de fábrica que conservar.
  for (const campo of PLAZOS_DEL_AVISO_AL_CLIENTE) {
    if (!esPlazoDelClienteValido(cuerpo?.[campo])) return null;
  }

  if (typeof coordinador_backup_id !== 'string' || !coordinadorIds.has(coordinador_backup_id)) return null;
  if (!MODOS_DE_CONVOCATORIA.includes(convocatoria_modo)) return null;
  if (!Array.isArray(orden_de_llamado) || orden_de_llamado.length === 0) return null;
  if (orden_de_llamado.some((g) => !GRUPOS_DEL_ORDEN_DE_LLAMADO.includes(g))) return null;
  if (new Set(orden_de_llamado).size !== orden_de_llamado.length) return null;
  if (typeof fase_automatica_activa !== 'boolean') return null;

  const fila = {
    coordinador_backup_id,
    convocatoria_modo,
    orden_de_llamado,
    fase_automatica_activa,
    // Con todos juntos no hay espera por persona: se borra lo que hubiera, para que no quede un
    // número que no rige.
    convocatoria_minutos_por_persona: null,
    ...Object.fromEntries(PLAZOS_DEL_AVISO_AL_CLIENTE.map((campo) => [campo, cuerpo[campo]])),
  };

  if (convocatoria_modo === 'de_a_uno') {
    if (!esMinutoValido(convocatoria_minutos_por_persona)) return null;
    fila.convocatoria_minutos_por_persona = convocatoria_minutos_por_persona;
  }

  if (convocatoria_arranque !== undefined && convocatoria_arranque !== null) {
    if (!ARRANQUES_DE_CONVOCATORIA.includes(convocatoria_arranque)) return null;
    fila.convocatoria_arranque = convocatoria_arranque;
  }

  for (const [campo, valor] of [
    ['minutos_antes_fase_automatica', minutos_antes_fase_automatica],
    ['minutos_antes_backup', minutos_antes_backup],
  ]) {
    if (valor === undefined) continue;
    if (!esMinutoValido(valor)) return null;
    fila[campo] = valor;
  }

  if (minutos_confirmacion_previa !== undefined) {
    if (!esConfirmacionPreviaValida(minutos_confirmacion_previa)) return null;
    fila.minutos_confirmacion_previa = minutos_confirmacion_previa;
  }

  for (const [campo, valor, esValido] of [
    ['segundos_entre_sonidos_al_principio', segundos_entre_sonidos_al_principio, esSegundoValido],
    ['minutos_hasta_el_sonido_mas_rapido', minutos_hasta_el_sonido_mas_rapido, esMinutoValido],
    ['segundos_entre_sonidos_mas_rapido', segundos_entre_sonidos_mas_rapido, esSegundoValido],
  ]) {
    if (valor === undefined) continue;
    if (!esValido(valor)) return null;
    fila[campo] = valor;
  }

  // El sonido de alarma no se calma solo: el ritmo más rápido no espera más que el del principio.
  // Se mira con lo que queda guardado, venga o no cada tiempo en el pedido.
  const alPrincipio = fila.segundos_entre_sonidos_al_principio ?? guardado?.segundos_entre_sonidos_al_principio;
  const masRapido = fila.segundos_entre_sonidos_mas_rapido ?? guardado?.segundos_entre_sonidos_mas_rapido;
  if (Number.isInteger(alPrincipio) && Number.isInteger(masRapido) && masRapido > alPrincipio) return null;

  return loQueFaltaDelRelevo({ ...guardado, ...fila }).length ? null : fila;
}

async function relevoGuardadoYCoordinadores(db, prestadoraId) {
  const [{ data, error }, { data: coordinadores, error: errorCoordinadores }] = await Promise.all([
    db.from('configuracion_escalada_coordinador').select(COLUMNAS_DEL_RELEVO).maybeSingle(),
    coordinadoresDeLaPrestadora(prestadoraId),
  ]);
  return { guardado: data ?? {}, coordinadores: coordinadores ?? [], error: error || errorCoordinadores };
}

panelConfiguracionRouter.get('/relevo', async (req, res) => {
  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;
  const { guardado, coordinadores, error } = await relevoGuardadoYCoordinadores(db, prestadoraId);
  if (error) return responderError(res, error);

  res.json({
    coordinadores,
    relevo: { ...guardado, confirmado: Boolean(guardado.relevo_confirmado_at) },
    sugerencia: sugerenciaDelRelevo(guardado),
  });
});

panelConfiguracionRouter.put('/relevo', async (req, res) => {
  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;
  const { guardado, coordinadores, error } = await relevoGuardadoYCoordinadores(db, prestadoraId);
  if (error) return responderError(res, error);

  // El respaldo tiene que ser un Coordinador activo de esta Prestadora: un identificador cualquiera
  // dejaría la alarma escalando a nadie.
  const coordinadorIds = new Set(coordinadores.map((c) => c.id));
  const fila = relevoQueSePuedeGuardar(req.body, guardado, coordinadorIds);
  if (!fila) {
    return responderError(res, new ErrorConMotivo('faltan_datos', 'configuración del relevo incompleta o inválida'));
  }

  // El margen de espera no tiene valor de fábrica: sale de los minutos de demora de los niveles de
  // escalada, y sin ninguno cargado el relevo no se confirma. La base exige lo mismo para asignar.
  const { conMargen, error: errorNiveles } = await quedaConMargen(db, null);
  if (errorNiveles) return responderError(res, errorNiveles);
  if (!conMargen) {
    return responderError(res, new ErrorConMotivo('faltan_los_minutos_de_demora', 'ningún nivel de escalada con minutos de demora'));
  }

  const ahora = new Date().toISOString();
  const { error: errorGuardado } = await db
    .from('configuracion_escalada_coordinador')
    .upsert({
      prestadora_id: prestadoraId,
      ...fila,
      relevo_confirmado_at: ahora,
      relevo_confirmado_por: req.usuarioPanel.id,
      updated_at: ahora,
    }, { onConflict: 'prestadora_id' });
  if (errorGuardado) return responderError(res, errorGuardado);

  await registrarActividad(req.usuarioPanel, ACCION_MODIFICACION_CRITICA, {
    tablaAfectada: 'configuracion_escalada_coordinador',
    registroId: prestadoraId,
    camposCambiados: [...Object.keys(fila), 'relevo_confirmado_at', 'relevo_confirmado_por'],
  });
  res.json({ ok: true, confirmado: true });
});

// --- La inscripción de las bases de datos personales ---
//
// El trámite se hace en el sitio oficial del organismo de control; acá se anota lo que entregó:
// el código de responsable, la fecha, y cada base inscripta con su fecha de inscripción y la de su
// última modificación. Sólo para las Prestadoras cuyo país la pide
// (`utils/inscripcionDeLasBasesDeDatos.js`). No vence y no frena nada.

const RUTA_DE_LA_INSCRIPCION = '/inscripcion-de-las-bases-de-datos';

/** La Prestadora y el trámite de su país. Si el país no pide inscripción, contesta y devuelve null. */
async function tramiteOContestar(db, res) {
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return null;
  try {
    const tramite = await tramiteDelPais(db, await paisDeLaPrestadora(db, prestadoraId));
    if (!tramite) {
      responderError(res, new ErrorConMotivo('no_encontrado', 'el país de la Prestadora no pide inscripción'));
      return null;
    }
    return { prestadoraId, tramite };
  } catch (e) {
    responderError(res, e);
    return null;
  }
}

panelConfiguracionRouter.get(RUTA_DE_LA_INSCRIPCION, async (req, res) => {
  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;
  let tramite;
  let guardada;
  try {
    tramite = await tramiteDelPais(db, await paisDeLaPrestadora(db, prestadoraId));
    if (!tramite) return res.json({ aplica: false });
    guardada = await inscripcionGuardada(db, prestadoraId);
  } catch (e) {
    return responderError(res, e);
  }
  res.json({
    aplica: true,
    enlace_del_tramite: tramite.enlace_del_tramite,
    responsable: guardada.responsable,
    bases: guardada.bases,
    inscripta: inscripcionHecha(guardada),
  });
});

panelConfiguracionRouter.put(`${RUTA_DE_LA_INSCRIPCION}/responsable`, async (req, res) => {
  const db = clienteDelPedido(req);
  const contexto = await tramiteOContestar(db, res);
  if (!contexto) return;
  const fila = responsableQueSePuedeGuardar(req.body);
  if (!fila) return responderError(res, new ErrorConMotivo('faltan_datos', 'responsable incompleto o inválido'));

  const { error } = await db
    .from('inscripcion_del_responsable_de_las_bases')
    .upsert({
      prestadora_id: contexto.prestadoraId,
      ...fila,
      actualizado_por: req.usuarioPanel.id,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'prestadora_id' });
  if (error) return responderError(res, error);

  await registrarActividad(req.usuarioPanel, ACCION_MODIFICACION_CRITICA, {
    tablaAfectada: 'inscripcion_del_responsable_de_las_bases',
    registroId: contexto.prestadoraId,
    camposCambiados: Object.keys(fila),
  });
  res.json({ ok: true });
});

panelConfiguracionRouter.post(`${RUTA_DE_LA_INSCRIPCION}/bases`, async (req, res) => {
  const db = clienteDelPedido(req);
  const contexto = await tramiteOContestar(db, res);
  if (!contexto) return;
  const fila = baseQueSePuedeGuardar(req.body);
  if (!fila) return responderError(res, new ErrorConMotivo('faltan_datos', 'base incompleta o inválida'));

  const { data, error } = await db
    .from('bases_de_datos_inscriptas')
    .insert({ prestadora_id: contexto.prestadoraId, ...fila, actualizado_por: req.usuarioPanel.id })
    .select('id')
    .single();
  if (error) return responderError(res, error);

  await registrarActividad(req.usuarioPanel, ACCION_MODIFICACION_CRITICA, {
    tablaAfectada: 'bases_de_datos_inscriptas',
    registroId: data?.id ?? null,
    camposCambiados: Object.keys(fila),
  });
  res.status(201).json({ ok: true, id: data?.id ?? null });
});

panelConfiguracionRouter.patch(`${RUTA_DE_LA_INSCRIPCION}/bases/:id`, async (req, res) => {
  const db = clienteDelPedido(req);
  const contexto = await tramiteOContestar(db, res);
  if (!contexto) return;
  const fila = baseQueSePuedeGuardar(req.body);
  if (!fila) return responderError(res, new ErrorConMotivo('faltan_datos', 'base incompleta o inválida'));

  const { data, error } = await db
    .from('bases_de_datos_inscriptas')
    .update({ ...fila, actualizado_por: req.usuarioPanel.id, updated_at: new Date().toISOString() })
    .eq('id', req.params.id)
    .select('id');
  if (error) return responderError(res, error);
  if (!data?.length) return responderError(res, new ErrorConMotivo('no_encontrado', 'base inexistente'));

  await registrarActividad(req.usuarioPanel, ACCION_MODIFICACION_CRITICA, {
    tablaAfectada: 'bases_de_datos_inscriptas',
    registroId: req.params.id,
    camposCambiados: Object.keys(fila),
  });
  res.json({ ok: true });
});

panelConfiguracionRouter.delete(`${RUTA_DE_LA_INSCRIPCION}/bases/:id`, async (req, res) => {
  const db = clienteDelPedido(req);
  const contexto = await tramiteOContestar(db, res);
  if (!contexto) return;

  const { data, error } = await db
    .from('bases_de_datos_inscriptas')
    .delete()
    .eq('id', req.params.id)
    .select('id');
  if (error) return responderError(res, error);
  if (!data?.length) return responderError(res, new ErrorConMotivo('no_encontrado', 'base inexistente'));

  await registrarActividad(req.usuarioPanel, ACCION_BORRADO_DE_DATOS, {
    tablaAfectada: 'bases_de_datos_inscriptas',
    registroId: req.params.id,
  });
  res.json({ ok: true });
});

// --- Las alertas tempranas: cada una se enciende o se apaga por separado ---
//
// Va con ellas el plazo de la confirmación previa: cuántos minutos antes del inicio tiene que haber
// confirmado el Asistente para que no salga la alerta de que no confirmó.
//
// Apagada, la alerta no se anota y por lo tanto no avisa a nadie. La base lo hace cumplir al
// anotarla, venga de donde venga.

export const INTERRUPTORES_DE_ALERTAS_TEMPRANAS = [
  'alerta_aviso_telefonico_activa',
  'alerta_aviso_demora_activa',
  'alerta_llegada_tardia_activa',
  'alerta_sin_aviso_ni_salida_activa',
  'alerta_sin_confirmacion_activa',
];

// El sonido de las alarmas en el Panel se enciende y se apaga igual que las alertas: un
// interruptor que se guarda al tocarlo. Viaja con ellas porque se guarda en la misma fila y de la
// misma forma. Apagado, el Panel no suena; las alarmas se siguen viendo igual.
const INTERRUPTORES_DE_LA_CONFIGURACION = [...INTERRUPTORES_DE_ALERTAS_TEMPRANAS, 'sonido_de_alarma_activo'];

panelConfiguracionRouter.get('/alertas-tempranas', async (req, res) => {
  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;
  const { data, error } = await db
    .from('configuracion_escalada_coordinador')
    .select([...INTERRUPTORES_DE_LA_CONFIGURACION, 'minutos_confirmacion_previa'].join(', '))
    .maybeSingle();
  if (error) return responderError(res, error);
  // Sin fila rige lo de fábrica de cada interruptor, que es encendido. El plazo no tiene valor de
  // fábrica: sin cargar, viaja vacío.
  const alertas = Object.fromEntries(INTERRUPTORES_DE_LA_CONFIGURACION.map((campo) => [campo, data?.[campo] ?? true]));
  res.json({
    alertas,
    minutos_confirmacion_previa: data?.minutos_confirmacion_previa ?? null,
    limites_confirmacion_previa: LIMITES_CONFIRMACION_PREVIA,
  });
});

panelConfiguracionRouter.patch('/alertas-tempranas', async (req, res) => {
  const cuerpo = req.body ?? {};
  const cambios = {};
  for (const campo of INTERRUPTORES_DE_LA_CONFIGURACION) {
    if (cuerpo[campo] === undefined) continue;
    if (typeof cuerpo[campo] !== 'boolean') {
      return responderError(res, new ErrorConMotivo('faltan_datos', `${campo} no es encendido ni apagado`));
    }
    cambios[campo] = cuerpo[campo];
  }
  // Cuántos minutos antes del inicio tiene que estar la confirmación del Asistente. Se rechaza acá,
  // antes que la base, para que el Panel reciba un motivo entendible y no el error crudo.
  if (cuerpo.minutos_confirmacion_previa !== undefined) {
    const minutos = cuerpo.minutos_confirmacion_previa;
    if (
      !Number.isInteger(minutos)
      || minutos < LIMITES_CONFIRMACION_PREVIA.minimo
      || minutos > LIMITES_CONFIRMACION_PREVIA.maximo
    ) {
      return responderError(res, new ErrorConMotivo('dato_invalido', `minutos_confirmacion_previa fuera de ${LIMITES_CONFIRMACION_PREVIA.minimo}–${LIMITES_CONFIRMACION_PREVIA.maximo}`));
    }
    cambios.minutos_confirmacion_previa = minutos;
  }
  if (Object.keys(cambios).length === 0) {
    return responderError(res, new ErrorConMotivo('faltan_datos', 'no vino ninguna alerta temprana'));
  }

  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;
  const { error } = await db
    .from('configuracion_escalada_coordinador')
    .upsert({ prestadora_id: prestadoraId, ...cambios, updated_at: new Date().toISOString() }, { onConflict: 'prestadora_id' });
  if (error) return responderError(res, error);

  await registrarActividad(req.usuarioPanel, ACCION_MODIFICACION_CRITICA, {
    tablaAfectada: 'configuracion_escalada_coordinador',
    registroId: prestadoraId,
    camposCambiados: Object.keys(cambios),
  });
  res.json({ ok: true });
});

// ============================================================================
// El consentimiento del Pagador: el texto y los documentos que se exigen
// ============================================================================
//
// EL TEXTO ES DE LA PRESTADORA. Es un documento hacia un tercero suyo, así que lo escribe, lo
// adopta o lo reemplaza ella. El producto le entrega un modelo a título de sugerencia y nada más:
// mientras no cargue ninguno rige ese modelo, y por eso la pantalla dice de dónde salió el texto
// que está viendo. Sin fila, no se guarda una copia por Prestadora: así, el día que el modelo
// mejore, ninguna queda con la versión vieja sin haber decidido nada.

panelConfiguracionRouter.get('/consentimiento-pagador', async (req, res) => {
  try {
    const db = clienteDelPedido(req);
    const vigente = await cuerpoVigente({ db, prestadoraId: await prestadoraVisible(db) });
    // Los marcadores se devuelven para que quien escriba el suyo sepa cuáles puede usar. Salen del
    // mismo archivo que los reemplaza, para que la lista no se despegue de lo que de verdad anda.
    res.json({ ...vigente, marcadores: MARCADORES });
  } catch (error) {
    responderError(res, error);
  }
});

panelConfiguracionRouter.put('/consentimiento-pagador', async (req, res) => {
  const { cuerpo, idioma } = req.body || {};
  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;

  // Vaciarlo es volver al modelo del producto, no dejar a la Prestadora sin texto: se borra la
  // fila y vuelve a regir el modelo.
  if (!String(cuerpo ?? '').trim()) {
    const { error } = await db
      .from('textos_consentimiento_pagador')
      .delete()
      .eq('prestadora_id', prestadoraId)
      .eq('idioma', idioma || IDIOMA_DEL_DOCUMENTO);
    if (error) return responderError(res, error);
    return res.json({ ok: true, esDelProducto: true });
  }

  const { error } = await db
    .from('textos_consentimiento_pagador')
    .upsert({
      prestadora_id: prestadoraId,
      idioma: idioma || IDIOMA_DEL_DOCUMENTO,
      cuerpo,
      actualizado_por: req.usuarioPanel.id,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'prestadora_id,idioma' });
  if (error) return responderError(res, error);
  res.json({ ok: true, esDelProducto: false });
});

// ============================================================================
// La medicación que carga el Cliente: si se le pide la firma, y el texto que acepta
// ============================================================================
//
// Mismo criterio que el texto del Pagador: el producto trae un modelo y la Prestadora lo adopta,
// lo cambia o vuelve a él. Acá hay un texto por idioma, porque lo lee el Cliente en el suyo.

panelConfiguracionRouter.get('/consentimiento-medicacion', async (req, res) => {
  try {
    const db = clienteDelPedido(req);
    const prestadoraId = await prestadoraVisible(db);
    const [pideFirma, ...vigentes] = await Promise.all([
      pideLaFirmaDeLaMedicacion({ prestadoraId, db }),
      ...IDIOMAS_DEL_TEXTO_DE_MEDICACION.map((idioma) => cuerpoDeMedicacionVigente({ prestadoraId, idioma, db })),
    ]);
    res.json({
      pideFirma,
      textos: Object.fromEntries(vigentes.map((v) => [v.idioma, v])),
      marcadores: MARCADORES_DE_MEDICACION,
    });
  } catch (error) {
    responderError(res, error);
  }
});

panelConfiguracionRouter.put('/consentimiento-medicacion', async (req, res) => {
  const { cuerpo, idioma } = req.body || {};
  if (!IDIOMAS_DEL_TEXTO_DE_MEDICACION.includes(idioma)) return responderError(res, new ErrorConMotivo('faltan_datos'));
  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;

  // Vaciarlo es volver al modelo del producto, igual que el del Pagador.
  if (!String(cuerpo ?? '').trim()) {
    const { error } = await db
      .from('textos_consentimiento_medicacion')
      .delete()
      .eq('prestadora_id', prestadoraId)
      .eq('idioma', idioma);
    if (error) return responderError(res, error);
    return res.json({ ok: true, esDelProducto: true });
  }

  const { error } = await db
    .from('textos_consentimiento_medicacion')
    .upsert({
      prestadora_id: prestadoraId,
      idioma,
      cuerpo,
      actualizado_por: req.usuarioPanel.id,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'prestadora_id,idioma' });
  if (error) return responderError(res, error);
  res.json({ ok: true, esDelProducto: false });
});

panelConfiguracionRouter.put('/consentimiento-medicacion/pide-firma', async (req, res) => {
  const { pideFirma } = req.body || {};
  if (typeof pideFirma !== 'boolean') return responderError(res, new ErrorConMotivo('faltan_datos'));
  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;

  const { error } = await db
    .from('configuracion_medicacion')
    .upsert({
      prestadora_id: prestadoraId,
      pide_firma_del_cliente: pideFirma,
      actualizado_por: req.usuarioPanel.id,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'prestadora_id' });
  if (error) return responderError(res, error);
  res.json({ ok: true });
});

// ============================================================================
// La autorización de signos vitales: el texto que firma el Cliente
// ============================================================================
//
// El predeterminado es el de fábrica del país de la Prestadora, uno por idioma, y está en la base
// (`textos_consentimiento`, clave `autorizacion_signos_vitales`). Rige mientras la Prestadora no
// escriba el suyo; vaciar el suyo es volver al predeterminado. Los marcadores `{{prestadora}}` y
// `{{paciente}}` se devuelven crudos: los reemplaza la base al armar el documento de cada Paciente.

const CLAVE_AUTORIZACION_SIGNOS_VITALES = 'autorizacion_signos_vitales';

panelConfiguracionRouter.get('/autorizacion-signos-vitales', async (req, res) => {
  try {
    const db = clienteDelPedido(req);
    const prestadoraId = await prestadoraVisible(db);
    const [{ data: prestadora, error: errorPrestadora }, { data: propios, error: errorPropios }, deFabrica] = await Promise.all([
      db.from('prestadoras').select('nombre_fantasia').eq('id', prestadoraId).maybeSingle(),
      db.from('textos_autorizacion_signos_vitales').select('idioma, cuerpo').eq('prestadora_id', prestadoraId),
      textosDeFabrica({ db, prestadoraId, clave: CLAVE_AUTORIZACION_SIGNOS_VITALES }),
    ]);
    if (errorPrestadora) throw errorPrestadora;
    if (errorPropios) throw errorPropios;

    const textos = {};
    for (const idioma of IDIOMAS_SOPORTADOS) {
      const predeterminado = deFabrica[idioma] ?? null;
      const propio = propios?.find((t) => t.idioma === idioma)?.cuerpo ?? null;
      // Sin predeterminado en ese idioma, en ese país no hay documento: no se ofrece.
      if (predeterminado === null) continue;
      textos[idioma] = { cuerpo: propio ?? predeterminado, predeterminado, esDelProducto: propio === null };
    }
    res.json({ prestadora: prestadora?.nombre_fantasia ?? '', textos });
  } catch (error) {
    responderError(res, error);
  }
});

panelConfiguracionRouter.put('/autorizacion-signos-vitales', async (req, res) => {
  const { cuerpo, idioma } = req.body || {};
  if (!IDIOMAS_SOPORTADOS.includes(idioma)) return responderError(res, new ErrorConMotivo('faltan_datos'));
  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;

  if (!String(cuerpo ?? '').trim()) {
    const { error } = await db
      .from('textos_autorizacion_signos_vitales')
      .delete()
      .eq('prestadora_id', prestadoraId)
      .eq('idioma', idioma);
    if (error) return responderError(res, error);
    return res.json({ ok: true, esDelProducto: true });
  }

  const { error } = await db
    .from('textos_autorizacion_signos_vitales')
    .upsert({
      prestadora_id: prestadoraId,
      idioma,
      cuerpo,
      actualizado_por: req.usuarioPanel.id,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'prestadora_id,idioma' });
  if (error) return responderError(res, error);
  res.json({ ok: true, esDelProducto: false });
});

// Qué documentos exige cada Pagador. El producto no siembra ninguno: eso lo sabe la Prestadora
// que trabaja con ese Pagador, y adivinarlo desde acá sería inventar un requisito que nadie
// pidió. Vacío quiere decir «no se exige ninguno», y es una respuesta válida.
panelConfiguracionRouter.get('/documentos-pagador', async (req, res) => {
  const { data, error } = await clienteDelPedido(req)
    .from('tipos_documento_pagador')
    .select('id, nombre, pagador_tipo, requiere_vencimiento, activo')
    .order('nombre');
  if (error) return responderError(res, error);
  res.json({ tipos: data ?? [] });
});

panelConfiguracionRouter.post('/documentos-pagador', async (req, res) => {
  const { nombre, pagador_tipo, requiere_vencimiento } = req.body || {};
  if (!String(nombre ?? '').trim()) {
    return res.status(400).json({ error: 'Falta el nombre del documento' });
  }

  const db = clienteDelPedido(req);
  const prestadoraId = await prestadoraVisibleOContestar(db, res);
  if (!prestadoraId) return;
  const { data, error } = await db
    .from('tipos_documento_pagador')
    .insert({
      prestadora_id: prestadoraId,
      nombre: String(nombre).trim(),
      // Vacío es «a todos los Pagadores», y así se guarda: nulo.
      pagador_tipo: pagador_tipo || null,
      requiere_vencimiento: Boolean(requiere_vencimiento),
    })
    .select('id')
    .single();
  if (error) return responderError(res, error);
  res.json({ ok: true, id: data.id });
});

panelConfiguracionRouter.patch('/documentos-pagador/:id', async (req, res) => {
  const { nombre, pagador_tipo, requiere_vencimiento, activo } = req.body || {};

  const cambios = {};
  if (nombre !== undefined) cambios.nombre = String(nombre).trim();
  if (pagador_tipo !== undefined) cambios.pagador_tipo = pagador_tipo || null;
  if (requiere_vencimiento !== undefined) cambios.requiere_vencimiento = Boolean(requiere_vencimiento);
  if (activo !== undefined) cambios.activo = Boolean(activo);

  const { data, error } = await clienteDelPedido(req)
    .from('tipos_documento_pagador')
    .update(cambios)
    .eq('id', req.params.id)
    .select('id');
  if (error) return responderError(res, error);
  if (!data?.length) return res.status(404).json({ error: 'Ese documento no existe' });
  res.json({ ok: true });
});

// No se borra: se apaga. Un tipo borrado se llevaría puestos los documentos ya cargados con él, y lo
// que se quiso decir es «esto ya no se pide más», no «esto nunca se pidió».
panelConfiguracionRouter.delete('/documentos-pagador/:id', async (req, res) => {
  const { data, error } = await clienteDelPedido(req)
    .from('tipos_documento_pagador')
    .update({ activo: false })
    .eq('id', req.params.id)
    .select('id');
  if (error) return responderError(res, error);
  if (!data?.length) return res.status(404).json({ error: 'Ese documento no existe' });
  res.json({ ok: true });
});
