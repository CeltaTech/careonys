import { Router } from 'express';
import multer from 'multer';
import { enMemoriaSiEsDelTipo } from '../utils/archivosSubidos.js';
import { requiereRolAsistente } from '../middleware/requiereRolAsistente.js';
import { enLaPrestadora, clienteDelPedido } from '../db/connection.js';
import { exigirFuncion, funcionHabilitada } from '../middleware/exigirFuncion.js';
import { claveDeFuncion } from '../config/codigoEnCeltaTech.js';
import { anotarConsultaAHce, origenDelPedido } from '../utils/registroDeConsultas.js';
import { estructurarReporteIA, distanciaMetros } from '../utils/reporteIA.js';
import { enviarPushCliente } from '../utils/push.js';
import { analizarPaciente } from '../utils/revisarAlertasIA.js';
import { vitalesDelAsistente, filtrarSignos } from '../utils/vitalesReferencia.js';
import { alcanzaLaInformacionDeSalud } from '../utils/alcanceDeLaSalud.js';
import {
  conPacientes,
  pacientesDeTurnoGuardia,
} from '../utils/pacientesDeTurnoGuardia.js';
import { conDomicilioDelDia, pacientesConDomicilioDelDia } from '../utils/domicilioDelDia.js';
import { FICHA_DOMICILIO, FICHA_NOMBRE, FICHA_UBICACION, saludCon } from '../utils/fichaDelPaciente.js';
import { llegoAlDomicilio } from '../utils/toleranciaCheckin.js';
import { marcaDeLaPrestadora } from '../utils/marcaPrestadora.js';
import { cierrePorInactividadDelPedido } from '../utils/cierrePorInactividadDelPedido.js';
import { telefonoParaEmergencias } from '../utils/contactoDeLaPrestadora.js';
import { telefonosDeEmergencia } from '../utils/respuestaAutomaticaWhatsapp.js';
import { visibilidadDelPedido, exigeVisible } from '../utils/visibilidadPrestadora.js';
import { columnasSegunVisibilidad } from '../utils/catalogoVisibilidad.js';
import { tipoConSusTareas } from '../utils/tareasDelTipo.js';
import { estadoDeLaExtension } from '../utils/estadoDeLaExtension.js';
import { guardarSuscripcionPush } from '../utils/suscripcionesPush.js';
import {
  MOTIVOS_SIN_COMPROBAR,
  codigoParaMostrar,
  comprobacionDe,
  pedirAutorizacion,
  registrarComprobacion,
} from '../utils/comprobacionDePresencia.js';
import { responderError, ErrorConMotivo } from '../utils/errorConMotivo.js';
import { conSusAclaraciones, hayAclaraciones } from '../utils/aclaracionesDelReporte.js';
import { ARCHIVOS_DE_LA_PIEZA, conArchivosEnOrden, enlaceDelArchivo } from '../utils/archivosDeContenidos.js';
import { lugaresDe } from '../utils/lugaresDeCadaPersona.js';
import { nombresDeLugares } from '../utils/catalogoDeLugares.js';
import { ofreceIntermediacion } from '../utils/intermediacionDeLaPrestadora.js';
import { MODALIDAD } from '../utils/modalidades.js';
import { opcionesDeDisponibilidad, disponibilidadElegida } from '../utils/disponibilidadDelAsistente.js';
import {
  LADO,
  abrirVideollamada,
  desdeCuando,
  escribirMensaje,
  marcarLeido,
  mensajesDeLaConversacion,
  videollamadaEnCurso,
} from '../utils/conversacionIntermediacion.js';
import { direccionDeVideollamada } from '../utils/videollamada.js';
import { puedeRegistrarUbicacion } from '../utils/consentimientoUbicacion.js';
import { turnosGuardiaEnLicencia } from '../utils/turnoGuardiaDeLicencia.js';
import { topeDePedidos } from '../middleware/topeDePedidos.js';
import { MOTIVOS_DEMORA } from '../utils/motivosDemora.js';
import { horaDelHecho } from '../utils/horaDelHecho.js';
import { identificadorDelTelefono, filaDeEsteMensaje } from '../utils/reenvioDeLaCola.js';
import { FUENTE_AVISO_DEMORA_ASISTENTE } from '../utils/fuentesAlertaTemprana.js';
import { notificarCoordinador } from '../utils/whatsapp.js';
import { devolverAlTitular } from '../utils/coberturaDeAusencia.js';
import { contactosParaElAsistente } from '../utils/contactosDeEmergencia.js';
import { hoyEnLaPrestadora, zonaDeLaPrestadora } from '../utils/relojDeLaPrestadora.js';
import { respuestaValida, minutosPorGps } from '../utils/respuestaAlRelevo.js';
import { mensajeDelSistema } from '../i18n/avisos.js';
import { frase } from '../i18n/mensajesDelSistema.js';
import { IDIOMAS_SOPORTADOS } from '../i18n/idiomas.js';
import { empujar, ASUNTOS } from '../avisosEnVivo/canal.js';
import { idiomaDeLaPrestadora } from '../i18n/idiomaDeLaPrestadora.js';
import { cuentasDeLasFilas } from '../utils/cuentaDeLaFila.js';
import { periodosPagadosDeLaSesion } from '../pagoAsistentes/index.js';
import { cerrarLaSalidaDelSaliente, completarSiLlegoElReporte, ESTADO_SALIDA_SIN_REPORTE } from '../utils/salidaSinReporte.js';
import { egresosAlEntrarConElCodigoDelCliente } from '../utils/egresoSinRelevo.js';
import { cerrarElTurnoGuardia } from '../utils/cierreDelTurnoGuardia.js';
import { alContestar, avisarCierre, zonaDelTurnoGuardia, turnosReasignadosDelTitular, llegaElTitular, RESULTADOS_DEL_TITULAR } from '../utils/convocatoriaDeRelevo.js';
import { abrirRelevoPorAvisoDeDemora } from '../utils/revisarLlegadasDemoradas.js';
import { motivosDeSalida, avisarAlClienteDeLaSalida, opcionesDeLosMotivosDeSalida } from '../utils/salidaConElPaciente.js';
import {
  aceptaronLaUbicacionEnElTurno,
  anotarLaSenal,
  CLASES_DE_ALARMA,
  configuracionDeLaPresencia,
  resolverLaAlarmaDelTurno,
} from '../utils/presenciaDelTurnoGuardia.js';
import { enlaceDeLaFotoDelAsistente } from '../utils/enlaceTemporal.js';

export const appAsistentesRouter = Router();

// CON LA CREDENCIAL DE QUIEN PIDE. Lo que esta ruta lee y escribe entra a la base con
// `clienteDelPedido(req)`, no con la llave maestra: la base sabe qué Asistente pide y le contesta
// sólo lo suyo y de su Prestadora. Por eso esas consultas no llevan el filtro de la Prestadora de
// la sesión, y la Prestadora que se escribe al guardar es la de una fila que la base ya dejó ver.
//
// Lo que va con el trabajo de la Prestadora (`enLaPrestadora`) lo dice en su renglón, con el
// motivo: casi siempre es una tabla en la que la base no tiene una política para el Asistente. La
// base lo acota a esa Prestadora; lo que lo acota al Asistente es el filtro que lleva.

// Con qué datos del Paciente se dibuja la pantalla del Asistente en esta Prestadora. El
// domicilio exacto y las patologías tienen cada uno su interruptor: hay quien da la dirección
// recién al confirmar el turno, y hay quien no manda datos clínicos al teléfono de nadie.
// Lo que está apagado no se pide, así que tampoco viaja (tarea 65).
//
// Las patologías se piden solamente en la pantalla de un turno de guardia, que es donde el Asistente
// las necesita para trabajar. En la lista de sus turnos no van ni aunque estén prendidas: ahí
// alcanza con saber a quién y a qué hora.
function camposDePacienteParaElAsistente(visibilidad, { conPatologias = false } = {}) {
  // El nombre y el domicilio están en los datos de la persona: si la Prestadora no deja ver el
  // domicilio, de esos datos se pide sólo el nombre.
  const ficha = visibilidad.asistente_domicilio_del_paciente !== false ? FICHA_DOMICILIO : FICHA_NOMBRE;
  return columnasSegunVisibilidad([
    'id',
    ficha,
    ...(conPatologias ? [[saludCon(['patologias']), 'asistente_patologias_del_paciente']] : []),
  ], visibilidad);
}

const TIPOS_FOTO_PERMITIDOS = ['image/jpeg', 'image/png'];
const TAMANO_MAXIMO_FOTO = 8 * 1024 * 1024; // 8 MB

const upload = multer({
  storage: enMemoriaSiEsDelTipo(),
  limits: { fileSize: TAMANO_MAXIMO_FOTO },
  fileFilter(req, file, cb) {
    cb(null, TIPOS_FOTO_PERMITIDOS.includes(file.mimetype));
  },
});

function manejarErrorMulter(err, req, res, next) {
  if (err) {
    return res.status(400).json({ error: 'Foto no permitida (solo JPG o PNG, hasta 8 MB)' });
  }
  next();
}

