// Catálogo único de los mensajes del sistema que emite Careonys.
//
// ESTE ES EL ÚNICO LUGAR DONDE SE AGREGA UN MENSAJE NUEVO. La lista de acá abajo es la fuente de
// verdad (CLAUDE.md §7 regla 12): la pantalla la muestra completa y las filas guardadas solo
// aportan lo que la Prestadora eligió. Ningún mensaje depende de que alguien se acuerde de
// sembrarle una fila en `configuracion_notificaciones`: si eso hiciera falta, la fila que
// faltara dejaría al mensaje fuera de la pantalla de Avisos del Panel —sin poder apagarlo ni
// redirigirlo a otro correo— aunque el mensaje se siguiera mandando igual.
//
// Para agregar un mensaje: se suma una entrada acá y nada más. No hace falta ninguna migración
// ni ninguna siembra — la fila se crea sola la primera vez que la Prestadora guarda ese mensaje
// desde el Panel. Al revés también vale: un evento que se deja de emitir se saca de esta lista
// y desaparece de la pantalla, aunque queden filas viejas en la base (se ignoran).
//
// Qué significa cada campo:
//   evento          — la clave con la que el código emite el mensaje.
//   descripcion     — para qué sirve, en español. Es la que se guarda en la fila y la que ve
//                     el Panel si todavía no hay traducción cargada para ese evento.
//   admite_whatsapp — si el mensaje puede salir por WhatsApp además de por correo. Solo pueden
//                     los que pasan por `notificarCoordinador()` (utils/whatsapp.js) o por el
//                     respaldo de `revisarRecordatoriosPush.js`; los que llaman directo a
//                     `enviarEmailCoordinador()` no miran `whatsapp_activo` en ningún lado, así
//                     que dibujarles la casilla sería ofrecer algo que no ocurre. Encender la
//                     casilla no alcanza: el mensaje lo empieza la Prestadora, y Meta esos mensajes
//                     los entrega solamente con una plantilla aprobada, la que la Prestadora le
//                     elija en `plantilla_whatsapp_id`. El mensaje sale al número de WhatsApp de
//                     contacto de la Prestadora, salvo que quien avisa tenga uno propio —el del
//                     Cliente, el del respaldo— (`utils/whatsapp.js`).
//   admite_cliente  — si el mensaje, además de al Coordinador, le puede llegar al Cliente.
//   cliente_por_defecto — si al Cliente le llega mientras la Prestadora no eligió nada. Ausente
//                     vale como que no. La Prestadora lo apaga desde la pantalla de Avisos.
//
// La vía «mensaje de texto» no lleva campo propio acá: se deduce de `admite_whatsapp`, porque entra
// como su respaldo y en el mismo punto de decisión. La regla y el porqué están en
// utils/viaMensajeDeTexto.js, que es su punto único de verdad.
//   se_puede_apagar — si la Prestadora puede decidir que este mensaje no se mande. Casi todos sí.
//                     Los que no son los que la persona está esperando en ese mismo momento para
//                     poder seguir —hoy, el código de un solo uso de las personas autorizadas—: ahí la
//                     configuración elige por qué canal sale, nunca si sale. Dibujarles la casilla
//                     de encendido sería ofrecer un apagado que el código no obedece.
//
// Dónde se emite cada uno:
//   turno_guardia_sin_cubrir             → utils/revisarTurnosGuardiaSinCubrir.js:100 (notificarCoordinador)
//   turno_sin_cubrir               → utils/avisoTurnosSinCubrir.js (notificarCoordinador, uno por Servicio)
//   turno_guardia_sin_cerrar             → utils/revisarNotificacionesCoordinador.js (notificarCoordinador)
//   turno_guardia_sin_cerrar_grave       → utils/revisarNotificacionesCoordinador.js (notificarCoordinador)
//   alerta_temprana_turno_guardia        → utils/revisarNotificacionesCoordinador.js:65 (notificarCoordinador)
//   incidente_relevo_sin_resolver  → utils/revisarNotificacionesCoordinador.js:113, 143, 213
//                                    (notificarCoordinador) + aviso al Cliente vencido el plazo
//   egreso_sin_relevo              → utils/egresoSinRelevo.js y utils/revisarNotificacionesCoordinador.js
//                                    (notificarCoordinador) + aviso al Cliente vencido el plazo
//   paciente_sin_asistente         → routes/appClientes.js (notificarCoordinador)
//   alerta_ia_nivel2               → utils/revisarAlertasIA.js:114 (notificarCoordinador)
//   vencimiento_documento_asistente→ utils/vencimientos.js (notificarCoordinador)
//   aviso_rutina_asistente         → utils/revisarRecordatoriosPush.js:24 (push, con respaldo WhatsApp)
//   aviso_cierre_del_servicio      → utils/avisoAutomaticoDelCierreDelServicio.js (push, con respaldo WhatsApp)
//   codigo_instruccion_personas_autorizadas     → utils/instruccionesPersonasAutorizadas.js (WhatsApp, con caída a correo)
//   cambio_de_asistente            → utils/avisoCambioDeAsistente.js (notificarCoordinador + push
//                                    al Cliente), pedido por routes/panelTurnosGuardia.js
//   emergencia_en_turno_guardia          → routes/appAsistentes.js (notificarCoordinador)
//   emergencia_por_whatsapp        → utils/emergenciaPorWhatsapp.js (notificarCoordinador + push al
//                                    teléfono del Coordinador), al entrar el mensaje y en cada repetición
//   relevo_de_emergencia           → routes/appAsistentes.js y utils/revisarNotificacionesCoordinador.js (notificarCoordinador)
//   ausencia_avisada_con_tiempo    → utils/revisarAusenciasAvisadas.js (notificarCoordinador)
//   ausencia_de_golpe              → utils/revisarAusenciasAvisadas.js (notificarCoordinador)
//   vuelta_de_ausencia_sin_confirmar    → utils/revisarAusenciasAvisadas.js (notificarCoordinador)
//   vuelta_de_coordinador_sin_confirmar → utils/revisarAusenciasAvisadas.js (notificarCoordinador)
//   vuelta_de_vacaciones_sin_confirmar  → utils/revisarAusenciasAvisadas.js (notificarCoordinador)
//   vuelta_de_vacaciones_de_coordinador_sin_confirmar → utils/revisarAusenciasAvisadas.js (notificarCoordinador)
//   documento_vencido_con_turnos   → utils/suspensionesPorDocumentos.js (notificarCoordinador)
//   cobertura_objetada             → routes/appAsistentes.js (notificarCoordinador)
//   plazo_ubicacion_sin_aceptar    → utils/plazoDeLaUbicacion.js (notificarCoordinador)
//   baja_servicio_con_deuda        → utils/avisoBajaConDeuda.js, pedido por routes/panelCuentas.js
//                                    (aviso en el Panel + WhatsApp y mensaje de texto, sin correo)
//   veto_de_decision               → utils/avisoVetoDeDecision.js, pedido por routes/panelDecisiones.js
//   autorizacion_revocada          → utils/avisoRevocacionDeAutorizacion.js, pedido por routes/autorizacionEnLaAplicacion.js
//                                    (aviso en el Panel + correo y WhatsApp al Coordinador)
//   presencia_en_el_turno_guardia  → utils/presenciaDelTurnoGuardia.js (notificarCoordinador + push al
//                                    teléfono del Coordinador)
//   salida_con_el_paciente         → routes/appAsistentes.js (push y WhatsApp al Cliente, al salir y al volver)
// No hay ningún otro evento emitido. El vencimiento de documentos tiene un solo evento genérico,
// `vencimiento_documento_asistente`, y no uno por tipo de documento, porque qué documentos se le
// piden a un Asistente lo define el catálogo de cada Prestadora.

