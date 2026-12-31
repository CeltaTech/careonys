import { esCoordinadorGeneral } from '../utils/coordinadorGeneral.js';
import { randomUUID } from 'node:crypto';
import {
  copiarLaFoto,
  datosDelLegajo,
  llevarAlLegajo,
  quitarLaFotoCopiada,
} from '../utils/legajoDeLaPostulacion.js';
import { Router } from 'express';
import multer from 'multer';
import { requiereRolPanel } from '../middleware/requiereRolPanel.js';
import { exigirOrganizacionActiva } from '../middleware/alcancePrestadora.js';
import { exigirFuncion } from '../middleware/exigirFuncion.js';
import { claveDeFuncion } from '../config/codigoEnCeltaTech.js';
import { clienteDelPedido, enLaPrestadora, TRABAJO_DE_LA_IMPORTACION } from '../db/connection.js';
import { exigirLoteAbierto } from '../utils/loteManual.js';
import {
  crearCuentaConPerfil,
  crearAsistenteDirecto,
  agregarPersonaAutorizada,
  revocarPersonaAutorizada,
  validarTipoAsistente,
  deshacerAlta,
  filasDeUnAsistente,
  identidadDelAsistente,
  errorDeLaIdentidad,
  crearServicioDelCliente,
  periodoDelServicio,
  crearClienteConServicio,
  datosDeQuienContrata,
} from '../utils/cuentasPanel.js';
import { ErrorConMotivo, responderError } from '../utils/errorConMotivo.js';
import { configuracionInicialDe, exigirConfiguracionInicial } from '../utils/configuracionInicial.js';
import {
  ACCION_DESACTIVACION_DE_CUENTA,
  ACCION_ENVIO_DE_DOCUMENTO_PARA_FIRMAR,
  registrarActividad,
  yaQuedoRegistrado,
} from '../utils/registroDeActividad.js';
import { APROBADAS, filasDeIncorporacion } from '../utils/etapasDeIncorporacion.js';
import { requierePermiso, permisosEfectivos, tienePermiso } from '../utils/permisos.js';
import { exigirAdministracion } from '../middleware/exigirAdministracion.js';
import { enMemoriaSiEsDelTipo, extensionDeArchivo } from '../utils/archivosSubidos.js';
import {
  personasAutorizadasConSusAccesos,
  crearInstruccion,
  instruccionPendiente,
  cerrarConDocumentoFirmado,
} from '../utils/instruccionesPersonasAutorizadas.js';
import {
  DEPOSITO_PAGADOR,
  anularPendiente,
  cerrarConDocumentoFirmado as cerrarConsentimientoPagador,
  consentimientoDelPagador,
  crearConsentimiento,
  emailDeQuienFirma,
  estadoDelPagador,
  guardarDocumento,
  rutaDelArchivo,
} from '../utils/consentimientoPagador.js';
import { enviarDocumentoParaFirmar } from '../utils/enlaceConsentimientoPagador.js';
import { normalizarIdioma } from '../i18n/idiomas.js';
import { avisarLaBajaConDeuda } from '../utils/avisoBajaConDeuda.js';
import { zonaDeLaPrestadora } from '../utils/relojDeLaPrestadora.js';

// CON LA CREDENCIAL DE QUIEN PIDE. Lo que estas rutas leen y escriben en tablas entra con
// `clienteDelPedido(req)`: la base sabe quién pide y le contesta sólo lo de su Prestadora, así que
// ninguna consulta lleva el filtro de la Prestadora de la sesión. Cuando una fila nueva nombra a la
// Prestadora, la toma de la fila que la base ya dejó ver —la postulación, el Cliente—.
// Lo que quien pide no puede hacer con su propio acceso va con el trabajo de la Prestadora, y
// cada lugar dice por qué.

export const panelCuentasRouter = Router();

// Los Servicios y su Responsable de pagos son de la prestación directa: sin ella contratada, esas
// rutas no abren. Las cuentas de Asistentes y las personas autorizadas del Cliente son de las dos
// modalidades y quedan abiertas.
const soloConPrestacionDirecta = exigirFuncion(claveDeFuncion('directa.habilitado'));

// El documento firmado de las personas autorizadas. Mismo trato que el resto de los archivos del producto:
// depósito privado, tope de tamaño comprobado acá y no sólo en el depósito, y sólo los tres tipos
// que sirven para un documento firmado.
const DEPOSITO_INSTRUCCIONES = 'instrucciones-acceso-personas-autorizadas';
const TIPOS_DE_DOCUMENTO_FIRMADO = ['application/pdf', 'image/jpeg', 'image/png'];