// El turno de guardia, si es de este Asistente. Si la base no la deja ver, para quien pide no existe: es de
// otra persona o de otra Prestadora. La Prestadora de la fila es la que usa todo lo que sigue.
//
// Tampoco existe la que cae en una licencia y todavía no empezó: durante la licencia el Asistente
// no tiene turnos de guardia, y la única forma de recuperarlas es que el Coordinador anote la vuelta
// (`utils/turnoGuardiaDeLicencia.js`). Como todas las rutas que tocan un turno de guardia pasan por acá, no
// queda ningún otro camino para marcar la llegada a una de esas.
async function turnoGuardiaDelAsistente(db, turnoGuardiaId, usuarioAsistente) {
  const { data, error } = await db
    .from('turnos_guardia')
    .select('id, prestadora_id, asistente_id, paciente_id, fecha, hora_inicio, hora_fin, dias_hasta_el_fin, modalidad, estado, salida_checkin_at, medio_transporte, checkin_at, checkout_at, salio_sin_reporte, reporte_llego_at')
    .eq('id', turnoGuardiaId)
    .eq('asistente_id', usuarioAsistente.asistenteId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return (await turnosGuardiaEnLicencia(data.prestadora_id, [data])).has(data.id) ? null : data;
}

// El turno de guardia que se le dio a un reemplazo mientras el titular se demoraba sigue siendo
// del titular hasta que llega o hasta que alguien decide: tiene que verlo para ir y marcar la
// llegada. Con su sesión no lo ve —ya es del reemplazo—, así que se lee con el trabajo de la
// Prestadora y sólo lo que necesita para llegar: cuándo es y a quién va a ver. Nada de la salud
// del Paciente, ni el Reporte, ni los contactos de emergencia: el turno no está en curso para él.
// `esperando_decision` dice que ya marcó la llegada y quien coordina todavía no decidió.
async function turnosReasignadosParaElTitular(req, visibilidad, turnoGuardiaId = null) {
  const { asistenteId, prestadoraId } = req.usuarioAsistente;
  const reasignados = await turnosReasignadosDelTitular(prestadoraId, asistenteId, { turnoGuardiaId });
  if (!reasignados.length) return [];
  const porTurno = new Map(reasignados.map((r) => [r.turnoGuardiaId, r]));
  return enLaPrestadora(prestadoraId, 'turno de guardia reasignado del titular', async (dbP) => {
    const { data, error } = await dbP
      .from('turnos_guardia')
      .select('id, paciente_id, fecha, hora_inicio, hora_fin, dias_hasta_el_fin, modalidad')
      .eq('prestadora_id', prestadoraId)
      .in('id', [...porTurno.keys()]);
    if (error) throw error;
    const turnos = (data ?? []).map((g) => ({
      ...g,
      estado: 'programada',
      salida_checkin_at: null,
      medio_transporte: null,
      checkin_at: null,
      checkout_at: null,
      salio_sin_reporte: false,
      reporte_llego_at: null,
      titular_reasignado: true,
      esperando_decision: Boolean(porTurno.get(g.id)?.titularLlegoAt),
    }));
    const conSuGente = await conPacientes(dbP, prestadoraId, turnos, camposDePacienteParaElAsistente(visibilidad));
    return conDomicilioDelDia(dbP, conSuGente);
  });
}

// La llegada del titular a un turno de guardia que ya se le había dado a un reemplazo. La base
// decide qué pasa y la respuesta lo dice en `resultadoTitular`: el turno vuelve a él, el reemplazo
// ya está trabajando y no tiene que ir, o lo decide quien coordina. No se mide la distancia ni se
// pide el código: la llegada todavía no es la suya.
async function checkinDelTitularReasignado(req, res, db, { lat, lng }) {
  const { asistenteId, prestadoraId } = req.usuarioAsistente;
  let reasignado;
  let resultado;
  try {
    [reasignado] = await turnosReasignadosDelTitular(prestadoraId, asistenteId, { turnoGuardiaId: req.params.id });
    if (!reasignado) return res.status(404).json({ error: 'Turno de guardia no encontrado' });
    ({ resultado } = await llegaElTitular(req, { turnoGuardiaId: req.params.id, lat, lng, reasignado }));
  } catch (e) {
    return responderError(res, e);
  }
  if (resultado !== RESULTADOS_DEL_TITULAR.TURNO_DEVUELTO) {
    return res.json({ ok: false, resultadoTitular: resultado });
  }
  // El turno volvió a él con la llegada marcada: el Cliente se entera igual que con cualquier llegada.
  try {
    const turno_guardia = await turnoGuardiaDelAsistente(db, req.params.id, req.usuarioAsistente);
    if (turno_guardia) {
      let pacientes = await pacientesDeTurnoGuardia(db, turno_guardia.prestadora_id, turno_guardia, `id, cliente_id, ${FICHA_UBICACION}`);
      pacientes = await pacientesConDomicilioDelDia(db, turno_guardia, pacientes);
      await avisarLlegadaAlCliente(db, turno_guardia, pacientes);
    }
  } catch (err) {
    console.error('Error avisando al Cliente la llegada del titular:', err?.message);
  }
  return res.json({ ok: true, resultadoTitular: resultado });
}

// El check-in del titular cierra en la base, a su nombre, el pedido de relevo abierto sobre su
// turno. Acá se les avisa a todos los consultados que ya no hace falta. El aviso no deshace la
// llegada: si falla, queda en el registro del servidor.
async function avisarElCierrePorLlegadaDelTitular(turno_guardia) {
  const prestadoraId = turno_guardia.prestadora_id;
  try {
    const { data: cerrados, error } = await enLaPrestadora(prestadoraId, 'aviso del cierre del pedido de relevo por llegada del titular', (dbP) => dbP
      .from('incidentes_relevo')
      .select('id')
      .eq('prestadora_id', prestadoraId)
      .eq('turno_guardia_entrante_id', turno_guardia.id)
      .eq('resuelto_por_tipo', 'titular')
      .eq('resuelto_por_id', turno_guardia.asistente_id));
    if (error) throw error;
    for (const { id } of cerrados ?? []) {
      try {
        await avisarCierre(prestadoraId, id);
      } catch (err) {
        console.error(`Error avisando el cierre del pedido de relevo ${id}:`, err?.message);
      }
    }
  } catch (err) {
    console.error('Error leyendo el pedido de relevo cerrado por la llegada del titular:', err?.message);
  }
}

// ============================================================================
// El pase de guardia (pendiente #113) — decisiones del Desarrollador que no se vuelven a
// discutir:
//   1. Nada de escanear carteles. Un cartel impreso pegado en la puerta es un secreto que no
//      cambia nunca y que se fotografía de paso: el código QR lo muestra una PERSONA en la
//      pantalla de su teléfono y se renueva solo cada pocos segundos. Si no lo puede leer, el
//      Asistente pide autorización y quien coordina la da desde el Panel: vale lo mismo que el
//      código QR. Toda la mecánica está en `utils/comprobacionDePresencia.js`.
//   2. El código QR viaja siempre junto con el GPS, nunca en lugar de él: por eso esto se valida
//      además de lat/lng, no en cambio de lat/lng.
//   3. El turno de guardia nunca se traba. Si nadie puede mostrar el código QR y quien coordina tampoco
//      contesta, el Asistente elige un motivo de una lista corta, marca igual y esa llegada
//      queda anotada como SIN COMPROBAR, con ese motivo. Lo único que sí se rechaza es
//      un código equivocado —ahí la pantalla ofrece reintentar, pedir autorización, o entrar con
//      un motivo—, porque aceptar un código que no es sería no comprobar nada y decir que sí.
//   4. Un relevo son dos actos, no uno: el que se va ficha su salida y el que llega ficha su
//      entrada. Cada turno de guardia anota su propia comprobación por su cuenta, así que quedan dos
//      filas, una contra la que termina y otra contra la que empieza.
//   5. Al Cliente se le avisa una sola vez, y lo dispara fichar la entrada. El mensaje lleva el
//      nombre de quién llegó y nada más: con qué se comprobó es funcionamiento interno y no se le
//      cuenta. Una llegada sin comprobar avisa igual, porque el Asistente fichó.
// ============================================================================

// Ordena lo que mandó el teléfono sobre la comprobación. Se acepta el pedido viejo —sin nada—
// como «no se comprobó, motivo desconocido»: puede ser un teléfono con la versión anterior
// todavía cargada, o un check-in que quedó en la cola sin conexión y se está reintentando ahora.
// Ese Asistente está parado en la puerta y tiene que poder marcar.
//
// Un motivo que no está en la lista cae en «otro» en vez de rechazar el pedido, por lo mismo: la
// lista puede haber cambiado y el teléfono todavía tener la anterior, y eso es un desajuste de
// versiones, no una razón para trabar un turno de guardia. Lo que mandó se guarda en el detalle, así el
// Coordinador ve qué quiso decir.
//
// En la salida no hay «sin comprobar»: ni el pedido viejo sin nada ni un motivo la cierran. Lo que
// no sea código ni autorización vuelve vacío, y la comprobación lo rechaza con su motivo.
function datosDeComprobacion(body, momento = 'checkin') {
  const { comprobacion } = body || {};
  if (comprobacion && typeof comprobacion === 'object') {
    if (typeof comprobacion.codigo === 'string' && comprobacion.codigo.trim()) {
      return { codigo: comprobacion.codigo.trim() };
    }
    // Quien coordina autorizó el ingreso. El teléfono sólo lo avisa: si de verdad está autorizado
    // lo dice la base, no el pedido.
    if (comprobacion.autorizada === true) {
      return { autorizada: true };
    }
    if (momento === 'checkout') return {};
    if (typeof comprobacion.motivoSinComprobar === 'string') {
      const motivo = comprobacion.motivoSinComprobar.trim();
      if (MOTIVOS_SIN_COMPROBAR.includes(motivo)) {
        return { motivoSinComprobar: motivo, detalle: comprobacion.detalle };
      }
      return { motivoSinComprobar: 'otro', detalle: comprobacion.detalle ?? motivo };
    }
  }
  if (momento === 'checkout') return {};
  return { motivoSinComprobar: 'otro' };
}

// Cómo se llama quien llegó, para decírselo al Cliente. Si no se lo pudo averiguar, el mensaje
// sale igual con una forma genérica: enterarse de que llegaron importa más que el nombre.
async function nombreDeAsistente(db, asistenteId) {
  try {
    const { data, error } = await db
      .from('asistentes')
      .select('nombre')
      .eq('id', asistenteId)
      .maybeSingle();
    if (error) throw error;
    return data?.nombre ?? 'El Asistente asignado';
  } catch (e) {
    console.error('Error buscando el nombre del Asistente para el aviso:', e.message);
    return 'El Asistente asignado';
  }
}

// Punto único de verdad de "qué reportes tiene ya cargados este turno de guardia" (regla 12 de §7):
// lo consultan el guard de reporte repetido, el guard de cierre sin reporte y la pantalla del
// turno de guardia.
//
// Devuelve una lista y no uno solo porque un turno que cubre a varios Pacientes lleva un
// reporte por cada uno: el de la señora de la casa no es el del marido, y darlos por
// equivalentes era escribir la comida, la medicación y la presión de los dos en el mismo reporte.
//
// Con la credencial de quien pide: la base le deja ver los reportes de sus propios turnos de guardia.
async function reportesDelTurnoGuardia(db, turnoGuardiaId) {
  const { data, error } = await db
    .from('reportes')
    .select('id, paciente_id')
    .eq('turno_guardia_id', turnoGuardiaId);
  if (error) throw error;
  return data ?? [];
}

// Los teléfonos de emergencias médicas, bomberos y policía. Si no se pueden leer, el perfil sale
// igual sin ellos.
async function losTelefonosDeEmergencia(prestadoraId) {
  try {
    return await telefonosDeEmergencia(prestadoraId);
  } catch (e) {
    console.error('Error leyendo los teléfonos de emergencia para el perfil del Asistente:', e.message);
    return { salud: null, bomberos: null, policia: null };
  }
}

// Las situaciones entre las que el Asistente elige al avisar una emergencia, en el orden de la
// Prestadora y con la sesión de él. La de fábrica lleva su nombre también en los tres idiomas: la
// lista queda guardada en el teléfono, y ahí la persona puede cambiar el idioma sin tener señal.
// Si no se puede leer, el perfil sale igual con la lista vacía y queda el texto libre.
async function situacionesParaElegir(db, prestadoraId) {
  try {
    const { data, error } = await db
      .from('situaciones_de_alarma')
      .select('id, clave, nombre, pide_detalle, servicio_de_emergencia')
      .eq('prestadora_id', prestadoraId)
      .eq('activo', true)
      .eq('la_elige_el_asistente', true)
      .order('orden', { ascending: true })
      .order('created_at', { ascending: true });
    if (error) throw error;
    if (!data?.length) return [];

    const idioma = await idiomaDeLaPrestadora(db, prestadoraId);
    return data.map(({ id, clave, nombre, pide_detalle, servicio_de_emergencia }) => {
      const enIdioma = (cual) => frase(`situacion_de_alarma.${clave}`, cual, {}, prestadoraId);
      return {
        id,
        clave,
        nombre: nombre ?? enIdioma(idioma),
        i18n: nombre ? null : Object.fromEntries(IDIOMAS_SOPORTADOS.map((cual) => [cual, enIdioma(cual)])),
        pide_detalle,
        servicio_de_emergencia,
      };
    });
  } catch (e) {
    console.error('Error leyendo las situaciones de emergencia para el perfil del Asistente:', e.message);
    return [];
  }
}

// ============================================================================
// Mi Perfil
// ============================================================================

appAsistentesRouter.get('/perfil', requiereRolAsistente, async (req, res) => {
  const db = clienteDelPedido(req);
  const { data: perfil, error } = await db
    .from('asistentes')
    .select('id, nombre, telefono, email, foto_url, tipo_asistente_id, estado, relacion_laboral_asistente(relaciones_laborales(nombre)), canales, disponible, disponibilidad_cambiada_en, disponibilidad, tipos_asistente(id, clave, nombre, prestadora_id)')
    .eq('id', req.usuarioAsistente.asistenteId)
    .maybeSingle();
  if (error) return responderError(res, error);
  if (!perfil) {
    return res.status(404).json({ error: 'Perfil no encontrado' });
  }
  // Su relación laboral vive en su propia tabla; la aplicación la recibe como un dato más.
  const { relacion_laboral_asistente: suRelacion } = perfil;
  delete perfil.relacion_laboral_asistente;
  perfil.relaciones_laborales = (Array.isArray(suRelacion) ? suRelacion[0] : suRelacion)?.relaciones_laborales ?? null;
  // Su foto sale con su enlace temporal, firmado con su propia sesión: el depósito le deja leer
  // la suya y ninguna otra.
  perfil.foto_url = await enlaceDeLaFotoDelAsistente(db, perfil.foto_url);

  // Su Certificado de Aptitud, el último, y con cuántos días de anticipación lo da por vencer su
  // Prestadora: el teléfono calcula el estado con esos días y no con unos fijos. La base le deja
  // ver al Asistente una sola Prestadora, la suya.
  // Y su zona horaria, para que el teléfono diga «hoy» y las horas de los turnos de guardia en la
  // de la Prestadora y no en la del aparato.
  const [{ data: certificado, error: errorCertificado }, { data: prestadora, error: errorPrestadora }, zonaHoraria] = await Promise.all([
    db
      .from('certificados')
      .select('activo, fecha_emision, fecha_vencimiento')
      .eq('asistente_id', req.usuarioAsistente.asistenteId)
      .order('fecha_emision', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    db.from('prestadoras').select('dias_aviso_vencimiento_documentos').maybeSingle(),
    zonaDeLaPrestadora(db, req.usuarioAsistente.prestadoraId),
  ]);
  if (errorCertificado || errorPrestadora) return responderError(res, errorCertificado ?? errorPrestadora);

  // La marca de su Prestadora viaja con el perfil, no en una dirección aparte:
  // el encabezado la necesita ni bien la persona entra, que es cuando la
  // aplicación ya pide esto. Y para el Asistente de Match es lo que hace
  // que una sola aplicación sirva para varias Prestadoras: cambia la marca de
  // arriba según dónde esté parado.
  const marca = await marcaDeLaPrestadora(req.usuarioAsistente.prestadoraId);

  // Qué muestra esta Prestadora, por el mismo camino y por el mismo motivo que la marca: la
  // aplicación necesita saberlo antes de dibujar la primera pantalla, y pedirlo aparte sería
  // un viaje más para lo mismo. Acá viaja para que la aplicación no dibuje lo que está
  // apagado; que el dato apagado no salga de la base lo resuelve cada consulta por su cuenta.
  const visibilidad = await visibilidadDelPedido(req);

  // Si esta persona trabaja en Match, su aplicación tiene una pantalla más: los hilos con
  // los Clientes que le escribieron. Son dos condiciones y las dos tienen que dar que sí —que la
  // Prestadora ofrezca esa modalidad, y que esta persona trabaje en ella—, porque un Asistente
  // de prestación directa adentro de una Prestadora que además hace Match no recibe
  // mensajes de nadie. Viaja con el perfil por el mismo motivo que la marca: la aplicación lo
  // necesita antes de dibujar el menú.
  const intermediacion =
    (perfil.canales || []).includes(MODALIDAD.INTERMEDIACION) &&
    (await ofreceIntermediacion(req.usuarioAsistente.prestadoraId));

  // Dónde acepta trabajar, con los nombres puestos. Está guardado en la tabla que la cruza con cada
  // lugar, no en su Legajo: una persona puede cubrir dos localidades de una zona y una de otra, y la
  // zona diría de más. La pantalla recibe una lista de nombres, igual que siempre.
  const lugares = await lugaresDe(db, 'asistente_lugares', 'asistente_id', perfil.id, req.usuarioAsistente.prestadoraId);
  const zonas = await nombresDeLugares(db, lugares, req.usuarioAsistente.prestadoraId);

  // El teléfono para emergencias viaja con el perfil para que el teléfono lo tenga guardado antes
  // de necesitarlo: el botón que lo usa aparece cuando una emergencia no salió, y ahí puede no
  // haber internet para pedirlo.
  // Con él viajan, por el mismo motivo, los teléfonos de los servicios de emergencia y las
  // situaciones entre las que elige al avisar una emergencia.
  const [telefono, telefonos, situaciones] = await Promise.all([
    telefonoParaEmergencias(req.usuarioAsistente.prestadoraId),
    losTelefonosDeEmergencia(req.usuarioAsistente.prestadoraId),
    situacionesParaElegir(db, req.usuarioAsistente.prestadoraId),
  ]);
  const emergencias = { telefono, telefonos, situaciones };

  // Las opciones entre las que elige en qué horarios suele estar disponible: las del producto y
  // las que agregó su Prestadora. Viajan con el perfil porque se muestran en la misma pantalla.
  const opcionesDisponibilidad = await opcionesDeDisponibilidad(db, req.usuarioAsistente.prestadoraId);

  // Cuánto queda abierta la sesión sin nadie delante: la aplicación cuenta el tiempo desde que abre.
  const cierrePorInactividad = await cierrePorInactividadDelPedido(db, req.usuarioAsistente.prestadoraId);

  res.json({
    perfil: { ...perfil, zonas },
    opciones_disponibilidad: opcionesDisponibilidad,
    certificado: certificado || null,
    dias_aviso_vencimiento_documentos: prestadora?.dias_aviso_vencimiento_documentos ?? null,
    zonaHoraria,
    marca,
    visibilidad,
    intermediacion,
    emergencias,
    cierrePorInactividad,
  });
});

// El interruptor de disponibilidad, y lo mueve el Asistente.
//
// `asistentes.estado` lo decide la Prestadora; esto lo decide él, y son dos cosas distintas a
// propósito (ver la columna `asistentes.disponible`).
// Apagarlo lo saca de lo que sale a buscarlo solo —la fase automática de la escalada de relevo—
// y no toca ningún turno de guardia ya asignado: lo que ya se comprometió sigue siendo suyo.
//
// La sesión decide sobre qué fila se escribe. El identificador no viaja en el pedido, así que no
// hay forma de pedir que se apague a otra persona.
appAsistentesRouter.patch('/perfil/disponibilidad', requiereRolAsistente, async (req, res) => {
  const { disponible } = req.body || {};
  if (typeof disponible !== 'boolean') {
    return res.status(400).json({ error: 'Falta decir si queda disponible o no', motivo: 'disponibilidad_invalida' });
  }

  // Se pide de vuelta la fila que se tocó: la base contesta que salió bien aunque no haya
  // encontrado ninguna, y acá lo que se muestra después es justamente el estado del interruptor.
  //
  // Con el trabajo de la Prestadora, porque el Asistente no tiene permiso para corregir su propio
  // Legajo. La fila la fija la sesión ya verificada, nunca el pedido.
  let guardada;
  try {
    guardada = await enLaPrestadora(req.usuarioAsistente.prestadoraId, 'cambiar la disponibilidad', async (db) => {
      const { data, error } = await db
        .from('asistentes')
        .update({ disponible: disponible, disponibilidad_cambiada_en: new Date().toISOString() })
        .eq('id', req.usuarioAsistente.asistenteId)
        .select('disponible, disponibilidad_cambiada_en');
      if (error) throw error;
      return data;
    });
  } catch (e) {
    return responderError(res, e);
  }
  if (!guardada?.length) {
    return res.status(404).json({ error: 'Perfil no encontrado', motivo: 'perfil_no_encontrado' });
  }

  res.json({
    disponible: guardada[0].disponible,
    disponibilidad_cambiada_en: guardada[0].disponibilidad_cambiada_en,
  });
});

// En qué horarios suele estar disponible. La cambia él cuando quiere: no es algo fijo en el tiempo.
// Es un dato que ve quien coordina al asignar turnos de guardia; el sistema no decide nada con él.
//
// Lo elegido se comprueba contra la lista que la base le deja ver con su propia sesión —las
// opciones del producto y las de su Prestadora—, y se guarda con el trabajo de la Prestadora por
// el mismo motivo que el interruptor: el Asistente no tiene permiso para corregir su Legajo. La
// fila la fija la sesión ya verificada, nunca el pedido.
appAsistentesRouter.patch('/perfil/horarios-disponibles', requiereRolAsistente, async (req, res) => {
  let guardada;
  try {
    const opciones = await opcionesDeDisponibilidad(clienteDelPedido(req), req.usuarioAsistente.prestadoraId);
    const elegida = disponibilidadElegida(req.body?.disponibilidad, opciones);
    if (!elegida.valida) {
      return res.status(400).json({ error: 'Alguna opción no es de la lista', motivo: 'disponibilidad_invalida' });
    }
    guardada = await enLaPrestadora(req.usuarioAsistente.prestadoraId, 'cambiar los horarios disponibles', async (db) => {
      const { data, error } = await db
        .from('asistentes')
        .update({ disponibilidad: elegida.guardar })
        .eq('id', req.usuarioAsistente.asistenteId)
        .select('disponibilidad');
      if (error) throw error;
      return data;
    });
  } catch (e) {
    return responderError(res, e);
  }
  if (!guardada?.length) {
    return res.status(404).json({ error: 'Perfil no encontrado', motivo: 'perfil_no_encontrado' });
  }
  res.json({ disponibilidad: guardada[0].disponibilidad });
});

// ============================================================================
// Mis Turnos de guardia
// ============================================================================

// Lo que la Prestadora publicó para sus Asistentes (`routes/panelContenidos.js`). Sale solamente
// lo publicado, solamente lo marcado para Asistentes y solamente de su Prestadora: la base lo hace
// cumplir, y el filtro de acá lo repite. La aplicación muestra el botón sólo si esta lista trae
// algo.
appAsistentesRouter.get('/contenidos', requiereRolAsistente, exigirFuncion(claveDeFuncion('contenidos.habilitado')), async (req, res) => {
  const { data, error } = await clienteDelPedido(req)
    .from('contenidos')
    .select(`id, titulo, cuerpo, enlace_url, updated_at, ${ARCHIVOS_DE_LA_PIEZA}`)
    .eq('publicado', true)
    .contains('destinatarios', ['asistentes'])
    .order('orden', { ascending: true })
    .order('created_at', { ascending: true });
  if (error) return responderError(res, error);
  res.json({ contenidos: conArchivosEnOrden(data) });
});

// Abrir un archivo de una pieza: un enlace temporal, sólo si la pieza está publicada para Asistentes.
appAsistentesRouter.get('/contenidos/archivos/:id/enlace', requiereRolAsistente, exigirFuncion(claveDeFuncion('contenidos.habilitado')), async (req, res) => {
  try {
    res.json({ url: await enlaceDelArchivo(clienteDelPedido(req), req.params.id, { destinatario: 'asistentes' }) });
  } catch (error) {
    responderError(res, error);
  }
});

// `turno_guardia.pacientes` es una LISTA, no una persona: un mismo turno puede cubrir a más de un
// Paciente (ver `utils/pacientesDeTurnoGuardia.js`). La lista ya no la engancha PostgREST por la
// columna vieja `turnos_guardia.paciente_id` — sale de la tabla `turno_guardia_pacientes`.
//
// Y la dirección de cada Paciente es la que rige **el día de ese turno de guardia**, no la del Legajo del Paciente:
// un turno de enero puede caer en la temporada en que el Paciente está en la casa de un hijo
// (`utils/domicilioDelDia.js`).
appAsistentesRouter.get('/turnos-guardia', requiereRolAsistente, exigirFuncion(claveDeFuncion('directa.habilitado')), async (req, res) => {
  const { data, error } = await clienteDelPedido(req)
    .from('turnos_guardia')
    .select('id, paciente_id, fecha, hora_inicio, hora_fin, dias_hasta_el_fin, modalidad, estado, salida_checkin_at, medio_transporte, checkin_at, checkout_at, salio_sin_reporte, reporte_llego_at')
    .eq('asistente_id', req.usuarioAsistente.asistenteId)
    .order('fecha', { ascending: false })
    .order('hora_inicio', { ascending: false })
    .limit(100);

  if (error) {
    return responderError(res, error);
  }

  try {
    // Las que caen en una licencia no se muestran: durante la licencia no tiene turnos de guardia.
    const { asistenteId, prestadoraId } = req.usuarioAsistente;
    const propias = (data ?? []).map((g) => ({ ...g, asistente_id: asistenteId }));
    const deLicencia = await turnosGuardiaEnLicencia(prestadoraId, propias);
    const db = clienteDelPedido(req);
    // De las pasadas quedan sólo las que todavía no se le pagaron: las que cubre el período de
    // una liquidación pagada ya no tiene nada que reclamar. Una que sigue en curso queda siempre,
    // porque todavía la tiene que cerrar, y una que espera el Reporte Diario también, porque
    // todavía lo tiene que presentar.
    const { data: pagados, error: errorPagados } = await periodosPagadosDeLaSesion(db);
    if (errorPagados) throw errorPagados;
    const yaPagada = (g) =>
      g.estado !== 'activa' && g.estado !== ESTADO_SALIDA_SIN_REPORTE
      && (pagados ?? []).some((p) => p.desde <= g.fecha && g.fecha <= p.hasta);
    const visibles = (data ?? []).filter((g) => !deLicencia.has(g.id) && !yaPagada(g));

    const visibilidad = await visibilidadDelPedido(req);
    const turnos_guardia = await conPacientes(db, prestadoraId, visibles, camposDePacienteParaElAsistente(visibilidad));
    // Si no se pudieron leer los que se le dieron a un reemplazo, se muestran igual los suyos.
    const reasignados = await turnosReasignadosParaElTitular(req, visibilidad).catch((err) => {
      console.error('Error leyendo los turnos de guardia reasignados del titular:', err?.message);
      return [];
    });
    res.json({ turnos_guardia: [...reasignados, ...(await conDomicilioDelDia(db, turnos_guardia))] });
  } catch (e) {
    responderError(res, e);
  }
});

appAsistentesRouter.get('/turnos-guardia/:id', requiereRolAsistente, exigirFuncion(claveDeFuncion('directa.habilitado')), async (req, res) => {
  const db = clienteDelPedido(req);
  const { data, error } = await db
    .from('turnos_guardia')
    .select('id, paciente_id, fecha, hora_inicio, hora_fin, dias_hasta_el_fin, modalidad, estado, salida_checkin_at, medio_transporte, checkin_at, checkout_at, salio_sin_reporte, reporte_llego_at, asistencia_confirmada_at')
    .eq('id', req.params.id)
    .eq('asistente_id', req.usuarioAsistente.asistenteId)
    .maybeSingle();

  if (error) return responderError(res, error);
  if (!data) {
    // Puede ser el suyo dado a un reemplazo: lo ve para ir y marcar la llegada, y nada más.
    try {
      const [reasignado] = await turnosReasignadosParaElTitular(req, await visibilidadDelPedido(req), req.params.id);
      if (reasignado) {
        return res.json({
          turno_guardia: reasignado,
          tipo: null,
          tareas: null,
          extension: null,
          descansoAbierto: null,
          presencia: null,
          pacientesConReporte: [],
          reporteCargado: false,
          vitalesPorPaciente: {},
          coberturaPorPaciente: {},
          contactosDeEmergenciaPorPaciente: {},
        });
      }
    } catch (e) {
      return responderError(res, e);
    }
    return res.status(404).json({ error: 'Turno de guardia no encontrado' });
  }
  const deLicencia = await turnosGuardiaEnLicencia(req.usuarioAsistente.prestadoraId, [
    { ...data, asistente_id: req.usuarioAsistente.asistenteId },
  ]);
  if (deLicencia.has(data.id)) {
    return res.status(404).json({ error: 'Turno de guardia no encontrado' });
  }

  const visibilidad = await visibilidadDelPedido(req);

  let turno_guardia;
  try {
    const [conSuGente] = await conPacientes(db, req.usuarioAsistente.prestadoraId, [data], camposDePacienteParaElAsistente(visibilidad, { conPatologias: true }));
    // La dirección que se muestra es la del día del turno de guardia. Si es una temporal, cada
    // Paciente viaja además con `domicilio_es_temporal` y `domicilio_motivo`, que es lo que le
    // permite a la pantalla avisar que hoy no se lo atiende en su casa.
    [turno_guardia] = await conDomicilioDelDia(db, [conSuGente]);
  } catch (e) {
    return responderError(res, e);
  }

  // Qué le toca hacer en este turno, qué no le toca y qué tiene prohibido. Las tres listas
  // salen del mismo catálogo que ve el Cliente, así que las dos partes leen lo mismo y nadie
  // discute en la puerta con una lista distinta en la mano.
  //
  // El tipo se pide acá y no se guarda con el turno de guardia: si la Prestadora corrige el catálogo,
  // el cambio tiene que llegar al próximo turno sin arrastrar la copia vieja.
  const { data: quienEs, error: errorQuienEs } = await db
    .from('asistentes')
    .select('tipo_asistente_id')
    .eq('id', req.usuarioAsistente.asistenteId)
    .maybeSingle();
  if (errorQuienEs) return responderError(res, errorQuienEs);

  const { tipo, tareas } = await tipoConSusTareas(
    quienEs?.tipo_asistente_id,
    req.usuarioAsistente.prestadoraId
  );

  // Los signos vitales son de una persona, no de un turno: la presión normal de la señora de
  // la casa no es la del marido. Por eso van por Paciente, y la autorización también —puede
  // estar firmada para uno y no para el otro. Cuáles toma depende además de su tipo, que por
  // eso se pide antes.
  //
  // Si la Prestadora no toma signos vitales, ni siquiera se pregunta cuáles corresponden: la
  // pantalla no va a mostrar el bloque, y los valores de referencia de una persona son un dato
  // de salud que no tiene por qué llegar al teléfono.
  //
  // Y tampoco si la Prestadora no tiene contratados los signos vitales: el interruptor de ella
  // decide sobre lo que tiene, no sobre lo que no contrató.
  const conSignosVitales = visibilidad.asistente_signos_vitales
    && (await funcionHabilitada(req, claveDeFuncion('directa.signos_vitales')));
  const vitalesPorPaciente = {};
  if (conSignosVitales) {
    // Los rangos se leen con el trabajo de la Prestadora: la regla de salud se pregunta antes.
    for (const p of turno_guardia.pacientes ?? []) {
      vitalesPorPaciente[p.id] = (await alcanzaLaInformacionDeSalud(db, p.id))
        ? await vitalesDelAsistente(p.id, req.usuarioAsistente.prestadoraId, tareas)
        : { habilitados: false, signos: [], rangos: {} };
    }
  }

  // La obra social y el número de afiliado de cada Paciente van sólo si el Cliente firmó la
  // Autorización al Asistente, y sólo en el mismo rato que los contactos de emergencia —desde la
  // llegada hasta la salida—, que es cuando el Asistente puede necesitarlos para llamar a una
  // ambulancia. Sin la autorización aceptada, ese Paciente no viene. El nombre de la obra social
  // está en Contactos, donde el Asistente no lee: se busca con el trabajo de la Prestadora y sólo
  // las personas que nombran sus Pacientes.
  let coberturaPorPaciente = {};
  if (data.checkin_at && !data.checkout_at) {
    try {
      coberturaPorPaciente = await coberturaDeLosPacientes(
        db,
        req.usuarioAsistente.prestadoraId,
        (turno_guardia.pacientes ?? []).map((p) => p.id),
      );
    } catch (e) {
      return responderError(res, e);
    }
  }

  // Los contactos de emergencia de cada Paciente van sólo mientras el turno de guardia está en curso:
  // desde que el Asistente marcó la llegada hasta que marcó la salida. Es cuando puede tener que
  // llamarlos. Están en Contactos, donde el Asistente no lee: se buscan con el
  // trabajo de la Prestadora y sólo los de los Clientes de los Pacientes de este turno.
  let contactosDeEmergenciaPorPaciente = {};
  if (data.checkin_at && !data.checkout_at) {
    try {
      contactosDeEmergenciaPorPaciente = await contactosDeEmergenciaDeLosPacientes(
        req.usuarioAsistente.prestadoraId,
        (turno_guardia.pacientes ?? []).map((p) => p.id),
      );
    } catch (e) {
      return responderError(res, e);
    }
  }

  // La pantalla necesita saber a quiénes les falta el reporte: ofrece el cierre recién cuando
  // no queda ninguno, en vez de dejar apretar un botón que el backend va a rechazar.
  let reportes;
  try {
    reportes = await reportesDelTurnoGuardia(db, data.id);
  } catch (e) {
    return responderError(res, e);
  }
  const conReporte = reportes.map((r) => r.paciente_id);

  // Si quedó un descanso abierto, la pantalla tiene que ofrecer terminarlo y no empezar otro. Es
  // una sola fila como máximo: la base no admite dos abiertos en el mismo turno de guardia.
  const { data: descansoAbierto, error: errorDescanso } = await db
    .from('descansos_turno_guardia')
    .select('id, inicio_at')
    .eq('turno_guardia_id', data.id)
    .is('fin_at', null)
    .maybeSingle();
  if (errorDescanso) return responderError(res, errorDescanso);

  // Si su turno ya terminó y el relevo no llegó, ella sigue adentro. La pantalla tiene que
  // decírselo y mostrarle cómo va la búsqueda.
  // Viene en blanco en la enorme mayoría de los turnos, que es lo normal.
  const extension = await estadoDeLaExtension({
    turnoGuardiaId: data.id,
    prestadoraId: req.usuarioAsistente.prestadoraId,
    asistenteId: req.usuarioAsistente.asistenteId,
  });

  // Lo que esta respuesta muestra de la salud de cada Paciente queda anotado antes de salir: las
  // patologías, si la Prestadora las deja ver, y sus signos vitales, si los toma. Si no se pudo
  // anotar, no se muestra.
  const categorias = [
    ...(visibilidad.asistente_patologias_del_paciente ? ['informacion_de_salud_del_paciente'] : []),
    ...(conSignosVitales ? ['rangos_referencia_vitales', 'autorizaciones_monitoreo_paciente'] : []),
  ];
  if (categorias.length) {
    try {
      for (const p of turno_guardia.pacientes ?? []) {
        await anotarConsultaAHce(
          req.usuarioAsistente,
          { pacienteId: p.id, categorias, origen: origenDelPedido(req) },
          { cliente: db },
        );
      }
    } catch (e) {
      return responderError(res, e);
    }
  }

  // Con el turno de guardia en curso, la aplicación tiene que saber si manda la ubicación y cada
  // cuánto, si hay una Salida con el Paciente abierta y qué motivos ofrecer para avisar una.
  // Sin la ubicación contratada no se pide la ubicación, y sin la Salida con el Paciente
  // contratada no hay salida abierta ni motivos que ofrecer.
  let presenciaDelTurno = null;
  if (estaEnCurso(data)) {
    const config = await configuracionDeLaPresencia(req.usuarioAsistente.prestadoraId);
    const conUbicacion = await funcionHabilitada(req, claveDeFuncion('directa.ubicacion'));
    const conSalida = await funcionHabilitada(req, claveDeFuncion('directa.salida_con_el_paciente'));
    let salidaAbierta = null;
    let motivos = [];
    if (conSalida) {
      const { data: salida, error: errorSalida } = await db
        .from('salidas_con_el_paciente')
        .select('id, empezada_at, motivo_clave')
        .eq('turno_guardia_id', data.id)
        .is('terminada_at', null)
        .maybeSingle();
      if (errorSalida) return responderError(res, errorSalida);
      salidaAbierta = salida;
      try {
        motivos = await opcionesDeLosMotivosDeSalida(db, req.usuarioAsistente.prestadoraId);
      } catch (e) {
        return responderError(res, e);
      }
    }
    presenciaDelTurno = {
      controlDeUbicacion: conUbicacion && config?.control_de_ubicacion_en_el_turno_guardia === true,
      minutosEntreControles: config?.minutos_entre_controles_de_ubicacion ?? null,
      salidaAbierta: salidaAbierta ?? null,
      motivosDeSalida: motivos,
    };
  }

  res.json({
    turno_guardia,
    tipo,
    tareas,
    extension,
    descansoAbierto: descansoAbierto ?? null,
    presencia: presenciaDelTurno,
    pacientesConReporte: conReporte,
    // Se sigue mandando para las versiones de la aplicación que todavía no saben de la lista:
    // significa "ya está todo el trabajo del turno", que es lo que preguntaban.
    reporteCargado: (turno_guardia.pacientes ?? []).every((p) => conReporte.includes(p.id)),
    vitalesPorPaciente,
    coberturaPorPaciente,
    contactosDeEmergenciaPorPaciente,
  });
});

async function contactosDeEmergenciaDeLosPacientes(prestadoraId, pacienteIds) {
  if (!pacienteIds.length) return {};
  return enLaPrestadora(prestadoraId, 'contactos de emergencia del Paciente en la guardia', async (dbp) => {
    const { data: pacientes, error } = await dbp
      .from('pacientes')
      .select('id, cliente_id')
      .eq('prestadora_id', prestadoraId)
      .in('id', pacienteIds);
    if (error) throw error;
    return contactosParaElAsistente({ db: dbp, pacientes });
  });
}

async function coberturaDeLosPacientes(db, prestadoraId, pacienteIds) {
  if (!pacienteIds.length) return {};
  // La Autorización al Asistente la lee el trabajo de la Prestadora: el Asistente no tiene permiso
  // sobre esa tabla. Sólo cuenta la aceptada; la pendiente todavía no autoriza nada.
  const { data: autorizadas, error: errorAutorizadas } = await enLaPrestadora(prestadoraId, 'autorización de la obra social en la guardia', (dbp) =>
    dbp.from('autorizaciones_monitoreo_paciente')
      .select('paciente_id')
      .eq('prestadora_id', prestadoraId)
      .eq('estado', 'aceptada')
      .in('paciente_id', pacienteIds));
  if (errorAutorizadas) throw errorAutorizadas;
  const conAutorizacion = [...new Set((autorizadas ?? []).map((a) => a.paciente_id))];
  if (!conAutorizacion.length) return {};
  const { data: pacientes, error } = await db
    .from('pacientes')
    .select('id, obra_social_persona_id, numero_afiliado')
    .in('id', conAutorizacion);
  if (error) throw error;
  const fichas = [...new Set((pacientes ?? []).map((p) => p.obra_social_persona_id).filter(Boolean))];
  const nombres = {};
  if (fichas.length) {
    const { data: personas, error: errorPersonas } = await enLaPrestadora(prestadoraId, 'obra social del Paciente en la guardia', (dbp) =>
      dbp.from('personas').select('id, nombre_visible').in('id', fichas));
    if (errorPersonas) throw errorPersonas;
    for (const p of personas ?? []) nombres[p.id] = p.nombre_visible;
  }
  return Object.fromEntries((pacientes ?? []).map((p) => [p.id, {
    obra_social: nombres[p.obra_social_persona_id] ?? null,
    numero_afiliado: p.numero_afiliado ?? null,
  }]));
}

// ============================================================================
// Check-in — nunca bloquea por distancia (PRD_04_05_App_Servicio.md, flujo de Check-in
// punto 4): fuera de rango se avisa y se deja confirmar igual, con nota al coordinador.
// ============================================================================

// El tope de pedidos por minuto (pendiente #177) cuenta SÓLO los pedidos que traen un código: el
// piso queda intacto, así que entrar o salir eligiendo un motivo nunca se frena y el turno de guardia
// nunca se traba. Sin esto, el código que alguien muestra en su pantalla —que no lleva cuenta de
// intentos, sólo se renueva cada pocos segundos— se podía probar sin freno.
const trajoUnCodigo = (req) => Boolean(req.body?.comprobacion?.codigo);

// Cierra la salida del Asistente que deja la guardia, cuando el relevo marcó la llegada con su
// código. Nunca hace fallar la llegada del relevo, que ya quedó marcada: si algo falla, queda en
// el registro del servidor y el reintento de la llegada lo vuelve a intentar.
async function salidaDelSaliente(turno_guardia, lat, lng) {
  try {
    await cerrarLaSalidaDelSaliente({ relevo: turno_guardia, lat, lng });
  } catch (err) {
    console.error('Error cerrando la salida del Asistente que deja la guardia:', err.message);
  }
  // Si el relevo entró con el código del Cliente, no encontró a nadie: a quien sigue figurando
  // adentro se le anota el Egreso sin relevo. Tampoco hace fallar la llegada.
  try {
    await egresosAlEntrarConElCodigoDelCliente(turno_guardia);
  } catch (err) {
    console.error('Error anotando el Egreso sin relevo al entrar con el código del Cliente:', err.message);
  }
}

// El aviso de llegada al Cliente de cada Paciente del turno de guardia, y la constancia de que salió.
async function avisarLlegadaAlCliente(db, turno_guardia, pacientes) {
  const conCliente = pacientes.filter((p) => p.cliente_id);
  const nombreDelAsistente = await nombreDeAsistente(db, turno_guardia.asistente_id);
  //
  // Sigue corriendo después de contestar, así que entra con la credencial de esta Prestadora.
  for (const p of conCliente) {
    enLaPrestadora(turno_guardia.prestadora_id, 'aviso de llegada', async (dbTrabajo) => enviarPushCliente(turno_guardia.prestadora_id, p.cliente_id, {
      ...mensajeDelSistema('llegada_del_asistente', await idiomaDeLaPrestadora(dbTrabajo, turno_guardia.prestadora_id), {
        asistente: nombreDelAsistente,
        paciente: p.nombre,
      }, turno_guardia.prestadora_id),
      url: `/pacientes/${p.id}`,
    })).catch((err) => console.error('Error enviando push de llegada a Cliente:', err.message));
  }
  if (conCliente.length > 0) {
    const { error } = await db
      .from('turnos_guardia')
      .update({ push_llegada_enviado_at: new Date().toISOString() })
      .eq('id', turno_guardia.id);
    if (error) console.error(`Error anotando el aviso de llegada de la guardia ${turno_guardia.id}:`, error.message);
  }
}

appAsistentesRouter.post('/turnos-guardia/:id/checkin', requiereRolAsistente, exigirFuncion(claveDeFuncion('directa.habilitado')), topeDePedidos({ nombre: 'comprobacion_probar_codigo', soloSi: trajoUnCodigo }), async (req, res) => {
  const { lat, lng } = req.body;
  if (typeof lat !== 'number' || typeof lng !== 'number') {
    return res.status(400).json({ error: 'Faltan coordenadas GPS' });
  }
  // El código va junto con el GPS, nunca en lugar de él (decisión del Desarrollador, pendiente
  // #113): se junta además de lat/lng de arriba, no en cambio de ellas.
  const comprobacionPedida = datosDeComprobacion(req.body);

  const db = clienteDelPedido(req);
  const turno_guardia = await turnoGuardiaDelAsistente(db, req.params.id, req.usuarioAsistente);
  if (!turno_guardia) {
    return checkinDelTitularReasignado(req, res, db, { lat, lng });
  }
  if (turno_guardia.checkin_at) {
    // Si la llegada ya estaba marcada pero la salida del que sale no llegó a cerrarse, este
    // reintento la cierra. Si ya estaba cerrada, no cambia nada.
    await salidaDelSaliente(turno_guardia, lat, lng);
    // yaRegistrado: true — permite que el cliente offline (Fase 9) distinga "ya se había
    // sincronizado antes" de un error real, y dé la acción encolada por sincronizada.
    return res.status(400).json({ error: 'Este turno de guardia ya tiene check-in registrado', yaRegistrado: true });
  }

  // Un solo check-in para todo el turno, aunque el turno cubra a varias personas: el Asistente
  // llega una vez a la casa y marca una vez.
  //
  // Las coordenadas contra las que se mide son las del DÍA DE ESTE TURNO DE GUARDIA, no las del Legajo del Paciente:
  // si el Paciente está pasando una temporada en otro lado, el Asistente fue a donde le
  // dijeron, y medir contra la casa de siempre lo daba fuera de rango y le mandaba al
  // Coordinador una alerta que era un falso positivo (pendiente #153).
  //
  // Acá no se pide `domicilio` a propósito: esto mide una distancia, no muestra una dirección.
  // Y no se pasa por el interruptor `asistente_domicilio_del_paciente` tampoco: ese decide qué
  // ve el Asistente en el teléfono, no contra qué mide el backend de este lado.
  let pacientes;
  try {
    pacientes = await pacientesDeTurnoGuardia(db, turno_guardia.prestadora_id, turno_guardia, `id, cliente_id, ${FICHA_UBICACION}`);
    pacientes = await pacientesConDomicilioDelDia(db, turno_guardia, pacientes);
  } catch (e) {
    return responderError(res, e);
  }

  const { data: config, error: errorConfig } = await db
    .from('configuracion_ausencia_automatica')
    .select('metros_tolerancia_checkin')
    .maybeSingle();
  if (errorConfig) return responderError(res, errorConfig);

  // Con varios Pacientes se mide contra el domicilio MÁS CERCANO. Casi siempre viven todos en
  // la misma casa y da lo mismo; cuando no, estar en la puerta de uno de ellos no es llegar
  // tarde ni al lugar equivocado, y la alerta al Coordinador sería un falso positivo.
  //
  // Se guarda cuál fue el más cercano, no solamente cuántos metros: si la medición terminó
  // siendo contra una dirección temporal, la alerta al Coordinador tiene que decirlo.
  const medidos = pacientes
    .filter((p) => p.lat != null && p.lng != null)
    .map((p) => ({ paciente: p, metros: Math.round(distanciaMetros(lat, lng, p.lat, p.lng)) }));
  const masCerca = medidos.reduce((mejor, actual) => (mejor && mejor.metros <= actual.metros ? mejor : actual), null);
  const distancia = masCerca ? masCerca.metros : null;
  // `llegoAlDomicilio` contesta `null` cuando no hay con qué medir, y eso no es llegar lejos:
  // es no saber. Sin coordenadas no se le manda ninguna alerta al Coordinador.
  const dentroDeRango = llegoAlDomicilio(distancia, config) !== false;

  // La comprobación se resuelve ANTES de marcar el check-in, y es lo único que puede rechazar el
  // pedido: un código equivocado no marca la llegada, porque darlo por bueno sería no comprobar
  // nada y decir que sí. No traba el turno de guardia igual — la pantalla ofrece reintentar, pedirle un
  // código a la Prestadora, o entrar con un motivo, y ese último camino nunca falla.
  let comprobacion = { estado: null };
  try {
    // El código vale sólo para el turno de guardia de hoy, y «hoy» es el de la Prestadora: su
    // zona se lee con la conexión de quien pide.
    const zona = comprobacionPedida?.codigo
      ? await zonaDeLaPrestadora(clienteDelPedido(req), turno_guardia.prestadora_id)
      : null;
    comprobacion = await registrarComprobacion({
      turno_guardia, momento: 'checkin', lat, lng, comprobacion: comprobacionPedida, zona,
    });
  } catch (e) {
    return responderError(res, e);
  }

  // La llegada se marca siempre; la coordenada, sólo si el consentimiento de seguimiento está
  // vigente. Quien lo retiró sigue pudiendo trabajar con normalidad — lo único que no queda
  // guardado es dónde estaba.
  const registraUbicacion = await puedeRegistrarUbicacion(turno_guardia.asistente_id, turno_guardia.prestadora_id);

  const { error } = await db
    .from('turnos_guardia')
    .update({
      checkin_at: new Date().toISOString(),
      checkin_lat: registraUbicacion ? lat : null,
      checkin_lng: registraUbicacion ? lng : null,
      estado: 'activa',
      // Llegó: el punto del viaje ya no sirve, y del viaje no queda nada guardado.
      ubicacion_actual_lat: null,
      ubicacion_actual_lng: null,
      ubicacion_actual_at: null,
    })
    .eq('id', turno_guardia.id);
  if (error) {
    return responderError(res, error);
  }

  // El relevo leyó el código del que sale: esa lectura es la salida del que sale.
  await salidaDelSaliente(turno_guardia, lat, lng);

  // El titular llegó con un pedido de relevo abierto sobre su turno: la base lo cerró a su nombre
  // en el mismo check-in. Acá sólo se les avisa a los consultados que ya no hace falta.
  await avisarElCierrePorLlegadaDelTitular(turno_guardia);

  // UN SOLO MENSAJE, Y LO DISPARA FICHAR LA ENTRADA. Antes salían dos que decían casi lo mismo: éste
  // sin ninguna condición, y otro —«el turno de guardia quedó cubierto»— sólo cuando el Cliente no había
  // participado de la comprobación. Con un relevo salían los dos juntos. El Asistente fichó: el
  // Cliente se entera, y con el nombre de quién llegó. Cómo se comprobó no se le cuenta, porque es
  // funcionamiento interno.
  //
  // Un mensaje por Paciente, no uno por turno: el Cliente de cada uno tiene que enterarse de que
  // llegaron a atender al suyo, y con el nombre del suyo. Dos hermanos que viven juntos pero
  // avisan a clientes distintos reciben cada uno el suyo. Si las dos personas son del mismo
  // Cliente, ese Cliente recibe los dos mensajes, uno por nombre — es lo correcto: son dos
  // Pacientes distintos, y uno solo obligaría a adivinar a cuál se refiere.
  //
  // Se envía una sola vez porque checkin_at ya se validó arriba como no seteado antes de este
  // UPDATE.
  await avisarLlegadaAlCliente(db, turno_guardia, pacientes);

  if (!dentroDeRango && req.usuarioAsistente.prestadoraId) {
    // Nota automática al coordinador (PRD_04_05_App_Servicio.md) — se registra en
    // mensajes_asistente, el mismo canal que ya usa el Panel para comunicación con Asistentes,
    // en vez de crear una tabla nueva de notas para un solo caso.
    //
    // Contra qué se midió, dicho en la alerta: si ese día regía una dirección temporal, el
    // Coordinador tiene que saberlo, porque "fuera de rango" sin esa aclaración lo manda a
    // buscar un problema donde no lo hay.
    //
    // Lo que NO va: ni la dirección, ni el motivo de la temporal —que lo escribe el Panel a
    // mano y puede decir "internación"—, ni el nombre del Paciente. Es un mensaje que queda
    // guardado en un hilo de conversación, y ahí no se meten datos sensibles (CLAUDE.md §6).
    const contraQueSeMidio = masCerca?.paciente?.domicilio_es_temporal
      ? 'del domicilio temporal del Paciente, el que regía ese día'
      : 'del domicilio del Paciente';

    await db.from('mensajes_asistente').insert({
      asistente_id: turno_guardia.asistente_id,
      prestadora_id: turno_guardia.prestadora_id,
      usuario_id: turno_guardia.asistente_id,
      mensaje: `Mensaje automático: check-in fuera de rango (${distancia} m ${contraQueSeMidio}) en el turno de guardia del ${turno_guardia.fecha}.`,
    }).then(({ error: errorNota }) => {
      if (errorNota) console.error('Error registrando nota de check-in fuera de rango:', errorNota.message);
    });
  }

  res.json({ ok: true, dentroDeRango, distanciaMetros: distancia, comprobacion: comprobacion.estado });
});

// ============================================================================
// Los dos actos deliberados de antes de llegar (pendiente #101): «salgo ahora» y «voy
// demorado».
//
// LOS DOS BOTONES SON EL ACTO DE LA PERSONA. Quien avisa que sale, y quien avisa que va demorado
// y por qué, hizo algo, y eso lo protege. El seguimiento que arranca con «Salgo ahora» (ruta
// `/ubicacion`) es otra cosa: sólo mueve el mapa del Cliente y no cuenta como aviso de nadie.
// Lo que el sistema calcula solo es un hecho, no un mérito de nadie, y por eso se guarda con
// otro código de origen y no se mezcla nunca con el aviso que dio la persona.
//
// LA MEDIDA DE ESTO SON LOS MINUTOS DE PREAVISO que le da a la Prestadora para cubrir el turno de guardia.
// De ahí salen dos decisiones: ninguno de los dos botones se traba —ni por GPS, ni por hora, ni
// por conexión: van a la cola de la aplicación como el check-in—, y el aviso de demora sale
// hacia el Coordinador en el momento, sin esperar la vuelta del proceso de fondo.
// ============================================================================

// Cuánto se guarda del medio de transporte. Es texto libre, igual que en el Panel: quien lo
// escribe describe su viaje, no elige de una lista que alguien tuvo que adivinar antes.
const LARGO_MAXIMO_MEDIO_TRANSPORTE = 60;

function medioDeTransporteDelPedido(body) {
  const medio = body?.medioTransporte;
  if (typeof medio !== 'string') return null;
  const limpio = medio.trim().slice(0, LARGO_MAXIMO_MEDIO_TRANSPORTE);
  return limpio || null;
}

appAsistentesRouter.post('/turnos-guardia/:id/salida', requiereRolAsistente, exigirFuncion(claveDeFuncion('directa.habilitado')), async (req, res) => {
  const { lat, lng } = req.body || {};

  // El punto de salida es opcional a propósito. Sin él la hora de salida se guarda igual y lo
  // único que se pierde es la estimación de llegada, que pasa a ser "no se sabe". Trabar el
  // botón porque el GPS no contestó adentro de un edificio sería perder justamente los minutos
  // de preaviso que este botón existe para ganar.
  const hayPunto = typeof lat === 'number' && typeof lng === 'number';
  if ((lat !== undefined && lat !== null && typeof lat !== 'number')
    || (lng !== undefined && lng !== null && typeof lng !== 'number')) {
    return res.status(400).json({ error: 'Ubicación inválida' });
  }

  const turno_guardia = await turnoGuardiaDelAsistente(clienteDelPedido(req), req.params.id, req.usuarioAsistente);
  if (!turno_guardia) {
    return res.status(404).json({ error: 'Turno de guardia no encontrado' });
  }

  // NINGUNO DE ESTOS DOS CASOS CONTESTA UN ERROR, y no es una comodidad: un pedido de la cola
  // sin conexión que falla queda marcado con error y **corta la cola entera**
  // (`pwa-asistentes/src/lib/sincronizarCola.js`), así que un rechazo acá dejaría trabado el
  // check-in que viene atrás. Los dos son situaciones normales, no pedidos mal armados.
  //
  // Ya registrada: el mismo pedido llegó dos veces. Se contesta con la hora que ya estaba.
  if (turno_guardia.salida_checkin_at) {
    return res.json({ ok: true, yaRegistrado: true, salidaAt: turno_guardia.salida_checkin_at });
  }
  // Ya llegó: la salida quedó en la cola y se sincroniza recién ahora, con la persona adentro
  // de la casa. Guardarla con la hora de este momento sería escribir que salió después de
  // llegar. No se guarda nada y se dice por qué.
  if (turno_guardia.checkin_at) {
    return res.json({ ok: true, yaLlego: true });
  }

  const salidaAt = new Date().toISOString();
  const { error } = await clienteDelPedido(req)
    .from('turnos_guardia')
    .update({
      salida_checkin_at: salidaAt,
      salida_lat: hayPunto ? lat : null,
      salida_lng: hayPunto ? lng : null,
      medio_transporte: medioDeTransporteDelPedido(req.body),
    })
    .eq('id', turno_guardia.id);

  if (error) {
    return responderError(res, error);
  }

  res.json({ ok: true, salidaAt });
});

// ¿La Prestadora tiene encendida la alerta del aviso de demora? La lee el trabajo de la Prestadora,
// porque la configuración no la ve el Asistente.
async function avisoDeDemoraEncendido(prestadoraId) {
  try {
    const { data, error } = await enLaPrestadora(prestadoraId, 'aviso de demora del asistente', (db) => db
      .from('configuracion_escalada_coordinador')
      .select('alerta_aviso_demora_activa')
      .eq('prestadora_id', prestadoraId)
      .maybeSingle());
    if (error) {
      console.error('Error leyendo si el aviso de demora está encendido:', error.message);
      return true;
    }
    return data?.alerta_aviso_demora_activa !== false;
  } catch (e) {
    console.error('Error leyendo si el aviso de demora está encendido:', e.message);
    return true;
  }
}

appAsistentesRouter.post('/turnos-guardia/:id/aviso-demora', requiereRolAsistente, exigirFuncion(claveDeFuncion('directa.habilitado')), async (req, res) => {
  // Un motivo que no está en la lista se guarda como `otro` en vez de rechazar el aviso, por lo
  // mismo que ya hace `datosDeComprobacion` unos renglones más arriba: la lista puede haber
  // cambiado y el teléfono tener todavía la anterior, y eso es un desajuste de versiones, no una
  // razón para perder un aviso de demora. Lo que importa es que la Prestadora se entere.
  const pedido = typeof req.body?.motivo === 'string' ? req.body.motivo.trim() : '';
  const motivo = MOTIVOS_DEMORA.includes(pedido) ? pedido : 'otro';

  const turno_guardia = await turnoGuardiaDelAsistente(clienteDelPedido(req), req.params.id, req.usuarioAsistente);
  if (!turno_guardia) {
    return res.status(404).json({ error: 'Turno de guardia no encontrado' });
  }
  // Igual que en la salida: no es un error, es un aviso que llegó tarde desde la cola sin
  // conexión y ya no describe nada. Contestar con error trabaría el resto de la cola.
  if (turno_guardia.checkin_at) {
    return res.json({ ok: true, yaLlego: true });
  }

  // La Prestadora puede apagar esta alerta temprana. Apagada, no se anota ni se avisa a nadie, y al
  // Asistente se le contesta bien: su aviso no falló. Sin fila de configuración, o si no se pudo
  // leer, la alerta sigue encendida, que es como nace.
  if (!(await avisoDeDemoraEncendido(turno_guardia.prestadora_id))) {
    return res.json({ ok: true, apagada: true });
  }

  // Un aviso por turno de guardia y por Asistente mientras el anterior siga abierto: el que dejó
  // abierto el titular no es el del reemplazo, que se demora por su cuenta. Sin esto, la cola sin conexión
  // podría dejar tres filas iguales y el Coordinador vería tres alertas de la misma persona por
  // el mismo viaje.
  //
  // Las tres consultas van con la credencial del Asistente: la base le deja ver, dar y anotar el
  // envío sólo de sus propios avisos de demora, en turnos de guardia suyos.
  const db = clienteDelPedido(req);
  const { data: yaAbierta, error: errorYaAbierta } = await db
    .from('alertas_tempranas_turno_guardia')
    .select('id, motivo, detectado_at')
    .eq('turno_guardia_id', turno_guardia.id)
    .eq('prestadora_id', req.usuarioAsistente.prestadoraId)
    .eq('fuente', FUENTE_AVISO_DEMORA_ASISTENTE)
    .eq('reportado_por', req.usuarioAsistente.id)
    .is('resuelto_at', null)
    .order('detectado_at')
    .limit(1)
    .maybeSingle();
  if (errorYaAbierta) return responderError(res, errorYaAbierta);

  if (yaAbierta) {
    return res.json({ ok: true, yaRegistrado: true, avisoAt: yaAbierta.detectado_at, motivo: yaAbierta.motivo });
  }

  const detectadoAt = new Date().toISOString();
  const { data: alerta, error } = await db
    .from('alertas_tempranas_turno_guardia')
    .insert({
      prestadora_id: turno_guardia.prestadora_id,
      turno_guardia_id: turno_guardia.id,
      fuente: FUENTE_AVISO_DEMORA_ASISTENTE,
      motivo,
      reportado_por: req.usuarioAsistente.id,
      detectado_at: detectadoAt,
    })
    .select('id')
    .maybeSingle();

  // La base también la rechaza si la Prestadora la apagó entre la lectura de arriba y esta.
  if (error?.message?.includes('alerta_apagada')) {
    return res.json({ ok: true, apagada: true });
  }
  if (error) {
    return responderError(res, error);
  }

  // El mensaje sale ahora, no en la próxima vuelta del proceso de fondo: entre una cosa y la otra
  // hay hasta cinco minutos, y cinco minutos son la mitad del margen con el que se consigue un
  // reemplazo. Se usa el mismo evento configurable que ya emite la insistencia, así que la
  // Prestadora que lo apagó no recibe nada por esta puerta tampoco.
  //
  // Si el envío falla, la fila queda con `ultima_notificacion_at` en blanco y el proceso de
  // fondo lo reintenta solo. Nunca se le devuelve un error a quien avisó: su acto ya está
  // guardado, que es lo que lo protege.
  try {
    // Lo lee el Coordinador, así que sale en el idioma de la Prestadora y no en el del teléfono
    // del Asistente que dio el aviso.
    const idioma = await idiomaDeLaPrestadora(clienteDelPedido(req), turno_guardia.prestadora_id);
    await notificarCoordinador({
      evento: 'alerta_temprana_turno_guardia',
      prestadoraId: turno_guardia.prestadora_id,
      ...mensajeDelSistema('aviso_demora_asistente', idioma, {
        fecha: turno_guardia.fecha,
        horaInicio: turno_guardia.hora_inicio,
        origen: mensajeDelSistema('origen_de_alerta', idioma, { fuente: FUENTE_AVISO_DEMORA_ASISTENTE }).texto,
        motivo,
      }),
    });
    if (alerta?.id) {
      const { error: errorMarca } = await db
        .from('alertas_tempranas_turno_guardia')
        .update({ ultima_notificacion_at: detectadoAt, veces_notificado: 1 })
        .eq('id', alerta.id)
        .eq('prestadora_id', turno_guardia.prestadora_id);
      if (errorMarca) throw errorMarca;
    }
  } catch (e) {
    console.error('Error avisando al Coordinador del aviso de demora:', e.message);
  }

  // Si con el aviso el titular ya queda fuera del margen de espera, la búsqueda del relevo
  // arranca ahora sobre su turno, que sigue programado. Dentro del margen no se abre nada, y la
  // revisión programada lo vuelve a mirar. No le devuelve nunca un error a quien avisó.
  await abrirRelevoPorAvisoDeDemora({ prestadoraId: turno_guardia.prestadora_id, turnoGuardiaId: turno_guardia.id });

  res.json({ ok: true, avisoAt: detectadoAt, motivo });
});

// La situación que eligió el Asistente, si la puede elegir. Nula si ya no está o no se pudo leer.
async function situacionElegida(db, prestadoraId, id) {
  if (!ES_UN_UUID.test(id)) return null;
  const { data, error } = await db
    .from('situaciones_de_alarma')
    .select('id, pide_detalle')
    .eq('id', id)
    .eq('prestadora_id', prestadoraId)
    .eq('activo', true)
    .eq('la_elige_el_asistente', true)
    .maybeSingle();
  if (error) console.error('Error leyendo la situación de una emergencia en guardia:', error.message);
  return error ? null : data;
}

const ES_UN_UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const textoDelPedido = (valor) => (typeof valor === 'string' ? valor.trim() : '');

/* El botón de emergencia del Turno de guardia Activo.
   --------------------------------------------------------------------------
   Es lo que se aprieta cuando pasa algo que no admite esperar al cierre del turno de guardia. El
   Asistente elige qué pasa en la lista que armó su Prestadora. Escribir el detalle hace falta sólo
   si esa situación lo pide, o si no eligió ninguna: un teléfono con la versión anterior, o una
   Prestadora sin situaciones para elegir.

   UNA EMERGENCIA NUNCA SE PIERDE PORQUE LA LISTA CAMBIÓ. El aviso puede esperar señal un rato
   largo, y mientras tanto la Prestadora puede quitar esa situación o hacer que pida detalle. Si la
   situación ya no está, o no se pudo leer, se guarda igual sin ella, y el detalle lleva el nombre
   que el Asistente eligió, que viaja con el aviso. Si ahora pide detalle y en la lista del teléfono
   no lo pedía (`sin_pedir_detalle`), entra sin detalle.

   LO QUE ESCRIBIÓ NO SALE HACIA AFUERA. El aviso inmediato dice que hay una emergencia, de qué
   turno de guardia y de cuándo; el texto se lee entrando al Panel (`celtatech/CLAUDE.md` §6).

   Y NO SE PUEDE APAGAR. El evento está en el catálogo con `se_puede_apagar: false`: la Prestadora
   elige por qué canal sale y a qué dirección, nunca si sale. */
appAsistentesRouter.post('/turnos-guardia/:id/emergencia', requiereRolAsistente, exigirFuncion(claveDeFuncion('directa.habilitado')), async (req, res) => {
  const detalle = textoDelPedido(req.body?.detalle);
  const situacionPedida = textoDelPedido(req.body?.situacion_id);
  if (!detalle && !situacionPedida) {
    return responderError(res, new ErrorConMotivo('faltan_datos', 'emergencia sin detalle'));
  }

  // Todo el aviso va con la credencial de quien lo manda: la base le deja escribir, leer y marcar
  // sólo las emergencias de sus propios turnos de guardia.
  const db = clienteDelPedido(req);
  const turno_guardia = await turnoGuardiaDelAsistente(db, req.params.id, req.usuarioAsistente);
  if (!turno_guardia) {
    return res.status(404).json({ error: 'Turno de guardia no encontrado' });
  }

  /* Cuándo pasó, no cuándo se pudo enviar: acá esa media hora que el aviso estuvo en la cola es el
     dato. El criterio es uno solo para todas las rutas y vive en `utils/horaDelHecho.js`. */
  const reportadoAt = horaDelHecho(req.body?.ocurrido_at);

  /* SÓLO Del TURNO DE GUARDIA EN CURSO. La aplicación ofrece el botón únicamente ahí, y esto es el candado
     de atrás: sin él entraba la emergencia de cualquier turno de guardia de esta persona, aunque fuera de
     otro día. En curso es que la llegada ya está marcada y la salida todavía no lo estaba cuando
     pasó la cosa.
     La llegada se exige y no se compara su hora: `checkin_at` es cuándo llegó el aviso al servidor,
     no cuándo se marcó, y con las dos cosas guardadas sin señal la emergencia podría parecer
     anterior a una llegada que en el teléfono fue antes. El orden lo garantiza la cola, que manda
     la llegada primero. La salida sí se compara, por lo mismo al revés: lo guardado es igual o
     posterior a la salida real, así que una emergencia de adentro del turno de guardia nunca queda
     después. Lo que no está en curso contesta lo mismo que el turno de guardia que no existe. */
  const enCurso = turno_guardia.checkin_at && (!turno_guardia.checkout_at || new Date(reportadoAt) <= new Date(turno_guardia.checkout_at));
  if (!enCurso) {
    return responderError(res, new ErrorConMotivo('no_encontrado', 'emergencia fuera del turno de guardia en curso'));
  }

  /* Y si este mismo aviso ya llegó, no se escribe una segunda emergencia. Una emergencia puede
     pasar dos veces en el mismo turno de guardia, así que acá el estado no alcanza para reconocer un
     reenvío: lo reconoce el identificador que el teléfono puso antes del primer intento. */
  const clienteUuid = identificadorDelTelefono(req.body);
  const yaEstaba = await filaDeEsteMensaje({
    db,
    tabla: 'emergencias_turno_guardia',
    prestadoraId: turno_guardia.prestadora_id,
    turnoGuardiaId: turno_guardia.id,
    clienteUuid,
    campos: 'id, reportado_at',
  });
  if (yaEstaba) {
    return res.json({ ok: true, yaRegistrado: true, reportadoAt: yaEstaba.reportado_at });
  }

  const situacion = situacionPedida ? await situacionElegida(db, turno_guardia.prestadora_id, situacionPedida) : null;
  if (situacion?.pide_detalle && !detalle && req.body?.sin_pedir_detalle !== true) {
    return responderError(res, new ErrorConMotivo('faltan_datos', 'emergencia sin el detalle que pide su situación'));
  }

  const guardar = (situacionId, texto) => db
    .from('emergencias_turno_guardia')
    .insert({
      prestadora_id: turno_guardia.prestadora_id,
      turno_guardia_id: turno_guardia.id,
      reportado_por: req.usuarioAsistente.id,
      reportado_at: reportadoAt,
      cliente_uuid: clienteUuid,
      situacion_id: situacionId,
      // Un tope, para que un teléfono con un problema no escriba un texto sin fin. Se recorta y se
      // guarda igual: un aviso de emergencia no se pierde porque alguien escribió de más.
      detalle: texto ? texto.slice(0, 2000) : null,
    })
    .select('id')
    .maybeSingle();

  // Sin la situación, el detalle dice cuál había elegido. Un teléfono que no mandó el nombre deja
  // el título del mensaje del sistema, porque la base no guarda una emergencia sin nada escrito.
  const guardarSinLaSituacion = async () => {
    const elegida = textoDelPedido(req.body?.situacion_nombre).slice(0, 200);
    const texto = [elegida, detalle].filter(Boolean).join(': ');
    if (texto) return guardar(null, texto);
    const idioma = await idiomaDeLaPrestadora(db, turno_guardia.prestadora_id);
    return guardar(null, mensajeDelSistema('emergencia_en_turno_guardia', idioma, {
      fecha: turno_guardia.fecha,
      horaInicio: turno_guardia.hora_inicio,
    }).asunto);
  };

  let { data: emergencia, error } = situacionPedida && !situacion
    ? await guardarSinLaSituacion()
    : await guardar(situacion?.id ?? null, detalle);
  // La borraron entre la lectura de arriba y esta escritura.
  if (situacion && error?.code === '23503') {
    ({ data: emergencia, error } = await guardarSinLaSituacion());
  }

  if (error) {
    return responderError(res, error);
  }

  // El Panel la cuenta en el menú y la muestra en Situación operativa y en Comunicación: que
  // aparezca en el momento, sin esperar a que la pantalla vuelva a preguntar.
  empujar(turno_guardia.prestadora_id, ASUNTOS.EMERGENCIAS_SIN_ATENDER);

  // Igual que el aviso de demora: se guarda primero y se avisa después, adentro de un `try`. Si el
  // envío falla, la fila queda con `ultima_notificacion_at` en blanco y nunca se le devuelve un
  // error a quien avisó — su acto ya está guardado, que es lo que lo protege.
  try {
    const idioma = await idiomaDeLaPrestadora(db, turno_guardia.prestadora_id);
    await notificarCoordinador({
      evento: 'emergencia_en_turno_guardia',
      prestadoraId: turno_guardia.prestadora_id,
      ...mensajeDelSistema('emergencia_en_turno_guardia', idioma, {
        fecha: turno_guardia.fecha,
        horaInicio: turno_guardia.hora_inicio,
      }),
    });
    if (emergencia?.id) {
      const { error: errorMarca } = await db
        .from('emergencias_turno_guardia')
        .update({ ultima_notificacion_at: new Date().toISOString(), veces_notificado: 1 })
        .eq('id', emergencia.id)
        .eq('prestadora_id', turno_guardia.prestadora_id);
      if (errorMarca) throw errorMarca;
    }
  } catch (e) {
    console.error('Error avisando al Coordinador de una emergencia en guardia:', e.message);
  }

  res.json({ ok: true, reportadoAt });
});

/* El Relevo de emergencia.
   --------------------------------------------------------------------------
   Se puede apretar en cualquier momento del turno de guardia en curso, también en el rato de más en que
   se quedó esperando el relevo, y más de una vez: cada vez es un hecho con su hora. No es lo mismo
   que el relevo que no llega al terminar el turno, y no cuelga de esa extensión.

   NO LA LIBERA, Y ESO NO ES UN DESCUIDO. Irse deja al Paciente solo, y eso la expone a ella: el
   producto no puede ofrecerle un botón que la meta en un problema. El turno de guardia no se cierra: queda
   con el relevo pedido y le suena al Coordinador la misma alarma que una emergencia, con la misma
   insistencia y la misma escalera (`utils/revisarNotificacionesCoordinador.js`). De ahí en
   adelante decide quien coordina, que es quien puede ir, mandar a alguien o hablar con el cliente.

   Todo con la credencial de quien lo aprieta: la base le deja escribir y leer sólo las emergencias
   de sus propios turnos de guardia.

   LO QUE ESCRIBIÓ NO SALE HACIA AFUERA. El aviso dice que pasó y de qué turno de guardia; el texto se lee
   entrando al Panel (`celtatech/CLAUDE.md` §6). Y el detalle es opcional: quien está en el medio
   de algo puede no estar en condiciones de escribir nada. */
appAsistentesRouter.post('/turnos-guardia/:id/relevo-de-emergencia', requiereRolAsistente, exigirFuncion(claveDeFuncion('directa.habilitado')), async (req, res) => {
  const db = clienteDelPedido(req);
  const turno_guardia = await turnoGuardiaDelAsistente(db, req.params.id, req.usuarioAsistente);
  if (!turno_guardia) {
    return res.status(404).json({ error: 'Turno de guardia no encontrado' });
  }

  // Cuándo pasó, no cuándo se pudo enviar, con el mismo criterio que el aviso de emergencia.
  const avisadoAt = horaDelHecho(req.body?.ocurrido_at);

  // En curso, con el mismo criterio y por los mismos motivos que el aviso de emergencia. El rato de
  // más esperando el relevo también lo está: la salida no se marcó.
  const enCurso = turno_guardia.checkin_at && (!turno_guardia.checkout_at || new Date(avisadoAt) <= new Date(turno_guardia.checkout_at));
  if (!enCurso) {
    return responderError(res, new ErrorConMotivo('no_encontrado', 'relevo de emergencia fuera del turno de guardia en curso'));
  }

  // Un reenvío de la cola no escribe un segundo pedido: lo reconoce el identificador que el
  // teléfono puso antes del primer intento.
  const clienteUuid = identificadorDelTelefono(req.body);
  const yaEstaba = await filaDeEsteMensaje({
    db,
    tabla: 'emergencias_turno_guardia',
    prestadoraId: turno_guardia.prestadora_id,
    turnoGuardiaId: turno_guardia.id,
    clienteUuid,
    campos: 'id, reportado_at',
  });
  if (yaEstaba) {
    return res.json({ ok: true, yaRegistrado: true, avisadoAt: yaEstaba.reportado_at });
  }

  const detalle = typeof req.body?.detalle === 'string' ? req.body.detalle.trim() : '';

  const { data: salida, error } = await db
    .from('emergencias_turno_guardia')
    .insert({
      prestadora_id: turno_guardia.prestadora_id,
      turno_guardia_id: turno_guardia.id,
      reportado_por: req.usuarioAsistente.id,
      reportado_at: avisadoAt,
      cliente_uuid: clienteUuid,
      relevo_de_emergencia: true,
      // Un tope, para que un teléfono con un problema no escriba un texto sin fin. Se recorta y se
      // guarda igual: un aviso así no se pierde porque alguien escribió de más.
      detalle: detalle ? detalle.slice(0, 2000) : null,
    })
    .select('id')
    .maybeSingle();

  if (error) {
    return responderError(res, error);
  }

  empujar(turno_guardia.prestadora_id, ASUNTOS.EMERGENCIAS_SIN_ATENDER);

  // Se guarda primero y se avisa después, adentro de un `try`. Si el envío falla, la fila queda con
  // `ultima_notificacion_at` en blanco y nunca se le devuelve un error a quien avisó: su acto ya
  // está guardado, que es lo que la protege.
  try {
    const idioma = await idiomaDeLaPrestadora(db, turno_guardia.prestadora_id);
    await notificarCoordinador({
      evento: 'relevo_de_emergencia',
      prestadoraId: turno_guardia.prestadora_id,
      ...mensajeDelSistema('relevo_de_emergencia', idioma, {
        fecha: turno_guardia.fecha,
        horaInicio: turno_guardia.hora_inicio,
        horaFin: turno_guardia.hora_fin,
      }),
    });
    if (salida?.id) {
      const { error: errorMarca } = await db
        .from('emergencias_turno_guardia')
        .update({ ultima_notificacion_at: new Date().toISOString(), veces_notificado: 1 })
        .eq('id', salida.id)
        .eq('prestadora_id', turno_guardia.prestadora_id);
      if (errorMarca) throw errorMarca;
    }
  } catch (e) {
    console.error('Error avisando al Coordinador de un Relevo de emergencia:', e.message);
  }

  res.json({ ok: true, avisadoAt });
});

/* Las consultas por un relevo que este Asistente tiene sin contestar.
   --------------------------------------------------------------------------
   Cuando nadie cubre un turno de guardia, el sistema pregunta quién puede, de a uno o a varios a la vez
   (`utils/convocatoriaDeRelevo.js`) y anota a cada uno en `consultas_de_relevo`. Acá cada uno ve
   las suyas, mientras el pedido siga abierto, y contesta si puede y en cuánto llega.

   La lista va con el trabajo de la Prestadora, porque el consultado no está en ese turno de guardia y la
   base no le deja verla; a sus propias consultas la acota el filtro por el Asistente, que sale de
   la sesión ya verificada. Se le muestra cuándo es el turno de guardia y nada del Paciente: quién es y
   dónde vive lo sabe recién quien queda asignado. */
appAsistentesRouter.get('/consultas-de-relevo', requiereRolAsistente, exigirFuncion(claveDeFuncion('directa.relevo_automatico')), async (req, res) => {
  const { prestadoraId, asistenteId } = req.usuarioAsistente;
  let consultas;
  try {
    consultas = await enLaPrestadora(prestadoraId, 'ver las consultas de relevo del Asistente', async (db) => {
      const { data: filas, error } = await db
        .from('consultas_de_relevo')
        .select('id, incidente_id, consultado_at')
        .eq('prestadora_id', prestadoraId)
        .eq('asistente_id', asistenteId)
        .is('respuesta', null)
        .is('descartada_at', null);
      if (error) throw error;
      if (!filas?.length) return [];

      const { data: abiertos, error: errorIncidentes } = await db
        .from('incidentes_relevo')
        .select('id, turno_guardia_entrante_id')
        .eq('prestadora_id', prestadoraId)
        .in('id', [...new Set(filas.map((f) => f.incidente_id))])
        .is('resuelto_at', null);
      if (errorIncidentes) throw errorIncidentes;
      if (!abiertos?.length) return [];

      const { data: turnos_guardia, error: errorTurnosGuardia } = await db
        .from('turnos_guardia')
        .select('id, fecha, hora_inicio, hora_fin, paciente_id')
        .eq('prestadora_id', prestadoraId)
        .in('id', abiertos.map((i) => i.turno_guardia_entrante_id));
      if (errorTurnosGuardia) throw errorTurnosGuardia;

      const turnoGuardiaDelIncidente = new Map(abiertos.map((i) => [i.id, i.turno_guardia_entrante_id]));
      const turnoGuardiaPorId = new Map((turnos_guardia ?? []).map((g) => [g.id, g]));
      // De la zona sale sólo su nombre: nada del Paciente ni de su domicilio.
      const zonaPorTurnoGuardia = new Map();
      for (const turno_guardia of turnos_guardia ?? []) {
        zonaPorTurnoGuardia.set(turno_guardia.id, await zonaDelTurnoGuardia(db, prestadoraId, turno_guardia));
      }
      return filas
        .map((f) => ({ fila: f, turno_guardia: turnoGuardiaPorId.get(turnoGuardiaDelIncidente.get(f.incidente_id)) }))
        .filter(({ turno_guardia }) => turno_guardia)
        .map(({ fila, turno_guardia }) => ({
          id: fila.id,
          consultado_at: fila.consultado_at,
          fecha: turno_guardia.fecha,
          hora_inicio: turno_guardia.hora_inicio,
          hora_fin: turno_guardia.hora_fin,
          zona: zonaPorTurnoGuardia.get(turno_guardia.id) ?? null,
        }));
    });
  } catch (e) {
    return responderError(res, e);
  }
  res.json({ consultas });
});

/* Una consulta de relevo del Asistente de la sesión, la abra cuando la abra.
   --------------------------------------------------------------------------
   Es la que abre el aviso al teléfono. Se le muestra también si ya contestó, si el pedido se cerró
   o si su respuesta se descartó, para que vea en qué quedó. Lleva la fecha, el horario y la zona
   del turno de guardia, y nada del Paciente.

   Con el trabajo de la Prestadora, por lo mismo que la lista: el consultado no está en ese turno de
   guardia. A su propia consulta la acota el filtro por el Asistente de la sesión ya verificada; la
   de otro contesta igual que una que no existe. */
appAsistentesRouter.get('/consultas-de-relevo/:id', requiereRolAsistente, exigirFuncion(claveDeFuncion('directa.relevo_automatico')), async (req, res) => {
  const { prestadoraId, asistenteId } = req.usuarioAsistente;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id)) {
    return responderError(res, new ErrorConMotivo('no_encontrado', 'consulta de relevo con identificador mal formado'));
  }
  let consulta;
  try {
    consulta = await enLaPrestadora(prestadoraId, 'ver una consulta de relevo del Asistente', async (db) => {
      const { data: fila, error } = await db
        .from('consultas_de_relevo')
        .select('id, incidente_id, respuesta, minutos_que_indica, descartada_at')
        .eq('prestadora_id', prestadoraId)
        .eq('asistente_id', asistenteId)
        .eq('id', req.params.id)
        .maybeSingle();
      if (error) throw error;
      if (!fila) return null;

      const { data: incidente, error: errorIncidente } = await db
        .from('incidentes_relevo')
        .select('turno_guardia_entrante_id, resuelto_at')
        .eq('prestadora_id', prestadoraId)
        .eq('id', fila.incidente_id)
        .maybeSingle();
      if (errorIncidente) throw errorIncidente;
      if (!incidente) return null;

      const { data: turno_guardia, error: errorTurnoGuardia } = await db
        .from('turnos_guardia')
        .select('id, fecha, hora_inicio, hora_fin, paciente_id')
        .eq('prestadora_id', prestadoraId)
        .eq('id', incidente.turno_guardia_entrante_id)
        .maybeSingle();
      if (errorTurnoGuardia) throw errorTurnoGuardia;
      if (!turno_guardia) return null;

      return {
        id: fila.id,
        fecha: turno_guardia.fecha,
        hora_inicio: turno_guardia.hora_inicio,
        hora_fin: turno_guardia.hora_fin,
        zona: await zonaDelTurnoGuardia(db, prestadoraId, turno_guardia),
        respuesta: fila.respuesta ?? null,
        minutos: fila.minutos_que_indica ?? null,
        cerrada: Boolean(incidente.resuelto_at || fila.descartada_at),
        descartada_at: fila.descartada_at ?? null,
      };
    });
  } catch (e) {
    return responderError(res, e);
  }
  if (!consulta) return responderError(res, new ErrorConMotivo('no_encontrado', 'consulta de relevo ajena o inexistente'));
  res.json(consulta);
});