import { admiteMensajeDeTexto, sePuedeElegirMensajeDeTexto } from './viaMensajeDeTexto.js';

export const CATALOGO_MENSAJES = [
  {
    evento: 'turno_guardia_sin_cubrir',
    descripcion: 'Un turno de guardia próximo sigue sin Asistente asignado',
    admite_whatsapp: true,
    admite_cliente: false,
  },
  {
    evento: 'ausencia_avisada_con_tiempo',
    descripcion: 'Un Asistente avisó que falta, con margen para conseguir reemplazo',
    admite_whatsapp: true,
    // No le llega al Cliente. Todavía no le pasó nada a su Paciente: hay tiempo de sobra para
    // conseguir a alguien, y avisarle sería alarmarla por un problema que probablemente no llegue
    // a existir. Si el turno igual queda sin nadie, el mensaje que sale es otro.
    admite_cliente: false,
  },
  {
    evento: 'ausencia_de_golpe',
    descripcion: 'Un Asistente falta a un turno que empieza enseguida',
    admite_whatsapp: true,
    // Tiene su propio evento, y no es el de arriba con otro texto. Son dos trabajos distintos:
    // uno es una tarea para cuando se pueda, el otro es un turno que hay que tapar ahora. Con un
    // solo evento la Prestadora tendría que apagar los dos juntos, y el que no se puede apagar es
    // justamente éste.
    admite_cliente: false,
  },
  {
    evento: 'vuelta_de_ausencia_sin_confirmar',
    descripcion: 'Pasó la fecha prevista de vuelta de un Asistente y nadie anotó si volvió',
    admite_whatsapp: true,
    admite_cliente: false,
  },
  {
    evento: 'vuelta_de_coordinador_sin_confirmar',
    descripcion: 'Pasó la fecha prevista de vuelta de un Coordinador y nadie anotó si volvió',
    admite_whatsapp: true,
    // Separado del de arriba para que la Prestadora lo mande a la administración y no a quien
    // coordina, que es justamente quien está ausente.
    admite_cliente: false,
  },
  {
    evento: 'vuelta_de_vacaciones_sin_confirmar',
    descripcion: 'Un Asistente no confirmó la vuelta de sus vacaciones o de su franco',
    admite_whatsapp: true,
    admite_cliente: false,
  },
  {
    // Separado del de arriba por lo mismo: a la administración, y no a quien está ausente.
    evento: 'vuelta_de_vacaciones_de_coordinador_sin_confirmar',
    descripcion: 'Un Coordinador no confirmó la vuelta de sus vacaciones o de su franco',
    admite_whatsapp: true,
    admite_cliente: false,
  },
  {
    evento: 'documento_vencido_con_turnos',
    descripcion: 'Terminó el plazo para renovar un documento de un Asistente que tiene turnos de guardia',
    admite_whatsapp: true,
    admite_cliente: false,
  },
  {
    evento: 'cobertura_objetada',
    descripcion: 'Un Asistente avisó que no puede cubrir el turno fijo que se le asignó durante una ausencia',
    admite_whatsapp: true,
    admite_cliente: false,
  },
  {
    evento: 'plazo_ubicacion_sin_aceptar',
    descripcion: 'Venció el plazo y un Asistente no aceptó el registro de su ubicación durante el turno',
    admite_whatsapp: true,
    admite_cliente: false,
  },
  {
    evento: 'baja_servicio_con_deuda',
    descripcion: 'Se dio de baja un Servicio cuyo Cliente tiene deuda',
    // Le llega a créditos y cobranzas: en el Panel, y por WhatsApp o mensaje de texto. Nunca por
    // correo.
    admite_whatsapp: true,
    admite_cliente: false,
  },
  {
    evento: 'turno_guardia_sin_cerrar',
    descripcion: 'Un turno de guardia en curso pasó su hora de cierre y nadie lo cerró',
    admite_whatsapp: true,
    // La Prestadora puede hacérselo llegar también al Cliente. Que la jornada figure abierta
    // es, la mayoría de las veces, un problema de la operación —el Asistente estuvo las ocho
    // horas y se fue a horario, y lo que faltó fue el cierre—, así que nace apagado y lo
    // enciende quien decide su forma de trabajo. Cuando no es eso, el Cliente es la que está
    // esperando a su Paciente y no enterarse es lo que no puede pasar.
    admite_cliente: true,
  },
  {
    evento: 'turno_guardia_sin_cerrar_grave',
    descripcion: 'Un turno de guardia lleva horas sin cerrarse y nadie lo resolvió',
    admite_whatsapp: true,
    // Tiene su propio evento, y no es una repetición del anterior con otro texto. El de arriba
    // le llega a quien coordina el día; este le llega a quien tiene autoridad para resolver lo
    // que la coordinación no pudo. Separarlos es lo que le permite a la Prestadora poner
    // destinatarios distintos sin que el primero le llegue a la dirección cada quince minutos.
    // Y también puede llegarle al Cliente, por el mismo motivo que el de arriba.
    admite_cliente: true,
  },
  {
    evento: 'alerta_temprana_turno_guardia',
    descripcion: 'Alerta temprana de posible ausencia en un turno de guardia',
    admite_whatsapp: true,
    // Acá entra la salida sin entrada. Con el mensaje encendido, el Cliente se entera de que hay
    // algo pendiente sobre el turno de guardia de su Paciente; el motivo y de dónde salió la alerta son
    // de adentro y no viajan.
    admite_cliente: true,
  },
  {
    evento: 'incidente_relevo_sin_resolver',
    descripcion: 'Incidente de continuidad de guardia todavía sin resolver (Ausente sin relevo previo)',
    admite_whatsapp: true,
    // Al Cliente le llega siempre, vencido el plazo que la administración carga en la
    // configuración del relevo. No es una opción de la Prestadora, y por eso no hay casilla: el
    // Paciente no puede quedar solo sin que su Cliente se entere. La base rechaza encenderla.
    admite_cliente: false,
  },
  {
    evento: 'egreso_sin_relevo',
    descripcion: 'Un Asistente se fue del domicilio sin que llegara el relevo',
    admite_whatsapp: true,
    // Al Cliente le llega siempre, vencido su plazo, igual que el de arriba.
    admite_cliente: false,
    se_puede_apagar: false,
  },
  {
    evento: 'paciente_sin_asistente',
    descripcion: 'El Cliente avisó desde la aplicación que el Paciente está sin Asistente',
    admite_whatsapp: true,
    admite_cliente: false,
    // Hay un Paciente solo y un Cliente esperando respuesta. Nunca se apaga.
    se_puede_apagar: false,
  },
  {
    evento: 'alerta_ia_nivel2',
    descripcion: 'Revisión con IA que encontró un patrón preocupante en los reportes de un Paciente',
    admite_whatsapp: true,
    // A quién le llega una alerta roja y a quién una amarilla no se decide con una sola casilla:
    // son dos decisiones distintas y viven juntas en la pantalla de la revisión con IA
    // (`roja_avisa_cliente` / `amarilla_avisa_cliente` de `configuracion_alertas_ia`, expuestas
    // por GET/PATCH /alertas-ia). Dibujar acá una tercera casilla que decidiera lo mismo dejaría
    // la misma regla escrita en dos lugares, que es justo lo que prohíbe CLAUDE.md §7 regla 12.
    admite_cliente: false,
  },
  {
    evento: 'vencimiento_documento_asistente',
    descripcion: 'Documento de un Asistente vencido o por vencer',
    admite_whatsapp: true,
    admite_cliente: false,
  },
  {
    evento: 'aviso_rutina_asistente',
    descripcion: 'Mensajes de rutina al Asistente: turno de guardia asignado, mensaje del Coordinador, recordatorio de turno de guardia próximo',
    admite_whatsapp: true,
    admite_cliente: false,
  },
  {
    evento: 'aviso_cierre_del_servicio',
    descripcion: 'Se cerró el servicio en el que participaba un Asistente, y nadie le avisó dentro del plazo',
    admite_whatsapp: true,
    admite_cliente: false,
  },
  {
    evento: 'cambio_de_asistente',
    descripcion: 'Un turno de guardia pasó a manos de otro Asistente',
    admite_whatsapp: true,
    // Al Cliente le cambia quién entra a su casa, así que este mensaje le llega de entrada, y la
    // Prestadora lo apaga en la pantalla de Avisos si trabaja de otra manera.
    admite_cliente: true,
    cliente_por_defecto: true,
  },
  {
    evento: 'emergencia_en_turno_guardia',
    descripcion: 'El Asistente avisó una emergencia desde un turno de guardia en curso',
    admite_whatsapp: true,
    // No se elige acá si le llega al Cliente: lo decide la Prestadora en cada situación de sus listas
    // de emergencias y urgencias (`utils/situacionesDeAlarma.js`), sola o disparada por una persona.
    admite_cliente: false,
    // No se puede apagar, por lo mismo que el código de las personas autorizadas: hay una persona esperando del
    // otro lado. La configuración elige por qué canal sale y a qué dirección, nunca si sale.
    se_puede_apagar: false,
  },
  {
    evento: 'emergencia_por_whatsapp',
    descripcion: 'Llegó un mensaje de emergencia por WhatsApp',
    admite_whatsapp: true,
    // Quien escribió puede ser el propio Cliente, y a quien hay que avisarle es a la Prestadora.
    admite_cliente: false,
    // Hay una persona esperando del otro lado: se elige por qué canal sale, nunca si sale.
    se_puede_apagar: false,
  },
  {
    evento: 'relevo_de_emergencia',
    descripcion: 'El Asistente pidió un relevo de emergencia',
    admite_whatsapp: true,
    // Tampoco por esta puerta. Acá además hay un turno que puede terminar sin nadie adentro, y esa
    // conversación con el Cliente la tiene la Prestadora, no un mensaje automático.
    admite_cliente: false,
    // Es el mensaje más urgente que emite el producto: la única persona que está con el Paciente
    // pide que la releven. Nunca se apaga.
    se_puede_apagar: false,
  },
  {
    evento: 'codigo_instruccion_personas_autorizadas',
    descripcion: 'El código de un solo uso con el que el Cliente firma una instrucción de acceso a las personas autorizadas',
    admite_whatsapp: true,
    admite_cliente: false,
    // El Cliente lo está esperando en la pantalla para poder seguir. Acá se elige por qué canal
    // sale: con plantilla aprobada va por WhatsApp, y si no, por correo.
    se_puede_apagar: false,
  },
  {
    // No es el turno vacante de `turno_guardia_sin_cubrir`: aquel turno de guardia existe y le falta
    // el Asistente; acá una guardia del cronograma no tiene ningún turno de guardia creado.
    evento: 'turno_sin_cubrir',
    descripcion: 'Una guardia del cronograma de un Servicio no tiene ningún turno de guardia que la cubra',
    admite_whatsapp: true,
    admite_cliente: false,
    // No puede haber un turno sin cubrir que nadie vea. La configuración elige por qué canal sale y
    // a qué dirección, nunca si sale.
    se_puede_apagar: false,
  },
  {
    // Le llega al Coordinador que tomó la decisión, a su correo y a su teléfono, no a la dirección
    // de contacto de la Prestadora: es una respuesta a él.
    evento: 'veto_de_decision',
    descripcion: 'La administración vetó una decisión del Coordinador',
    admite_whatsapp: true,
    admite_cliente: false,
  },
  {
    // Le llega a la empresa y a cada Coordinador de los Servicios vigentes de ese Cliente.
    evento: 'autorizacion_revocada',
    descripcion: 'Un Cliente revocó una autorización',
    admite_whatsapp: true,
    admite_cliente: false,
  },
  {
    // La aplicación del Asistente quedó cerrada más tiempo del que tolera la Prestadora, el teléfono
    // está fuera del domicilio sin una Salida con el Paciente, o la salida pasó su tiempo máximo.
    evento: 'presencia_en_el_turno_guardia',
    descripcion: 'Alarma de presencia del Asistente durante el turno de guardia',
    admite_whatsapp: true,
    admite_cliente: false,
    // Lo que la Prestadora apaga es el control de presencia, en la configuración de la ubicación.
    // Con el control encendido, la alarma sale siempre: es un Paciente que puede estar solo.
    se_puede_apagar: false,
  },
  {
    // Va al Cliente y a nadie más: el Asistente salió con el Paciente, y después volvió. Le llega
    // siempre, y por eso no hay casilla del Cliente. La fila sólo elige la plantilla de WhatsApp.
    evento: 'salida_con_el_paciente',
    descripcion: 'El Asistente salió del domicilio con el Paciente, o volvió',
    admite_whatsapp: true,
    admite_cliente: false,
    se_puede_apagar: false,
  },
];