const subirDocumentoFirmado = multer({
  storage: enMemoriaSiEsDelTipo(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter(req, file, cb) {
    cb(null, TIPOS_DE_DOCUMENTO_FIRMADO.includes(file.mimetype));
  },
});

function manejarErrorDeArchivo(err, req, res, next) {
  if (err) {
    return res.status(400).json({ error: 'Archivo no permitido (solo PDF, JPG o PNG, hasta 10 MB)' });
  }
  next();
}

// Crear una cuenta real (Auth + perfil) es una acción sensible y difícil de revertir —
// se restringe a Admin/Superadmin, a diferencia del resto del panel que también admite Coordinador.
const soloAdministracion = exigirAdministracion('Solo Admin puede crear cuentas');

// Alta desde Postulación (ruta /asistente, más abajo) se queda admin-only sin cambios — el motor
// de permisos de la Fase 2 (docs/PLAN_HASTA_PRODUCCION.md, plan aprobado) solo cubre el alta
// manual (/asistente-directo), que es lo que el plan pidió hacer configurable para Coordinador.

// Usado por el frontend (botón "Nuevo Asistente", campos de edición de
// Fase 1) para saber qué mostrar sin duplicar la lógica de permisos en el cliente — la
// única fuente de verdad sigue siendo este chequeo del lado del servidor.
panelCuentasRouter.get('/permisos-efectivos', requiereRolPanel, async (req, res) => {
  try {
    const db = clienteDelPedido(req);
    const [permisos, general] = await Promise.all([
      permisosEfectivos(db),
      req.usuarioPanel.rol === 'coordinador' ? esCoordinadorGeneral(db) : false,
    ]);
    res.json({ permisos, coordinador_general: general });
  } catch (e) {
    responderError(res, e);
  }
});

// Qué modalidades de trabajo (directa/intermediacion) tiene activas la Prestadora, para que el
// menú del Panel muestre solo los grupos que correspondan. Lectura disponible para cualquier rol
// logueado (igual que permisos-efectivos). El Panel no las cambia: las habilita CeltaTech en
// `prestadora_modalidades` según el plan, y acá sólo se leen.
// Cuánto le falta a la configuración inicial de la Prestadora de la sesión. Lo pide el Panel para
// la guía de primeros pasos y para apagar los botones de alta, y contesta con la misma función que
// el candado de las rutas que crean gente (`utils/configuracionInicial.js`). Cualquier rol del
// Panel lo puede leer: un Coordinador con el alta habilitada necesita saber por qué no puede.
panelCuentasRouter.get('/configuracion-inicial', requiereRolPanel, exigirOrganizacionActiva, async (req, res) => {
  try {
    res.json(await configuracionInicialDe(req));
  } catch (e) {
    responderError(res, e);
  }
});

panelCuentasRouter.get('/modalidades-activas', requiereRolPanel, async (req, res) => {
  if (!req.usuarioPanel.prestadoraId) {
    return res.json({ modalidades: [] });
  }
  // Las lee una función de la base, que sigue contestando al Administrador mientras la Prestadora
  // está suspendida: el menú del Panel las necesita para llegar a las exportaciones.
  const { data, error } = await clienteDelPedido(req).rpc('modalidades_activas_de_la_sesion');
  if (error) return responderError(res, error);
  res.json({ modalidades: Array.isArray(data) ? data : [] });
});

// Inicia el Proceso de Incorporación de Asistentes (uso interno del Panel, ver glosario
// de CLAUDE.md): crea la cuenta real de Asistente a partir de una postulación aprobada,
// y registra las etapas de verificacion_asistente configuradas por esa Prestadora
// (pendiente #18 candidato 7, docs/PLAN_HASTA_PRODUCCION.md — cada Prestadora define su propio plan
// de incorporación en etapas_incorporacion_asistente, ya no hay 5 etapas fijas para todas).
// La primera etapa (menor "orden") queda aprobada de entrada porque ya se cumplió: es la
// postulación misma, que ya pasó.
panelCuentasRouter.post('/asistente', requiereRolPanel, exigirOrganizacionActiva, requierePermiso('gestionar_asistentes'), exigirConfiguracionInicial, async (req, res) => {
  // `tipo_asistente_id` es obligatorio: el tipo decide si a esta persona se le va a exigir
  // Matrícula vigente para poder atender. Lo elige quien aprueba, mirando la postulación —
  // no se adivina a partir del texto que la persona escribió en el formulario público.
  const { postulacionId, tipo_asistente_id } = req.body;
  if (!postulacionId) {
    return res.status(400).json({ error: 'Falta postulacionId' });
  }
  if (!tipo_asistente_id) {
    return res.status(400).json({ error: 'Falta indicar el tipo de Asistente' });
  }

  const db = clienteDelPedido(req);
  const { data: postulacion, error: errorPostulacion } = await db
    .from('postulaciones')
    .select('*')
    .eq('id', postulacionId)
    .single();

  if (errorPostulacion || !postulacion) {
    return res.status(404).json({ error: 'Postulación no encontrada' });
  }
  if (postulacion.asistente_id) {
    return res.status(409).json({ error: 'Esta postulación ya tiene un Asistente asociado' });
  }

  // La Prestadora es la de la postulación que la base dejó ver, no un dato de la sesión.
  const prestadoraId = postulacion.prestadora_id;

  // La cuenta es la persona; el Legajo del Asistente es lo suyo en esta Prestadora, y la numera la base.
  let cuentaId;
  let asistenteId;
  let fotoCopiada = null;
  try {
    // La postulación se leyó con la credencial de quien pide, que es lo que prueba que la ve. Lo
    // que sigue va con el trabajo de la Prestadora, porque el permiso se le puede dar a quien
    // coordina y `asistentes` sólo acepta altas de la administración — igual que /asistente-directo.
    // La foto de la postulación es la excepción: la lee quien incorpora, que es quien puede verla.
    await enLaPrestadora(prestadoraId, 'alta de Asistente', async (dbTrabajo) => {
      const tipoAsistenteId = await validarTipoAsistente(dbTrabajo, tipo_asistente_id, prestadoraId);
      const identidad = await identidadDelAsistente(dbTrabajo, {
        prestadoraId,
        documento: postulacion.cuil,
        documento_tipo: postulacion.documento_tipo,
        documento_numero: postulacion.documento_numero,
        documento_pais: postulacion.documento_pais,
        dni: postulacion.dni,
        genero: postulacion.genero,
      });
      const datos = datosDelLegajo(postulacion);

      ({ userId: cuentaId } = await crearCuentaConPerfil({
        email: datos.email,
        nombre: datos.nombre,
        telefono: datos.telefono,
        rol: 'asistente',
        prestadoraId,
        enviarActivacion: true,
      }));

      // Todo lo que la persona cargó pasa al Legajo y no se vuelve a tipear
      // (`utils/legajoDeLaPostulacion.js` dice qué va a cada lugar).
      const { data: asistenteNuevo, error: errorAsistente } = await dbTrabajo.from('asistentes').insert({
        ...datos,
        ...identidad,
        usuario_id: cuentaId,
        tipo_asistente_id: tipoAsistenteId,
        estado: 'inactivo',
        prestadora_id: prestadoraId,
      }).select('id').single();
      if (errorAsistente) throw errorDeLaIdentidad(errorAsistente, 'asistente');
      asistenteId = asistenteNuevo.id;

      const filasVerificacion = await filasDeIncorporacion(dbTrabajo, asistenteId, prestadoraId, {
        aprobadas: APROBADAS.LA_PRIMERA,
        revisadoPor: req.usuarioPanel.id,
      });
      const { error: errorVerificaciones } = await dbTrabajo.from('verificaciones_asistente').insert(filasVerificacion);
      if (errorVerificaciones) throw new Error(errorVerificaciones.message);

      await llevarAlLegajo(dbTrabajo, { postulacion, prestadoraId, asistenteId, tipoAsistenteId });
      await copiarLaFoto({
        dbLectura: db,
        dbTrabajo,
        postulacion,
        prestadoraId,
        asistenteId,
        alCopiar: (ruta) => {
          fotoCopiada = ruta;
        },
      });

      const { error: errorUpdate } = await dbTrabajo
        .from('postulaciones')
        .update({ asistente_id: asistenteId })
        .eq('id', postulacionId)
        .eq('prestadora_id', prestadoraId);
      if (errorUpdate) throw new Error(errorUpdate.message);
    });

    res.json({ ok: true, asistenteId });
  } catch (error) {
    // `deshacerAlta` nunca falla: si tropieza lo anota en el registro del servidor y sigue.
    // Así el error que llega a la pantalla es siempre el problema de verdad, y la respuesta
    // se manda siempre — antes, un tropiezo del deshacer dejaba a la pantalla esperando.
    // Con el trabajo de la Prestadora, porque la fila de `usuarios` de la cuenta nueva no la ve
    // quien da el alta. La Prestadora es la de la postulación que la base ya dejó ver.
    // Al borrar el Legajo se borran con él sus especialidades y su domicilio. La foto copiada se
    // borra después, porque la base sólo deja borrar una foto que ningún Legajo tiene anotada.
    await enLaPrestadora(prestadoraId, 'alta de Asistente deshecha', async (dbTrabajo) => {
      await deshacerAlta(dbTrabajo, cuentaId, { prestadoraId, filas: filasDeUnAsistente(asistenteId) });
      await quitarLaFotoCopiada(dbTrabajo, fotoCopiada);
    });
    responderError(res, error);
  }
});

// Alta manual de Asistente (sin Postulación previa) — cubre el caso de una Prestadora
// que llega a Careonys con un equipo que ya venía trabajando desde antes. Entra activo
// por defecto y, a diferencia de /asistente, no genera filas en `verificaciones_asistente`
// (equivalente al default 'omitir' del pendiente #18 — política de verificación por
// prestadora; la Fase 2 de este trabajo suma la configuración para cambiar este comportamiento).
panelCuentasRouter.post('/asistente-directo', requiereRolPanel, exigirOrganizacionActiva, requierePermiso('gestionar_asistentes'), exigirConfiguracionInicial, async (req, res) => {
  const { nombre, telefono, email, documento_tipo, documento_numero, documento_pais, dni, genero, domicilio, domicilioPartido, tipo_asistente_id, lugares, estado, valor_hora, horas_semanales, modalidades, rige_desde, importacionId } = req.body;
  try {
    // Con el trabajo de la Prestadora, porque el permiso se le puede dar a quien coordina, y
    // `asistentes` y `remuneraciones_asistente` sólo aceptan altas de la administración. La
    // Prestadora es la de la sesión, que `exigirOrganizacionActiva` ya comprobó.
    const prestadoraId = req.usuarioPanel.prestadoraId;
    // Cargado uno por uno dentro de un lote de importación: el lote tiene que ser de esta
    // Prestadora, de Asistentes y estar todavía sin revisar.
    if (importacionId) {
      await enLaPrestadora(prestadoraId, TRABAJO_DE_LA_IMPORTACION, (dbLote) =>
        exigirLoteAbierto(dbLote, { prestadoraId, importacionId, tipo: 'asistente' }));
    }
    // Dentro de un lote, el Legajo nace pendiente de conformidad, y la base sólo deja escribir
    // una fila pendiente a la importación. Por eso el alta del lote corre con ese trabajo.
    const trabajo = importacionId ? TRABAJO_DE_LA_IMPORTACION : 'alta de Asistente';
    const { asistenteId } = await enLaPrestadora(prestadoraId, trabajo, (dbTrabajo) =>
      crearAsistenteDirecto({
        nombre, telefono, email, documento_tipo, documento_numero, documento_pais, dni, genero, domicilio, domicilioPartido, tipo_asistente_id, lugares, estado,
        valor_hora, horas_semanales, modalidades, rige_desde,
        prestadoraId,
        usuarioPanelId: req.usuarioPanel.id,
        importacionId: importacionId || null,
        db: dbTrabajo,
      }));
    res.json({ ok: true, asistenteId });
  } catch (error) {
    responderError(res, error);
  }
});

// ============================================================================
// Personas autorizadas
//
// Quién entra como persona autorizada y quién sale sigue siendo del permiso 'editar_datos_cliente': es
// parte de administrar los datos de ese Cliente, como siempre.
//
// Qué ve cada uno es otra cosa, y tiene permiso propio —'configurar_accesos_de_personas_autorizadas'—
// porque no es un dato que se corrige: es una autorización que el titular firma, y cada
// Prestadora decide quién de los suyos la puede armar. De fábrica, sólo el Admin.
//
// Toda alta y todo retiro arman una autorización nueva con las personas que quedan. Nada de eso
// rige hasta que el titular la firma.
// ============================================================================

// El Cliente de este pedido, tal como la base se lo deja ver a quien pregunta. Si es de otra
// Prestadora, o todavía está pendiente de conformidad, para él no existe.
async function clienteContratanteDelPedido(req) {
  const { data } = await clienteDelPedido(req)
    .from('clientes')
    .select('id, prestadora_id')
    .eq('id', req.params.clienteId)
    .maybeSingle();
  return data ?? null;
}

panelCuentasRouter.get('/cliente/:clienteId/personas_autorizadas', requiereRolPanel, exigirOrganizacionActiva, requierePermiso('editar_datos_cliente'), async (req, res) => {
  const cliente = await clienteContratanteDelPedido(req);
  if (!cliente) {
    return res.status(404).json({ error: 'Cliente no encontrado' });
  }

  try {
    const [miembros, pendiente] = await Promise.all([
      personasAutorizadasConSusAccesos({ clienteId: cliente.id, prestadoraId: cliente.prestadora_id }),
      instruccionPendiente(cliente.id, cliente.prestadora_id),
    ]);
    // `pendiente` es un estado normal, no un error: hasta que el titular la firme sigue rigiendo
    // lo anterior. La pantalla lo muestra para que nadie se olvide de cerrarlo.
    res.json({ miembros, instruccionPendiente: pendiente });
  } catch (error) {
    responderError(res, error);
  }
});

// Arma la autorización que el titular pidió. Los accesos rigen recién cuando la firma, por la
// aplicación o a mano.
panelCuentasRouter.post('/cliente/:clienteId/personas_autorizadas/instruccion', requiereRolPanel, exigirOrganizacionActiva, requierePermiso('configurar_accesos_de_personas_autorizadas'), async (req, res) => {
  const cliente = await clienteContratanteDelPedido(req);
  if (!cliente) {
    return res.status(404).json({ error: 'Cliente no encontrado' });
  }

  try {
    const instruccion = await crearInstruccion({
      clienteId: cliente.id,
      prestadoraId: cliente.prestadora_id,
      cargadaPor: req.usuarioPanel.id,
      accesosPedidos: req.body?.accesos,
    });
    res.json({ ok: true, instruccion });
  } catch (error) {
    responderError(res, error);
  }
});

// El camino de siempre: el titular firmó el documento a mano y la Prestadora lo guarda. El archivo
// va a un depósito privado y la ruta empieza por la Prestadora, que es lo que exige su política.
panelCuentasRouter.post(
  '/cliente/:clienteId/personas_autorizadas/instruccion/:instruccionId/documento',
  requiereRolPanel,
  exigirOrganizacionActiva,
  requierePermiso('configurar_accesos_de_personas_autorizadas'),
  subirDocumentoFirmado.single('archivo'),
  manejarErrorDeArchivo,
  async (req, res) => {
    if (!req.file) {
      return res.status(400).json({ error: 'Archivo faltante o de tipo no permitido (solo PDF, JPG o PNG, hasta 10 MB)' });
    }

    const cliente = await clienteContratanteDelPedido(req);
    if (!cliente) {
      return res.status(404).json({ error: 'Cliente no encontrado' });
    }

    // El depósito deja crear un archivo y no pisarlo, así que cada documento lleva nombre propio: si se
    // vuelve a subir, la fila apunta a la última.
    const ruta = `${cliente.prestadora_id}/${cliente.id}/${req.params.instruccionId}-${randomUUID()}.${extensionDeArchivo(req.file.mimetype)}`;
    const { error: errorSubida } = await clienteDelPedido(req).storage
      .from(DEPOSITO_INSTRUCCIONES)
      .upload(ruta, req.file.buffer, { contentType: req.file.mimetype });
    if (errorSubida) {
      return responderError(res, errorSubida);
    }

    try {
      await cerrarConDocumentoFirmado({
        instruccionId: req.params.instruccionId,
        prestadoraId: cliente.prestadora_id,
        archivoUrl: ruta,
      });
      res.json({ ok: true });
    } catch (error) {
      responderError(res, error);
    }
  },
);

// El documento firmado, para volver a verla desde el Panel. Nunca dirección pública: un enlace temporal
// que dura un minuto, igual que el resto de los archivos del producto.
panelCuentasRouter.get('/cliente/:clienteId/personas_autorizadas/instruccion/:instruccionId/documento', requiereRolPanel, exigirOrganizacionActiva, requierePermiso('configurar_accesos_de_personas_autorizadas'), async (req, res) => {
  const db = clienteDelPedido(req);
  const { data: instruccion } = await db
    .from('instrucciones_acceso_personas_autorizadas')
    .select('archivo_firmado_url')
    .eq('id', req.params.instruccionId)
    .eq('cliente_id', req.params.clienteId)
    .maybeSingle();

  if (!instruccion?.archivo_firmado_url) {
    return res.status(404).json({ error: 'No hay documento firmado guardado' });
  }

  const { data, error } = await db.storage
    .from(DEPOSITO_INSTRUCCIONES)
    .createSignedUrl(instruccion.archivo_firmado_url, 60);
  if (error) {
    return responderError(res, error, 404);
  }

  res.json({ url: data.signedUrl });
});

// ============================================================================
// El Pagador firma su obligación de pagar
// ============================================================================
//
// Apuntar un Legajo como Pagador no lo convierte en Pagador: lo que lo convierte es que haya
// asumido la obligación y lo haya firmado. Estas rutas son lo que la Ficha del Servicio usa
// para mostrarlo ahí mismo, al lado de donde se lo elige, y para cargar la firma y los documentos.
//
// LEER NO ES ESCRIBIR. El estado lo alcanza quien edita los datos del Cliente, porque saber si firmó hace
// falta para trabajar. Hacerlo firmar pide el permiso propio, que nace reservado al Admin.

const DEPOSITO_DEL_PAGADOR = DEPOSITO_PAGADOR;

// El Servicio del pedido, si quien pide lo alcanza. El Responsable de pagos es de cada Servicio.
async function servicioDelPedido(req) {
  const { data } = await clienteDelPedido(req)
    .from('servicios')
    .select('id, prestadora_id')
    .eq('id', req.params.servicioId)
    .maybeSingle();
  return data ?? null;
}

// ============================================================================
// Nuevo servicio
// ============================================================================
//
// Para un Cliente que ya existe, el Servicio lo crea quien pide, con su credencial: la base exige
// `gestionar_servicios`. Para un Cliente nuevo, el Cliente y su Servicio nacen juntos con el trabajo
// sin persona, igual que en la importación, porque crear la cuenta del Cliente no lo puede hacer
// una persona por sí misma.
panelCuentasRouter.post('/servicio', requiereRolPanel, exigirOrganizacionActiva, soloConPrestacionDirecta, requierePermiso('gestionar_servicios'), exigirConfiguracionInicial, async (req, res) => {
  try {
    const {
      clienteId, contratantePersonaId, pacientePersonaId, etiqueta, vigenteDesde, vigenteHasta, importacionId,
    } = req.body ?? {};
    if (!String(etiqueta ?? '').trim()) throw new ErrorConMotivo('faltan_datos');
    periodoDelServicio({ vigenteDesde, vigenteHasta });
    // Un Coordinador que crea un Servicio queda coordinándolo.
    const coordinadorId = req.usuarioPanel?.rol === 'coordinador' ? req.usuarioPanel.id : null;

    if (clienteId) {
      const db = clienteDelPedido(req);
      const { data: cliente } = await db
        .from('clientes')
        .select('id, prestadora_id')
        .eq('id', clienteId)
        .maybeSingle();
      if (!cliente) throw new ErrorConMotivo('faltan_datos');
      // El Cliente se busca con la credencial de quien pide, para que sólo alcance uno que esa
      // persona ve. El alta va con la de la Prestadora: un Coordinador con el permiso todavía no
      // coordina el Servicio que está naciendo, y la política de Servicios no lo dejaría crearlo.
      const servicioId = await enLaPrestadora(cliente.prestadora_id, 'alta de Servicio', (dbPrestadora) => crearServicioDelCliente(dbPrestadora, {
        prestadoraId: cliente.prestadora_id,
        clienteId: cliente.id,
        etiqueta,
        coordinadorId,
        vigenteDesde,
        vigenteHasta,
      }));
      return res.json({ ok: true, servicioId, clienteId: cliente.id });
    }

    const prestadoraId = req.usuarioPanel?.prestadoraId;
    if (!prestadoraId || !contratantePersonaId || !pacientePersonaId) throw new ErrorConMotivo('faltan_datos');
    // Cargado uno por uno dentro de un lote de importación: el lote tiene que ser de esta
    // Prestadora, de Clientes y estar todavía sin revisar.
    if (importacionId) {
      await enLaPrestadora(prestadoraId, TRABAJO_DE_LA_IMPORTACION, (dbLote) =>
        exigirLoteAbierto(dbLote, { prestadoraId, importacionId, tipo: 'cliente' }));
    }
    // Los datos de quien contrata se leen con la credencial de quien pide: el trabajo sin persona no
    // puede leer el email.
    const contratante = await datosDeQuienContrata(clienteDelPedido(req), {
      prestadoraId, contratantePersonaId, pacientePersonaId,
    });
    // Dentro de un lote, el Cliente y el Paciente nacen pendientes de conformidad, y la base sólo
    // deja escribir una fila pendiente a la importación. Por eso el alta del lote corre con ese trabajo.
    const trabajo = importacionId ? TRABAJO_DE_LA_IMPORTACION : 'alta de Cliente con Servicio';
    const alta = await enLaPrestadora(prestadoraId, trabajo, (db) =>
      crearClienteConServicio(db, {
        prestadoraId, contratantePersonaId, pacientePersonaId, contratante, etiqueta, coordinadorId, vigenteDesde, vigenteHasta,
        importacionId: importacionId || null,
      }));
    res.json({ ok: true, servicioId: alta.servicioId, clienteId: alta.clienteId });
  } catch (error) {
    responderError(res, error);
  }
});

// ============================================================================
// Baja y reactivación de un Servicio
// ============================================================================
//
// Las dos las hace la base, con la credencial de quien pide y en una sola operación: la base
// rechaza la baja con turnos de guardia asignados o con la Lista de comprobación incompleta, y deja el
// registro. Si el Cliente debe algo, la base anota el aviso para créditos y cobranzas, y acá se
// manda además por WhatsApp o mensaje de texto.

// Los motivos de la base que la pantalla puede explicar. Los del motivo de cierre llevan detrás
// el motivo pedido, así que se reconocen por el comienzo.
const MOTIVOS_DE_LA_BAJA = [
  'servicio_inexistente',
  'el_servicio_ya_esta_de_baja',
  'el_servicio_esta_vigente',
  'el_servicio_tiene_turnos_guardia_asignados',
  'faltan_comprobaciones_de_la_baja',
  'motivo_de_cierre_inexistente',
  'motivo_de_cierre_pide_detalle',
  'motivo_de_reactivacion_inexistente',
  'motivo_de_reactivacion_pide_detalle',
];

function errorDeLaBaja(error) {
  const texto = String(error?.message ?? '');
  const motivo = MOTIVOS_DE_LA_BAJA.find((m) => texto === m || texto.startsWith(`${m}:`));
  return motivo ? new ErrorConMotivo(motivo, texto) : new Error(texto);
}

panelCuentasRouter.post('/servicio/:servicioId/baja', requiereRolPanel, exigirOrganizacionActiva, soloConPrestacionDirecta, requierePermiso('gestionar_servicios'), async (req, res) => {
  try {
    const { motivo, motivo_detalle: motivoDetalle, comprobaciones } = req.body ?? {};
    if (!String(motivo ?? '').trim()) throw new ErrorConMotivo('faltan_datos');
    const servicio = await servicioDelPedido(req);
    if (!servicio) throw new ErrorConMotivo('servicio_inexistente');
    const { data: bajaId, error } = await clienteDelPedido(req).rpc('dar_de_baja_el_servicio', {
      p_servicio: req.params.servicioId,
      p_motivo: String(motivo),
      p_motivo_detalle: motivoDetalle ? String(motivoDetalle) : null,
      p_comprobaciones: Array.isArray(comprobaciones) ? comprobaciones.map(String) : [],
    });
    if (error) throw errorDeLaBaja(error);

    res.json({ ok: true, bajaId });
    // Después de contestar: el aviso no demora a quien dio la baja, y si falla sólo se registra.
    avisarLaBajaConDeuda(servicio.prestadora_id, bajaId);
  } catch (error) {
    responderError(res, error);
  }
});

panelCuentasRouter.post('/servicio/:servicioId/reactivar', requiereRolPanel, exigirOrganizacionActiva, soloConPrestacionDirecta, requierePermiso('gestionar_servicios'), async (req, res) => {
  try {
    const { motivo, motivo_detalle: motivoDetalle } = req.body ?? {};
    if (!String(motivo ?? '').trim()) throw new ErrorConMotivo('faltan_datos');
    const { data: reactivacionId, error } = await clienteDelPedido(req).rpc('reactivar_el_servicio', {
      p_servicio: req.params.servicioId,
      p_motivo: String(motivo),
      p_motivo_detalle: motivoDetalle ? String(motivoDetalle) : null,
    });
    if (error) throw errorDeLaBaja(error);
    res.json({ ok: true, reactivacionId });
  } catch (error) {
    responderError(res, error);
  }
});

panelCuentasRouter.get('/servicio/:servicioId/pagador', requiereRolPanel, exigirOrganizacionActiva, requierePermiso('registrar_consentimiento_pagador'), async (req, res) => {
  const servicio = await servicioDelPedido(req);
  if (!servicio) return res.status(404).json({ error: 'Servicio no encontrado' });

  try {
    res.json(await estadoDelPagador({
      db: clienteDelPedido(req),
      servicioId: servicio.id,
      prestadoraId: servicio.prestadora_id,
      idioma: normalizarIdioma(req.query.idioma),
      zona: await zonaDeLaPrestadora(clienteDelPedido(req), servicio.prestadora_id),
    }));
  } catch (error) {
    responderError(res, error);
  }
});

// Arma el documento de un Responsable de pagos y lo deja esperando firma. Cada Responsable de pagos
// firma el suyo, así que el pedido dice de qué persona es. El texto es el que la Prestadora
// configuró, o el modelo que trae el producto si no configuró ninguno.
panelCuentasRouter.post('/servicio/:servicioId/pagador/consentimiento', requiereRolPanel, exigirOrganizacionActiva, soloConPrestacionDirecta, requierePermiso('registrar_consentimiento_pagador'), async (req, res) => {
  const servicio = await servicioDelPedido(req);
  if (!servicio) return res.status(404).json({ error: 'Servicio no encontrado' });

  try {
    const consentimiento = await crearConsentimiento({
      db: clienteDelPedido(req),
      servicioId: servicio.id,
      prestadoraId: servicio.prestadora_id,
      personaId: typeof req.body?.persona_id === 'string' ? req.body.persona_id : null,
      cargadoPor: req.usuarioPanel.id,
    });
    res.json({ ok: true, consentimiento });
  } catch (error) {
    responderError(res, error);
  }
});

// Se cargó por error, o cambió el Pagador y todavía no se sabe cuál es el nuevo. Lo cerrado no se
// anula nunca: ya lo firmó alguien.
panelCuentasRouter.post('/servicio/:servicioId/pagador/consentimiento/:consentimientoId/anular', requiereRolPanel, exigirOrganizacionActiva, soloConPrestacionDirecta, requierePermiso('registrar_consentimiento_pagador'), async (req, res) => {
  const servicio = await servicioDelPedido(req);
  if (!servicio) return res.status(404).json({ error: 'Servicio no encontrado' });

  try {
    await anularPendiente({
      db: clienteDelPedido(req),
      consentimientoId: req.params.consentimientoId,
      prestadoraId: servicio.prestadora_id,
    });
    res.json({ ok: true });
  } catch (error) {
    responderError(res, error);
  }
});

// Le manda a quien firma el enlace para leer el documento y firmarlo o, si ya lo firmó, para volver a
// verlo. Cada envío deja sin efecto el enlace anterior.
panelCuentasRouter.post('/servicio/:servicioId/pagador/consentimiento/:consentimientoId/enviar', requiereRolPanel, exigirOrganizacionActiva, soloConPrestacionDirecta, requierePermiso('registrar_consentimiento_pagador'), async (req, res) => {
  const servicio = await servicioDelPedido(req);
  if (!servicio) return res.status(404).json({ error: 'Servicio no encontrado' });

  try {
    const email = await emailDeQuienFirma({
      db: clienteDelPedido(req),
      consentimientoId: req.params.consentimientoId,
      servicioId: servicio.id,
      prestadoraId: servicio.prestadora_id,
    });
    if (!email) throw new ErrorConMotivo('faltan_datos', 'Quien firma no tiene email');

    await enviarDocumentoParaFirmar({
      consentimientoId: req.params.consentimientoId,
      prestadoraId: servicio.prestadora_id,
      email,
    });
    await registrarActividad(req.usuarioPanel, ACCION_ENVIO_DE_DOCUMENTO_PARA_FIRMAR, {
      tablaAfectada: 'consentimientos_pagador',
      registroId: req.params.consentimientoId,
    });
    res.json({ ok: true });
  } catch (error) {
    responderError(res, error);
  }
});

// El documento firmado. Depósito privado y ruta empezando por la Prestadora, que es lo que exige su
// política.
panelCuentasRouter.post(
  '/servicio/:servicioId/pagador/consentimiento/:consentimientoId/documento',
  requiereRolPanel,
  exigirOrganizacionActiva,
  soloConPrestacionDirecta,
  requierePermiso('registrar_consentimiento_pagador'),
  subirDocumentoFirmado.single('archivo'),
  manejarErrorDeArchivo,
  async (req, res) => {
    const db = clienteDelPedido(req);
    const servicio = await servicioDelPedido(req);
    if (!servicio) return res.status(404).json({ error: 'Servicio no encontrado' });

    // Si otra persona ya lo cerró o lo anuló, no queda nada por hacer: se contesta bien sin subir
    // nada, y la pantalla vuelve a leer y muestra cómo quedó.
    const consentimientoPedido = { db, consentimientoId: req.params.consentimientoId, prestadoraId: servicio.prestadora_id };
    try {
      const consentimiento = await consentimientoDelPagador(consentimientoPedido);
      if (!consentimiento) throw new ErrorConMotivo('no_encontrado', 'Consentimiento no encontrado');
      if (consentimiento.estado !== 'pendiente_firma') return res.json({ ok: true });
    } catch (error) {
      return responderError(res, error);
    }

    // El archivo es opcional, igual que en la instrucción de las personas autorizadas: lo que cierra esto es que
    // la Prestadora declare que se firmó, y hay Prestadoras que archivan el documento afuera del
    // sistema. Exigirlo dejaría firmas reales sin poder registrarse, que es peor.
    let ruta = null;
    if (req.file) {
      ruta = rutaDelArchivo({
        prestadoraId: servicio.prestadora_id,
        servicioId: servicio.id,
        nombre: `consentimiento-${req.params.consentimientoId}`,
        extension: extensionDeArchivo(req.file.mimetype),
      });
      const { error: errorSubida } = await db.storage
        .from(DEPOSITO_DEL_PAGADOR)
        .upload(ruta, req.file.buffer, { contentType: req.file.mimetype, upsert: true });
      if (errorSubida) return responderError(res, errorSubida);
    }

    try {
      const cerrado = await cerrarConsentimientoPagador({ ...consentimientoPedido, archivoUrl: ruta });
      // Otra persona lo cerró mientras se subía el archivo. El archivo subido no quedó en ningún
      // consentimiento y se borra, salvo que esté en la misma ruta que el que sí quedó guardado.
      if (!cerrado && ruta) {
        const actual = await consentimientoDelPagador(consentimientoPedido);
        if (actual?.archivo_firmado_url !== ruta) {
          const { error: errorBorrado } = await db.storage.from(DEPOSITO_DEL_PAGADOR).remove([ruta]);
          if (errorBorrado) console.error('[cuentas] no se pudo borrar el archivo que quedó sin consentimiento:', errorBorrado.message);
        }
      }
      res.json({ ok: true });
    } catch (error) {
      responderError(res, error);
    }
  },
);

// Volver a ver el documento firmado. Nunca dirección pública: un enlace temporal que dura un minuto,
// igual que el resto de los archivos del producto.
panelCuentasRouter.get('/servicio/:servicioId/pagador/consentimiento/:consentimientoId/documento', requiereRolPanel, exigirOrganizacionActiva, requierePermiso('registrar_consentimiento_pagador'), async (req, res) => {
  const db = clienteDelPedido(req);
  const servicio = await servicioDelPedido(req);
  if (!servicio) return res.status(404).json({ error: 'Servicio no encontrado' });

  const { data: consentimiento } = await db
    .from('consentimientos_pagador')
    .select('archivo_firmado_url')
    .eq('id', req.params.consentimientoId)
    .eq('servicio_id', servicio.id)
    .maybeSingle();

  if (!consentimiento?.archivo_firmado_url) {
    return res.status(404).json({ error: 'No hay documento firmado guardado' });
  }

  const { data, error } = await db.storage
    .from(DEPOSITO_DEL_PAGADOR)
    .createSignedUrl(consentimiento.archivo_firmado_url, 60);
  if (error) return responderError(res, error, 404);

  res.json({ url: data.signedUrl });
});

// Los documentos que exige el Pagador. Son aparte de la firma: que falte uno no invalida lo
// firmado, y que esté la firma no completa los documentos.
panelCuentasRouter.post(
  '/servicio/:servicioId/pagador/documento/:tipoDocumentoId',
  requiereRolPanel,
  exigirOrganizacionActiva,
  soloConPrestacionDirecta,
  requierePermiso('registrar_consentimiento_pagador'),
  subirDocumentoFirmado.single('archivo'),
  manejarErrorDeArchivo,
  async (req, res) => {
    if (!req.file) {
      return res.status(400).json({ error: 'Archivo faltante o de tipo no permitido (solo PDF, JPG o PNG, hasta 10 MB)' });
    }

    const db = clienteDelPedido(req);
    const servicio = await servicioDelPedido(req);
    if (!servicio) return res.status(404).json({ error: 'Servicio no encontrado' });

    const ruta = rutaDelArchivo({
      prestadoraId: servicio.prestadora_id,
      servicioId: servicio.id,
      nombre: `documento-${req.params.tipoDocumentoId}`,
      extension: extensionDeArchivo(req.file.mimetype),
    });
    const { error: errorSubida } = await db.storage
      .from(DEPOSITO_DEL_PAGADOR)
      .upload(ruta, req.file.buffer, { contentType: req.file.mimetype, upsert: true });
    if (errorSubida) return responderError(res, errorSubida);

    try {
      await guardarDocumento({
        db,
        servicioId: servicio.id,
        prestadoraId: servicio.prestadora_id,
        tipoDocumentoId: req.params.tipoDocumentoId,
        archivoUrl: ruta,
        fechaVencimiento: req.body?.fechaVencimiento,
        cargadoPor: req.usuarioPanel.id,
      });
      res.json({ ok: true });
    } catch (error) {
      responderError(res, error);
    }
  },
);

panelCuentasRouter.get('/servicio/:servicioId/pagador/documento/:documentoId/archivo', requiereRolPanel, exigirOrganizacionActiva, requierePermiso('registrar_consentimiento_pagador'), async (req, res) => {
  const db = clienteDelPedido(req);
  const servicio = await servicioDelPedido(req);
  if (!servicio) return res.status(404).json({ error: 'Servicio no encontrado' });

  const { data: documento } = await db
    .from('documentos_pagador')
    .select('archivo_url')
    .eq('id', req.params.documentoId)
    .eq('servicio_id', servicio.id)
    .maybeSingle();

  if (!documento?.archivo_url) {
    return res.status(404).json({ error: 'No hay archivo guardado' });
  }

  const { data, error } = await db.storage
    .from(DEPOSITO_DEL_PAGADOR)
    .createSignedUrl(documento.archivo_url, 60);
  if (error) return responderError(res, error, 404);

  res.json({ url: data.signedUrl });
});

panelCuentasRouter.post('/cliente/:clienteId/personas_autorizadas', requiereRolPanel, exigirOrganizacionActiva, requierePermiso('editar_datos_cliente'), async (req, res) => {
  const { nombre, apellido, documento, genero, email, telefono, accesos } = req.body || {};

  const cliente = await clienteContratanteDelPedido(req);
  if (!cliente) {
    return res.status(404).json({ error: 'Cliente no encontrado' });
  }

  try {
    // Con el trabajo de la Prestadora, como el resto de las personas autorizadas.
    const { miembroId } = await enLaPrestadora(cliente.prestadora_id, 'alta de persona autorizada', (dbTrabajo) =>
      agregarPersonaAutorizada({
        db: dbTrabajo,
        email,
        nombre,
        apellido,
        documento,
        genero,
        telefono,
        clienteId: cliente.id,
        prestadoraId: cliente.prestadora_id,
        creadoPor: req.usuarioPanel.id,
      }));

    // La autorización que la nombra, para que el titular la firme. Qué puede ver lo elige sólo
    // quien tiene el permiso de configurar accesos; para cualquier otro sale con lo de fábrica.
    const puedeElegirAccesos = await tienePermiso({
      db: clienteDelPedido(req),
      accion: 'configurar_accesos_de_personas_autorizadas',
    });
    const instruccion = await crearInstruccion({
      clienteId: cliente.id,
      prestadoraId: cliente.prestadora_id,
      cargadaPor: req.usuarioPanel.id,
      accesosPedidos: puedeElegirAccesos && accesos ? { [miembroId]: accesos } : undefined,
    });
    res.json({ ok: true, usuarioId: miembroId, instruccion });
  } catch (error) {
    responderError(res, error);
  }
});

panelCuentasRouter.delete('/cliente/:clienteId/personas_autorizadas/:usuarioId', requiereRolPanel, exigirOrganizacionActiva, requierePermiso('editar_datos_cliente'), async (req, res) => {
  const cliente = await clienteContratanteDelPedido(req);
  if (!cliente) {
    return res.status(404).json({ error: 'Cliente no encontrado' });
  }

  try {
    // Con el trabajo de la Prestadora, por lo mismo que al agregarla. La cuenta se desactiva, no se
    // borra, y el motivo queda guardado en ella.
    const desactivada = await enLaPrestadora(cliente.prestadora_id, 'baja de persona autorizada', (dbTrabajo) =>
      revocarPersonaAutorizada(dbTrabajo, req.params.usuarioId, {
        prestadoraId: cliente.prestadora_id,
        clienteId: cliente.id,
        motivo: req.body?.motivo,
      }));
    // Es un cambio de membresía y se anota con su nombre. El motivo no entra: es contenido.
    if (desactivada) {
      // Sin ella, la autorización vigente ya no dice la verdad: se arma una nueva con las que
      // quedan, para que el titular la firme.
      await crearInstruccion({
        clienteId: cliente.id,
        prestadoraId: cliente.prestadora_id,
        cargadaPor: req.usuarioPanel.id,
      });
      await registrarActividad(req.usuarioPanel, ACCION_DESACTIVACION_DE_CUENTA, {
        tablaAfectada: 'usuarios',
        registroId: req.params.usuarioId,
        detalle: { rol_anterior: 'cliente' },
      });
      yaQuedoRegistrado(res);
    }
    res.json({ ok: true });
  } catch (error) {
    responderError(res, error, 400);
  }
});