// Por qué una consulta ya no se puede contestar, o `null` si todavía se puede.
function motivoDeNoContestar(consulta) {
  if (!consulta) return new ErrorConMotivo('no_encontrado', 'consulta de relevo ajena o inexistente');
  if (consulta.descartada_at) return new ErrorConMotivo('ya_cerrada', 'consulta de relevo descartada');
  if (consulta.respuesta) return new ErrorConMotivo('ya_resuelta', 'consulta de relevo ya contestada');
  return null;
}

/* Contesta una consulta de relevo: si puede y, si puede, en cuántos minutos llega.
   --------------------------------------------------------------------------
   La respuesta la escribe la persona con su propia credencial: la base le deja contestar sólo la
   suya, una vez, y mientras el pedido esté abierto, y la hora de la respuesta la pone la base.

   Si puede y mandó dónde está, se calcula además cuánto tardaría según el GPS, para que quien
   coordina compare lo que dice con lo que da la distancia. Ese número lo escribe el trabajo de la
   Prestadora y no la persona —si lo pudiera escribir ella, la comparación no compararía nada—. El
   punto se usa sólo si su consentimiento de seguimiento está vigente, y no se guarda: se guardan
   minutos. Si el cálculo falla, la respuesta ya quedó. */
appAsistentesRouter.post('/consultas-de-relevo/:id/respuesta', requiereRolAsistente, exigirFuncion(claveDeFuncion('directa.relevo_automatico')), async (req, res) => {
  const { prestadoraId, asistenteId } = req.usuarioAsistente;
  const { respuesta, lat, lng } = req.body ?? {};
  const minutos = req.body?.minutos ?? null;
  if (!respuestaValida({ respuesta, minutos })) {
    return responderError(res, new ErrorConMotivo('faltan_datos', 'respuesta de relevo mal armada'));
  }

  const db = clienteDelPedido(req);
  const leerLaConsulta = () => db
    .from('consultas_de_relevo')
    .select('id, incidente_id, respuesta, descartada_at')
    .eq('id', req.params.id)
    .eq('asistente_id', asistenteId)
    .maybeSingle();
  const { data: consulta, error: errorConsulta } = await leerLaConsulta();
  if (errorConsulta) return responderError(res, errorConsulta);
  const noSePuede = motivoDeNoContestar(consulta);
  if (noSePuede) return responderError(res, noSePuede);

  const { data: contestada, error } = await db
    .from('consultas_de_relevo')
    .update({ respuesta, minutos_que_indica: respuesta === 'disponible' ? minutos : null })
    .eq('id', consulta.id)
    .is('respuesta', null)
    .select('id');
  if (error) return responderError(res, error);
  // Sin fila tocada, algo cambió desde la lectura o la política no la dejó pasar: se mira qué fue.
  if (!contestada?.length) {
    const { data: ahora, error: errorAhora } = await leerLaConsulta();
    if (errorAhora) return responderError(res, errorAhora);
    const queCambio = motivoDeNoContestar(ahora);
    if (queCambio) return responderError(res, queCambio);
    try {
      const incidente = await enLaPrestadora(prestadoraId, 'por qué no se pudo contestar la consulta de relevo', async (dbTrabajo) => {
        const { data, error: errorIncidente } = await dbTrabajo
          .from('incidentes_relevo')
          .select('resuelto_at')
          .eq('prestadora_id', prestadoraId)
          .eq('id', consulta.incidente_id)
          .maybeSingle();
        if (errorIncidente) throw errorIncidente;
        return data;
      });
      if (!incidente || incidente.resuelto_at) throw new ErrorConMotivo('ya_cerrada', 'el pedido de relevo ya se cerró');
      throw new Error('la base no dejó contestar una consulta de relevo abierta');
    } catch (e) {
      return responderError(res, e);
    }
  }

  if (respuesta === 'disponible' && typeof lat === 'number' && typeof lng === 'number'
      && await puedeRegistrarUbicacion(asistenteId, prestadoraId)) {
    try {
      await enLaPrestadora(prestadoraId, 'minutos por GPS de la respuesta al relevo', async (dbTrabajo) => {
        const { data: incidente, error: errorIncidente } = await dbTrabajo
          .from('incidentes_relevo')
          .select('turno_guardia_entrante_id')
          .eq('prestadora_id', prestadoraId)
          .eq('id', consulta.incidente_id)
          .maybeSingle();
        if (errorIncidente) throw errorIncidente;
        if (!incidente) return;
        const { data: turno_guardia, error: errorTurnoGuardia } = await dbTrabajo
          .from('turnos_guardia')
          .select('id, fecha, paciente_id')
          .eq('prestadora_id', prestadoraId)
          .eq('id', incidente.turno_guardia_entrante_id)
          .maybeSingle();
        if (errorTurnoGuardia) throw errorTurnoGuardia;
        if (!turno_guardia) return;
        const porGps = await minutosPorGps(dbTrabajo, prestadoraId, turno_guardia, lat, lng);
        if (porGps == null) return;
        const { error: errorGps } = await dbTrabajo
          .from('consultas_de_relevo')
          .update({ minutos_por_gps: porGps })
          .eq('prestadora_id', prestadoraId)
          .eq('id', consulta.id);
        if (errorGps) throw errorGps;
      });
    } catch (e) {
      console.error('Error calculando los minutos por GPS de una respuesta al relevo:', e.message);
    }
  }

  // La convocatoria sigue: con un «sí», se le avisa a quien coordina y se detiene; con un «no», pasa
  // al próximo de la lista. Si falla, la respuesta ya quedó y la revisión programada la retoma.
  try {
    await alContestar({ prestadoraId, consultaId: consulta.id, incidenteId: consulta.incidente_id, respuesta });
  } catch (e) {
    console.error('Error siguiendo la convocatoria después de una respuesta al relevo:', e?.message);
  }

  res.json({ ok: true });
});