// Lo que vale para un mensaje que todavía no tiene fila guardada. No son valores elegidos acá:
// son exactamente los que aplica hoy el código cuando no encuentra la fila. `configuracionEvento()`
// y `destinatariosEvento()` (utils/email.js) y `notificarCoordinador()` (utils/whatsapp.js) solo
// se frenan si la fila existe Y dice `activo: false`; sin fila el mensaje se manda igual, al correo
// de contacto de la Prestadora. De ahí que `activo` arranque en verdadero y los demás en falso.
export const VALORES_POR_DEFECTO_MENSAJE = {
  emails: [],
  activo: true,
  whatsapp_activo: false,
  // La vía nace apagada en todos los mensajes y en todas las Prestadoras. Mientras no haya proveedor
  // cargado tampoco se puede encender (utils/viaMensajeDeTexto.js).
  mensaje_de_texto_activo: false,
  notificar_cliente: false,
  // Sin plantilla elegida el mensaje no sale por WhatsApp aunque el canal esté encendido: Meta no
  // entrega como texto suelto un mensaje que empieza la Prestadora (utils/whatsapp.js).
  plantilla_whatsapp_id: null,
};

export function mensajeDelCatalogo(evento) {
  return CATALOGO_MENSAJES.find((mensaje) => mensaje.evento === evento) ?? null;
}

