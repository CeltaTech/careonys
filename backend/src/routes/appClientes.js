import { Router } from 'express';
import { requiereRolCliente } from '../middleware/requiereRolCliente.js';
import { enLaPrestadora, clienteDelPedido } from '../db/connection.js';
import { anotarConsultaAHce, origenDelPedido } from '../utils/registroDeConsultas.js';
import { rangosParaLosReportes } from '../utils/vitalesReferencia.js';
import { alcanzaLaInformacionDeSalud } from '../utils/alcanceDeLaSalud.js';
import { marcaDeLaPrestadora } from '../utils/marcaPrestadora.js';
import { cierrePorInactividadDelPedido } from '../utils/cierrePorInactividadDelPedido.js';
import { contactoDeLaPrestadora } from '../utils/contactoDeLaPrestadora.js';
import { visibilidadDelPedido, visibilidadDeLaPrestadora, exigeVisible } from '../utils/visibilidadPrestadora.js';
import { columnasSegunVisibilidad } from '../utils/catalogoVisibilidad.js';
import { tipoConSusTareas } from '../utils/tareasDelTipo.js';
import { esFechaISO, semanaQueContiene } from '../utils/fechas.js';
import { pacientesConDomicilioDeHoy } from '../utils/domicilioDelDia.js';
import { FICHA_NOMBRE, PARTES_DEL_DOMICILIO, fichaCon, saludCon, conSuFicha, conSusFichas } from '../utils/fichaDelPaciente.js';
import { guardarSuscripcionPush } from '../utils/suscripcionesPush.js';
import { accesosDelPedido, exigeDePersonasAutorizadas, soloElTitular, visibilidadDeLaPersona } from '../utils/accesosDePersonasAutorizadas.js';
import {
  instruccionPendiente,
  pedirCodigo,
  confirmarConCodigo,
  crearInstruccion,
  personasAutorizadasConSusAccesos,
} from '../utils/instruccionesPersonasAutorizadas.js';
import { agregarPersonaAutorizada } from '../utils/cuentasPanel.js';
import { mezclarAccesosConCatalogo } from '../utils/catalogoPersonasAutorizadas.js';
import { codigoParaMostrar } from '../utils/comprobacionDePresencia.js';
import { responderError, ErrorConMotivo } from '../utils/errorConMotivo.js';
import { conSusAclaraciones, hayAclaraciones } from '../utils/aclaracionesDelReporte.js';
import { ARCHIVOS_DE_LA_PIEZA, conArchivosEnOrden, enlaceDelArchivo } from '../utils/archivosDeContenidos.js';
import { topeDePedidos } from '../middleware/topeDePedidos.js';
import { llegadaEstimadaDeTurnoGuardia } from '../utils/estimarLlegadaDeTurnoGuardia.js';
import { estadoDocumentalParaElCliente } from '../utils/estadoDocumentalParaElCliente.js';
import { laCobranzaLaLlevaOtroSoftware, sinLoQueSeCalculaAca } from '../utils/seguimientoDeLaCobranza.js';
import {
  direccionParaBajarElComprobante,
  laPrestadoraEntregaLaFactura,
} from '../utils/comprobanteDeLaFactura.js';
import {
  COLUMNAS_PERFIL_PUBLICO,
  FUNCION_QUE_HABILITA_EL_ORDEN,
  ORDEN,
  ordenarPool,
  perfilPublicoDeAsistente,
  promedioDeCalificaciones,
} from '../utils/perfilPublicoDeAsistente.js';
import { lugaresDe, lugaresDeVarias } from '../utils/lugaresDeCadaPersona.js';
import { nombresDeLugares, lugaresPorNombre } from '../utils/catalogoDeLugares.js';
import { elClienteEntraAMatch, funcionDeRiesgoEncendida } from '../utils/intermediacionDeLaPrestadora.js';
import {
  LADO,
  abrirVideollamada,
  conversacionDeLaPareja,
  desdeCuando,
  escribirMensaje,
  marcarLeido,
  mensajesDeLaConversacion,
  videollamadaEnCurso,
} from '../utils/conversacionIntermediacion.js';
import { direccionDeVideollamada } from '../utils/videollamada.js';
import { exigirFuncion, funcionHabilitada } from '../middleware/exigirFuncion.js';
import { claveDeFuncion } from '../config/codigoEnCeltaTech.js';
import { conLaFotoDelAsistente } from '../utils/enlaceTemporal.js';
import { abrirElContactoDeUnAsistente, comoEstaElContacto } from '../utils/contactoDelAsistente.js';
import { MODALIDAD } from '../utils/modalidades.js';
import { hoyEnLaPrestadora, zonaDeLaPrestadora } from '../utils/relojDeLaPrestadora.js';
import { avisarPacienteSinAsistente } from '../utils/pacienteSinAsistente.js';

export const appClientesRouter = Router();

// CON LA CREDENCIAL DE QUIEN PIDE. Lo de esta ruta entra a la base con `clienteDelPedido(req)`, no
// con la llave maestra: la base sabe quién pide y le contesta sólo lo de su Cliente y su
// Prestadora. Por eso esas consultas no llevan el filtro de la Prestadora de la sesión; los filtros
// que quedan dicen de qué Paciente, de qué factura o de qué hilo se habla.
//
// LO QUE VA CON EL TRABAJO DE LA PRESTADORA, Y POR QUÉ. Cada consulta que entra con `enLaPrestadora`
// lo dice en su renglón. Son de dos clases: lo que la base no le deja ver a un Cliente y la
// pantalla sí muestra —la vidriera del Match, que es gente que todavía no lo atendió, y el estado
// documental agregado—, y lo que la base no le da al Cliente porque no sabe qué le dio el titular a
// cada persona —los turnos de guardia, los datos del Paciente, su información de salud y su
// domicilio temporal—, que acá se piden con las columnas que corresponden a quien pide. La base las
// acota a la Prestadora; lo que las acota al Cliente es el Paciente ya comprobado con la credencial
// de la persona, o el filtro por el Cliente que llevan.
// También va así el alta de una persona autorizada, porque crear su cuenta y sus datos no lo puede
// hacer el titular con su sesión.