/* Los turnos fijos que este Asistente cubre por la ausencia de otro.
   --------------------------------------------------------------------------
   Quien coordina le asigna a alguien el turno fijo de un ausente por toda la ausencia
   (`utils/coberturaDeAusencia.js`), y una vez que la aceptó, acá lo ve, y si no puede hacerlo lo dice: esos turnos de guardia
   vuelven a quedar sin sustituto desde hoy y a quien coordina le llega el aviso. Lo que ya hizo o
   ya empezó no se toca.

   Con el trabajo de la Prestadora, porque el Asistente no tiene permiso sobre las coberturas. La
   base lo acota a su Prestadora; a sus propias coberturas lo acota el filtro por el sustituto,
   que sale de la sesión ya verificada. */
appAsistentesRouter.get('/coberturas', requiereRolAsistente, exigirFuncion(claveDeFuncion('directa.ausencias')), async (req, res) => {
  const { prestadoraId, asistenteId } = req.usuarioAsistente;
  let data;
  // El día de hoy, en la zona horaria de la Prestadora y leído con la sesión de quien pide.
  let hoy;
  try {
    hoy = await hoyEnLaPrestadora(clienteDelPedido(req), prestadoraId);
    data = await enLaPrestadora(prestadoraId, 'ver las coberturas del Asistente', async (db) => {
      const { data: filas, error } = await db
        .from('coberturas_de_ausencia')
        .select('id, series_turnos_guardia(dias_semana, hora_inicio, hora_fin), ausencias(fecha_inicio, fecha_fin, fecha_vuelta_real)')
        .eq('asistente_sustituto_id', asistenteId)
        .is('objetada_at', null)
        .not('aceptada_at', 'is', null);
      if (error) throw error;
      return filas;
    });
  } catch (e) {
    return responderError(res, e);
  }

  const coberturas = (data ?? [])
    .filter((c) => c.ausencias && (!c.ausencias.fecha_vuelta_real || c.ausencias.fecha_vuelta_real > hoy))
    .map((c) => ({
      id: c.id,
      desde: c.ausencias.fecha_inicio,
      hasta: c.ausencias.fecha_fin,
      dias_semana: c.series_turnos_guardia?.dias_semana ?? [],
      hora_inicio: c.series_turnos_guardia?.hora_inicio ?? null,
      hora_fin: c.series_turnos_guardia?.hora_fin ?? null,
    }));
  res.json({ coberturas });
});