// Si al Cliente le llega este mensaje mientras la Prestadora no guardó nada. Punto único: lo leen
// la pantalla de Avisos y cada lugar que manda el mensaje.
export function notificaClientePorDefecto(evento) {
  const mensaje = typeof evento === 'string' ? mensajeDelCatalogo(evento) : evento;
  return Boolean(mensaje?.admite_cliente && mensaje?.cliente_por_defecto);
}

// Punto único: la ausencia del campo significa que sí se puede apagar, y esa lectura no se
// escribe dos veces.
export function sePuedeApagar(mensaje) {
  return mensaje?.se_puede_apagar !== false;
}

// El catálogo completo con lo que cada Prestadora haya guardado encima. Función pura, sin base
// de datos, para que se pueda probar sola (utils/__tests__/catalogoAvisos.test.js).
//
// Una fila guardada de un evento que ya no está en el catálogo se ignora: la lista de acá arriba
// manda, y una fila vieja no debe reaparecer en la pantalla.
//
// `hayProveedorDeMensajeDeTexto` es lo único que cambia de Prestadora a Prestadora: dice si esa
// tiene con qué mandar un mensaje de texto. Sin él la vía igual sale en la lista —`admite_...` en
// verdadero— y no se puede elegir —`..._disponible` en falso—. Ausente vale como que no hay, que es
// el caso de todas hoy.
export function mezclarMensajesConCatalogo(filasGuardadas, { hayProveedorDeMensajeDeTexto = false } = {}) {
  const porEvento = new Map((filasGuardadas ?? []).map((fila) => [fila.evento, fila]));

  return CATALOGO_MENSAJES.map((mensaje) => {
    const fila = porEvento.get(mensaje.evento);
    return {
      evento: mensaje.evento,
      descripcion: mensaje.descripcion,
      admite_whatsapp: mensaje.admite_whatsapp,
      // Que el producto sepa mandar este mensaje por mensaje de texto, y que esta Prestadora pueda
      // elegirlo hoy, son dos cosas distintas y viajan aparte: la pantalla dibuja la casilla con la
      // primera y la deja elegir con la segunda.
      admite_mensaje_de_texto: admiteMensajeDeTexto(mensaje),
      mensaje_de_texto_disponible: sePuedeElegirMensajeDeTexto({
        mensaje,
        hayProveedor: hayProveedorDeMensajeDeTexto,
      }),
      admite_cliente: mensaje.admite_cliente,
      se_puede_apagar: sePuedeApagar(mensaje),
      // Para que la pantalla pueda distinguir "la Prestadora eligió esto" de "todavía no eligió
      // nada y esto es lo que pasa mientras tanto".
      configurado: Boolean(fila),
      emails: fila?.emails ?? [...VALORES_POR_DEFECTO_MENSAJE.emails],
      // Un mensaje que no se puede apagar se muestra encendido aunque una fila vieja diga que no:
      // su emisor no mira esta columna, y mostrar «apagado» sería describir algo que no pasa.
      activo: sePuedeApagar(mensaje) ? (fila?.activo ?? VALORES_POR_DEFECTO_MENSAJE.activo) : true,
      whatsapp_activo: fila?.whatsapp_activo ?? VALORES_POR_DEFECTO_MENSAJE.whatsapp_activo,
      // Sin proveedor se muestra apagada aunque una fila vieja diga que sí: el mensaje no sale por
      // ahí, y mostrar «encendida» sería describir algo que no pasa. Es el mismo criterio con el
      // que un mensaje que no se puede apagar se muestra siempre encendido.
      mensaje_de_texto_activo: sePuedeElegirMensajeDeTexto({ mensaje, hayProveedor: hayProveedorDeMensajeDeTexto })
        ? (fila?.mensaje_de_texto_activo ?? VALORES_POR_DEFECTO_MENSAJE.mensaje_de_texto_activo)
        : false,
      notificar_cliente: fila?.notificar_cliente ?? notificaClientePorDefecto(mensaje),
      plantilla_whatsapp_id: fila?.plantilla_whatsapp_id ?? VALORES_POR_DEFECTO_MENSAJE.plantilla_whatsapp_id,
    };
  });
}
