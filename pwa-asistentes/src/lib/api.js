import { supabase } from './supabaseClient';
import { errorDeLaRespuesta } from './errores';
import { anotarEmergencias } from './emergenciasGuardadas';

const API_URL = import.meta.env.VITE_API_URL;

async function tokenActual() {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token;
}

async function pedido(ruta, opciones = {}) {
  const token = await tokenActual();
  const respuesta = await fetch(`${API_URL}/api/app-asistentes${ruta}`, {
    ...opciones,
    headers: {
      ...(opciones.body && !(opciones.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
      Authorization: `Bearer ${token}`,
      ...opciones.headers,
    },
  });
  const datos = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok) {
    // El error lo arma lib/errores.js y no esta función: ahí viajan juntos el número de la
    // respuesta —que distingue una sesión vencida (401) de un permiso que falta (403)— y el
    // motivo, que es lo que después le permite a la pantalla explicar por qué no se pudo.
    const error = errorDeLaRespuesta(respuesta, datos);
    if (datos.yaRegistrado) error.yaRegistrado = true;
    // Un documento ya vencido trae la fecha después de la cual tiene que estar emitido el nuevo,
    // y un turno de guardia que no se puede aceptar trae qué documentos lo impiden.
    if (datos.fecha) error.fecha = datos.fecha;
    if (datos.documentos) error.documentos = datos.documentos;
    throw error;
  }
  return datos;
}

/**
 * Los datos de un acto del turno de guardia, con la hora del hecho y el identificador del envío puestos por
 * el teléfono.
 *
 * LA HORA DEL HECHO LA PONE EL TELÉFONO, y el backend la guarda en su propia columna, aparte de la
 * hora en que el dato le llegó a la base. Las dos no son la misma y no se mezclan: un check-in
 * que esperó tres horas de señal ocurrió cuando la persona llegó, no cuando volvió la red.
 *
 * EL IDENTIFICADOR VA PUESTO DE ANTEMANO, antes del primer intento, para que un reenvío no
 * duplique. Si el envío sale y la respuesta se pierde, el segundo intento llega con el mismo
 * identificador y el backend lo reconoce en vez de anotar el hecho dos veces.
 *
 * Los dos se respetan si ya vienen: la cola manda los que anotó cuando pasó la cosa, y ésos son
 * los que valen.
 *
 * El nombre `ocurrido_at` es el que ya usaban la emergencia y el «no puedo continuar»: es uno
 * solo para todos los actos, no uno por pantalla.
 */
function conElActo(datos) {
  return {
    ...datos,
    ocurrido_at: datos?.ocurrido_at ?? new Date().toISOString(),
    clienteUuid: datos?.clienteUuid ?? crypto.randomUUID(),
  };
}

/**
 * El perfil. Lo que trae para avisar una emergencia queda guardado en el teléfono, a nombre de quien
 * tiene la sesión: hace falta justo cuando puede no haber señal.
 */
async function perfil() {
  const { data } = await supabase.auth.getSession();
  const datos = await pedido('/perfil');
  anotarEmergencias(datos.emergencias, data.session?.user?.id);
  return datos;
}

export const api = {
  perfil,
  // La constancia de que la sesión se cierra, a mano o por inactividad. Va antes del cierre.
  finDeSesion: (causa) => pedido('/cuenta-segura/fin-de-sesion', { method: 'POST', body: JSON.stringify({ causa }) }),
  // La seguridad de la propia cuenta: el teléfono con que se verifica la identidad y la salida de
  // todas las sesiones. La lista de equipos no llega acá: se ve sólo desde el Panel.
  cuentaSegura: () => pedido('/cuenta-segura'),
  pedirCodigoAlTelefono: () => pedido('/cuenta-segura/telefono/codigo', { method: 'POST' }),
  confirmarTelefono: (codigo) =>
    pedido('/cuenta-segura/telefono/confirmar', { method: 'POST', body: JSON.stringify({ codigo }) }),
  cambiarTelefono: (claveActual, telefono) =>
    pedido('/cuenta-segura/telefono/cambiar', { method: 'POST', body: JSON.stringify({ claveActual, telefono }) }),
  cerrarTodasLasSesiones: (claveActual) =>
    pedido('/cuenta-segura/cerrar-sesiones', { method: 'POST', body: JSON.stringify({ claveActual }) }),
  // Sus documentos, con cuántos lleva enviados de cuántos le exige su Prestadora. Va aparte de
  // `/perfil` porque `/perfil` lo pide la aplicación al arrancar y esto lo mira quien entró a
  // Documentos.
  documentos: () => pedido('/documentos'),
  // Un tipo de documento con lo que hace falta para cargarlo: requisitos, enlace, organismos que
  // lo otorgan, qué fecha lleva y si lleva número.
  tipoDeDocumento: (tipoDocumentoId) => pedido(`/documentos/tipo/${encodeURIComponent(tipoDocumentoId)}`),
  // Un documento, en un solo envío —datos y archivo juntos—: un archivo sin su dueño queda
  // suelto y nadie lo va a mirar. Lo que se manda entra en revisión.
  enviarDocumento: (tipoDocumentoId, { organismoId, fechaEmision, fechaVencimiento, numero, archivo }) => {
    const formData = new FormData();
    formData.append('tipo_documento_id', tipoDocumentoId);
    if (organismoId) formData.append('organismo_id', organismoId);
    if (fechaEmision) formData.append('fecha_emision', fechaEmision);
    if (fechaVencimiento) formData.append('fecha_vencimiento', fechaVencimiento);
    if (numero) formData.append('numero', numero);
    if (archivo) formData.append('archivo', archivo);
    return pedido('/documentos', { method: 'POST', body: formData });
  },  // El interruptor de disponibilidad. No lleva el identificador de nadie: la sesión decide sobre
  // en quién se escribe, y lo que vuelve es lo que quedó guardado, no lo que se mandó.
  cambiarDisponibilidad: (disponible) =>
    pedido('/perfil/disponibilidad', { method: 'PATCH', body: JSON.stringify({ disponible }) }),
  // En qué horarios suele estar disponible: las claves de las opciones que marcó. Lo que vuelve es
  // lo que quedó guardado.
  cambiarHorariosDisponibles: (disponibilidad) =>
    pedido('/perfil/horarios-disponibles', { method: 'PATCH', body: JSON.stringify({ disponibilidad }) }),
  // Lo que la Prestadora publicó para los Asistentes. Sólo lo publicado: lo decide la base.
  contenidos: () => pedido('/contenidos'),
  enlaceDeArchivoDeContenido: (id) => pedido(`/contenidos/archivos/${encodeURIComponent(id)}/enlace`),
  misTurnosGuardia: () => pedido('/turnos-guardia'),
  misCoberturas: () => pedido('/coberturas'),
  objetarCobertura: (id) => pedido(`/coberturas/${id}/objecion`, { method: 'POST' }),
  turno_guardia: (id) => pedido(`/turnos-guardia/${id}`),
  // Confirma que va al turno de guardia. Lo que vuelve es la hora que guardó la base.
  confirmarAsistencia: (id) => pedido(`/confirmacion/turnos-guardia/${id}`, { method: 'POST' }),
  checkin: (id, datos) => pedido(`/turnos-guardia/${id}/checkin`, { method: 'POST', body: JSON.stringify(conElActo(datos)) }),
  checkout: (id, datos) => pedido(`/turnos-guardia/${id}/checkout`, { method: 'POST', body: JSON.stringify(conElActo(datos)) }),
  // Los dos actos de antes de llegar (pendiente #101). Son deliberados: los aprieta la persona,
  // y por eso quedan guardados como acto suyo y no como una cuenta del sistema. Ninguno de los
  // dos exige ubicación: sin GPS se manda igual y lo único que se pierde es la estimación.
  registrarSalida: (id, datos) => pedido(`/turnos-guardia/${id}/salida`, { method: 'POST', body: JSON.stringify(conElActo(datos)) }),
  avisarDemora: (id, datos) => pedido(`/turnos-guardia/${id}/aviso-demora`, { method: 'POST', body: JSON.stringify(conElActo(datos)) }),
  // El último punto del viaje al domicilio, para el mapa del Cliente. No es un acto de la persona
  // y no va a la cola: un punto viejo no le sirve a nadie, lo reemplaza el siguiente.
  ubicacionDelViaje: (id, punto) => pedido(`/turnos-guardia/${id}/ubicacion`, { method: 'PATCH', body: JSON.stringify(punto) }),
  // Lo que pasa durante el turno de guardia y no admite esperar al cierre. Manda el momento en que pasó,
  // porque si el aviso queda en la cola sin conexión lo que importa es esa hora y no la de la
  // sincronización.
  avisarEmergencia: (id, datos) => pedido(`/turnos-guardia/${id}/emergencia`, { method: 'POST', body: JSON.stringify(conElActo(datos)) }),
  // El «no puedo continuar» de quien se quedó esperando el relevo. No la libera del turno de guardia: avisa
  // con la máxima urgencia. Manda el momento por lo mismo que la emergencia.
  relevoDeEmergencia: (id, datos) => pedido(`/turnos-guardia/${id}/relevo-de-emergencia`, { method: 'POST', body: JSON.stringify(conElActo(datos)) }),
  // El descanso adentro de un turno de guardia largo. No cierra nada ni descuenta nada: deja constancia.
  empezarDescanso: (id, datos) => pedido(`/turnos-guardia/${id}/descanso/empezar`, { method: 'POST', body: JSON.stringify(conElActo(datos)) }),
  terminarDescanso: (id, datos) => pedido(`/turnos-guardia/${id}/descanso/terminar`, { method: 'POST', body: JSON.stringify(conElActo(datos)) }),
  // La señal de la aplicación abierta durante el turno de guardia, con la ubicación cuando toca.
  // No va a la cola: una señal vieja no dice que la aplicación esté abierta ahora.
  senalDePresencia: (id, datos) => pedido(`/turnos-guardia/${id}/senal-de-presencia`, { method: 'POST', body: JSON.stringify(datos ?? {}) }),
  // La Salida con el Paciente: el aviso de que sale del domicilio con él, con el motivo, y la vuelta.
  empezarSalidaConElPaciente: (id, datos) => pedido(`/turnos-guardia/${id}/salida-con-el-paciente/empezar`, { method: 'POST', body: JSON.stringify(conElActo(datos)) }),
  terminarSalidaConElPaciente: (id, datos) => pedido(`/turnos-guardia/${id}/salida-con-el-paciente/terminar`, { method: 'POST', body: JSON.stringify(conElActo(datos)) }),
  // El pase de guardia (pendiente #113). Tres pedidos y ninguno más:
  //   - el código que este Asistente muestra cuando es él el que se va y llega el relevo;
  //   - el pedido de autorización, que aparece en el Panel con desde dónde y cuándo se pidió;
  //   - en qué quedó ese pedido, que la pantalla pregunta sola mientras espera.
  // El código que se tipea no viaja por acá: va adentro del mismo checkin o checkout, junto con
  // la ubicación, porque comprobar la presencia y marcar la llegada son un solo acto.
  codigoDePresencia: () => pedido('/codigo-de-presencia'),
  pedirAutorizacion: (id, { momento, lat, lng, motivo, detalle }) =>
    pedido(`/turnos-guardia/${id}/comprobacion/pedido`, { method: 'POST', body: JSON.stringify({ momento, lat, lng, motivo, detalle }) }),
  estadoDeComprobacion: (id, momento) => pedido(`/turnos-guardia/${id}/comprobacion/${momento}`),
  estructurarReporte: (id, textoLibre) =>
    pedido(`/turnos-guardia/${id}/reporte/estructurar`, { method: 'POST', body: JSON.stringify({ textoLibre }) }),
  subirFotoReporte: (id, archivo) => {
    const formData = new FormData();
    formData.append('foto', archivo);
    return pedido(`/turnos-guardia/${id}/reporte/foto`, { method: 'POST', body: formData });
  },
  confirmarReporte: (id, datos) => pedido(`/turnos-guardia/${id}/reporte/confirmar`, { method: 'POST', body: JSON.stringify(conElActo(datos)) }),
  reportesDelPaciente: (pacienteId) => pedido(`/pacientes/${pacienteId}/reportes`),
  // El Reporte que presentó en un turno de guardia, con sus aclaraciones al pie. El Reporte no se
  // modifica nunca: se corrige agregando una aclaración.
  reportePresentado: (turnoGuardiaId, pacienteId) =>
    pedido(`/aclaraciones/turnos-guardia/${turnoGuardiaId}/pacientes/${pacienteId}`),
  agregarAclaracion: (reporteId, texto) =>
    pedido(`/aclaraciones/reportes/${reporteId}`, { method: 'POST', body: JSON.stringify({ texto }) }),
  medicacionDelPaciente: (pacienteId) => pedido(`/medicacion/${pacienteId}`),
  // El enlace a la receta se pide al tocar el botón: preparado de antemano se vence antes de usarlo.
  recetaDeLaOrden: (pacienteId, indicacionId) => pedido(`/medicacion/${pacienteId}/receta/${indicacionId}`),
  // Lo que el Asistente firmó, tal como lo firmó.
  consentimientos: () => pedido('/consentimientos'),
  // Los turnos de guardia que se le asignaron y todavía no respondió, con la lista de motivos de rechazo de
  // su Prestadora. Rechazar pide uno de esos motivos, y el detalle cuando el motivo lo pide.
  // Las vacaciones en curso que todavía no tienen la vuelta confirmada, y su confirmación.
  miVuelta: () => pedido('/vuelta'),
  confirmarMiVuelta: (ausenciaId) => pedido(`/vuelta/${encodeURIComponent(ausenciaId)}`, { method: 'POST' }),
  asignaciones: () => pedido('/asignaciones'),
  responderAsignacion: (id, respuesta, { motivoId, detalle } = {}) =>
    pedido(`/asignaciones/${id}/responder`, {
      method: 'POST',
      body: JSON.stringify({ respuesta, motivoId, detalle }),
    }),
  // Las calificaciones que le pusieron, y el descargo que puede dejar ante cada una. El
  // descargo se carga una sola vez y no se edita nunca: la base lo sostiene con la policy
  // `asistente_carga_su_descargo`, que sólo deja escribir mientras el campo esté vacío.
  calificaciones: () => pedido('/calificaciones'),
  // Adónde se le paga. La clase de la cuenta —CBU, CVU, alias— va en la dirección; el número va
  // siempre en el cuerpo, porque una dirección queda anotada en registros que no son de él.
  datosBancarios: () => pedido('/pago-asistentes/v1/datos-bancarios'),
  guardarCuentaBancaria: (clase, datos) =>
    pedido(`/pago-asistentes/v1/datos-bancarios/${encodeURIComponent(clase)}`, { method: 'PUT', body: JSON.stringify(datos) }),
  quitarCuentaBancaria: (clase) =>
    pedido(`/pago-asistentes/v1/datos-bancarios/${encodeURIComponent(clase)}`, { method: 'DELETE' }),
  cargarDescargo: (id, descargo) =>
    pedido(`/calificaciones/${id}/descargo`, { method: 'PATCH', body: JSON.stringify({ descargo }) }),
  suscribirPush: (suscripcion) => pedido('/push/suscribir', { method: 'POST', body: JSON.stringify(suscripcion) }),
  desuscribirPush: (endpoint) => pedido('/push/suscribir', { method: 'DELETE', body: JSON.stringify({ endpoint }) }),
  // EL CHAT CON UN CLIENTE DE LA VIDRIERA. Es el mismo hilo que ve el Cliente, mirado desde la
  // otra punta. El dato de contacto sale tapado para los dos lados hasta que esa pareja lo abra:
  // tapar de un solo lado no taparía nada, porque alcanza con que lo escriba el otro.
  conversacionesDeLaIntermediacion: () => pedido('/intermediacion/conversaciones'),
  // Con `desde`, el backend contesta nada más lo posterior a ese momento: es el refresco del hilo
  // abierto, que pide lo que le falta y no vuelve a bajar lo que ya está en pantalla.
  conversacionDeLaIntermediacion: (id, desde = null) =>
    pedido(`/intermediacion/conversaciones/${id}${desde ? `?desde=${encodeURIComponent(desde)}` : ''}`),
  escribirEnConversacion: (id, cuerpo) =>
    pedido(`/intermediacion/conversaciones/${id}/mensajes`, { method: 'POST', body: JSON.stringify({ cuerpo }) }),
  abrirVideollamada: (id) => pedido(`/intermediacion/conversaciones/${id}/videollamada`, { method: 'POST' }),
  // LAS LLAVES QUE ESTA PERSONA GUARDA EN SUS APARATOS: ver cuáles tiene, agregar una en este
  // aparato, sacar la de uno que ya no usa, y avisar que se ingresó con biometría, que es también
  // cómo se entera el teléfono de que su aparato fue revocado (`lib/accesoGuardado.js`). Lo que vuelve son fechas: ni la credencial ni la mitad pública de la llave salen del
  // backend, porque para reconocer cuál es cuál no hacen falta.
  llaves: () => pedido('/llaves'),
  desafioDeLlave: () => pedido('/llaves/desafio', { method: 'POST' }),
  guardarLlave: (respuesta) => pedido('/llaves', { method: 'POST', body: JSON.stringify({ respuesta }) }),
  desafioDeFirma: () => pedido('/llaves/firma/desafio', { method: 'POST' }),
  // La autorización para guardar los datos fuera del país. Es siempre la de quien inició sesión: el
  // primer lugar es el de la persona en la tarjeta compartida, y acá no se usa.
  autorizacionDatosEnElExterior: () => pedido('/datos-en-el-exterior'),
  verAutorizacionDatosEnElExterior: (id) =>
    pedido(`/datos-en-el-exterior/autorizacion/${encodeURIComponent(id)}`),
  documentoDatosEnElExterior: (_persona, idioma) =>
    pedido(`/datos-en-el-exterior/documento?idioma=${encodeURIComponent(idioma)}`),
  firmarDatosEnElExterior: (_persona, datos) =>
    pedido('/datos-en-el-exterior/firmar', { method: 'POST', body: JSON.stringify(datos) }),
  subirDatosEnElExterior: (_persona, idioma, cuerpo) =>
    pedido(`/datos-en-el-exterior/documento?idioma=${encodeURIComponent(idioma)}`, { method: 'POST', body: cuerpo }),
  sacarLlave: (id) => pedido(`/llaves/${id}`, { method: 'DELETE' }),
  llaveUsada: (id) => pedido(`/llaves/${id}/usada`, { method: 'POST' }),
  // La consulta de relevo: las abiertas de esta persona, y su respuesta: si puede ir y en cuántos minutos llega.
  consultasDeRelevo: () => pedido('/consultas-de-relevo'),
  // Una sola, abierta o no: dice si ya la contestó o si el pedido se cerró.
  consultaDeRelevo: (id) => pedido(`/consultas-de-relevo/${encodeURIComponent(id)}`),
  responderConsultaDeRelevo: (id, cuerpo) =>
    pedido(`/consultas-de-relevo/${encodeURIComponent(id)}/respuesta`, { method: 'POST', body: JSON.stringify(cuerpo) }),
};