appAsistentesRouter.post('/coberturas/:id/objecion', requiereRolAsistente, exigirFuncion(claveDeFuncion('directa.ausencias')), async (req, res) => {
  const { prestadoraId, asistenteId } = req.usuarioAsistente;
  let resultado;
  try {
    // Desde hoy de la Prestadora, en su zona horaria y leído con la sesión de quien pide.
    const hoy = await hoyEnLaPrestadora(clienteDelPedido(req), prestadoraId);
    resultado = await enLaPrestadora(prestadoraId, 'objetar la cobertura', async (db) => {
      const { data: cobertura, error } = await db
        .from('coberturas_de_ausencia')
        .select('id, prestadora_id, objetada_at, ausencias(asistente_id)')
        .eq('id', req.params.id)
        .eq('asistente_sustituto_id', asistenteId)
        .maybeSingle();
      if (error) throw error;
      if (!cobertura) throw new ErrorConMotivo('no_encontrado', 'cobertura ajena o inexistente');
      if (cobertura.objetada_at) return 'ya_objetada';

      const { error: errorMarca } = await db
        .from('coberturas_de_ausencia')
        .update({ objetada_at: new Date().toISOString() })
        .eq('id', cobertura.id);
      if (errorMarca) throw errorMarca;

      await devolverAlTitular({
        db,
        cobertura,
        titularId: cobertura.ausencias.asistente_id,
        desde: hoy,
      });
      return 'objetada';
    });
  } catch (e) {
    return responderError(res, e);
  }
  if (resultado === 'ya_objetada') return res.json({ ok: true });

  // Guardado primero, avisado después: si el envío falla, la objeción ya quedó.
  try {
    const nombre = await nombreDeAsistente(clienteDelPedido(req), asistenteId);
    const idioma = await idiomaDeLaPrestadora(clienteDelPedido(req), prestadoraId);
    await notificarCoordinador({
      evento: 'cobertura_objetada',
      prestadoraId,
      ...mensajeDelSistema('cobertura_objetada', idioma, { nombre }),
    });
  } catch (e) {
    console.error('Error avisando al Coordinador de una cobertura objetada:', e.message);
  }

  res.json({ ok: true });
});

