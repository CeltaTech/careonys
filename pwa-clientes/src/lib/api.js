import { supabase } from './supabaseClient';
import { errorDeLaRespuesta } from './errores';

const API_URL = import.meta.env.VITE_API_URL;

async function tokenActual() {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token;
}

async function pedido(ruta, opciones = {}) {
  const token = await tokenActual();
  const respuesta = await fetch(`${API_URL}/api/app-clientes${ruta}`, {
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
    throw errorDeLaRespuesta(respuesta, datos);
  }
  return datos;
}

export const api = {
  perfil: () => pedido('/perfil'),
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
  misPacientes: () => pedido('/pacientes'),
  paciente: (id) => pedido(`/pacientes/${id}`),
  // El día que se manda es el de este teléfono: el backend devuelve la semana que lo contiene.
  turnosGuardiaDelPaciente: (id, dia) => pedido(`/pacientes/${id}/turnos-guardia?dia=${encodeURIComponent(dia)}`),
  reportesDelPaciente: (id) => pedido(`/pacientes/${id}/reportes`),
  reporteDelPaciente: (id, reporteId) => pedido(`/pacientes/${id}/reportes/${reporteId}`),
  alertasDelPaciente: (id) => pedido(`/pacientes/${id}/alertas`),
  asistenteDelPaciente: (id) => pedido(`/pacientes/${id}/asistente`),
  // El botón «Paciente sin Asistente»: le dispara la alarma al Coordinador.
  pacienteSinAsistente: (id) => pedido(`/pacientes/${id}/sin-asistente`, { method: 'POST' }),
  calificar: (turnoGuardiaId, datos) => pedido(`/turnos-guardia/${turnoGuardiaId}/calificar`, { method: 'POST', body: JSON.stringify(datos) }),
  suscribirPush: (suscripcion) => pedido('/push/suscribir', { method: 'POST', body: JSON.stringify(suscripcion) }),
  desuscribirPush: (endpoint) => pedido('/push/suscribir', { method: 'DELETE', body: JSON.stringify({ endpoint }) }),
  accesoIntermediacion: (pacienteId) => pedido(`/acceso/${pacienteId}`),
  // La baja en un clic. Apaga la renovación y no corta nada de lo que ya está pagado: hasta
  // cuándo alcanza vuelve en la respuesta, para poder decirlo sin volver a preguntar.
  indicacionesMedicacion: (pacienteId) => pedido(`/medicacion/${pacienteId}`),
  crearIndicacionMedicacion: (pacienteId, formData) => pedido(`/medicacion/${pacienteId}`, { method: 'POST', body: formData }),
  viasDeMedicacion: () => pedido('/medicacion/vias'),
  tiposQuePuedenDarLaVia: (viaId) => pedido(`/medicacion/vias/${viaId}/tipos`),
  consentimientoDeMedicacion: (idioma) => pedido(`/medicacion/consentimiento?idioma=${encodeURIComponent(idioma)}`),
  documentoFirmadoDeMedicacion: (indicacionId) => pedido(`/medicacion/indicacion/${indicacionId}/documento-firmado`),
  // La instrucción de las personas autorizadas que el titular todavía no firmó. El perfil ya avisa que
  // hay una; esto trae el texto entero, que es lo único que no conviene mandar en cada pedido.
  instruccionPendiente: () => pedido('/instruccion-pendiente'),
  // Firmar es entrar con la clave —eso ya pasó— y confirmar con un código que se manda aparte.
  // Son dos pedidos porque son dos momentos: el código se pide cuando la persona ya leyó.
  pedirCodigoDeInstruccion: (id) => pedido(`/instruccion/${id}/codigo`, { method: 'POST' }),
  confirmarInstruccion: (id, codigo) => pedido(`/instruccion/${id}/confirmar`, { method: 'POST', body: JSON.stringify({ codigo }) }),
  // Las personas autorizadas, sólo para el titular: quiénes son, y el catálogo de accesos y los
  // géneros para el alta. Agregar una no da ningún acceso: arma la autorización que él firma.
  personasAutorizadas: () => pedido('/personas-autorizadas'),
  agregarPersonaAutorizada: (datos) => pedido('/personas-autorizadas', { method: 'POST', body: JSON.stringify(datos) }),
  // El pase de guardia (pendiente #113): el código que se le muestra al Asistente que llega. No
  // lleva el Paciente adentro porque el código es del Cliente entero, y quiénes son sus personas
  // autorizadas lo resuelve el backend con la sesión de quien pide, nunca con un dato de este teléfono.
  codigoDePresencia: () => pedido('/codigo-de-presencia'),
  // Las facturas del Cliente. La lista trae la resta ya hecha —lo facturado, lo cobrado y lo
  // que falta— porque esa resta la hace la base en un solo lugar y no se vuelve a hacer acá; el
  // detalle agrega de qué es cada renglón y qué pagos entraron contra esa factura. Cuando la
  // cobranza de la Prestadora la lleva otro software, lo cobrado, lo que falta y el estado no
  // vienen: acá se dejó de calcularlos, y la respuesta lo dice en `sigue_la_cobranza`.
  facturas: () => pedido('/facturas'),
  factura: (facturaId) => pedido(`/facturas/${facturaId}`),
  // El comprobante de la factura, la que emitió el software de facturación de la Prestadora. No vuelve el
  // archivo sino una dirección que vence enseguida: el depósito es privado y el teléfono baja
  // derecho de ahí. Se pide recién cuando alguien toca el botón, porque una dirección preparada
  // de antemano se vence antes de que la usen.
  direccionDelComprobante: (facturaId) => pedido(`/facturas/${facturaId}/comprobante`),
  // La vidriera de Match. Los filtros van vacíos cuando no se eligió ninguno, y las
  // opciones para elegir vuelven en la misma respuesta: las arma el backend con quien está
  // realmente en la vidriera, así que un lugar sin nadie no se ofrece. Lo que viaja es cuál lugar
  // y no cómo se llama: dos localidades de provincias distintas pueden llamarse igual, y filtrar
  // por el nombre traería las dos.
  asistentesDeLaIntermediacion: ({ zona, tipo } = {}) => {
    const filtros = new URLSearchParams();
    if (zona) filtros.set('zona', zona);
    if (tipo) filtros.set('tipo', tipo);
    const cola = filtros.toString();
    return pedido(`/intermediacion/asistentes${cola ? `?${cola}` : ''}`);
  },
  // El perfil público de una persona de la vidriera. De acá no sale ningún dato de contacto:
  // llegar a la persona es lo que Match vende y tiene su propio circuito.
  asistenteDeLaIntermediacion: (id) => pedido(`/intermediacion/asistentes/${id}`),
  // VER CÓMO LLEGAR A UNA PERSONA. Son dos direcciones y no una a propósito: preguntar no cobra
  // nada y contesta qué pasaría —con qué forma, cuánto sale, si eso termina el período gratuito—,
  // y abrir es un pedido aparte que sale únicamente cuando alguien toca el botón. Así ver el dato
  // de contacto nunca es el efecto de haber mirado una pantalla.
  comoEstaElContactoDelAsistente: (asistenteId) => pedido(`/intermediacion/asistentes/${asistenteId}/contacto`),
  verElContactoDelAsistente: (asistenteId) =>
    pedido(`/intermediacion/asistentes/${asistenteId}/contacto`, { method: 'POST' }),
  // EL CHAT CON UN ASISTENTE DE LA VIDRIERA. El chat no se cobra: lo que se cobra es el dato de
  // contacto, y por eso sale tapado de acá hasta que esa pareja lo abra. Quien tapa es el backend,
  // una sola vez para las dos puntas.
  conversacionesDeLaIntermediacion: () => pedido('/intermediacion/conversaciones'),
  // Con `desde`, el backend contesta nada más lo posterior a ese momento: es el refresco del hilo
  // abierto, que pide lo que le falta y no vuelve a bajar lo que ya está en pantalla.
  conversacionDeLaIntermediacion: (id, desde = null) =>
    pedido(`/intermediacion/conversaciones/${id}${desde ? `?desde=${encodeURIComponent(desde)}` : ''}`),
  // La conversación la abre siempre el Cliente, desde el perfil público de la persona. Si ya
  // existía, devuelve la misma: no hay dos hilos para la misma pareja.
  abrirConversacionConAsistente: (asistenteId) =>
    pedido(`/intermediacion/asistentes/${asistenteId}/conversacion`, { method: 'POST' }),
  escribirEnConversacion: (id, cuerpo) =>
    pedido(`/intermediacion/conversaciones/${id}/mensajes`, { method: 'POST', body: JSON.stringify({ cuerpo }) }),
  // La videollamada de esta Prestadora. Donde no configuró ninguna, el backend contesta que no hay
  // y la pantalla no ofrece el botón.
  abrirVideollamada: (id) => pedido(`/intermediacion/conversaciones/${id}/videollamada`, { method: 'POST' }),
  // Lo que la Prestadora escribió para quien cuida en su casa. Vuelve sólo lo publicado, y no
  // lleva el Paciente adentro: es material de la Prestadora para todos sus Clientes.
  contenidos: () => pedido('/contenidos'),
  enlaceDeArchivoDeContenido: (id) => pedido(`/contenidos/archivos/${encodeURIComponent(id)}/enlace`),
  // LAS LLAVES QUE ESTA PERSONA GUARDA EN SUS APARATOS: ver cuáles tiene, agregar una en este
  // aparato, sacar la de uno que ya no usa, y avisar que se ingresó con biometría, que es también
  // cómo se entera el teléfono de que su aparato fue revocado (`lib/accesoGuardado.js`). Lo que vuelve son fechas: ni la credencial ni la mitad pública de la llave salen del
  // backend, porque para reconocer cuál es cuál no hacen falta.
  llaves: () => pedido('/llaves'),
  desafioDeLlave: () => pedido('/llaves/desafio', { method: 'POST' }),
  guardarLlave: (respuesta) => pedido('/llaves', { method: 'POST', body: JSON.stringify({ respuesta }) }),
  sacarLlave: (id) => pedido(`/llaves/${id}`, { method: 'DELETE' }),
  llaveUsada: (id) => pedido(`/llaves/${id}/usada`, { method: 'POST' }),
  desafioDeFirma: () => pedido('/llaves/firma/desafio', { method: 'POST' }),
  // La autorización de signos vitales de un Paciente. El texto para firmar trae su identificador de
  // verificación, que vuelve con la firma para que la base compruebe que se firmó lo que se mostró.
  autorizacionSignosVitales: (pacienteId) => pedido(`/vitales-autorizacion/${pacienteId}`),
  documentoSignosVitales: (pacienteId, idioma) =>
    pedido(`/vitales-autorizacion/${pacienteId}/documento?idioma=${encodeURIComponent(idioma)}`),
  firmarSignosVitales: (pacienteId, datos) =>
    pedido(`/vitales-autorizacion/${pacienteId}/firmar`, { method: 'POST', body: JSON.stringify(datos) }),
  subirSignosVitales: (pacienteId, idioma, formData) =>
    pedido(`/vitales-autorizacion/${pacienteId}/documento?idioma=${encodeURIComponent(idioma)}`, { method: 'POST', body: formData }),
  revocarSignosVitales: (pacienteId) => pedido(`/vitales-autorizacion/${pacienteId}/revocar`, { method: 'POST' }),
  verAutorizacionSignosVitales: (id) => pedido(`/vitales-autorizacion/autorizacion/${id}`),
  // La autorización para guardar los datos fuera del país. Contesta `aplica: false` donde la ley no la exige.
  autorizacionDatosEnElExterior: (pacienteId) => pedido(`/datos-en-el-exterior/${pacienteId}`),
  documentoDatosEnElExterior: (pacienteId, idioma) =>
    pedido(`/datos-en-el-exterior/${pacienteId}/documento?idioma=${encodeURIComponent(idioma)}`),
  firmarDatosEnElExterior: (pacienteId, datos) =>
    pedido(`/datos-en-el-exterior/${pacienteId}/firmar`, { method: 'POST', body: JSON.stringify(datos) }),
  subirDatosEnElExterior: (pacienteId, idioma, formData) =>
    pedido(`/datos-en-el-exterior/${pacienteId}/documento?idioma=${encodeURIComponent(idioma)}`, { method: 'POST', body: formData }),
  revocarDatosEnElExterior: (pacienteId) => pedido(`/datos-en-el-exterior/${pacienteId}/revocar`, { method: 'POST' }),
  verAutorizacionDatosEnElExterior: (id) => pedido(`/datos-en-el-exterior/autorizacion/${id}`),
  apoderado: (funcion, idioma) => pedido(`/apoderado/${funcion}?idioma=${encodeURIComponent(idioma)}`),
  nombrarApoderado: (funcion, formData) => pedido(`/apoderado/${funcion}`, { method: 'POST', body: formData }),
  reemplazarPoder: (funcion, formData) => pedido(`/apoderado/${funcion}/poder`, { method: 'POST', body: formData }),
  quitarApoderado: (funcion) => pedido(`/apoderado/${funcion}/quitar`, { method: 'POST' }),
  verPoder: (funcion) => pedido(`/apoderado/${funcion}/poder`),
  // A quién se llama si al Paciente le pasa algo. Sólo el titular. Al guardar se manda la lista
  // entera, en orden de prioridad, y el backend la reemplaza de una vez.
  contactosDeEmergencia: (idioma) => pedido(`/contactos-de-emergencia?idioma=${encodeURIComponent(idioma)}`),
  guardarContactosDeEmergencia: (contactos, idioma) =>
    pedido(`/contactos-de-emergencia?idioma=${encodeURIComponent(idioma)}`, { method: 'PUT', body: JSON.stringify({ contactos }) }),
  // LOS DERECHOS SOBRE LOS DATOS: bajarse los propios datos, pedir un derecho y ver lo pedido, y ver
  // quién accedió a la información de salud de un Paciente.
  misDatos: () => pedido('/derechos/mis-datos'),
  derechosQueSePuedenPedir: (idioma) => pedido(`/derechos/tipos?idioma=${encodeURIComponent(idioma)}`),
  solicitudesDeDerechos: (idioma) => pedido(`/derechos/solicitudes?idioma=${encodeURIComponent(idioma)}`),
  pedirDerecho: (datos, idioma) =>
    pedido(`/derechos/solicitudes?idioma=${encodeURIComponent(idioma)}`, { method: 'POST', body: JSON.stringify(datos) }),
  accesosALaSaludDelPaciente: (pacienteId) => pedido(`/derechos/pacientes/${pacienteId}/accesos`),
};