// La medicación vigente se deriva de indicaciones_medicacion (estado='aceptada').
//
// Las patologías y las coordenadas del domicilio solo se piden si la Prestadora las tiene
// prendidas: lo que no se puede ver, no se manda. El nivel de complejidad no se pide —ninguna
// pantalla del Cliente lo muestra— y sería una etiqueta clínica de más viajando al teléfono.
//
// RECIBE EL PEDIDO ENTERO Y NO LA VISIBILIDAD SUELTA. Acá hay que saber dos cosas —qué muestra la
// Prestadora y qué le dieron a esta persona— y las dos ya vienen contestadas y guardadas en el
// pedido. Pasándolas por parámetro, una ruta nueva que se olvide de una le mandaría a alguien la
// ficha que el titular le negó, y nadie se enteraría.
async function pacienteDelCliente(db, pacienteId, req) {
  const usuarioCliente = req.usuarioCliente;
  const visibilidad = await visibilidadDeLaPersona(req);
  const accesos = await accesosDelPedido(req);

  // A quien no le dieron la ficha se le contesta que el Paciente existe y nada más: sin domicilio,
  // sin patologías y sin coordenadas. No se lo saca de la lista —dejaría esa aplicación vacía y sin
  // explicación, y quien tenga la agenda o los reportes los sigue necesitando—, y los datos de la
  // persona cuidada directamente no salen de la base.
  // El nombre y el domicilio están en los datos del Paciente; las coordenadas, también, y van sólo
  // si la Prestadora muestra la ubicación.
  const ficha = fichaCon([
    'nombre_visible',
    ...PARTES_DEL_DOMICILIO,
    ...(visibilidad.cliente_ubicacion_en_vivo !== false ? ['lat', 'lng'] : []),
  ]);
  const columnas = accesos.persona_autorizada_ficha_del_paciente
    ? columnasSegunVisibilidad([
      'id',
      ficha,
      [saludCon(['patologias']), 'cliente_patologias_del_paciente'],
      'cliente_id',
      'prestadora_id',
    ], visibilidad)
    : `id, ${FICHA_NOMBRE}, cliente_id, prestadora_id`;

  // Que el Paciente es de este Cliente lo contesta la base con la credencial de quien pide.
  const { data: delCliente } = await db
    .from('pacientes')
    .select('id, prestadora_id')
    .eq('id', pacienteId)
    .eq('cliente_id', usuarioCliente.clienteId)
    .maybeSingle();
  if (!delCliente) return delCliente;

  // Los datos del Paciente, la información de salud y el domicilio temporal la base no se los da al
  // Cliente: no distingue entre el titular y la persona autorizada a la que no le dieron la ficha.
  // Los lee el trabajo de la Prestadora, con las columnas de arriba. La información de salud
  // conserva su regla: se pide sólo si la base dice que alcanza a quien pide.
  let columnasDelPedido = columnas;
  if (columnas.includes('salud:')) {
    const { data: alcanza } = await db.rpc('alcanza_la_informacion_de_salud_la_sesion', { p_paciente: pacienteId });
    if (alcanza !== true) {
      columnasDelPedido = columnasSegunVisibilidad([
        'id',
        ficha,
        'cliente_id',
        'prestadora_id',
      ], visibilidad);
    }
  }

  return enLaPrestadora(delCliente.prestadora_id, 'los datos del Paciente', async (dbTrabajo) => {
    const { data, error } = await dbTrabajo
      .from('pacientes')
      .select(columnasDelPedido)
      .eq('id', pacienteId)
      .eq('cliente_id', usuarioCliente.clienteId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return data;

    // La dirección que se muestra es la de hoy, no la de los datos del Paciente, y la decide la
    // base. Va acá adentro y no en cada pantalla para que ninguna se olvide: todas las pantallas
    // del Cliente que muestran un Paciente pasan por esta función.
    // «Hoy» es el día de la Prestadora, leído con la conexión de quien pide.
    const hoy = await hoyEnLaPrestadora(db, delCliente.prestadora_id);
    const [conDomicilio] = await pacientesConDomicilioDeHoy(dbTrabajo, [conSuFicha(data)], hoy);
    return conDomicilio;
  });
}

// ============================================================================
// Mi Perfil
// ============================================================================

appClientesRouter.get('/perfil', requiereRolCliente, async (req, res) => {
  // Identidad (nombre/teléfono) vive en `usuarios`, que es la cuenta de la persona. El Legajo
  // —`clientes`— guarda lo suyo en esta Prestadora; el email lo tiene Supabase Auth, no una
  // columna.
  const db = clienteDelPedido(req);
  const { data: usuario, error } = await db
    .from('usuarios')
    .select('nombre, telefono, email')
    .eq('id', req.usuarioCliente.id)
    .single();
  if (error || !usuario) {
    return res.status(404).json({ error: 'Perfil no encontrado' });
  }

  // La marca va acá y no en una dirección aparte porque el encabezado la
  // necesita ni bien la persona entra, que es exactamente cuando la aplicación
  // ya pide el perfil. Dos pedidos para dibujar una misma pantalla es un
  // pedido de más.
  const marca = await marcaDeLaPrestadora(req.usuarioCliente.prestadoraId);

  // Y cómo se llega a ella, por el mismo motivo que la marca: el botón de contacto aparece
  // adentro de pantallas que ya están dibujadas —una alerta abierta a las tres de la mañana— y
  // pedirlo recién ahí sería un pedido de más justo cuando hay apuro.
  const contacto = await contactoDeLaPrestadora(req.usuarioCliente.prestadoraId);

  // Qué eligió mostrar esta Prestadora, por el mismo motivo que la marca: la aplicación lo
  // necesita para dibujar el menú y las pantallas desde el primer momento, y ya está pidiendo
  // el perfil. Es una lista de qué dibujar, no un permiso: el candado de verdad está en cada
  // consulta del backend, que directamente no manda lo apagado.
  const visibilidad = await visibilidadDelPedido(req);

  // Qué le dejaron ver a esta persona, por el mismo motivo que los dos de arriba: la aplicación
  // lo necesita para dibujar el menú. Igual que la visibilidad, es una lista de qué dibujar y no
  // un permiso — el candado está en cada ruta, que directamente no contesta lo que no le dieron.
  const accesos = await accesosDelPedido(req);

  // Y si hay una instrucción esperando su firma, se la ofrece. Sólo al titular: la instrucción
  // dice qué se le dio y qué se le negó a cada persona autorizada, y eso es del titular.
  const pendiente = req.usuarioCliente.esTitular
    ? await instruccionPendiente(req.usuarioCliente.clienteId, req.usuarioCliente.prestadoraId)
    : null;

  // Si esta Prestadora ofrece Match, la aplicación tiene una pantalla más —la vidriera de
  // Asistentes— y el menú la dibuja. Va acá por el mismo motivo que la marca y la visibilidad:
  // el menú se arma apenas la persona entra, que es cuando ya se está pidiendo el perfil. El
  // candado sigue estando en cada ruta de la vidriera, que no contesta nada sin volver a
  // preguntarlo.
  const intermediacion = elClienteEntraAMatch();

  // Cuánto queda abierta la sesión sin nadie delante: la aplicación cuenta el tiempo desde que abre.
  const cierrePorInactividad = await cierrePorInactividadDelPedido(db, req.usuarioCliente.prestadoraId);

  // La zona horaria de la Prestadora, para que la aplicación diga «hoy» y las horas de los turnos de
  // guardia en la de ella y no en la del aparato.
  const zonaHoraria = await zonaDeLaPrestadora(db, req.usuarioCliente.prestadoraId);

  res.json({
    perfil: {
      ...usuario,
      esTitular: req.usuarioCliente.esTitular,
    },
    marca,
    contacto,
    visibilidad,
    accesos,
    intermediacion,
    instruccionPendiente: pendiente,
    cierrePorInactividad,
    zonaHoraria,
  });
});

// ============================================================================
// Las personas autorizadas, del lado del titular
//
// Las anota él desde acá o la Prestadora desde el Panel. Las dos puertas terminan en lo mismo:
// una autorización con las personas anotadas, que rige recién cuando el titular la firma.
//
// Y firma este documento y ninguna otra. Careonys no es un sistema para firmar documentos.
// ============================================================================

// Lo que necesita la pantalla para anotar a alguien: quiénes ya están, qué se le puede dar y qué
// géneros se pueden elegir en el país de la Prestadora.
appClientesRouter.get('/personas-autorizadas', requiereRolCliente, soloElTitular, async (req, res) => {
  try {
    const { clienteId, prestadoraId } = req.usuarioCliente;
    const [personas, generos] = await Promise.all([
      personasAutorizadasConSusAccesos({ clienteId, prestadoraId }),
      generosDelPais(clienteDelPedido(req), prestadoraId),
    ]);
    const catalogo = mezclarAccesosConCatalogo({
      filasGuardadas: [],
      visibilidad: await visibilidadDeLaPrestadora(clienteDelPedido(req), prestadoraId),
    }).map(({ clave, descripcion, de_fabrica, topado }) => ({ clave, descripcion, de_fabrica, topado }));

    res.json({
      personas: personas.map(({ usuarioId, nombre, dni }) => ({ usuarioId, nombre, dni })),
      catalogo,
      generos,
    });
  } catch (error) {
    responderError(res, error);
  }
});

// El titular anota a una persona y le arma ahí mismo la autorización para firmar.
appClientesRouter.post('/personas-autorizadas', requiereRolCliente, soloElTitular, async (req, res) => {
  const { nombre, apellido, documento, genero, email, accesos } = req.body || {};
  const { id, clienteId, prestadoraId } = req.usuarioCliente;

  try {
    // Con el trabajo de la Prestadora, porque la cuenta nueva y los datos de la persona no los puede crear el
    // titular con su sesión.
    const { miembroId } = await enLaPrestadora(prestadoraId, 'alta de persona autorizada', (dbTrabajo) =>
      agregarPersonaAutorizada({
        db: dbTrabajo,
        email,
        nombre,
        apellido,
        documento,
        genero,
        clienteId,
        prestadoraId,
        creadoPor: id,
      }));
    const instruccion = await crearInstruccion({
      clienteId,
      prestadoraId,
      cargadaPor: id,
      accesosPedidos: accesos ? { [miembroId]: accesos } : undefined,
    });
    res.json({ ok: true, instruccion });
  } catch (error) {
    responderError(res, error);
  }
});

async function generosDelPais(db, prestadoraId) {
  const { data: prestadora, error: errorPrestadora } = await db
    .from('prestadoras')
    .select('pais')
    .eq('id', prestadoraId)
    .maybeSingle();
  if (errorPrestadora) throw new Error(errorPrestadora.message);
  const { data, error } = await db
    .from('catalogo_generos')
    .select('codigo')
    .eq('pais', prestadora?.pais)
    .eq('activo', true);
  if (error) throw new Error(error.message);
  return (data ?? []).map((fila) => fila.codigo);
}

appClientesRouter.get('/instruccion-pendiente', requiereRolCliente, soloElTitular, async (req, res) => {
  res.json({
    instruccion: await instruccionPendiente(
      req.usuarioCliente.clienteId,
      req.usuarioCliente.prestadoraId,
    ),
  });
});

// Pide el código que llega al teléfono. La persona ya entró con su clave: el código es el segundo
// paso, no el único — juntos son la firma que se aprobó.
//
// LAS DOS RUTAS LLEVAN TOPE DE PEDIDOS POR MINUTO. Acá quien prueba los códigos es la misma
// persona que los pide, así que sin tope se piden y se prueban sin freno. Cada una cuenta por
// separado: gastar los pedidos de una no tiene que dejar sin la otra.
appClientesRouter.post('/instruccion/:instruccionId/codigo', requiereRolCliente, soloElTitular, topeDePedidos({ nombre: 'instruccion_pedir_codigo' }), async (req, res) => {
  try {
    const { enviadoA } = await pedirCodigo({
      instruccionId: req.params.instruccionId,
      clienteId: req.usuarioCliente.clienteId,
      prestadoraId: req.usuarioCliente.prestadoraId,
    });
    res.json({ ok: true, enviadoA });
  } catch (error) {
    responderError(res, error);
  }
});

appClientesRouter.post('/instruccion/:instruccionId/confirmar', requiereRolCliente, soloElTitular, topeDePedidos({ nombre: 'instruccion_confirmar' }), async (req, res) => {
  const resultado = await confirmarConCodigo({
    instruccionId: req.params.instruccionId,
    clienteId: req.usuarioCliente.clienteId,
    prestadoraId: req.usuarioCliente.prestadoraId,
    codigo: req.body?.codigo,
    // Con qué aparato firmó, para poder reconstruir el acto. Nunca la dirección de red ni ningún
    // otro dato que no haga falta para eso (CLAUDE.md §6).
    desde: req.headers['user-agent']?.slice(0, 300) ?? null,
  });

  if (!resultado.ok) {
    return res.status(400).json({ error: 'No se pudo confirmar', motivo: resultado.motivo, minutos: resultado.minutos });
  }
  res.json({ ok: true });
});

// ============================================================================
// Mis Pacientes — un solo Paciente: la app va directo a su pantalla (regla del PRD);
// varios: el frontend arma la lista con esta misma respuesta.
// ============================================================================

appClientesRouter.get('/pacientes', requiereRolCliente, async (req, res) => {
  const db = clienteDelPedido(req);
  const { data: delCliente, error } = await db
    .from('pacientes')
    .select('id, prestadora_id')
    .eq('cliente_id', req.usuarioCliente.clienteId);
  if (error) {
    return responderError(res, error);
  }
  if (!delCliente?.length) return res.json({ pacientes: [] });

  // El domicilio va sólo a quien le dieron la ficha, igual que en la pantalla del Paciente. La
  // los datos del Paciente los lee el trabajo de la Prestadora, porque la base no se los da al Cliente.
  const accesos = await accesosDelPedido(req);
  const partes = accesos.persona_autorizada_ficha_del_paciente
    ? ['nombre_visible', ...PARTES_DEL_DOMICILIO]
    : ['nombre_visible'];
  let pacientes;
  try {
    pacientes = await enLaPrestadora(delCliente[0].prestadora_id, 'la lista de Pacientes', async (dbTrabajo) => {
      const { data, error: errorFicha } = await dbTrabajo
        .from('pacientes')
        .select(`id, ${fichaCon(partes)}`)
        .in('id', delCliente.map((p) => p.id))
        .eq('cliente_id', req.usuarioCliente.clienteId);
      if (errorFicha) throw new Error(errorFicha.message);
      // Si al Paciente lo están atendiendo estos días en otro lado, el Cliente ve esa dirección y
      // no la de sus datos — es la misma respuesta que ve el Asistente en su teléfono,
      // escrita una sola vez en la base («ningún patrón repetido sin punto único de verdad»).
      const conFicha = conSusFichas(data).sort((a, b) => (a.nombre ?? '').localeCompare(b.nombre ?? ''));
      // «Hoy» es el día de la Prestadora, leído con la conexión de quien pide.
      const hoy = await hoyEnLaPrestadora(db, delCliente[0].prestadora_id);
      return pacientesConDomicilioDeHoy(dbTrabajo, conFicha, hoy);
    });
  } catch (err) {
    return responderError(res, err);
  }
  res.json({ pacientes });
});

// ============================================================================
// Pantalla del Paciente — turno de guardia actual (con Asistente asignado, para que el frontend
// abra la suscripción Realtime a esa fila) o, si no hay ninguna activa, la próxima
// programada. Incluye alertas activas (nivel != verde, sin resolver) para el resumen.
// ============================================================================

appClientesRouter.get('/pacientes/:id', requiereRolCliente, async (req, res) => {
  const db = clienteDelPedido(req);
  const visibilidad = await visibilidadDeLaPersona(req);
  let paciente;
  try {
    paciente = await pacienteDelCliente(db, req.params.id, req);
  } catch (e) {
    return responderError(res, e);
  }
  if (!paciente) {
    return res.status(404).json({ error: 'Paciente no encontrado' });
  }

  // Los turnos de guardia y las alertas de esta pantalla van con el trabajo de la Prestadora: la ruta no
  // pide `persona_autorizada_turnos_guardia` ni `persona_autorizada_alertas` y la base sí, así que con
  // la credencial de la persona, una persona autorizada sin esos accesos dejaría de ver quién
  // está en la casa. El Paciente ya salió comprobado contra el Cliente, con su propio acceso.
  // Las alertas son información de salud y el trabajo de la Prestadora no pasa por la regla de
  // salud: se le pregunta antes, con la credencial de la persona. Si no la alcanza, la pantalla
  // sale igual, sin alertas.
  const verAlertas = visibilidad.cliente_alertas_de_la_revision
    && await alcanzaLaInformacionDeSalud(db, paciente.id);
  // Esta pantalla es la de entrada de todo Cliente, y por eso no se cierra entera: lo que se apaga
  // es cada parte que pertenece a una función que la Prestadora no tiene contratada. Sin la
  // prestación directa no hay turnos de guardia que mostrar; sin el mapa, el punto del viaje no
  // sale de la base; sin la llegada estimada, no se calcula.
  const [conDirecta, conMapa, conLlegadaEstimada] = await Promise.all([
    funcionHabilitada(req, claveDeFuncion('directa.habilitado')),
    funcionHabilitada(req, claveDeFuncion('directa.mapa')),
    funcionHabilitada(req, claveDeFuncion('directa.llegada_estimada')),
  ]);
  let resumen;
  try {
    // "Hoy" es el día de la Prestadora, en su zona horaria, leída con la sesión de quien pide.
    const hoy = await hoyEnLaPrestadora(db, paciente.prestadora_id);
    const visibilidadDelResumen = {
      ...visibilidad,
      cliente_alertas_de_la_revision: verAlertas,
      cliente_ubicacion_en_vivo: Boolean(visibilidad.cliente_ubicacion_en_vivo && conMapa),
    };
    resumen = await enLaPrestadora(paciente.prestadora_id, 'la pantalla del Paciente', (dbTrabajo) =>
      resumenDelPaciente(dbTrabajo, paciente, visibilidadDelResumen, hoy, { conDirecta, conLlegadaEstimada })
    );
  } catch (e) {
    return responderError(res, e);
  }
  const { turnoGuardiaActivo, turnoGuardiaProximo, llegadaEstimadaAt, alertasActivas } = resumen;

  // Las alertas son dato de salud: queda anotado quién las leyó antes de responder; si no se
  // puede anotar, no se entregan.
  if (verAlertas) {
    try {
      await anotarConsultaAHce(
        req.usuarioCliente,
        { pacienteId: paciente.id, categorias: ['alertas'], origen: origenDelPedido(req) },
        { cliente: db },
      );
    } catch (e) {
      return responderError(res, e);
    }
  }

  // Acá no viaja la medicación vigente del Paciente. No la muestra ninguna pantalla del
  // Cliente: la lista de indicaciones tiene su propia dirección, con su propio candado. Sería
  // dato de salud saliendo al teléfono para que nadie lo leyera.
  res.json({
    paciente,
    turnoGuardiaActivo: turnoGuardiaActivo || null,
    turnoGuardiaProximo: turnoGuardiaProximo && (
      conLlegadaEstimada ? { ...turnoGuardiaProximo, llegada_estimada_at: llegadaEstimadaAt } : turnoGuardiaProximo
    ),
    alertasActivas,
  });
});

/** El turno de guardia de ahora o la que sigue, cuándo llega quien ya salió, y las alertas sin resolver. */
async function resumenDelPaciente(dbTrabajo, paciente, visibilidad, hoy, { conDirecta, conLlegadaEstimada }) {
  // Con el turno de guardia empezado el mapa ya no va: el punto del viaje se borra al llegar, y del turno
  // no se guardan coordenadas. El Cliente ve que llegó (`checkin_at`) y quién es.
  const columnasTurnoGuardiaActivo = 'id, fecha, hora_inicio, hora_fin, estado, checkin_at, asistente_id, asistentes(nombre, foto_url)';

  // Sin la prestación directa contratada no se busca ningún turno de guardia: no se muestran.
  let turnoGuardiaActivo = null;
  if (conDirecta) {
    const { data, error: errorActiva } = await dbTrabajo
      .from('turnos_guardia')
      .select(columnasTurnoGuardiaActivo)
      .eq('paciente_id', paciente.id)
      .eq('estado', 'activa')
      .order('fecha', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (errorActiva) throw errorActiva;
    turnoGuardiaActivo = data || null;
  }

  // salida_checkin_at es lo que permite decirle al Cliente "en camino": el Asistente ya salió
  // de su casa pero todavía no llegó al domicilio. Y por dónde va en el viaje sólo se pide si la
  // Prestadora tiene prendido el mapa en vivo; apagado, el dato ni siquiera sale de la base.
  const columnasTurnoGuardiaProximo = columnasSegunVisibilidad([
    'id', 'fecha', 'hora_inicio', 'hora_fin', 'dias_hasta_el_fin', 'estado', 'salida_checkin_at',
    ['ubicacion_actual_lat', 'cliente_ubicacion_en_vivo'],
    ['ubicacion_actual_lng', 'cliente_ubicacion_en_vivo'],
    ['ubicacion_actual_at', 'cliente_ubicacion_en_vivo'],
    'asistente_id', 'asistentes(nombre, foto_url)',
  ], visibilidad);

  let turnoGuardiaProximo = null;
  if (conDirecta && !turnoGuardiaActivo) {
    const { data, error } = await dbTrabajo
      .from('turnos_guardia')
      .select(columnasTurnoGuardiaProximo)
      .eq('paciente_id', paciente.id)
      .eq('estado', 'programada')
      .gte('fecha', hoy)
      .order('fecha', { ascending: true })
      .order('hora_inicio', { ascending: true })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    turnoGuardiaProximo = data || null;
  }

  // A qué hora se estima que llega quien ya salió.
  //
  // EL PUNTO DE SALIDA NO VIAJA. El Cliente lee «llega alrededor de las 14:45». El punto del que
  // salió el Asistente es casi siempre su casa, y mandarlo al teléfono de un tercero sería
  // entregar la ubicación de quien trabaja. Por eso esas coordenadas se leen en una consulta
  // aparte, quedan en una variable de este lado y no tocan la respuesta. Lo que sí puede viajar,
  // con el mapa en vivo prendido, es el último punto del viaje (`ubicacion_actual_*`).
  //
  // Es una estimación, no una promesa, y así se dice en la pantalla. Cuando no se puede calcular
  // —salida sin GPS, domicilio sin coordenadas— viaja `null`, que la pantalla trata como «no se
  // sabe»: una hora inventada parece confiable y nadie la vuelve a mirar.
  let llegadaEstimadaAt = null;
  if (conLlegadaEstimada && turnoGuardiaProximo?.salida_checkin_at) {
    const { data: conSuPuntoDeSalida, error } = await dbTrabajo
      .from('turnos_guardia')
      .select('id, fecha, paciente_id, salida_checkin_at, salida_lat, salida_lng')
      .eq('id', turnoGuardiaProximo.id)
      .maybeSingle();
    if (error) throw error;
    const estimada = await llegadaEstimadaDeTurnoGuardia(dbTrabajo, paciente.prestadora_id, conSuPuntoDeSalida);
    llegadaEstimadaAt = estimada ? estimada.toISOString() : null;
  }

  // Las alertas de la revisión automática solo se consultan si esta Prestadora las muestra.
  // Apagadas, la revisión sigue corriendo y el Coordinador se sigue enterando igual — lo que
  // cambia es que no viajan al teléfono del Cliente.
  let alertasActivas = [];
  if (visibilidad.cliente_alertas_de_la_revision) {
    const { data, error } = await dbTrabajo
      .from('alertas')
      .select('id, nivel, descripcion, created_at')
      .eq('paciente_id', paciente.id)
      .is('resuelta_at', null)
      .order('created_at', { ascending: false });
    if (error) throw error;
    alertasActivas = data || [];
  }

  // La foto del Asistente sale con su enlace temporal, nunca con la ruta del depósito.
  if (turnoGuardiaActivo?.asistentes) {
    turnoGuardiaActivo.asistentes = await conLaFotoDelAsistente(dbTrabajo, turnoGuardiaActivo.asistentes);
  }
  if (turnoGuardiaProximo?.asistentes) {
    turnoGuardiaProximo.asistentes = await conLaFotoDelAsistente(dbTrabajo, turnoGuardiaProximo.asistentes);
  }

  return { turnoGuardiaActivo, turnoGuardiaProximo, llegadaEstimadaAt, alertasActivas };
}

// ============================================================================
// Los turnos de guardia de la semana — la pregunta "¿quién viene el jueves?"
//
// Esta dirección devuelve la semana entera: los siete días, con quién viene en cada uno y cómo
// terminó cada turno de guardia. Con el turno de guardia de ahora y la que sigue no alcanza: todo lo demás —el
// resto de la semana, y lo que pasó con las que ya fueron— termina preguntándose por teléfono,
// y esa llamada la atiende la Coordinadora.
//
// EL DÍA LO PONE EL TELÉFONO, NO EL SERVIDOR. El backend puede estar corriendo en otro huso
// horario que el Cliente; a las diez de la noche en Buenos Aires, el reloj del servidor ya
// puede estar en el día siguiente. Si el servidor eligiera la semana, habría noches en que
// el Cliente abriría la aplicación y vería la semana que viene. Por eso la pantalla manda su
// propio día y el backend devuelve la semana que lo contiene.
// ============================================================================

/** El nombre de cada Asistente, de una vez para toda la lista. */
async function nombresDeAsistentes(prestadoraId, asistenteIds) {
  const ids = [...new Set(asistenteIds.filter(Boolean))];
  if (!ids.length) return new Map();
  const filas = await enLaPrestadora(prestadoraId, 'los nombres de los Asistentes', async (dbTrabajo) => {
    const { data, error } = await dbTrabajo.from('asistentes').select('id, nombre').in('id', ids);
    if (error) throw error;
    return data;
  });
  return new Map((filas ?? []).map((a) => [a.id, a.nombre]));
}

appClientesRouter.get('/pacientes/:id/turnos-guardia', requiereRolCliente, exigirFuncion(claveDeFuncion('directa.habilitado')), exigeDePersonasAutorizadas('persona_autorizada_turnos_guardia'), async (req, res) => {
  const db = clienteDelPedido(req);
  const visibilidad = await visibilidadDeLaPersona(req);
  let paciente;
  try {
    paciente = await pacienteDelCliente(db, req.params.id, req);
  } catch (e) {
    return responderError(res, e);
  }
  if (!paciente) {
    return res.status(404).json({ error: 'Paciente no encontrado' });
  }

  // Si el día no viene o viene mal escrito se usa el de hoy de la Prestadora, en su zona horaria:
  // un pedido roto muestra la semana de hoy en vez de un error.
  let dia = req.query.dia;
  if (!esFechaISO(dia)) {
    try {
      dia = await hoyEnLaPrestadora(db, paciente.prestadora_id);
    } catch (e) {
      return responderError(res, e);
    }
  }
  const semana = semanaQueContiene(dia);

  // Se pregunta por `turno_guardia_pacientes` y no por `turnos_guardia.paciente_id`: la tabla del medio es
  // la que dice a quiénes cubre cada turno de guardia, y un turno de guardia puede cubrir a más de una persona
  // —el matrimonio que vive en la misma casa— (ver utils/pacientesDeTurnoGuardia.js). Buscando por
  // la columna vieja, ese Cliente vería media semana.
  //
  // Con el trabajo de la Prestadora y columnas contadas: la base no le deja al Cliente leer
  // turnos de guardia, porque la protección por fila no recorta columnas y ahí están los puntos de salida y
  // de llegada. `paciente_id` ya salió comprobado contra el Cliente por `pacienteDelCliente`, y el
  // permiso de la persona autorizada lo exige la ruta.
  let filas;
  try {
    filas = await enLaPrestadora(paciente.prestadora_id, 'la semana de guardias', async (dbTrabajo) => {
      const { data, error } = await dbTrabajo
        .from('turno_guardia_pacientes')
        .select(`
          turnos_guardia!inner(
            id, fecha, hora_inicio, hora_fin, dias_hasta_el_fin, estado, cancelacion_origen,
            checkin_at, checkout_at, prestadora_id, asistente_id
          )
        `)
        .eq('paciente_id', paciente.id)
        .gte('turnos_guardia.fecha', semana.desde)
        .lte('turnos_guardia.fecha', semana.hasta);
      if (error) throw error;
      return data;
    });
  } catch (e) {
    return responderError(res, e);
  }

  // El nombre de cada Asistente, con el trabajo de la Prestadora: la base no le deja al Cliente
  // leer Asistentes, porque la protección por fila no recorta columnas. Se pide el nombre y nada más.
  let nombres;
  try {
    nombres = await nombresDeAsistentes(paciente.prestadora_id, (filas ?? []).map(({ turnos_guardia: g }) => g.asistente_id));
  } catch (e) {
    return responderError(res, e);
  }

  // Qué viaja al teléfono: lo que la pantalla dibuja y nada más. El identificador del Asistente
  // y su foto no se mandan —la pantalla muestra el nombre— y la ubicación tampoco entra acá:
  // dónde está el Asistente ahora es la pantalla del Paciente, con su propio interruptor.
  const turnos_guardia = (filas ?? []).map(({ turnos_guardia: g }) => ({
    id: g.id,
    fecha: g.fecha,
    hora_inicio: g.hora_inicio,
    hora_fin: g.hora_fin,
    estado: g.estado,
    // Quién canceló cambia lo que el Cliente lee: no es lo mismo "ustedes la cancelaron" que
    // "la canceló la Prestadora". Es un dato que ya está guardado, no uno que se calcule acá.
    cancelacion_origen: g.cancelacion_origen,
    checkin_at: g.checkin_at,
    checkout_at: g.checkout_at,
    asistente: nombres.get(g.asistente_id) ?? null,
  }));

  // El orden se arma acá y no en la consulta porque el pedido ordena la tabla del medio, no la
  // turno de guardia de adentro: pedirle a la base que ordene por una columna prestada no ordena las
  // filas de arriba. Son los turnos de guardia de una semana, así que ordenarlas cuesta nada.
  turnos_guardia.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.hora_inicio.localeCompare(b.hora_inicio));

  // La semana sale con los siete días escritos, incluidos los que no tienen ningún turno de guardia.
  // "El jueves no viene nadie" también es una respuesta, y es de las que evitan la llamada.
  // Un turno de guardia de noche que empieza a las 22:00 y termina a las 06:00 se muestra en el día en
  // que empieza, que es el día en que el Cliente la espera.
  res.json({
    desde: semana.desde,
    hasta: semana.hasta,
    // Los días con los que la pantalla vuelve a pedir la semana de al lado. Van armados desde
    // el backend para que la pantalla no tenga que hacer cuentas de calendario por su cuenta.
    semanaAnterior: semana.semanaAnterior,
    semanaSiguiente: semana.semanaSiguiente,
    dias: semana.dias.map((fecha) => ({
      fecha,
      turnos_guardia: turnos_guardia.filter((g) => g.fecha === fecha),
    })),
  });
});

// ============================================================================
// Reportes del Paciente
// ============================================================================

// Qué columnas de un reporte viajan al teléfono. Una sola definición para la lista y para el
// reporte suelto: si se escribiera dos veces, con el tiempo una de las dos mandaría de más.
//
// `texto_libre` no se pide: es el relato crudo que dictó el Asistente antes de ordenarlo en
// campos, ninguna pantalla del Cliente lo muestra, y sería el dato más delicado del reporte
// viajando al teléfono sin que nadie lo leyera.
//
// `medicacion` es lo que se le dio en ese turno, y va bajo el mismo interruptor que la lista de
// indicaciones: si la Prestadora decidió que la medicación no se muestra, no alcanza con
// esconder la lista y dejarla escrita adentro de cada reporte.
function columnasDelReporte(visibilidad) {
  return columnasSegunVisibilidad([
    'id', 'alimentacion',
    ['medicacion', 'cliente_medicacion_del_paciente'],
    ['signos_vitales', 'cliente_signos_vitales'],
    'estado_animo', 'incidentes', 'observaciones', 'foto_url', 'created_at',
    'turnos_guardia!inner(fecha, asistente_id, asistentes(nombre))',
  ], visibilidad);
}

// De qué tablas salió lo que se entrega de los reportes: los reportes siempre, los rangos
// normales de los signos vitales sólo cuando viajan, y las aclaraciones al pie sólo cuando hay.
function categoriasDelReporte(vitales, reportes) {
  return [
    'reportes',
    ...(vitales?.rangos ? ['rangos_referencia_vitales'] : []),
    ...(hayAclaraciones(reportes) ? ['aclaraciones_reporte'] : []),
  ];
}

appClientesRouter.get('/pacientes/:id/reportes', requiereRolCliente, exigeDePersonasAutorizadas('persona_autorizada_reportes'), async (req, res) => {
  const db = clienteDelPedido(req);
  const visibilidad = await visibilidadDeLaPersona(req);
  let paciente;
  try {
    paciente = await pacienteDelCliente(db, req.params.id, req);
  } catch (e) {
    return responderError(res, e);
  }
  if (!paciente) {
    return res.status(404).json({ error: 'Paciente no encontrado' });
  }

  // Los reportes se leen con el trabajo de la Prestadora, que no pasa por la regla de salud: se
  // le pregunta antes, con la credencial de la persona.
  if (!(await alcanzaLaInformacionDeSalud(db, paciente.id))) {
    return res.status(403).json({ error: 'No tiene acceso a la información de salud de este Paciente' });
  }

  // El reporte dice de quién habla, así que se piden directo. Buscarlos por los turnos que
  // cubrieron a esta persona traería también los reportes de los otros Pacientes del mismo
  // turno: el Cliente vería en la historia de su padre lo que se escribió sobre el vecino de
  // cuarto.
  //
  // Con el trabajo de la Prestadora, porque cada reporte trae su turno de guardia pegado (`turnos_guardia!inner`)
  // y la base sólo muestra turnos de guardia a quien tiene `persona_autorizada_turnos_guardia`. Con la credencial
  // de la persona, una persona autorizada con los reportes y sin los turnos de guardia vería la lista vacía.
  // El acceso a los reportes ya lo pidió la ruta, y el Paciente salió comprobado contra el Cliente.
  const columnas = columnasDelReporte(visibilidad);

  let data;
  try {
    data = await enLaPrestadora(paciente.prestadora_id, 'los reportes del Paciente', async (dbTrabajo) => {
      const { data: filas, error } = await dbTrabajo
        .from('reportes')
        .select(columnas)
        .eq('paciente_id', paciente.id)
        .order('created_at', { ascending: false })
        .limit(60);
      if (error) throw error;
      // Cada Reporte con sus aclaraciones al pie, leídas con el mismo trabajo y por lo mismo.
      return conSusAclaraciones(dbTrabajo, filas);
    });
  } catch (e) {
    return responderError(res, e);
  }

  // Los rangos van sólo si algún reporte trae signos cargados.
  const vitales = visibilidad.cliente_signos_vitales
    ? await rangosParaLosReportes(paciente.id, paciente.prestadora_id, data)
    : { rangos: null };

  // Son dato de salud: queda anotado quién los leyó antes de entregarlos.
  try {
    await anotarConsultaAHce(
      req.usuarioCliente,
      { pacienteId: paciente.id, categorias: categoriasDelReporte(vitales, data), origen: origenDelPedido(req) },
      { cliente: db },
    );
  } catch (e) {
    return responderError(res, e);
  }

  res.json({ reportes: data, rangosVitales: vitales.rangos });
});

// Un reporte suelto. Existe para que la pantalla que muestra un reporte no tenga que pedir la
// lista entera —hasta 60 reportes con todo adentro— para quedarse con uno solo: serían 59 días
// de información de salud de esa persona viajando al teléfono para descartarse en el acto.
appClientesRouter.get('/pacientes/:id/reportes/:reporteId', requiereRolCliente, exigeDePersonasAutorizadas('persona_autorizada_reportes'), async (req, res) => {
  const db = clienteDelPedido(req);
  const visibilidad = await visibilidadDeLaPersona(req);
  let paciente;
  try {
    paciente = await pacienteDelCliente(db, req.params.id, req);
  } catch (e) {
    return responderError(res, e);
  }
  if (!paciente) {
    return res.status(404).json({ error: 'Paciente no encontrado' });
  }

  // Lo mismo que la lista: antes de leer con el trabajo de la Prestadora, la regla de salud.
  if (!(await alcanzaLaInformacionDeSalud(db, paciente.id))) {
    return res.status(403).json({ error: 'No tiene acceso a la información de salud de este Paciente' });
  }

  // El filtro por Paciente no sobra aunque el reporte se pida por su id: sin él, quien conozca
  // el id de un reporte de otro Paciente lo leería pidiéndolo por esta dirección. Con el trabajo
  // de la Prestadora por el mismo motivo que la lista: el turno de guardia pegado al reporte.
  let data;
  try {
    data = await enLaPrestadora(paciente.prestadora_id, 'un reporte del Paciente', async (dbTrabajo) => {
      const { data: fila, error } = await dbTrabajo
        .from('reportes')
        .select(columnasDelReporte(visibilidad))
        .eq('id', req.params.reporteId)
        .eq('paciente_id', paciente.id)
        .maybeSingle();
      if (error) throw error;
      if (!fila) return null;
      const [conAclaraciones] = await conSusAclaraciones(dbTrabajo, [fila]);
      return conAclaraciones;
    });
  } catch (e) {
    return responderError(res, e);
  }
  if (!data) {
    return res.status(404).json({ error: 'Reporte no encontrado' });
  }

  const vitales = visibilidad.cliente_signos_vitales
    ? await rangosParaLosReportes(paciente.id, paciente.prestadora_id, [data])
    : { rangos: null };

  try {
    await anotarConsultaAHce(
      req.usuarioCliente,
      { pacienteId: paciente.id, categorias: categoriasDelReporte(vitales, [data]), origen: origenDelPedido(req) },
      { cliente: db },
    );
  } catch (e) {
    return responderError(res, e);
  }

  res.json({ reporte: data, rangosVitales: vitales.rangos });
});

// ============================================================================
// Alertas del Paciente (activas + historial resuelto — ver AI_PROMPTS.md IA Nivel 2)
// ============================================================================

appClientesRouter.get('/pacientes/:id/alertas', requiereRolCliente, exigeVisible('cliente_alertas_de_la_revision'), exigeDePersonasAutorizadas('persona_autorizada_alertas'), async (req, res) => {
  const db = clienteDelPedido(req);
  let paciente;
  try {
    paciente = await pacienteDelCliente(db, req.params.id, req);
  } catch (e) {
    return responderError(res, e);
  }
  if (!paciente) {
    return res.status(404).json({ error: 'Paciente no encontrado' });
  }

  // `campos_preocupantes` no se manda: es la lista de qué campo del reporte disparó la alerta,
  // la usa el Panel para que el Coordinador sepa dónde mirar, y ninguna pantalla del Cliente
  // la muestra. Es detalle clínico saliendo al teléfono sin que nadie lo lea.
  const { data, error } = await db
    .from('alertas')
    .select('id, nivel, descripcion, reportes_relacionados, resuelta_at, created_at')
    .eq('paciente_id', paciente.id)
    .order('created_at', { ascending: false })
    .limit(60);
  if (error) {
    return responderError(res, error);
  }

  // Son dato de salud: quién las leyó quedó anotado en la base, en la misma lectura.
  res.json({ alertas: data });
});

// ============================================================================
// Asistente Asignado — datos del Asistente que tuvo o tiene algún turno de guardia con este
// Paciente (las políticas de asistentes y certificados ya lo acotan a eso), estado del Certificado de Aptitud, evaluaciones anteriores, y el id del turno de guardia
// activa/última (para el botón de calificar).
//
// Además devuelve el tipo del Asistente con sus tres listas de tareas: qué le
// toca hacer, qué no le toca y qué tiene prohibido. Es el motivo por el que
// existe el catálogo de tipos: que el Cliente lo lea antes y no lo discuta en
// la puerta.
//
// Y el estado documental agregado, que arma `utils/estadoDocumentalParaElCliente.js`: cuántos
// documentos se le piden al Asistente y cuántos están al día. Cuentas y nada más: de acá no sale
// el nombre de ningún tipo de documento ni su número.
// ============================================================================

/** El turno de guardia que tiene a alguien en la casa ahora, o si no hay ninguna, la próxima con Asistente. */
async function turnoGuardiaEnCursoOProximo(dbTrabajo, pacienteId, hoy) {
  const { data: enCurso, error } = await dbTrabajo
    .from('turnos_guardia')
    .select('id, estado, asistente_id')
    .eq('paciente_id', pacienteId)
    .eq('estado', 'activa')
    .not('asistente_id', 'is', null)
    .order('fecha', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (enCurso) return enCurso;

  const { data: proxima, error: errorProxima } = await dbTrabajo
    .from('turnos_guardia')
    .select('id, estado, asistente_id')
    .eq('paciente_id', pacienteId)
    .eq('estado', 'programada')
    .not('asistente_id', 'is', null)
    .gte('fecha', hoy)
    .order('fecha', { ascending: true })
    .order('hora_inicio', { ascending: true })
    .limit(1)
    .maybeSingle();
  if (errorProxima) throw errorProxima;
  return proxima ?? null;
}

appClientesRouter.get('/pacientes/:id/asistente', requiereRolCliente, exigirFuncion(claveDeFuncion('directa.habilitado')), async (req, res) => {
  const db = clienteDelPedido(req);
  const visibilidad = await visibilidadDeLaPersona(req);
  let paciente;
  try {
    paciente = await pacienteDelCliente(db, req.params.id, req);
  } catch (e) {
    return responderError(res, e);
  }
  if (!paciente) {
    return res.status(404).json({ error: 'Paciente no encontrado' });
  }

  // Todo con el trabajo de la Prestadora y columnas contadas: la base no le deja al Cliente leer
  // Asistentes ni certificados, porque la protección por fila no recorta columnas y le abriría el
  // teléfono y el domicilio de quien trabaja. Lo que viaja es nombre, foto, tipo, si tiene el
  // certificado vigente y la cuenta de su documentación —nunca qué documento es cuál—.
  //
  // Y sólo del Asistente del turno de guardia en curso o de la próxima. El que atendió hace un mes ya no
  // está en esa casa, y su ficha no es de este Cliente.
  let turno_guardia;
  let asistente;
  let certificado;
  let documentos;
  let diasAviso;
  // El día de hoy, en la zona horaria de la Prestadora y leído con la sesión de quien pide.
  let hoy;
  try {
    hoy = await hoyEnLaPrestadora(db, paciente.prestadora_id);
    ({ turno_guardia, asistente, certificado, documentos, diasAviso } = await enLaPrestadora(paciente.prestadora_id, 'el Asistente del Paciente', async (dbTrabajo) => {
      const vigente = await turnoGuardiaEnCursoOProximo(dbTrabajo, paciente.id, hoy);
      if (!vigente?.asistente_id) return { turno_guardia: vigente };
      const [
        { data: ficha, error: errorFicha },
        { data: cert, error: errorCert },
        { data: docs, error: errorDocs },
        { data: prestadora, error: errorPrestadora },
      ] = await Promise.all([
        dbTrabajo
          .from('asistentes')
          .select('id, nombre, foto_url, tipo_asistente_id')
          .eq('id', vigente.asistente_id)
          .maybeSingle(),
        dbTrabajo
          .from('certificados')
          .select('activo, fecha_vencimiento')
          .eq('asistente_id', vigente.asistente_id)
          .eq('activo', true)
          .or(`fecha_vencimiento.is.null,fecha_vencimiento.gte.${hoy}`)
          .order('fecha_vencimiento', { ascending: false })
          .limit(1)
          .maybeSingle(),
        dbTrabajo
          .from('documentos_pedidos_al_asistente')
          .select('estado, fecha_vencimiento')
          .eq('asistente_id', vigente.asistente_id),
        dbTrabajo
          .from('prestadoras')
          .select('dias_aviso_vencimiento_documentos')
          .eq('id', paciente.prestadora_id)
          .maybeSingle(),
      ]);
      if (errorFicha) throw errorFicha;
      if (errorCert) throw errorCert;
      if (errorDocs) throw errorDocs;
      if (errorPrestadora) throw errorPrestadora;
      return {
        turno_guardia: vigente,
        // La foto sale con su enlace temporal, firmado mientras la conexión del trabajo sigue abierta.
        asistente: await conLaFotoDelAsistente(dbTrabajo, ficha),
        certificado: cert,
        documentos: docs,
        diasAviso: prestadora?.dias_aviso_vencimiento_documentos,
      };
    }));
  } catch (e) {
    return responderError(res, e);
  }

  if (!turno_guardia?.asistente_id || !asistente) {
    return res.json({ asistente: null, certificado: null, documentacion: null, evaluaciones: [], turnoGuardiaId: null });
  }

  // Qué es esta persona y qué le toca hacer. Sale del catálogo, que se lee desde un solo
  // lugar para que el Cliente y el Asistente vean exactamente la misma lista.
  const { tipo, tareas } = await tipoConSusTareas(
    asistente.tipo_asistente_id,
    paciente.prestadora_id
  );

  // El estado documental, agregado. El Cliente ve cuánto se cumplió de lo que la Prestadora le
  // pide al Asistente, y nunca qué documento es cuál: el nombre de un tipo de documento puede ser
  // dato de salud.
  const documentacion = estadoDocumentalParaElCliente({
    documentos: documentos || [],
    diasAviso: diasAviso ?? undefined,
    ahora: hoy,
  });

  // Las calificaciones anteriores solo se piden si esta Prestadora deja calificar. Donde la
  // función está apagada, mostrar las estrellas que alguien puso antes sería seguir puntuando
  // a un trabajador por la ventana.
  // Y lo mismo si la Prestadora no tiene contratadas las calificaciones: el dato se omite.
  let evaluaciones = [];
  if (visibilidad.cliente_califica_al_asistente && await funcionHabilitada(req, claveDeFuncion('calificaciones.habilitado'))) {
    const { data, error } = await db
      .from('calificaciones_asistente')
      .select('id, estrellas, comentario, created_at')
      .eq('asistente_id', turno_guardia.asistente_id)
      .eq('paciente_id', paciente.id)
      .order('created_at', { ascending: false });
    if (error) return responderError(res, error);
    evaluaciones = data || [];
  }

  res.json({
    asistente: { nombre: asistente.nombre, foto_url: asistente.foto_url },
    tipo,
    tareas,
    certificado: certificado || null,
    documentacion,
    evaluaciones,
    turnoGuardiaId: turno_guardia.id,
  });
});

// ============================================================================
// Calificación del Asistente al cierre de un turno de guardia (tabla calificaciones_asistente).
// ============================================================================

// Calificar es una de las dos acciones de escritura que tiene el Cliente, y viene negada de
// fábrica para todas las personas autorizadas: poner estrellas y un comentario sobre el trabajo de alguien es un
// acto del titular. Lo decide la instrucción que el titular firmó, y no la columna `rol` del
// miembro: «solo lectura o no» no distingue entre las dos acciones de escritura ni permite dar
// una sin la otra.
appClientesRouter.post('/turnos-guardia/:turnoGuardiaId/calificar', requiereRolCliente, exigirFuncion(claveDeFuncion('calificaciones.habilitado')), exigeVisible('cliente_califica_al_asistente'), exigeDePersonasAutorizadas('persona_autorizada_califica_al_asistente'), async (req, res) => {
  const { estrellas, comentario } = req.body || {};
  if (!Number.isInteger(estrellas) || estrellas < 1 || estrellas > 5) {
    return res.status(400).json({ error: 'La calificación debe ser un número entero de 1 a 5' });
  }

  // El turno se busca por la lista de Pacientes, no por la columna vieja. Un turno puede cubrir
  // a más de una persona de la misma casa, y la calificación es del Asistente por ese turno: se
  // guarda contra el Paciente del Cliente que califica, tomando el primero por orden de
  // nombre cuando son varios, para que dos calificaciones del mismo turno no queden colgadas de
  // Pacientes distintos según el orden en que la base devuelva las filas.
  //
  // Esta búsqueda va con el trabajo de la Prestadora, porque trae el turno de guardia pegado y la base sólo
  // muestra turnos de guardia a quien tiene `persona_autorizada_turnos_guardia`, que esta ruta no pide. Con la
  // credencial de la persona, una persona autorizada que puede calificar y no ver la agenda no
  // encontraría el turno. El filtro por el Cliente no sobra: el trabajo ve todos los turnos de la
  // Prestadora, y la calificación sólo se ofrece sobre los de sus Pacientes.
  let filas;
  try {
    filas = await enLaPrestadora(req.usuarioCliente.prestadoraId, 'el turno a calificar', async (dbTrabajo) => {
      const { data, error } = await dbTrabajo
        .from('turno_guardia_pacientes')
        .select(`paciente_id, pacientes!inner(cliente_id, ${FICHA_NOMBRE}), turnos_guardia!inner(id, asistente_id, prestadora_id)`)
        .eq('turno_guardia_id', req.params.turnoGuardiaId)
        .eq('pacientes.cliente_id', req.usuarioCliente.clienteId);
      if (error) throw error;
      return data;
    });
  } catch (e) {
    return responderError(res, e);
  }
  const fila = (filas ?? [])
    .slice()
    .sort((a, b) => (a.pacientes?.persona?.nombre_visible ?? '').localeCompare(b.pacientes?.persona?.nombre_visible ?? ''))[0];
  if (!fila) {
    return res.status(404).json({ error: 'Turno de guardia no encontrado' });
  }
  const turno_guardia = { ...fila.turnos_guardia, paciente_id: fila.paciente_id };
  // Un turno de guardia que quedó sin cubrir no tiene a quién calificar. Sin este corte, el INSERT
  // manda asistente_id en NULL contra una columna obligatoria y devuelve un 500 sin
  // explicación.
  if (!turno_guardia.asistente_id) {
    return res.status(400).json({ error: 'turno_guardia_sin_asistente' });
  }

  // La calificación se escribe con la credencial de la persona: la base comprueba que sea de su
  // Cliente y que tenga el acceso para calificar. La Prestadora sale de la fila del Paciente que la
  // base le deja ver, no del pedido.
  const db = clienteDelPedido(req);
  const { data: paciente } = await db
    .from('pacientes')
    .select('id, prestadora_id')
    .eq('id', turno_guardia.paciente_id)
    .eq('cliente_id', req.usuarioCliente.clienteId)
    .maybeSingle();
  if (!paciente) {
    return res.status(404).json({ error: 'Turno de guardia no encontrado' });
  }

  const { error } = await db.from('calificaciones_asistente').insert({
    asistente_id: turno_guardia.asistente_id,
    paciente_id: paciente.id,
    cliente_id: req.usuarioCliente.clienteId,
    turno_guardia_id: turno_guardia.id,
    prestadora_id: paciente.prestadora_id,
    estrellas,
    comentario: comentario || null,
  });
  if (error) {
    return responderError(res, error);
  }

  res.json({ ok: true });
});

// ============================================================================
// Notificaciones push (Web Push API + VAPID) — mismo contrato que appAsistentes.js,
// generalizado del lado de push.js a cliente_id.
// ============================================================================

appClientesRouter.post('/push/suscribir', requiereRolCliente, async (req, res) => {
  const { endpoint, keys } = req.body || {};
  if (!endpoint || !keys?.p256dh || !keys?.auth) {
    return res.status(400).json({ error: 'Suscripción push incompleta' });
  }

  // La suscripción se guarda a nombre del Cliente, no de quien la registró. Los mensajes se
  // mandan con `enviarPushCliente(cliente.id)`, así que una fila guardada con el identificador
  // propio de la persona no la encuentra nadie: para el titular daba igual —su identificador y
  // el de su Cliente son el mismo—, pero quien es persona autorizada y no es el titular se
  // suscribía y no recibía nunca ninguno.
  const { error } = await guardarSuscripcionPush({
    prestadoraId: req.usuarioCliente.prestadoraId,
    rol: 'cliente',
    usuarioId: req.usuarioCliente.clienteId,
    endpoint,
    keys,
    userAgent: req.headers['user-agent'],
  });
  if (error) {
    return responderError(res, error);
  }

  res.json({ ok: true });
});

appClientesRouter.delete('/push/suscribir', requiereRolCliente, async (req, res) => {
  const { endpoint } = req.body || {};
  if (!endpoint) {
    return res.status(400).json({ error: 'Falta el endpoint de la suscripción' });
  }

  const { error } = await clienteDelPedido(req)
    .from('push_subscriptions')
    .delete()
    .eq('endpoint', endpoint)
    .eq('cliente_id', req.usuarioCliente.clienteId);
  if (error) {
    return responderError(res, error);
  }

  res.json({ ok: true });
});

// ============================================================================
// El acceso al Match
// ============================================================================

appClientesRouter.get('/acceso/:pacienteId', requiereRolCliente, exigeVisible('cliente_pagos_y_suscripcion'), exigeDePersonasAutorizadas('persona_autorizada_dinero'), async (req, res) => {
  if (!elClienteEntraAMatch()) return responderError(res, new ErrorConMotivo('intermediacion_no_habilitado'));
  // Con el trabajo de la Prestadora, por la forma de cobro pegada: la base sólo le deja ver al
  // Cliente las formas que la Prestadora ofrece hoy, y un acceso contratado con una que ya no se
  // ofrece perdería el dato de si se renueva solo. El filtro por el Cliente es el que acota.
  let data;
  try {
    data = await enLaPrestadora(req.usuarioCliente.prestadoraId, 'el acceso al Match', async (dbTrabajo) => {
      const { data: fila, error } = await dbTrabajo
        .from('accesos_intermediacion')
        .select(
          // La moneda viaja con el importe y no se deduce: un importe suelto se lee en la moneda de
          // quien mira, y la Prestadora puede estar en otro país.
          'id, estado, importe, moneda, gratis_hasta, proximo_cobro, cancelada_en, vigente_hasta, ' +
            'formas_de_cobro_intermediacion(renueva_sola)'
        )
        .eq('cliente_id', req.usuarioCliente.clienteId)
        .eq('paciente_id', req.params.pacienteId)
        .maybeSingle();
      if (error) throw error;
      return fila;
    });
  } catch (e) {
    return responderError(res, e);
  }
  // La pantalla necesita saber si hay renovación que apagar para decidir si ofrece la baja, y no
  // tiene por qué recibir la forma de cobro entera para eso.
  const acceso = data
    ? {
        ...sinLaFormaDeCobro(data),
        renueva_sola: Boolean(data.formas_de_cobro_intermediacion?.renueva_sola),
      }
    : data;
  res.json({ acceso });
});

function sinLaFormaDeCobro({ formas_de_cobro_intermediacion: _forma, ...resto }) {
  return resto;
}

// ============================================================================
// Las facturas del Cliente — la ventanilla
//
// LA CUENTA YA ESTABA HECHA Y NO SE VOLVIÓ A HACER ACÁ. Lo facturado menos lo cobrado lo resuelve
// la vista `saldos_cliente`, que es el único lugar donde vive esa resta, y el estado de hoy lo
// calcula la base con la fecha de vencimiento. Repetir la resta del lado del backend daría dos
// respuestas posibles para la misma pregunta, y una de las dos la vería el Cliente.
//
// LO QUE SE MUESTRA ES EL DESGLOSE, no un total suelto. Un importe sin decir de qué es no se
// puede comprobar ni discutir: cada renglón dice a qué Paciente y a qué Servicio corresponde.
//
// LOS COBROS ANULADOS VAN TAMBIÉN, marcados. Anular no es borrar: un pago que se anotó y después
// se dio de baja, desaparecido de la pantalla, es indistinguible de uno que nunca existió, y
// quien pagó tiene derecho a ver ese movimiento. El motivo de la anulación no viaja: es una nota
// interna de la Prestadora.
//
// ENTRA POR LAS DOS PUERTAS QUE YA EXISTEN: el interruptor de la Prestadora
// —`cliente_pagos_y_suscripcion`— y el acceso que el titular reparte —`persona_autorizada_dinero`—. Ningún
// permiso nuevo: quien ya podía ver la cuota del Match es quien puede ver esto.
//
// Y CON UN SOFTWARE DE COBRANZAS CONECTADO, ESA RESTA NO SALE DE ACÁ. Si la Prestadora eligió que
// el seguimiento de la cobranza es de otro software, el que sabe cuánto debe este Cliente es él, y
// este sistema deja de calcular: lo que se entrega es el período y lo que se facturó —que son
// datos guardados—, sin el saldo, sin lo cobrado y sin el estado. **No se manda un cero ni un
// vacío en su lugar**: un cero dice que no debe nada, y eso es una afirmación que acá ya no se
// puede hacer. La ausencia del dato es la respuesta, y la respuesta lo dice en
// `sigue_la_cobranza`, con el mismo nombre con el que ya lo dice el Panel.
//
// Esto no se contesta con un error, como sí lo hace el Panel: el Cliente no configuró nada y no
// tiene otra pantalla adonde ir, así que su ventanilla sigue abierta con lo que sí se sabe.
// ============================================================================

/** Lo que se le entrega al Cliente de cada factura. La resta, cuando corresponde, viene adentro. */
const COLUMNAS_DE_LA_FACTURA =
  'factura_id, periodo, moneda, monto_total, cobrado, saldo, estado, fecha_emision, fecha_vencimiento';

/** El saldo de una factura de este Cliente, o null. Nunca se busca una factura sin decir de quién es.
 *  La vista se lee con los permisos de quien pide, así que la base sólo deja ver las de su Cliente. */
async function saldoDelCliente(db, req, facturaId) {
  const { data, error } = await db
    .from('saldos_cliente')
    .select(COLUMNAS_DE_LA_FACTURA)
    .eq('factura_id', facturaId)
    .eq('cliente_id', req.usuarioCliente.clienteId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ?? null;
}

/**
 * Cuáles de estas facturas tienen el comprobante guardado. Devuelve un conjunto de identificadores.
 *
 * Es una consulta aparte y no una columna más de la vista: la vista es la resta, y esto es dónde
 * quedó un archivo. La ruta no sale de acá —al teléfono no le sirve y sí serviría para que quede
 * escrita en algún registro—: lo único que viaja es si hay comprobante o no.
 */
async function facturasConComprobante(db, req, facturaIds) {
  if (facturaIds.length === 0) return new Set();
  const { data, error } = await db
    .from('facturas_cliente')
    .select('id')
    .in('id', facturaIds)
    .eq('cliente_id', req.usuarioCliente.clienteId)
    .not('comprobante_archivo', 'is', null);
  if (error) throw new Error(error.message);
  return new Set((data || []).map((f) => f.id));
}

appClientesRouter.get('/facturas', requiereRolCliente, exigirFuncion(claveDeFuncion('directa.facturas_para_la_familia')), exigeVisible('cliente_pagos_y_suscripcion'), exigeDePersonasAutorizadas('persona_autorizada_dinero'), async (req, res) => {
  let laLlevaOtro;
  let entrega;
  try {
    laLlevaOtro = await laCobranzaLaLlevaOtroSoftware(req.usuarioCliente.prestadoraId);
    entrega = await laPrestadoraEntregaLaFactura(req.usuarioCliente.prestadoraId);
  } catch (e) {
    return responderError(res, e);
  }

  const db = clienteDelPedido(req);
  const { data, error } = await db
    .from('saldos_cliente')
    .select(COLUMNAS_DE_LA_FACTURA)
    .eq('cliente_id', req.usuarioCliente.clienteId)
    .order('periodo', { ascending: false });
  if (error) return responderError(res, error);

  let facturas = laLlevaOtro ? (data || []).map(sinLoQueSeCalculaAca) : data || [];

  // Con la entrega apagada no se dice ni cuáles tiena mano: la Prestadora hace llegar la factura
  // por su cuenta, y contar acá que existe un archivo que no se puede bajar es peor que no decir
  // nada.
  if (entrega) {
    let conComprobante;
    try {
      conComprobante = await facturasConComprobante(db, req, facturas.map((f) => f.factura_id));
    } catch (e) {
      return responderError(res, e);
    }
    facturas = facturas.map((f) => ({ ...f, tiene_comprobante: conComprobante.has(f.factura_id) }));
  }

  res.json({ facturas, sigue_la_cobranza: !laLlevaOtro, entrega_la_factura: entrega });
});

appClientesRouter.get('/facturas/:facturaId', requiereRolCliente, exigirFuncion(claveDeFuncion('directa.facturas_para_la_familia')), exigeVisible('cliente_pagos_y_suscripcion'), exigeDePersonasAutorizadas('persona_autorizada_dinero'), async (req, res) => {
  let factura;
  let laLlevaOtro;
  let entrega;
  let conComprobante;
  const db = clienteDelPedido(req);
  try {
    laLlevaOtro = await laCobranzaLaLlevaOtroSoftware(req.usuarioCliente.prestadoraId);
    entrega = await laPrestadoraEntregaLaFactura(req.usuarioCliente.prestadoraId);
    factura = await saldoDelCliente(db, req, req.params.facturaId);
    conComprobante = entrega && factura ? await facturasConComprobante(db, req, [factura.factura_id]) : new Set();
  } catch (e) {
    return responderError(res, e);
  }
  if (!factura) return res.status(404).json({ error: 'Factura no encontrada' });
  if (laLlevaOtro) factura = sinLoQueSeCalculaAca(factura);
  if (entrega) factura = { ...factura, tiene_comprobante: conComprobante.has(factura.factura_id) };

  const { data: renglones, error: errorRenglones } = await db
    .from('facturas_cliente_items')
    .select('id, descripcion, monto, moneda, paciente_id, servicio_id')
    .eq('factura_id', factura.factura_id)
    .order('created_at', { ascending: true });
  if (errorRenglones) return responderError(res, errorRenglones);

  const { data: cobros, error: errorCobros } = await db
    .from('cobros_cliente')
    .select('id, monto, moneda, fecha_cobro, medio, estado')
    .eq('factura_id', factura.factura_id)
    .order('fecha_cobro', { ascending: false });
  if (errorCobros) return responderError(res, errorCobros);

  res.json({
    factura,
    renglones: renglones || [],
    cobros: cobros || [],
    sigue_la_cobranza: !laLlevaOtro,
    entrega_la_factura: entrega,
  });
});

/**
 * Bajar el comprobante de una factura.
 *
 * QUÉ SE ENTREGA. Un enlace temporal, no el archivo: el depósito es privado y así el
 * teléfono lo baja derecho de ahí sin que el backend tenga que pasar los bytes por el medio.
 *
 * CON LA ENTREGA APAGADA NO HAY COMPROBANTE ACÁ. La Prestadora eligió hacer llegar la factura por su
 * cuenta, y se contesta lo mismo que si no existiera: la pantalla no ofrece el botón, y quien
 * llame a la dirección igual no llega a ningún lado.
 *
 * LAS DOS PUERTAS DE SIEMPRE: el interruptor de la Prestadora y el acceso que reparte el titular.
 * Ningún permiso nuevo: quien ya podía ver la factura es quien puede bajarla.
 */
appClientesRouter.get('/facturas/:facturaId/comprobante', requiereRolCliente, exigirFuncion(claveDeFuncion('directa.facturas_para_la_familia')), exigeVisible('cliente_pagos_y_suscripcion'), exigeDePersonasAutorizadas('persona_autorizada_dinero'), async (req, res) => {
  let entrega;
  try {
    entrega = await laPrestadoraEntregaLaFactura(req.usuarioCliente.prestadoraId);
  } catch (e) {
    return responderError(res, e);
  }
  if (!entrega) return res.status(404).json({ error: 'Comprobante no encontrado' });

  // La factura se busca diciendo de quién es, siempre, y con la credencial de la persona: la base
  // sólo le deja ver las de su Cliente.
  const { data: factura, error } = await clienteDelPedido(req)
    .from('facturas_cliente')
    .select('comprobante_archivo')
    .eq('id', req.params.facturaId)
    .eq('cliente_id', req.usuarioCliente.clienteId)
    .maybeSingle();
  if (error) return responderError(res, error);
  if (!factura?.comprobante_archivo) return res.status(404).json({ error: 'Comprobante no encontrado' });

  const direccion = await direccionParaBajarElComprobante(req.usuarioCliente.prestadoraId, factura.comprobante_archivo);
  if (!direccion) return res.status(502).json({ error: 'El comprobante no se pudo preparar' });

  res.json({ direccion });
});

// ============================================================================
// El pase de guardia — el código que el Cliente muestra en pantalla
//
// Cuando llega el Asistente, quien está en la casa abre esto y le muestra el código. Se renueva
// solo cada pocos segundos —los que configuró la Prestadora—, así que una foto de la pantalla no
// sirve un minuto después. No se usa un cartel impreso: pegado en la puerta sería un secreto
// permanente a la vista de cualquiera que pase.
//
// Lo muestra cualquiera de las personas autorizadas, sin acceso especial: no revela ningún dato del
// Paciente ni de la Prestadora, y su único efecto es dejar entrar a quien ya tenía el turno de guardia
// asignada. El código vale para todas las personas autorizadas —sujeto_tipo 'cliente'—, así que da lo mismo
// cuál de sus miembros esté en la casa ese día.
// ============================================================================

appClientesRouter.get('/codigo-de-presencia', requiereRolCliente, exigirFuncion(claveDeFuncion('directa.habilitado')), async (req, res) => {
  try {
    const { codigo, segundos, expiraEn } = await codigoParaMostrar({
      prestadoraId: req.usuarioCliente.prestadoraId,
      sujetoTipo: 'cliente',
      sujetoId: req.usuarioCliente.clienteId,
    });
    res.json({ codigo, segundos, expiraEn });
  } catch (e) {
    responderError(res, e);
  }
});

// ============================================================================
// La vidriera del Match: buscar Asistentes y ver su perfil público
//
// QUÉ RESUELVE. Hasta acá, en la modalidad Match existía todo el andamiaje —la base, los
// disparadores, los cobros, el consentimiento— y no existía la modalidad: el Cliente no podía
// buscar un Asistente ni verlo. Estas dos direcciones son eso, y nada más que eso.
//
// LO QUE NO ESTÁ ACÁ, A PROPÓSITO: el dato de contacto. Llegar a la persona es justamente lo
// que el Match vende, se descuenta de un paquete y tiene su propio circuito
// (`contactos_vistos_intermediacion`). De estas dos direcciones no sale un teléfono ni un correo
// por ningún camino: la consulta no pide esas columnas (`perfilPublicoDeAsistente.js`).
//
// LA PUERTA ES LA MODALIDAD, Y NO UN INTERRUPTOR NUEVO. La Prestadora que no ofrece
// Match no tiene vidriera, y eso ya está dicho en `prestadora_modalidades`. Un
// interruptor aparte para lo mismo sería la misma decisión escrita en dos lugares.
//
// EL ORDEN LO DECIDE UNA FUNCIÓN DE RIESGO, NO EL GUSTO DE LA PANTALLA. Con
// `ranking_plataforma` apagada —que es como nace— la lista sale mezclada parejo. El motivo
// está escrito en `perfilPublicoDeAsistente.js` y es legal, no estético.
// ============================================================================

/** Cuánta gente entra en una pantalla de la vidriera, y cuántas opiniones se leen de una. */
const TOPE_DE_LA_VIDRIERA = 60;
const TOPE_DE_OPINIONES = 30;

/** Quién entra en la vidriera: de esta Prestadora, activo, en Match y tomando trabajo.
 *  Con el trabajo de la Prestadora (`dbTrabajo`), porque la base sólo le deja ver al Cliente los
 *  Asistentes que ya la atienden, y la vidriera muestra justamente a los que todavía no. Lo mismo
 *  vale para su documentación y sus calificaciones públicas, más abajo. */
function poolDeLaPrestadora(dbTrabajo) {
  return dbTrabajo
    .from('asistentes')
    .select(COLUMNAS_PERFIL_PUBLICO)
    .eq('estado', 'activo')
    .eq('disponible', true)
    .is('deleted_at', null)
    // Un Asistente con la cuenta desactivada no se ofrece.
    .eq('cuenta_desactivada', false)
    .contains('canales', [MODALIDAD.INTERMEDIACION]);
}

/** Corta el paso donde la Prestadora no ofrece la modalidad. Mismo motivo en las dos rutas. */
async function exigeVidriera() {
  if (!elClienteEntraAMatch()) {
    throw new ErrorConMotivo('intermediacion_no_habilitado');
  }
}

/**
 * El estado documental de varios Asistentes de una vez, con las mismas reglas que el de uno
 * solo. Dos consultas para toda la lista y no dos por persona: con veinte perfiles serían
 * cuarenta viajes a la base para contestar una pantalla.
 */
async function documentacionDeVarios(dbTrabajo, asistenteIds, hoy) {
  if (!asistenteIds.length) return new Map();

  // Con el trabajo de la Prestadora: los documentos no tienen política que deje leerlos a un
  // Cliente, y son de Asistentes que no la atienden.
  const [{ data: documentos, error }, { data: prestadora, error: errorPrestadora }] = await Promise.all([
    dbTrabajo
      .from('documentos_pedidos_al_asistente')
      .select('asistente_id, estado, fecha_vencimiento')
      .in('asistente_id', asistenteIds),
    dbTrabajo
      .from('prestadoras')
      .select('dias_aviso_vencimiento_documentos')
      .maybeSingle(),
  ]);
  if (error) throw error;
  if (errorPrestadora) throw errorPrestadora;

  const porAsistente = new Map();
  for (const id of asistenteIds) {
    porAsistente.set(
      id,
      estadoDocumentalParaElCliente({
        documentos: (documentos || []).filter((d) => d.asistente_id === id),
        diasAviso: prestadora?.dias_aviso_vencimiento_documentos ?? undefined,
        ahora: hoy,
      })
    );
  }
  return porAsistente;
}

/** Las calificaciones públicas de varios Asistentes, o un mapa vacío si acá no se califica. */
async function calificacionesDeVarios(dbTrabajo, asistenteIds, visibilidad) {
  if (!visibilidad.cliente_califica_al_asistente || !asistenteIds.length) return new Map();
  // Con el trabajo de la Prestadora: son las calificaciones que dejaron otros Clientes, y la base
  // sólo le deja ver a cada uno las suyas.
  const { data, error } = await dbTrabajo
    .from('calificaciones_asistente')
    .select('asistente_id, estrellas')
    .eq('visible_publica', true)
    .in('asistente_id', asistenteIds);
  if (error) throw error;

  const porAsistente = new Map();
  for (const id of asistenteIds) {
    porAsistente.set(id, promedioDeCalificaciones((data || []).filter((c) => c.asistente_id === id)));
  }
  return porAsistente;
}

/** Los tipos de Asistente que aparecen en la vidriera, armados para mostrar. */
export async function tiposDeLaVidriera(db, tipoIds) {
  if (!tipoIds.length) return new Map();
  // La base deja ver los tipos generales y los de la Prestadora de quien pide, y ningún otro.
  const { data, error } = await db
    .from('tipos_asistente')
    .select('id, clave, nombre, prestadora_id')
    .in('id', tipoIds);
  if (error) throw error;
  return new Map((data || []).map((t) => [t.id, t]));
}

appClientesRouter.get('/intermediacion/asistentes', requiereRolCliente, async (req, res) => {
  try {
    await exigeVidriera();
    const prestadoraId = req.usuarioCliente.prestadoraId;
    const visibilidad = await visibilidadDelPedido(req);
    // El día de hoy, en la zona horaria de la Prestadora y leído con la sesión de quien pide.
    const hoy = await hoyEnLaPrestadora(clienteDelPedido(req), prestadoraId);

    // Las opciones de los filtros salen del pool y no de una lista escrita: un lugar en el que
    // no trabaja nadie no se ofrece, porque elegirlo devolvería siempre vacío.
    const vidriera = (trabajo, hacer) => enLaPrestadora(prestadoraId, trabajo, hacer);
    const todos = await vidriera('la vidriera del Match', async (dbTrabajo) => {
      const { data, error } = await poolDeLaPrestadora(dbTrabajo);
      if (error) throw error;
      return data;
    });
    const tiposOfrecidos = [...new Set((todos || []).map((a) => a.tipo_asistente_id).filter(Boolean))];

    // Dónde trabaja cada uno. Está en la tabla que cruza a la persona con cada lugar, así que el
    // filtro se resuelve acá y no en la consulta de Asistentes: se piden los lugares de todo el pool
    // una sola vez, y con eso se arma tanto la lista de opciones como el recorte. Con la
    // credencial del Cliente: los lugares y quién trabaja en cada uno los lee toda la Prestadora.
    const lugaresPorAsistente = await lugaresDeVarias(
      clienteDelPedido(req), 'asistente_lugares', 'asistente_id', (todos || []).map((a) => a.id), prestadoraId
    );
    const lugaresOfrecidos = await lugaresPorNombre(
      clienteDelPedido(req), [...new Set([...lugaresPorAsistente.values()].flat())], prestadoraId
    );

    const lugarElegido = req.query.zona ? String(req.query.zona) : null;
    const delLugar = (id) => !lugarElegido || (lugaresPorAsistente.get(id) || []).includes(lugarElegido);

    const { asistentes, documentacion, calificaciones } = await vidriera('la vidriera del Match', async (dbTrabajo) => {
      let consulta = poolDeLaPrestadora(dbTrabajo).limit(TOPE_DE_LA_VIDRIERA);
      if (req.query.tipo) consulta = consulta.eq('tipo_asistente_id', String(req.query.tipo));

      const { data: todosLosAsistentes, error } = await consulta;
      if (error) throw error;
      const delPool = (todosLosAsistentes || []).filter((a) => delLugar(a.id));

      const ids = delPool.map((a) => a.id);
      const [docs, califs, conSuFoto] = await Promise.all([
        documentacionDeVarios(dbTrabajo, ids, hoy),
        calificacionesDeVarios(dbTrabajo, ids, visibilidad),
        // La foto sale con su enlace temporal, firmado mientras la conexión del trabajo sigue abierta.
        Promise.all(delPool.map((asistente) => conLaFotoDelAsistente(dbTrabajo, asistente))),
      ]);
      return { asistentes: conSuFoto, documentacion: docs, calificaciones: califs };
    });
    const tipos = await tiposDeLaVidriera(clienteDelPedido(req), tiposOfrecidos);

    const nombreDe = new Map(lugaresOfrecidos.map((l) => [l.id, l.nombre]));
    const perfiles = asistentes.map((asistente) =>
      perfilPublicoDeAsistente({
        asistente: {
          ...asistente,
          zonas: (lugaresPorAsistente.get(asistente.id) || []).map((id) => nombreDe.get(id)).filter(Boolean),
        },
        tipo: tipos.get(asistente.tipo_asistente_id) || null,
        documentacion: documentacion.get(asistente.id) || null,
        calificacion: calificaciones.get(asistente.id) || null,
        hoy,
      })
    );

    const porCalificacion = await funcionDeRiesgoEncendida(prestadoraId, FUNCION_QUE_HABILITA_EL_ORDEN);
    const orden = porCalificacion ? ORDEN.CALIFICACION : ORDEN.NEUTRO;

    res.json({
      asistentes: ordenarPool(perfiles, { orden, semilla: hoy }),
      // Viaja para que la pantalla pueda decir en qué orden está mirando, y no prometa uno
      // que no existe.
      orden,
      zonas: lugaresOfrecidos,
      tipos: tiposOfrecidos.map((id) => tipos.get(id)).filter(Boolean),
    });
  } catch (e) {
    responderError(res, e);
  }
});

appClientesRouter.get('/intermediacion/asistentes/:id', requiereRolCliente, async (req, res) => {
  try {
    await exigeVidriera();
    const prestadoraId = req.usuarioCliente.prestadoraId;
    const visibilidad = await visibilidadDelPedido(req);
    // El día de hoy, en la zona horaria de la Prestadora y leído con la sesión de quien pide.
    const hoy = await hoyEnLaPrestadora(clienteDelPedido(req), prestadoraId);

    // Se busca adentro del pool y no en la tabla entera: quien no está en la vidriera no tiene
    // perfil público, aunque alguien pruebe la dirección con su identificador.
    // Todo lo de la persona, con el trabajo de la Prestadora, por lo mismo que la vidriera; las
    // opiniones escritas, además, son de otros Clientes, que la base no le deja ver a éste.
    const perfil = await enLaPrestadora(prestadoraId, 'un perfil de la vidriera del Match', async (dbTrabajo) => {
      const { data: delPool, error } = await poolDeLaPrestadora(dbTrabajo)
        .eq('id', req.params.id)
        .maybeSingle();
      if (error) throw error;
      if (!delPool) return null;

      const [docs, califs] = await Promise.all([
        documentacionDeVarios(dbTrabajo, [delPool.id], hoy),
        calificacionesDeVarios(dbTrabajo, [delPool.id], visibilidad),
      ]);

      // Las opiniones escritas, sin quién las escribió: quien calificó es un Cliente, y su
      // nombre no es parte de lo que se publica. Van sólo las que el Administrador dejó visibles.
      let escritas = [];
      if (visibilidad.cliente_califica_al_asistente) {
        const { data, error: errorOpiniones } = await dbTrabajo
          .from('calificaciones_asistente')
          .select('id, estrellas, comentario, created_at')
          .eq('asistente_id', delPool.id)
          .eq('visible_publica', true)
          .order('created_at', { ascending: false })
          .limit(TOPE_DE_OPINIONES);
        if (errorOpiniones) throw errorOpiniones;
        escritas = data || [];
      }
      return {
        // La foto sale con su enlace temporal, firmado mientras la conexión del trabajo sigue abierta.
        asistente: await conLaFotoDelAsistente(dbTrabajo, delPool),
        documentacion: docs,
        calificaciones: califs,
        opiniones: escritas,
      };
    });
    // El que no existe y el que está fuera de la vidriera contestan lo mismo: desde afuera se
    // tienen que ver iguales.
    if (!perfil) throw new ErrorConMotivo('no_encontrado');
    const { asistente, documentacion, calificaciones, opiniones } = perfil;

    const tipos = await tiposDeLaVidriera(
      clienteDelPedido(req), asistente.tipo_asistente_id ? [asistente.tipo_asistente_id] : []
    );

    // Con la credencial del Cliente, por lo mismo que en la vidriera.
    const dondeTrabaja = await nombresDeLugares(
      clienteDelPedido(req),
      await lugaresDe(clienteDelPedido(req), 'asistente_lugares', 'asistente_id', asistente.id, prestadoraId),
      prestadoraId
    );

    res.json({
      asistente: perfilPublicoDeAsistente({
        asistente: { ...asistente, zonas: dondeTrabaja },
        tipo: tipos.get(asistente.tipo_asistente_id) || null,
        documentacion: documentacion.get(asistente.id) || null,
        calificacion: calificaciones.get(asistente.id) || null,
        hoy,
      }),
      opiniones,
    });
  } catch (e) {
    responderError(res, e);
  }
});

// ============================================================================
// VER CÓMO LLEGAR A UN ASISTENTE: LA ACTIVACIÓN AL INTENTAR VER EL CONTACTO
//
// QUÉ RESUELVE. El dato de contacto es lo que el Match vende, y hasta acá no se le abría a
// ningún Cliente por ningún camino: el descuento del saldo estaba escrito en la base y en
// `utils/contactosIntermediacion.js`, y no lo llamaba nadie. Estas dos direcciones son el botón que
// faltaba, y todo lo que deciden vive en `utils/contactoDelAsistente.js`.
//
// DOS DIRECCIONES Y NO UNA, A PROPÓSITO. La primera dice qué va a pasar y no toca nada; la
// segunda cobra. Así abrir un contacto no puede ser nunca el efecto colateral de haber mirado
// una pantalla: hace falta un pedido aparte, que ninguna aplicación manda sin que alguien toque
// el botón y confirme.
//
// LA PLATA NO LA MIRA CUALQUIERA DE LAS PERSONAS AUTORIZADAS. Activar un cobro es plata, así que el botón lleva
// los mismos dos candados que el acceso —lo que la Prestadora muestra
// (`cliente_pagos_y_suscripcion`) y lo que el titular repartió (`persona_autorizada_dinero`)—. Preguntar
// cómo está el contacto no los lleva: quien no mira la plata puede ver el dato ya abierto, y no
// se entera de cuánto sale ni de cuánto saldo queda.
// ============================================================================

/** El Asistente de la vidriera al que se le quiere ver el contacto o escribir. Fuera del pool no
 *  hay perfil, contacto ni hilo, aunque alguien pruebe el identificador. */
async function asistenteDeLaVidriera(req, trabajo) {
  const asistente = await enLaPrestadora(req.usuarioCliente.prestadoraId, trabajo, async (dbTrabajo) => {
    const { data, error } = await poolDeLaPrestadora(dbTrabajo).eq('id', req.params.id).maybeSingle();
    if (error) throw error;
    return data;
  });
  if (!asistente) throw new ErrorConMotivo('no_encontrado');
  return asistente;
}

appClientesRouter.get('/intermediacion/asistentes/:id/contacto', requiereRolCliente, async (req, res) => {
  try {
    await exigeVidriera();
    const asistente = await asistenteDeLaVidriera(req, 'ver el contacto de un Asistente del Match');

    const visibilidad = await visibilidadDelPedido(req);
    const accesos = await accesosDelPedido(req);
    const miraElDinero = Boolean(visibilidad.cliente_pagos_y_suscripcion && accesos.persona_autorizada_dinero);

    const estado = await comoEstaElContacto({
      prestadoraId: req.usuarioCliente.prestadoraId,
      clienteId: req.usuarioCliente.clienteId,
      asistenteId: asistente.id,
      mira_el_dinero: miraElDinero,
    });
    res.json(estado);
  } catch (e) {
    responderError(res, e);
  }
});

appClientesRouter.post(
  '/intermediacion/asistentes/:id/contacto',
  requiereRolCliente,
  exigeVisible('cliente_pagos_y_suscripcion'),
  exigeDePersonasAutorizadas('persona_autorizada_dinero'),
  async (req, res) => {
    try {
      await exigeVidriera();
      const asistente = await asistenteDeLaVidriera(req, 'abrir el contacto de un Asistente del Match');

      const abierto = await abrirElContactoDeUnAsistente({
        prestadoraId: req.usuarioCliente.prestadoraId,
        clienteId: req.usuarioCliente.clienteId,
        asistenteId: asistente.id,
      });
      // El motivo por el que no se pudo no es una falla del sistema: es algo que el Cliente tiene
      // que poder leer y resolver —contratar, renovar, comprar otro paquete—, y la frase sale de
      // sus traducciones.
      if (!abierto.ok) throw new ErrorConMotivo(abierto.motivo);

      res.json({ abierto: true, contacto: abierto.contacto, saldo_contactos: abierto.saldo_contactos });
    } catch (e) {
      responderError(res, e);
    }
  }
);

// ============================================================================
// EL CHAT CON UN ASISTENTE DE LA VIDRIERA
//
// QUÉ RESUELVE. El Cliente ya podía mirar un perfil y no tenía forma de hablarle a la persona.
// Estas rutas son el hilo, y el de la aplicación del Asistente es el mismo: las dos puntas
// entran por `utils/conversacionIntermediacion.js`, que es donde vive el tapado.
//
// EL CHAT NO SE COBRA. Lo dice el documento del producto: la búsqueda, los perfiles, el chat y
// la videollamada son libres (`docs/PRD_07_Modalidad_Match.md:69`). Lo que se vende es
// llegar a la persona por afuera, y por eso el dato de contacto viaja tapado mientras el
// contacto de esa pareja no esté abierto. Acá no se decide qué es un dato de contacto: se
// pregunta una sola cosa —si está abierto— y tapa `contactoTapado.js`.
//
// LA PUERTA SIGUE SIENDO LA MODALIDAD. Igual que la vidriera: donde la Prestadora no ofrece
// Match no hay a quién escribirle, y el backend lo contesta con todas las letras.
// ============================================================================

/** El hilo que se pide, comprobando que sea de este Cliente y de esta Prestadora. El que no
 *  existe y el ajeno contestan lo mismo: desde afuera se tienen que ver iguales. */
async function conversacionDelCliente(req) {
  const { data } = await clienteDelPedido(req)
    .from('conversaciones_intermediacion')
    .select('id, prestadora_id, cliente_id, asistente_id, ultimo_mensaje_at, sala_videollamada, sala_abierta_at')
    .eq('id', req.params.id)
    .eq('cliente_id', req.usuarioCliente.clienteId)
    .maybeSingle();

  if (!data) throw new ErrorConMotivo('no_encontrado');
  return data;
}

appClientesRouter.get('/intermediacion/conversaciones', requiereRolCliente, async (req, res) => {
  try {
    await exigeVidriera();
    // Con el trabajo de la Prestadora: el hilo trae el nombre y la foto del Asistente, y la base no
    // le deja ver al Cliente un Asistente que todavía no lo atiende, que es el caso de la vidriera.
    // El filtro por el Cliente es el que acota a sus hilos.
    const data = await enLaPrestadora(req.usuarioCliente.prestadoraId, 'los hilos del Cliente', async (dbTrabajo) => {
      const { data: filas, error } = await dbTrabajo
        .from('conversaciones_intermediacion')
        .select('id, asistente_id, ultimo_mensaje_at, asistentes(id, nombre, foto_url)')
        .eq('cliente_id', req.usuarioCliente.clienteId)
        .order('ultimo_mensaje_at', { ascending: false, nullsFirst: false });
      if (error) throw error;
      // La foto sale con su enlace temporal, firmado mientras la conexión del trabajo sigue abierta.
      return Promise.all((filas || []).map(async (fila) => ({
        ...fila,
        asistentes: await conLaFotoDelAsistente(dbTrabajo, fila.asistentes),
      })));
    });

    const hilos = data || [];
    // Cuántos mensajes sin leer tiene cada hilo, en una sola consulta para toda la lista. Sólo
    // cuentan los del otro lado: lo propio ya lo leyó quien lo escribió.
    const { data: sinLeer } = hilos.length
      ? await clienteDelPedido(req)
          .from('mensajes_intermediacion')
          .select('conversacion_id')
          .in('conversacion_id', hilos.map((c) => c.id))
          .eq('lado', 'asistente')
          .is('leido_at', null)
      : { data: [] };

    const cuenta = new Map();
    for (const m of sinLeer || []) cuenta.set(m.conversacion_id, (cuenta.get(m.conversacion_id) || 0) + 1);

    res.json({
      conversaciones: hilos.map((c) => ({
        id: c.id,
        asistente: {
          id: c.asistente_id,
          nombre: c.asistentes?.nombre || '',
          foto_url: c.asistentes?.foto_url || null,
        },
        ultimo_mensaje_at: c.ultimo_mensaje_at,
        sin_leer: cuenta.get(c.id) || 0,
      })),
    });
  } catch (e) {
    responderError(res, e);
  }
});

/** Abrir el hilo con alguien de la vidriera. Se busca adentro del pool y no en la tabla entera:
 *  a quien no está en la vidriera no se le escribe, aunque se pruebe su identificador. */
appClientesRouter.post('/intermediacion/asistentes/:id/conversacion', requiereRolCliente, async (req, res) => {
  try {
    await exigeVidriera();
    const asistente = await asistenteDeLaVidriera(req, 'abrir un hilo del Match');

    const conversacion = await conversacionDeLaPareja({
      prestadoraId: req.usuarioCliente.prestadoraId,
      clienteId: req.usuarioCliente.clienteId,
      asistenteId: asistente.id,
      crear: true,
      db: clienteDelPedido(req),
    });
    res.json({ conversacion_id: conversacion.id });
  } catch (e) {
    responderError(res, e);
  }
});

appClientesRouter.get('/intermediacion/conversaciones/:id', requiereRolCliente, async (req, res) => {
  try {
    await exigeVidriera();
    const conversacion = await conversacionDelCliente(req);

    // El refresco del hilo abierto pide nada más lo posterior a lo que ya tiene. Sin `desde` sale
    // el hilo entero, que es lo que hace falta al abrirlo.
    const desde = desdeCuando(req.query?.desde);

    // El nombre y la foto del Asistente, con el trabajo de la Prestadora: la base no le deja ver al
    // Cliente un Asistente que todavía no lo atiende.
    const [mensajes, { data: asistente }, enCurso, base] = await Promise.all([
      mensajesDeLaConversacion({ conversacion, desde, db: clienteDelPedido(req) }),
      enLaPrestadora(conversacion.prestadora_id, 'el Asistente de un hilo', async (dbTrabajo) => {
        const { data, error } = await dbTrabajo
          .from('asistentes').select('id, nombre, foto_url').eq('id', conversacion.asistente_id).maybeSingle();
        // La foto sale con su enlace temporal, firmado mientras la conexión del trabajo sigue abierta.
        return { data: await conLaFotoDelAsistente(dbTrabajo, data), error };
      }),
      videollamadaEnCurso(conversacion),
      direccionDeVideollamada(conversacion.prestadora_id),
    ]);

    await marcarLeido({ conversacion, lado: LADO.CLIENTE });

    res.json({
      conversacion: {
        id: conversacion.id,
        asistente: { id: conversacion.asistente_id, nombre: asistente?.nombre || '', foto_url: asistente?.foto_url || null },
      },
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

appClientesRouter.post('/intermediacion/conversaciones/:id/mensajes', requiereRolCliente, async (req, res) => {
  try {
    await exigeVidriera();
    const conversacion = await conversacionDelCliente(req);

    const cuerpo = String(req.body?.cuerpo ?? '').trim();
    if (!cuerpo) throw new ErrorConMotivo('faltan_datos');

    await escribirMensaje({
      conversacion,
      lado: LADO.CLIENTE,
      autorUsuarioId: req.usuarioCliente.id,
      cuerpo,
    });

    // Se devuelve el hilo tal como quedó guardado: tapado si la base tapó algo, y con el motivo.
    // Devolverle a quien escribió su texto entero le haría creer que llegó completo.
    res.json({ mensajes: await mensajesDeLaConversacion({ conversacion, db: clienteDelPedido(req) }) });
  } catch (e) {
    responderError(res, e);
  }
});

appClientesRouter.post('/intermediacion/conversaciones/:id/videollamada', requiereRolCliente, async (req, res) => {
  try {
    await exigeVidriera();
    const conversacion = await conversacionDelCliente(req);
    const sala = await abrirVideollamada({
      conversacion,
      lado: LADO.CLIENTE,
      autorUsuarioId: req.usuarioCliente.id,
    });
    if (!sala) throw new ErrorConMotivo('videollamada_no_configurada');
    res.json(sala);
  } catch (e) {
    responderError(res, e);
  }
});

// ============================================================================
// Contenidos
// ============================================================================

// Lo que la Prestadora publicó para sus Clientes (`routes/panelContenidos.js`). Sale solamente lo
// publicado, solamente lo marcado para Clientes y solamente de la Prestadora de este Cliente: un
// borrador es un texto a medio escribir y no sale de adentro del Panel. La aplicación muestra el
// botón sólo si esta lista trae algo.
//
// No pide modalidad ni acceso abierto: leer no cuesta nada y no es lo que el Match vende.
appClientesRouter.get('/contenidos', requiereRolCliente, exigirFuncion(claveDeFuncion('contenidos.habilitado')), async (req, res) => {
  const { data, error } = await clienteDelPedido(req)
    .from('contenidos')
    .select(`id, titulo, cuerpo, enlace_url, updated_at, ${ARCHIVOS_DE_LA_PIEZA}`)
    .eq('publicado', true)
    .contains('destinatarios', ['clientes'])
    .order('orden', { ascending: true })
    .order('created_at', { ascending: true });
  if (error) return responderError(res, error);
  res.json({ contenidos: conArchivosEnOrden(data) });
});

// Abrir un archivo de una pieza: un enlace temporal, sólo si la pieza está publicada para Clientes.
appClientesRouter.get('/contenidos/archivos/:id/enlace', requiereRolCliente, exigirFuncion(claveDeFuncion('contenidos.habilitado')), async (req, res) => {
  try {
    res.json({ url: await enlaceDelArchivo(clienteDelPedido(req), req.params.id, { destinatario: 'clientes' }) });
  } catch (error) {
    responderError(res, error);
  }
});

// ============================================================================
// Paciente sin Asistente
// ============================================================================

// El Cliente avisa que su Paciente está solo. Lo puede apretar cualquier persona del Cliente que
// vea al Paciente: un Paciente solo no espera a que lo avise el titular. Qué se anota y a quién se
// le avisa lo decide `utils/pacienteSinAsistente.js`.
appClientesRouter.post('/pacientes/:id/sin-asistente', requiereRolCliente, exigirFuncion(claveDeFuncion('directa.habilitado')), async (req, res) => {
  const db = clienteDelPedido(req);
  try {
    const paciente = await pacienteDelCliente(db, req.params.id, req);
    if (!paciente) {
      return res.status(404).json({ error: 'Paciente no encontrado' });
    }
    const resultado = await avisarPacienteSinAsistente({ prestadoraId: paciente.prestadora_id, pacienteId: paciente.id });
    res.json(resultado);
  } catch (error) {
    responderError(res, error);
  }
});