/* El descanso adentro del turno de guardia.
   --------------------------------------------------------------------------
   En un turno de guardia de 24, 48 o 72 horas la Asistente descansa en el domicilio, generalmente de
   noche, cuando el Paciente duerme, SIN DEJAR DE ESTAR DISPONIBLE. Estas dos rutas son las que
   dejan constancia de ese rato.

   LO QUE ESTO NO HACE, Y NO ES UN OLVIDO. No descuenta horas —el turno de guardia se paga por lo que dura
   y ninguna cuenta mira esta tabla—, no cierra ni interrumpe el turno de guardia, y no marca ninguna
   ausencia. Quien está disponible está trabajando.

   NO SE LE AVISA A NADIE. Descansar de noche en un turno largo es lo normal, no un incidente. Un
   mensaje al Coordinador por cada descanso convertiría lo corriente en algo que hay que
   justificar.

   NO HAY TOPE NI HORARIO PERMITIDO. Cuánto y cuándo sale de cómo viene el servicio ese día, no de
   un número fijado de antemano (decisión del Desarrollador).

   Las dos van enteras con la credencial de quien pide: la base le deja empezar, ver y terminar
   sólo los descansos de sus propios turnos de guardia. */
appAsistentesRouter.post('/turnos-guardia/:id/descanso/empezar', requiereRolAsistente, exigirFuncion(claveDeFuncion('directa.habilitado')), async (req, res) => {
  const db = clienteDelPedido(req);
  const turno_guardia = await turnoGuardiaDelAsistente(db, req.params.id, req.usuarioAsistente);
  if (!turno_guardia) {
    return res.status(404).json({ error: 'Turno de guardia no encontrado' });
  }

  // Mismo criterio que el aviso de emergencia: se acepta el momento del teléfono, sólo hacia atrás.
  const inicioAt = horaDelHecho(req.body?.ocurrido_at);

  // Y el mismo reconocimiento del reenvío: en un turno de guardia de 72 horas se descansa más de una vez,
  // así que dos filas iguales pueden ser dos descansos de verdad. Lo que dice que es el mismo es
  // el identificador que puso el teléfono.
  const clienteUuid = identificadorDelTelefono(req.body);
  const yaEstaba = await filaDeEsteMensaje({
    db,
    tabla: 'descansos_turno_guardia',
    prestadoraId: turno_guardia.prestadora_id,
    turnoGuardiaId: turno_guardia.id,
    clienteUuid,
    campos: 'id, inicio_at',
  });
  if (yaEstaba) {
    return res.json({ ok: true, yaRegistrado: true, descanso: yaEstaba });
  }

  const { data: descanso, error } = await db
    .from('descansos_turno_guardia')
    .insert({
      prestadora_id: turno_guardia.prestadora_id,
      turno_guardia_id: turno_guardia.id,
      registrado_por: req.usuarioAsistente.id,
      inicio_at: inicioAt,
      cliente_uuid: clienteUuid,
      nota: typeof req.body?.nota === 'string' ? req.body.nota.trim().slice(0, 2000) || null : null,
    })
    .select('id, inicio_at')
    .maybeSingle();

  if (error) {
    return responderError(res, error);
  }

  res.json({ ok: true, descanso });
});

appAsistentesRouter.post('/turnos-guardia/:id/descanso/terminar', requiereRolAsistente, exigirFuncion(claveDeFuncion('directa.habilitado')), async (req, res) => {
  const db = clienteDelPedido(req);
  const turno_guardia = await turnoGuardiaDelAsistente(db, req.params.id, req.usuarioAsistente);
  if (!turno_guardia) {
    return res.status(404).json({ error: 'Turno de guardia no encontrado' });
  }

  const finAt = horaDelHecho(req.body?.ocurrido_at);

  /* El cierre tiene su propio identificador, y se mira antes que nada: el reenvío de un cierre que
     ya llegó encuentra el descanso cerrado y sin él saldría por el 404 de más abajo, diciéndole a
     quien cerró su descanso que no había ninguno abierto. */
  const clienteUuid = identificadorDelTelefono(req.body);
  const yaCerrado = await filaDeEsteMensaje({
    db,
    tabla: 'descansos_turno_guardia',
    prestadoraId: turno_guardia.prestadora_id,
    turnoGuardiaId: turno_guardia.id,
    clienteUuid,
    columna: 'cliente_uuid_fin',
    campos: 'id, fin_at',
  });
  if (yaCerrado) {
    return res.json({ ok: true, yaRegistrado: true, finAt: yaCerrado.fin_at });
  }

  const { data: abierto, error: errorAbierto } = await db
    .from('descansos_turno_guardia')
    .select('id, inicio_at')
    .eq('prestadora_id', turno_guardia.prestadora_id)
    .eq('turno_guardia_id', turno_guardia.id)
    .is('fin_at', null)
    .maybeSingle();
  if (errorAbierto) return responderError(res, errorAbierto);

  if (!abierto) {
    return res.status(404).json({ error: 'No hay un descanso abierto' });
  }

  // Un momento del teléfono anterior al inicio dejaría la fila fuera de la restricción de la base
  // y el error saldría como falla del sistema. Ante un reloj que no cierra, vale el de acá.
  const fin = finAt > abierto.inicio_at ? finAt : new Date().toISOString();

  const { error } = await db
    .from('descansos_turno_guardia')
    .update({ fin_at: fin, cliente_uuid_fin: clienteUuid })
    .eq('id', abierto.id)
    .eq('prestadora_id', turno_guardia.prestadora_id);

  if (error) {
    return responderError(res, error);
  }

  res.json({ ok: true, finAt: fin });
});

// ============================================================================
// La presencia durante el turno de guardia y la Salida con el Paciente
// ============================================================================

/* Un turno de guardia en curso: llegada marcada, salida no. Fuera de ahí no hay presencia que
   controlar ni salida que avisar. */
function estaEnCurso(turno_guardia) {
  return turno_guardia?.estado === 'activa' && Boolean(turno_guardia.checkin_at) && !turno_guardia.checkout_at;
}

/* Dentro o fuera del domicilio, contra el más cercano de los Pacientes del turno de guardia y con
   la tolerancia de la Prestadora. `null` cuando no hay con qué medir: eso no es estar fuera. */
async function dentroDelDomicilio(db, turno_guardia, lat, lng) {
  let pacientes = await pacientesDeTurnoGuardia(db, turno_guardia.prestadora_id, turno_guardia, `id, cliente_id, ${FICHA_UBICACION}`);
  pacientes = await pacientesConDomicilioDelDia(db, turno_guardia, pacientes);
  const metros = pacientes
    .filter((p) => p.lat != null && p.lng != null)
    .map((p) => Math.round(distanciaMetros(lat, lng, p.lat, p.lng)));
  if (metros.length === 0) return null;
  const { data: config, error } = await db
    .from('configuracion_ausencia_automatica')
    .select('metros_tolerancia_checkin')
    .maybeSingle();
  if (error) throw error;
  return llegoAlDomicilio(Math.min(...metros), config);
}

/* La señal de la aplicación abierta, cada minuto, y la ubicación, cada tantos minutos como diga la
   Prestadora. De la ubicación queda dentro o fuera y la hora; las coordenadas se borran al cerrar
   el turno de guardia. Sin coordenadas, la señal vale igual. */
appAsistentesRouter.post('/turnos-guardia/:id/senal-de-presencia', requiereRolAsistente, exigirFuncion(claveDeFuncion('directa.habilitado')), async (req, res) => {
  const db = clienteDelPedido(req);
  const turno_guardia = await turnoGuardiaDelAsistente(db, req.params.id, req.usuarioAsistente);
  if (!estaEnCurso(turno_guardia)) {
    return res.status(404).json({ error: 'Turno de guardia no encontrado' });
  }

  const lat = Number(req.body?.lat);
  const lng = Number(req.body?.lng);
  // La señal es del turno de guardia; la ubicación, sólo si la Prestadora la tiene contratada.
  // Sin eso, las coordenadas que mande el teléfono no se miran.
  const conCoordenadas = req.body?.lat != null && req.body?.lng != null && Number.isFinite(lat) && Number.isFinite(lng)
    && (await funcionHabilitada(req, claveDeFuncion('directa.ubicacion')));

  try {
    let dentro = null;
    let conConsentimiento = false;
    if (conCoordenadas) {
      const aceptaron = await aceptaronLaUbicacionEnElTurno(db, turno_guardia.prestadora_id, [turno_guardia.asistente_id]);
      conConsentimiento = aceptaron.has(turno_guardia.asistente_id);
      if (conConsentimiento) dentro = await dentroDelDomicilio(db, turno_guardia, lat, lng);
    }
    const ubicacionRegistrada = await anotarLaSenal({
      prestadoraId: turno_guardia.prestadora_id,
      turnoGuardiaId: turno_guardia.id,
      dentro,
      lat: dentro === null ? null : lat,
      lng: dentro === null ? null : lng,
      conConsentimiento,
    });
    res.json({ ok: true, ubicacionRegistrada });
  } catch (e) {
    return responderError(res, e);
  }
});

appAsistentesRouter.post('/turnos-guardia/:id/salida-con-el-paciente/empezar', requiereRolAsistente, exigirFuncion(claveDeFuncion('directa.salida_con_el_paciente')), async (req, res) => {
  const db = clienteDelPedido(req);
  const turno_guardia = await turnoGuardiaDelAsistente(db, req.params.id, req.usuarioAsistente);
  if (!estaEnCurso(turno_guardia)) {
    return res.status(404).json({ error: 'Turno de guardia no encontrado' });
  }

  const clienteUuid = identificadorDelTelefono(req.body);
  const yaEstaba = await filaDeEsteMensaje({
    db,
    tabla: 'salidas_con_el_paciente',
    prestadoraId: turno_guardia.prestadora_id,
    turnoGuardiaId: turno_guardia.id,
    clienteUuid,
    campos: 'id, empezada_at, motivo_clave',
  });
  if (yaEstaba) {
    return res.json({ ok: true, yaRegistrado: true, salida: yaEstaba });
  }

  const motivoClave = typeof req.body?.motivo_clave === 'string' ? req.body.motivo_clave.trim() : '';
  let motivos;
  try {
    motivos = await motivosDeSalida(db, turno_guardia.prestadora_id, 'es-AR');
  } catch (e) {
    return responderError(res, e);
  }
  if (!motivos.some((m) => m.clave === motivoClave)) {
    return res.status(400).json({ error: 'Motivo de salida no válido' });
  }

  // Una salida abierta por otro camino no se duplica: el Asistente ya está afuera con el Paciente.
  const { data: abierta, error: errorAbierta } = await db
    .from('salidas_con_el_paciente')
    .select('id, empezada_at, motivo_clave')
    .eq('prestadora_id', turno_guardia.prestadora_id)
    .eq('turno_guardia_id', turno_guardia.id)
    .is('terminada_at', null)
    .maybeSingle();
  if (errorAbierta) return responderError(res, errorAbierta);
  if (abierta) {
    return res.json({ ok: true, yaRegistrado: true, salida: abierta });
  }

  const { data: salida, error } = await db
    .from('salidas_con_el_paciente')
    .insert({
      prestadora_id: turno_guardia.prestadora_id,
      turno_guardia_id: turno_guardia.id,
      registrado_por: req.usuarioAsistente.id,
      motivo_clave: motivoClave,
      empezada_at: horaDelHecho(req.body?.ocurrido_at),
      cliente_uuid: clienteUuid,
    })
    .select('id, empezada_at, motivo_clave')
    .maybeSingle();
  if (error) {
    return responderError(res, error);
  }

  await resolverLaAlarmaDelTurno(turno_guardia.prestadora_id, turno_guardia.id, CLASES_DE_ALARMA.FUERA_SIN_AVISO);
  await avisarAlClienteDeLaSalida({ prestadoraId: turno_guardia.prestadora_id, turnoGuardia: turno_guardia, motivoClave });
  res.json({ ok: true, salida });
});

appAsistentesRouter.post('/turnos-guardia/:id/salida-con-el-paciente/terminar', requiereRolAsistente, exigirFuncion(claveDeFuncion('directa.salida_con_el_paciente')), async (req, res) => {
  const db = clienteDelPedido(req);
  const turno_guardia = await turnoGuardiaDelAsistente(db, req.params.id, req.usuarioAsistente);
  if (!turno_guardia) {
    return res.status(404).json({ error: 'Turno de guardia no encontrado' });
  }

  const finAt = horaDelHecho(req.body?.ocurrido_at);

  // El reenvío de una vuelta que ya llegó encuentra la salida cerrada: se lo reconoce antes.
  const clienteUuid = identificadorDelTelefono(req.body);
  const yaCerrada = await filaDeEsteMensaje({
    db,
    tabla: 'salidas_con_el_paciente',
    prestadoraId: turno_guardia.prestadora_id,
    turnoGuardiaId: turno_guardia.id,
    clienteUuid,
    columna: 'cliente_uuid_fin',
    campos: 'id, terminada_at',
  });
  if (yaCerrada) {
    return res.json({ ok: true, yaRegistrado: true, terminadaAt: yaCerrada.terminada_at });
  }

  const { data: abierta, error: errorAbierta } = await db
    .from('salidas_con_el_paciente')
    .select('id, empezada_at')
    .eq('prestadora_id', turno_guardia.prestadora_id)
    .eq('turno_guardia_id', turno_guardia.id)
    .is('terminada_at', null)
    .maybeSingle();
  if (errorAbierta) return responderError(res, errorAbierta);
  if (!abierta) {
    return res.status(404).json({ error: 'No hay una salida abierta' });
  }

  // Un reloj del teléfono anterior a la salida rompería la restricción de la base: vale el de acá.
  const fin = new Date(finAt) >= new Date(abierta.empezada_at) ? finAt : new Date().toISOString();

  const { error } = await db
    .from('salidas_con_el_paciente')
    .update({ terminada_at: fin, cliente_uuid_fin: clienteUuid })
    .eq('id', abierta.id)
    .eq('prestadora_id', turno_guardia.prestadora_id);
  if (error) {
    return responderError(res, error);
  }

  await resolverLaAlarmaDelTurno(turno_guardia.prestadora_id, turno_guardia.id, CLASES_DE_ALARMA.SALIDA_EXCEDIDA);
  await avisarAlClienteDeLaSalida({ prestadoraId: turno_guardia.prestadora_id, turnoGuardia: turno_guardia, vuelta: true });
  res.json({ ok: true, terminadaAt: fin });
});

// ============================================================================
// Reporte Diario — estructurar (IA Nivel 1, no persiste todavía)
// ============================================================================

appAsistentesRouter.post('/turnos-guardia/:id/reporte/estructurar', requiereRolAsistente, exigirFuncion(claveDeFuncion('directa.reporte_por_voz')), exigeVisible('asistente_relato_con_ia'), async (req, res) => {
  const { textoLibre } = req.body;
  if (!textoLibre || typeof textoLibre !== 'string') {
    return res.status(400).json({ error: 'Falta el texto del reporte' });
  }

  const turno_guardia = await turnoGuardiaDelAsistente(clienteDelPedido(req), req.params.id, req.usuarioAsistente);
  if (!turno_guardia) {
    return res.status(404).json({ error: 'Turno de guardia no encontrado' });
  }

  try {
    const estructurado = await estructurarReporteIA(textoLibre, req.usuarioAsistente.prestadoraId);
    res.json({ estructurado });
  } catch (error) {
    // El detalle queda en el registro del servidor y no sale hacia afuera: de acá puede venir
    // el mensaje crudo del proveedor de IA. Lo que ve el teléfono es qué hacer ahora.
    console.error('Error estructurando el reporte con IA:', error.message);
    res.status(500).json({ error: 'No se pudo estructurar el reporte con IA — hace falta completar los campos a mano' });
  }
});

// Foto opcional del reporte, subida antes de confirmar.
appAsistentesRouter.post(
  '/turnos-guardia/:id/reporte/foto',
  requiereRolAsistente,
  exigirFuncion(claveDeFuncion('directa.reporte_con_foto')),
  exigeVisible('asistente_foto_en_el_reporte'),
  upload.single('foto'),
  manejarErrorMulter,
  async (req, res) => {
    if (!req.file) {
      return res.status(400).json({ error: 'Falta la foto' });
    }
    const turno_guardia = await turnoGuardiaDelAsistente(clienteDelPedido(req), req.params.id, req.usuarioAsistente);
    if (!turno_guardia) {
      return res.status(404).json({ error: 'Turno de guardia no encontrado' });
    }

    const extension = req.file.mimetype === 'image/png' ? 'png' : 'jpg';
    const ruta = `${turno_guardia.prestadora_id}/${turno_guardia.id}/${Date.now()}.${extension}`;

    // La ruta ya lleva el momento, así que nunca pisa una foto anterior.
    const { error } = await clienteDelPedido(req).storage
      .from('reportes-fotos')
      .upload(ruta, req.file.buffer, { contentType: req.file.mimetype, upsert: false });
    if (error) {
      return responderError(res, error);
    }

    res.json({ fotoUrl: ruta });
  }
);

// Confirmar y enviar: persiste el reporte (ya revisado por el Asistente) y avisa al Cliente.
//
// Hasta el 2026-08-06 este mismo endpoint hacía además el check-out y pasaba el turno de guardia a
// 'completada'. Se separó (tarea 66a, pendiente #113) porque el cierre de guardia no tenía
// botón propio en ningún lado: terminaba siendo un efecto secundario invisible de mandar el
// reporte, y el pase de guardia por QR necesita que cerrar sea un acto con entidad propia.
// El orden de negocio no cambió: sigue sin poder cerrarse un turno de guardia sin reporte — eso ahora
// lo valida POST /turnos-guardia/:id/checkout.
// Nunca hace fallar el reporte, que ya quedó guardado: si algo falla, queda en el registro del
// servidor y el reintento del envío lo vuelve a intentar.
async function completarElTurnoGuardiaQueEsperabaElReporte(turno_guardia) {
  if (turno_guardia.estado !== ESTADO_SALIDA_SIN_REPORTE) return;
  try {
    await completarSiLlegoElReporte(turno_guardia);
  } catch (err) {
    console.error('Error completando el turno de guardia que esperaba el Reporte:', err.message);
  }
}

appAsistentesRouter.post('/turnos-guardia/:id/reporte/confirmar', requiereRolAsistente, exigirFuncion(claveDeFuncion('directa.habilitado')), async (req, res) => {
  const { pacienteId, textoLibre, alimentacion, medicacion, signosVitales, estadoAnimo, incidentes, observaciones, fotoUrl, pasoPorLaIa } = req.body;

  const db = clienteDelPedido(req);
  const turno_guardia = await turnoGuardiaDelAsistente(db, req.params.id, req.usuarioAsistente);
  if (!turno_guardia) {
    return res.status(404).json({ error: 'Turno de guardia no encontrado' });
  }
  if (!turno_guardia.checkin_at) {
    return res.status(400).json({ error: 'No se puede cargar el reporte sin check-in previo' });
  }

  // De quién habla este reporte. Cuando el turno cubre a una sola persona no hace falta
  // decirlo —es esa— y así las versiones de la aplicación que todavía no lo mandan siguen
  // funcionando. Cuando cubre a varias, no se adivina: escribir la comida y la medicación en
  // el reporte de la persona equivocada es un daño que después nadie encuentra.
  let pacientes;
  try {
    pacientes = await pacientesDeTurnoGuardia(db, turno_guardia.prestadora_id, turno_guardia, `id, ${FICHA_NOMBRE}`);
  } catch (e) {
    return responderError(res, e);
  }
  const paciente = pacienteId ? pacientes.find((p) => p.id === pacienteId) : pacientes.length === 1 ? pacientes[0] : null;
  // La base no deja sacar un Paciente de un turno de guardia con check-in, y la aplicación entra al reporte
  // por el Paciente. Llegar acá sin uno es un defecto, y se contesta como falla del sistema.
  if (!paciente) {
    return responderError(
      res,
      new Error(pacienteId ? 'Ese Paciente no está en este turno' : 'Falta decir de qué Paciente habla el reporte')
    );
  }

  let reportes;
  try {
    reportes = await reportesDelTurnoGuardia(db, turno_guardia.id);
  } catch (e) {
    return responderError(res, e);
  }
  if (reportes.some((r) => r.paciente_id === paciente.id)) {
    // yaRegistrado: true — mismo criterio que en /checkin (Fase 9, cliente offline). Antes
    // esta protección contra el envío duplicado la daba el guard de checkout_at; al separar
    // el cierre del reporte, la da la existencia del reporte mismo.
    await completarElTurnoGuardiaQueEsperabaElReporte(turno_guardia);
    return res.status(400).json({ error: `${paciente.nombre} ya tiene su Reporte cargado en este turno`, yaRegistrado: true });
  }

  // Lo que la Prestadora apagó tampoco se guarda, aunque venga en el pedido: la pantalla no lo
  // pidió, así que si llega es porque alguien lo mandó a mano. Guardarlo sería meter en la
  // historia clínica de un Paciente un dato que esa Prestadora decidió no tomar.
  const visibilidad = await visibilidadDelPedido(req);

  // Y de los signos, sólo los que este Asistente puede tomar de este Paciente: los de punción
  // sólo si su tipo los tiene habilitados, los demás sólo con la autorización aceptada.
  // Lo mismo con lo que la Prestadora no contrató: los signos vitales, la foto y el relato con IA.
  const [conSignosVitales, conFoto, conRelatoConIa] = await Promise.all([
    funcionHabilitada(req, claveDeFuncion('directa.signos_vitales')),
    funcionHabilitada(req, claveDeFuncion('directa.reporte_con_foto')),
    funcionHabilitada(req, claveDeFuncion('directa.reporte_por_voz')),
  ]);
  let signosQueGuarda = null;
  if (conSignosVitales && visibilidad.asistente_signos_vitales && signosVitales) {
    const { data: quienEs, error: errorQuienEs } = await db
      .from('asistentes')
      .select('tipo_asistente_id')
      .eq('id', req.usuarioAsistente.asistenteId)
      .maybeSingle();
    // Sin el tipo del Asistente no se sabe qué signos puede tomar: el Reporte no se guarda sin ellos.
    if (errorQuienEs) return responderError(res, errorQuienEs);
    const { tareas } = await tipoConSusTareas(quienEs?.tipo_asistente_id, turno_guardia.prestadora_id);
    const { signos } = await vitalesDelAsistente(paciente.id, turno_guardia.prestadora_id, tareas);
    signosQueGuarda = filtrarSignos(signosVitales, signos);
  }

  const { data: reporte, error: errorReporte } = await db
    .from('reportes')
    .insert({
      prestadora_id: turno_guardia.prestadora_id,
      turno_guardia_id: turno_guardia.id,
      paciente_id: paciente.id,
      texto_libre: textoLibre || null,
      alimentacion: alimentacion || null,
      medicacion: medicacion || [],
      signos_vitales: signosQueGuarda,
      estado_animo: estadoAnimo || null,
      incidentes: incidentes || null,
      observaciones: observaciones || null,
      foto_url: conFoto && visibilidad.asistente_foto_en_el_reporte ? fotoUrl || null : null,
      // Sólo si la IA armó los campos y la Prestadora la tiene encendida. Una versión de la
      // aplicación que no lo dice guarda falso: es mejor no afirmar que pasó por la IA.
      ia_procesado: Boolean(conRelatoConIa && visibilidad.asistente_relato_con_ia && pasoPorLaIa === true),
      confirmado_asistente: true,
    })
    .select('id')
    .single();
  if (errorReporte) {
    return responderError(res, errorReporte);
  }

  const { error: errorTurnoGuardia } = await db
    .from('turnos_guardia')
    .update({ push_reporte_enviado_at: new Date().toISOString() })
    .eq('id', turno_guardia.id);
  if (errorTurnoGuardia) {
    return responderError(res, errorTurnoGuardia);
  }

  // El Asistente salió sin el reporte y lo presenta ahora: si era el último que faltaba, el turno
  // de guardia queda completado y conserva la hora de salida.
  await completarElTurnoGuardiaQueEsperabaElReporte(turno_guardia);

  // El mensaje va al Cliente de este Paciente y a ningún otro: el reporte habla de él. Si el
  // turno cubre a dos hermanos, cada Cliente recibe el suyo cuando le toca, no el del otro.
  // El Reporte ya quedó guardado: si esto falla, queda en el registro y no se contesta que falló.
  const { data: datosPaciente, error: errorDatosPaciente } = await db
    .from('pacientes')
    .select('cliente_id')
    .eq('id', paciente.id)
    .maybeSingle();
  if (errorDatosPaciente) console.error('Error leyendo a quién avisarle del reporte:', errorDatosPaciente.message);
  // Lo que sigue corre después de contestar, así que entra con la credencial de esta Prestadora.
  if (datosPaciente?.cliente_id) {
    enLaPrestadora(turno_guardia.prestadora_id, 'aviso de reporte', async (dbTrabajo) => enviarPushCliente(turno_guardia.prestadora_id, datosPaciente.cliente_id, {
      ...mensajeDelSistema('reporte_disponible', await idiomaDeLaPrestadora(dbTrabajo, turno_guardia.prestadora_id), {
        paciente: paciente.nombre,
      }, turno_guardia.prestadora_id),
      url: `/pacientes/${paciente.id}/reportes/${reporte.id}`,
    })).catch((err) => console.error('Error enviando push de reporte a Cliente:', err.message));
  }

  // IA Nivel 2 — análisis inmediato si el texto libre contiene una palabra clave crítica
  // configurada por la Prestadora (docs/AI_PROMPTS.md:43-45 — nunca hardcodeada). Sin fila
  // configurada, no se dispara nada acá; el análisis nocturno sigue corriendo igual.
  // Sólo con las alertas de la IA contratadas.
  if (textoLibre && (await funcionHabilitada(req, claveDeFuncion('directa.alertas_de_la_ia')))) {
    enLaPrestadora(turno_guardia.prestadora_id, 'análisis inmediato', async (dbTrabajo) => {
      const { data: config, error: errorConfig } = await dbTrabajo
        .from('configuracion_alertas_ia')
        .select('palabras_clave')
        .maybeSingle();
      if (errorConfig) throw errorConfig;
      const palabrasClave = config?.palabras_clave || [];
      const textoNormalizado = textoLibre.toLowerCase();
      const contieneCritica = palabrasClave.some((palabra) => textoNormalizado.includes(String(palabra).toLowerCase()));
      if (contieneCritica) {
        // Se revisa a la persona de la que habla el reporte, y a nadie más. Antes había que
        // revisar a todos los del turno porque el texto no decía de quién hablaba; ahora lo
        // dice, y levantar una alerta sobre alguien que no era es ruido que le hace perder
        // confianza al Cliente en las alertas que sí importan.
        // La medicación vigente se mira con el día de hoy de la Prestadora, en su zona horaria y
        // leído con la sesión de quien pide.
        const hoy = await hoyEnLaPrestadora(clienteDelPedido(req), turno_guardia.prestadora_id);
        await analizarPaciente(paciente.id, turno_guardia.prestadora_id, hoy);
      }
    }).catch((err) => console.error('Error en análisis inmediato de IA Nivel 2:', err.message));
  }

  res.json({ ok: true, reporteId: reporte.id });
});

// ============================================================================
// Check-out — cerrar el turno de guardia. Acto con entidad propia desde el 2026-08-06 (tarea 66a):
// antes ocurría solo como efecto secundario de confirmar el Reporte Diario.
//
// La salida del Asistente desde la aplicación existe sólo con la comprobación con código QR. Sin
// ella, la salida la cierra quien coordina desde el Panel, y esta ruta contesta que la función no
// está contratada.
//
// Dos condiciones, en este orden, porque cada una dice algo distinto al Asistente:
//   1. sin check-in previo no hay nada que cerrar;
//   2. la salida queda siempre comprobada, con el código QR o con la autorización del
//      Coordinador. Sin ninguna de las dos el pedido se rechaza con `salida_sin_comprobar`, y el
//      pase de guardia se queda abierto para escanear o pedir autorización.
//
// El Reporte Diario no traba la salida. Si a algún Paciente todavía le queda el suyo, el turno
// queda en «Salida sin Reporte Diario» por el único camino del cierre
// (`utils/cierreDelTurnoGuardia.js`), igual que cuando lo cierra el relevo.
//
// Un turno de guardia que ya está cerrado —lo cerró la autorización de la salida desde el Panel,
// o la cola del teléfono manda dos veces lo mismo— contesta que sí con `yaRegistrado`.
// ============================================================================

appAsistentesRouter.post('/turnos-guardia/:id/checkout', requiereRolAsistente, exigirFuncion(claveDeFuncion('directa.habilitado')), topeDePedidos({ nombre: 'comprobacion_probar_codigo', soloSi: trajoUnCodigo }), async (req, res) => {
  const { lat, lng } = req.body || {};
  if (typeof lat !== 'number' || typeof lng !== 'number') {
    return res.status(400).json({ error: 'Faltan coordenadas GPS' });
  }
  // El código va junto con el GPS, nunca en lugar de él (decisión del Desarrollador, pendiente
  // #113): se junta además de lat/lng de arriba, no en cambio de ellas.
  const comprobacionPedida = datosDeComprobacion(req.body, 'checkout');

  const db = clienteDelPedido(req);
  const turno_guardia = await turnoGuardiaDelAsistente(db, req.params.id, req.usuarioAsistente);
  if (!turno_guardia) {
    return res.status(404).json({ error: 'Turno de guardia no encontrado' });
  }
  if (!turno_guardia.checkin_at) {
    return res.status(400).json({ error: 'No se puede cerrar un turno de guardia sin check-in previo', motivo: 'falta_checkin' });
  }
  if (turno_guardia.checkout_at) {
    // yaRegistrado: true — mismo criterio que en /checkin (Fase 9, cliente offline).
    return res.json({ ok: true, yaRegistrado: true });
  }

  // La comprobación de la salida se resuelve antes de cerrar, por el mismo motivo que en el
  // check-in: un código equivocado no cierra el turno de guardia. A diferencia de la llegada, la
  // salida no tiene el camino de «salgo igual con un motivo»: sin código ni autorización, no cierra.
  let comprobacion;
  try {
    // El código vale sólo para el turno de guardia de hoy, y «hoy» es el de la Prestadora: su
    // zona se lee con la conexión de quien pide.
    const zona = comprobacionPedida?.codigo
      ? await zonaDeLaPrestadora(clienteDelPedido(req), turno_guardia.prestadora_id)
      : null;
    comprobacion = await registrarComprobacion({
      turno_guardia, momento: 'checkout', lat, lng, comprobacion: comprobacionPedida, zona,
    });
  } catch (e) {
    return responderError(res, e);
  }

  // El cierre pasa por el único camino. Misma regla que en el check-in: la salida se marca
  // siempre, la coordenada solamente con el consentimiento de seguimiento vigente. Lo escribe el
  // trabajo de la Prestadora porque el Asistente no puede escribir el cierre con su sesión.
  const registraUbicacion = await puedeRegistrarUbicacion(turno_guardia.asistente_id, turno_guardia.prestadora_id);
  try {
    await enLaPrestadora(turno_guardia.prestadora_id, 'Salida del Asistente', (dbTrabajo) =>
      cerrarElTurnoGuardia(dbTrabajo, {
        turno_guardia,
        hora: new Date().toISOString(),
        lat: registraUbicacion ? lat : null,
        lng: registraUbicacion ? lng : null,
      }));
  } catch (e) {
    // Dos toques seguidos al botón, o la autorización del Panel que lo cerró en el medio: para
    // quien está del otro lado la salida ya está hecha.
    if (e?.motivo === 'turno_guardia_ya_cerrado') return res.json({ ok: true, yaRegistrado: true });
    return responderError(res, e);
  }

  res.json({ ok: true, comprobacion: comprobacion.estado });
});

// ============================================================================
// El pase de guardia (pendiente #113) — las tres rutas que lo sostienen
// ============================================================================

// El código que este Asistente muestra en su pantalla cuando es él el que se va y llega el
// relevo. Se pide de nuevo cada `segundos`, y cada pedido anula el anterior: eso es lo que hace
// que una foto de la pantalla no sirva un minuto después.
appAsistentesRouter.get('/codigo-de-presencia', requiereRolAsistente, exigirFuncion(claveDeFuncion('directa.habilitado')), async (req, res) => {
  try {
    const { codigo, segundos, expiraEn } = await codigoParaMostrar({
      prestadoraId: req.usuarioAsistente.prestadoraId,
      sujetoTipo: 'asistente',
      // El Legajo, porque del otro lado se lo compara contra `turnos_guardia.asistente_id`.
      sujetoId: req.usuarioAsistente.asistenteId,
    });
    res.json({ codigo, segundos, expiraEn });
  } catch (e) {
    responderError(res, e);
  }
});

// «No puedo leer el código QR.» El Asistente pide autorización y el pedido aparece en el Panel,
// con el lugar, la hora y el motivo. No marca nada: queda esperando a quien coordina.
appAsistentesRouter.post('/turnos-guardia/:id/comprobacion/pedido', requiereRolAsistente, exigirFuncion(claveDeFuncion('directa.habilitado')), topeDePedidos({ nombre: 'comprobacion_pedir_autorizacion' }), async (req, res) => {
  const { momento, lat, lng, motivo, detalle } = req.body || {};
  if (momento !== 'checkin' && momento !== 'checkout') {
    return res.status(400).json({ error: 'Momento inválido', motivo: 'faltan_datos' });
  }

  const turno_guardia = await turnoGuardiaDelAsistente(clienteDelPedido(req), req.params.id, req.usuarioAsistente);
  if (!turno_guardia) return res.status(404).json({ error: 'Turno de guardia no encontrado' });

  try {
    const pedido = await pedirAutorizacion({
      turno_guardia,
      momento,
      lat: typeof lat === 'number' ? lat : null,
      lng: typeof lng === 'number' ? lng : null,
      motivo: typeof motivo === 'string' ? motivo : null,
      detalle: typeof detalle === 'string' ? detalle : null,
    });
    res.json(pedido);
  } catch (e) {
    responderError(res, e);
  }
});

// En qué quedó ese pedido. La pantalla lo consulta mientras espera: cuando dice «comprobada», ya
// lo autorizaron y el teléfono marca solo.
appAsistentesRouter.get('/turnos-guardia/:id/comprobacion/:momento', requiereRolAsistente, exigirFuncion(claveDeFuncion('directa.habilitado')), async (req, res) => {
  const { momento } = req.params;
  if (momento !== 'checkin' && momento !== 'checkout') {
    return res.status(400).json({ error: 'Momento inválido', motivo: 'faltan_datos' });
  }

  const turno_guardia = await turnoGuardiaDelAsistente(clienteDelPedido(req), req.params.id, req.usuarioAsistente);
  if (!turno_guardia) return res.status(404).json({ error: 'Turno de guardia no encontrado' });

  const fila = await comprobacionDe({
    prestadoraId: turno_guardia.prestadora_id,
    turnoGuardiaId: turno_guardia.id,
    momento,
  });
  res.json({ estado: fila?.estado ?? null });
});

// El último punto del viaje al domicilio: desde «Salgo ahora» hasta escanear la entrada. Se
// guarda uno solo, que pisa al anterior, y el check-in lo borra. El Cliente lo lee vía Supabase
// Realtime, nunca por HTTP. Durante el turno de guardia esta ruta no escribe: lo del turno es otro
// registro, sin coordenadas.
appAsistentesRouter.patch('/turnos-guardia/:id/ubicacion', requiereRolAsistente, exigirFuncion(claveDeFuncion('directa.ubicacion')), async (req, res) => {
  const { lat, lng } = req.body || {};
  if (typeof lat !== 'number' || typeof lng !== 'number') {
    return res.status(400).json({ error: 'Faltan coordenadas GPS' });
  }

  const db = clienteDelPedido(req);
  const turno_guardia = await turnoGuardiaDelAsistente(db, req.params.id, req.usuarioAsistente);
  if (!turno_guardia || !turno_guardia.salida_checkin_at || turno_guardia.checkin_at) {
    return res.status(404).json({ error: 'Turno de guardia en viaje no encontrado' });
  }

  // El mapa en vivo es, literalmente, la ubicación de una persona: sin consentimiento vigente no
  // se guarda nada. No es un error —el turno de guardia sigue su curso y la aplicación no se traba—, así
  // que se contesta que sí y se avisa que la posición no quedó registrada.
  if (!(await puedeRegistrarUbicacion(turno_guardia.asistente_id, turno_guardia.prestadora_id))) {
    return res.json({ ok: true, ubicacion_registrada: false });
  }
  // El punto del viaje lo usan sólo el mapa y la llegada estimada. Sin ninguna de las dos
  // contratada no hay para qué guardar dónde está la persona, y se contesta igual que arriba.
  const [conMapa, conLlegadaEstimada] = await Promise.all([
    funcionHabilitada(req, claveDeFuncion('directa.mapa')),
    funcionHabilitada(req, claveDeFuncion('directa.llegada_estimada')),
  ]);
  if (!conMapa && !conLlegadaEstimada) {
    return res.json({ ok: true, ubicacion_registrada: false });
  }

  // Sólo mientras siga en viaje: si escaneó la entrada entre la lectura de arriba y esta línea,
  // el punto que el check-in acaba de borrar no tiene que volver. Y si no se escribió nada, se dice.
  const { data: marcada, error } = await db
    .from('turnos_guardia')
    .update({ ubicacion_actual_lat: lat, ubicacion_actual_lng: lng, ubicacion_actual_at: new Date().toISOString() })
    .eq('id', turno_guardia.id)
    .not('salida_checkin_at', 'is', null)
    .is('checkin_at', null)
    .select('id');
  if (error) {
    return responderError(res, error);
  }
  if (!marcada?.length) {
    return res.status(404).json({ error: 'Turno de guardia en viaje no encontrado' });
  }

  res.json({ ok: true, ubicacion_registrada: true });
});

// Reportes anteriores del mismo Paciente (botón "Ver reportes anteriores" en Turno de guardia Activo).
appAsistentesRouter.get('/pacientes/:id/reportes', requiereRolAsistente, exigeVisible('asistente_reportes_anteriores'), async (req, res) => {
  // Los reportes de otros Asistentes se leen sólo mientras tiene un turno de guardia en curso con este
  // Paciente, y sólo los del Servicio de ese turno de guardia: lo que anotaron en otro Servicio, o cuando
  // él ya no está ahí, no le hace falta para trabajar.
  const { data: enCurso, error: errorEnCurso } = await clienteDelPedido(req)
    .from('turno_guardia_pacientes')
    .select('turnos_guardia!inner(servicio_id)')
    .eq('prestadora_id', req.usuarioAsistente.prestadoraId)
    .eq('paciente_id', req.params.id)
    .eq('turnos_guardia.asistente_id', req.usuarioAsistente.asistenteId)
    .eq('turnos_guardia.estado', 'activa')
    .limit(1)
    .maybeSingle();
  if (errorEnCurso) return responderError(res, errorEnCurso);
  const servicioId = enCurso?.turnos_guardia?.servicio_id;
  if (!servicioId) {
    return res.status(403).json({ error: 'No tiene un turno de guardia en curso con este Paciente' });
  }
  // Los reportes se leen abajo con el trabajo de la Prestadora, que no pasa por la regla de salud:
  // se le pregunta antes, con su credencial.
  if (!(await alcanzaLaInformacionDeSalud(clienteDelPedido(req), req.params.id))) {
    return res.status(403).json({ error: 'No tiene acceso a la información de salud de este Paciente' });
  }

  // El reporte dice de quién habla, así que se piden directo. Antes había que buscar primero
  // todos los turnos que cubrieron a esta persona y después los reportes de esos turnos —una
  // vuelta que además traía los reportes de los otros Pacientes del mismo turno.
  //
  // Se piden la fecha y las observaciones, que es lo único que esta pantalla muestra. Hasta
  // hoy viajaban además el relato entero, la comida, la medicación, los signos vitales, el
  // ánimo, los incidentes y la foto: ocho datos de salud que llegaban al teléfono y que
  // ninguna pantalla dibujaba. Si alguna vez hace falta mostrar alguno, se agrega acá con su
  // interruptor, no se deja "por las dudas" (tarea 65).
  //
  // Con el trabajo de la Prestadora, porque de los turnos de guardia de otros Asistentes la base no le deja
  // ver ninguna, y con su acceso se perderían los reportes de los turnos que no fueron suyos. Que
  // atiende a este Paciente ya lo comprobó la base arriba, con su acceso.
  let data;
  try {
    data = await enLaPrestadora(req.usuarioAsistente.prestadoraId, 'reportes anteriores', async (dbTrabajo) => {
      const { data: filas, error } = await dbTrabajo
        .from('reportes')
        .select('id, observaciones, created_at, turnos_guardia!inner(fecha, servicio_id, asistente_id)')
        .eq('paciente_id', req.params.id)
        .eq('turnos_guardia.servicio_id', servicioId)
        .order('created_at', { ascending: false })
        .limit(30);
      if (error) throw error;
      // Cada Reporte con sus aclaraciones al pie, leídas con el mismo trabajo y por lo mismo.
      return conSusAclaraciones(dbTrabajo, filas);
    });
  } catch (e) {
    return responderError(res, e);
  }

  // Lo que se muestra de la salud de este Paciente queda anotado antes de salir. Si no se pudo
  // anotar, no se muestra.
  if (data?.length) {
    try {
      await anotarConsultaAHce(
        req.usuarioAsistente,
        {
          pacienteId: req.params.id,
          categorias: hayAclaraciones(data) ? ['reportes', 'aclaraciones_reporte'] : ['reportes'],
          origen: origenDelPedido(req),
        },
        { cliente: clienteDelPedido(req) },
      );
    } catch (e) {
      return responderError(res, e);
    }
  }

  // Quién presentó cada Reporte no sale: sólo si lo presentó él, que es quien puede aclararlo.
  res.json({
    reportes: (data ?? []).map(({ turnos_guardia: turno, ...reporte }) => ({
      ...reporte,
      turnos_guardia: { fecha: turno?.fecha, servicio_id: turno?.servicio_id },
      propio: turno?.asistente_id === req.usuarioAsistente.asistenteId,
    })),
  });
});

// ============================================================================
// Notificaciones push (Web Push API + VAPID)
// ============================================================================

appAsistentesRouter.post('/push/suscribir', requiereRolAsistente, async (req, res) => {
  const { endpoint, keys } = req.body || {};
  if (!endpoint || !keys?.p256dh || !keys?.auth) {
    return res.status(400).json({ error: 'Suscripción push incompleta' });
  }

  const { error } = await guardarSuscripcionPush({
    prestadoraId: req.usuarioAsistente.prestadoraId,
    rol: 'asistente',
    usuarioId: req.usuarioAsistente.asistenteId,
    endpoint,
    keys,
    userAgent: req.headers['user-agent'],
  });
  if (error) {
    return responderError(res, error);
  }

  res.json({ ok: true });
});

appAsistentesRouter.delete('/push/suscribir', requiereRolAsistente, async (req, res) => {
  const { endpoint } = req.body || {};
  if (!endpoint) {
    return res.status(400).json({ error: 'Falta el endpoint de la suscripción' });
  }

  // Va con la credencial de quien pide: la base sólo deja borrar las suscripciones de su propia
  // Legajo en la Prestadora donde entró.
  const { error } = await clienteDelPedido(req)
    .from('push_subscriptions')
    .delete()
    .eq('endpoint', endpoint)
    .eq('asistente_id', req.usuarioAsistente.asistenteId);
  if (error) {
    return responderError(res, error);
  }

  res.json({ ok: true });
});

// ============================================================================
// Descargo del Asistente ante una calificación (pendiente #85, mitigante de diseño no
// opcional del riesgo legal invertido en Match — docs/PRD_07_Modalidad_Match.md
// §5). Se carga una sola vez, nunca editable después (misma inmutabilidad que la propia
// calificación) — la policy `asistente_carga_su_descargo` ya bloquea un segundo intento por
// RLS, acá se valida antes también para devolver un mensaje legible.
// ============================================================================

appAsistentesRouter.get('/calificaciones', requiereRolAsistente, exigirFuncion(claveDeFuncion('calificaciones.habilitado')), async (req, res) => {
  // La base ya contesta sólo lo de su Prestadora. El filtro por Legajo va igual, porque dentro de
  // la Prestadora la base deja ver las calificaciones de todos.
  const { data, error } = await clienteDelPedido(req)
    .from('calificaciones_asistente')
    .select('id, estrellas, comentario, visible_publica, descargo_asistente, descargo_en, created_at')
    .eq('asistente_id', req.usuarioAsistente.asistenteId)
    .order('created_at', { ascending: false });
  if (error) return responderError(res, error);
  res.json({ calificaciones: data });
});

appAsistentesRouter.patch('/calificaciones/:id/descargo', requiereRolAsistente, exigirFuncion(claveDeFuncion('calificaciones.habilitado')), async (req, res) => {
  const { descargo } = req.body || {};
  // El `motivo` es lo que después le permite a la pantalla decir qué pasó en el idioma de quien
  // mira. Sin él, un 409 se lee como "ya existe un registro igual", que acá no significa nada.
  if (!descargo || !descargo.trim()) {
    return res.status(400).json({ error: 'Falta el texto del descargo', motivo: 'descargo_vacio' });
  }

  const db = clienteDelPedido(req);
  const { data: calificacion, error: errorCalificacion } = await db
    .from('calificaciones_asistente')
    .select('id, descargo_asistente')
    .eq('id', req.params.id)
    .eq('asistente_id', req.usuarioAsistente.asistenteId)
    .maybeSingle();
  if (errorCalificacion) return responderError(res, errorCalificacion);

  if (!calificacion) {
    return res.status(404).json({ error: 'Calificación no encontrada', motivo: 'calificacion_no_encontrada' });
  }
  if (calificacion.descargo_asistente) {
    return res.status(409).json({
      error: 'Ya hay un descargo cargado para esta calificación, no puede editarse',
      motivo: 'descargo_ya_cargado',
    });
  }

  // Acá se está guardando un texto que escribió una persona sobre una calificación que la
  // afecta, y que no puede volver a cargar. La base contesta que salió bien aunque no haya
  // encontrado la fila, así que se pide que devuelva la que tocó: si no volvió ninguna, el
  // descargo no quedó guardado y hay que decirlo, nunca contestar que sí.
  const { data: guardada, error } = await db
    .from('calificaciones_asistente')
    .update({ descargo_asistente: descargo.trim(), descargo_en: new Date().toISOString() })
    .eq('id', req.params.id)
    .eq('asistente_id', req.usuarioAsistente.asistenteId)
    .select('id');
  if (error) return responderError(res, error);
  if (!guardada?.length) {
    return res.status(404).json({
      error: 'No se encontró esa calificación, el descargo no quedó guardado',
      motivo: 'calificacion_no_encontrada',
    });
  }

  res.json({ ok: true });
});

// ============================================================================
// EL CHAT CON UN CLIENTE DE LA VIDRIERA
//
// LA OTRA PUNTA DEL MISMO HILO. Lo que el Cliente ve en su aplicación y lo que el Asistente ve
// en la suya es la misma conversación, y las dos entran por `utils/conversacionIntermediacion.js`.
// Ahí vive el tapado del dato de contacto, una vez y para los dos lados: tapando nada más lo que
// escribe el Asistente, el Cliente pondría su propio número y la llamada saldría igual.
//
// EL HILO LO ABRE EL CLIENTE. Acá no hay ninguna ruta que cree una conversación: el Asistente
// contesta las que le llegaron. Es la vidriera la que va en un solo sentido —el Cliente elige—,
// y una ruta para escribirle primero sería una puerta para escribirle a cualquiera.
// ============================================================================

/** El hilo que se pide, comprobando que sea suyo y de esta Prestadora. El que no existe y el
 *  ajeno contestan lo mismo. */
async function conversacionDelAsistente(db, req) {
  const { data, error } = await db
    .from('conversaciones_intermediacion')
    .select('id, prestadora_id, cliente_id, asistente_id, ultimo_mensaje_at, sala_videollamada, sala_abierta_at')
    .eq('id', req.params.id)
    .eq('asistente_id', req.usuarioAsistente.asistenteId)
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new ErrorConMotivo('no_encontrado');
  return data;
}

/** Corta el paso donde la Prestadora no ofrece la modalidad. */
async function exigeIntermediacion(req) {
  if (!(await ofreceIntermediacion(req.usuarioAsistente.prestadoraId))) {
    throw new ErrorConMotivo('intermediacion_no_habilitado');
  }
}

/** Cómo se llama el Cliente del otro lado. El nombre es de la persona, así que sale de la cuenta
 *  de la que cuelga ese Legajo. */
async function nombreDelCliente(clienteId, prestadoraId) {
  const cuentas = await cuentasDeLasFilas('clientes', [clienteId], 'nombre', prestadoraId);
  return cuentas.get(clienteId)?.nombre || '';
}

appAsistentesRouter.get('/intermediacion/conversaciones', requiereRolAsistente, async (req, res) => {
  try {
    await exigeIntermediacion(req);
    const db = clienteDelPedido(req);
    const { data, error } = await db
      .from('conversaciones_intermediacion')
      .select('id, cliente_id, ultimo_mensaje_at')
      .eq('asistente_id', req.usuarioAsistente.asistenteId)
      .order('ultimo_mensaje_at', { ascending: false, nullsFirst: false });
    if (error) return responderError(res, error);

    const hilos = data || [];
    // Los nombres y los mensajes sin leer, en una consulta cada cosa para toda la lista.
    const [personas, { data: sinLeer, error: errorSinLeer }] = await Promise.all([
      cuentasDeLasFilas('clientes', hilos.map((c) => c.cliente_id), 'nombre', req.usuarioAsistente.prestadoraId),
      hilos.length
        ? db
            .from('mensajes_intermediacion')
            .select('conversacion_id')
            .in('conversacion_id', hilos.map((c) => c.id))
            .eq('lado', 'cliente')
            .is('leido_at', null)
        : Promise.resolve({ data: [] }),
    ]);
    if (errorSinLeer) throw errorSinLeer;

    const nombres = new Map([...personas].map(([clienteId, datos]) => [clienteId, datos?.nombre || '']));
    const cuenta = new Map();
    for (const m of sinLeer || []) cuenta.set(m.conversacion_id, (cuenta.get(m.conversacion_id) || 0) + 1);

    res.json({
      conversaciones: hilos.map((c) => ({
        id: c.id,
        cliente: { nombre: nombres.get(c.cliente_id) || '' },
        ultimo_mensaje_at: c.ultimo_mensaje_at,
        sin_leer: cuenta.get(c.id) || 0,
      })),
    });
  } catch (e) {
    responderError(res, e);
  }
});

appAsistentesRouter.get('/intermediacion/conversaciones/:id', requiereRolAsistente, async (req, res) => {
  try {
    await exigeIntermediacion(req);
    const conversacion = await conversacionDelAsistente(clienteDelPedido(req), req);

    // El refresco del hilo abierto pide nada más lo posterior a lo que ya tiene. Sin `desde` sale
    // el hilo entero, que es lo que hace falta al abrirlo.
    const desde = desdeCuando(req.query?.desde);

    const [mensajes, nombre, enCurso, base] = await Promise.all([
      mensajesDeLaConversacion({ conversacion, desde, db: clienteDelPedido(req) }),
      nombreDelCliente(conversacion.cliente_id, conversacion.prestadora_id),
      videollamadaEnCurso(conversacion),
      direccionDeVideollamada(conversacion.prestadora_id),
    ]);

    await marcarLeido({ conversacion, lado: LADO.ASISTENTE });

    res.json({
      conversacion: { id: conversacion.id, cliente: { nombre } },
      mensajes,
      // Qué es lo que viaja: el hilo entero, o nada más lo nuevo. La pantalla suma en un caso y
      // reemplaza en el otro, y no tiene que deducirlo de lo que pidió.
      solo_lo_nuevo: Boolean(desde),
      videollamada_disponible: Boolean(base),
      videollamada: enCurso,
    });
  } catch (e) {
    responderError(res, e);
  }
});

appAsistentesRouter.post('/intermediacion/conversaciones/:id/mensajes', requiereRolAsistente, async (req, res) => {
  try {
    await exigeIntermediacion(req);
    const conversacion = await conversacionDelAsistente(clienteDelPedido(req), req);

    const cuerpo = String(req.body?.cuerpo ?? '').trim();
    if (!cuerpo) throw new ErrorConMotivo('faltan_datos');

    await escribirMensaje({
      conversacion,
      lado: LADO.ASISTENTE,
      autorUsuarioId: req.usuarioAsistente.id,
      cuerpo,
    });

    // Se devuelve el hilo tal como quedó guardado: tapado si la base tapó algo, y con el motivo.
    // Devolverle a quien escribió su texto entero le haría creer que llegó completo.
    res.json({ mensajes: await mensajesDeLaConversacion({ conversacion, db: clienteDelPedido(req) }) });
  } catch (e) {
    responderError(res, e);
  }
});

appAsistentesRouter.post('/intermediacion/conversaciones/:id/videollamada', requiereRolAsistente, async (req, res) => {
  try {
    await exigeIntermediacion(req);
    const conversacion = await conversacionDelAsistente(clienteDelPedido(req), req);
    const sala = await abrirVideollamada({
      conversacion,
      lado: LADO.ASISTENTE,
      autorUsuarioId: req.usuarioAsistente.id,
    });
    if (!sala) throw new ErrorConMotivo('videollamada_no_configurada');
    res.json(sala);
  } catch (e) {
    responderError(res, e);
  }
});
