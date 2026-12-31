import {
  FUENTE_AVISO_TELEFONICO,
  FUENTE_AVISO_DEMORA_ASISTENTE,
  FUENTE_CALCULO_LLEGADA_TARDIA,
  FUENTE_SIN_AVISO_NI_SALIDA,
  FUENTE_SIN_CONFIRMACION_PREVIA,
} from '../utils/fuentesAlertaTemprana.js';
import { IDIOMA_POR_DEFECTO, IDIOMAS_SOPORTADOS, normalizarIdioma } from './idiomas.js';
import { IDENTIDAD } from '../config/identidadProducto.js';
import { frase } from './mensajesDelSistema.js';
import { fechaParaLeer } from '../utils/fechas.js';

/* Cómo se arma cada mensaje del sistema que sale del backend.
   ==========================================

   POR QUÉ EXISTE. Un mensaje que sale por correo, por WhatsApp o al celular es texto visible, y el
   texto visible se traduce (`celtatech\CLAUDE.md` §8). Antes ese castellano estaba escrito adentro
   de cada archivo que lo mandaba —una docena de archivos—, así que el producto hablaba tres
   idiomas en la pantalla y uno solo apenas salía de ella.

   ACÁ NO HAY NINGUNA FRASE ESCRITA. Las frases viven en `mensajes_del_sistema`, que se edita desde
   afuera; este archivo decide cuál va, en qué orden, con qué número y en qué rama. La redacción es
   dato y el armado es código, porque en castellano el plazo se dice «hace 20 minutos» y en inglés
   «20 minutes ago», y los nombres de una lista se cierran con «y», con «and» o con «e»: eso no lo
   resuelve ningún marcador.

   QUIEN LLAMA NO ELIGE PALABRAS. Los emisores pasan hechos —una fecha, una cantidad, si el
   Asistente marcó su salida o no— y reciben el asunto y el texto ya armados. Ninguna decisión de
   redacción queda del lado del emisor, porque ahí volvería a existir en un solo idioma.

   UNA CLAVE QUE NO EXISTE SIGUE ROMPIENDO ACÁ, y a propósito: las claves de mensaje son las de
   este archivo, no las de la tabla. Que las palabras se editen desde afuera no significa que
   alguien pueda inventar un mensaje nuevo sin código que lo mande.

   SI FALTA UNA FRASE, no sale un hueco mudo: sale la marca que deja `mensajesDelSistema.js`, y
   queda avisado por consola. */

/** «Ana», «Ana y Luis», «Ana, Luis y Marta» — con la conjunción que use cada idioma. */
function unirNombres(nombres, conjuncion, siNoHayNinguno) {
  const limpios = (nombres ?? []).filter(Boolean);
  if (limpios.length === 0) return siNoHayNinguno;
  return [limpios.slice(0, -1).join(', '), limpios.at(-1)].filter(Boolean).join(` ${conjuncion} `);
}

/* El número de la frase concuerda con la cantidad: con uno sale `<clave>_uno` —«1 minuto»,
   «1 day»— y con cualquier otra, la clave tal cual. Es el mismo par que ya usan
   `comun.asistente_uno` y los demás `_uno`, para las frases cuyo número no se conoce de antemano
   porque lo configura la Prestadora o sale de una cuenta. */
function segunCantidad(clave, cantidad) {
  return Number(cantidad) === 1 ? `${clave}_uno` : clave;
}

/* Cuánto hace, en la unidad que se entiende de un vistazo. Por debajo de dos horas se dice en
   minutos y por encima en horas: «185 minutos» obliga a hacer la cuenta justo cuando quien lee
   tiene que decidir rápido. */
function enMinutosUHoras(minutos, t) {
  const redondeado = Math.round(minutos);
  return redondeado < 120
    ? `${redondeado} ${t(segunCantidad('comun.minutos', redondeado))}`
    : `${Math.round(redondeado / 60)} ${t('comun.horas')}`;
}

/* Escapa lo que venga de la base —un nombre, el nombre de fantasía de una Prestadora— antes de
   meterlo adentro del HTML. Un apellido con «&» o con «<» rompería el correo, y un texto cargado
   por alguien no puede convertirse en etiquetas. */
function comoTextoHTML(valor) {
  return String(valor ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* Un correo con un enlace para hacer clic, en vez de una dirección larga suelta en el texto.
   El enlace se ve con el estilo que cada programa de correo le da a un enlace: no se inventan
   acá colores ni tipografías (`celtatech\CLAUDE.md` §8, «Diseño sólo con el sistema propio»), y
   además cada programa de correo recorta el estilo a su manera.

   Quien lea el correo en un programa que no muestra formato recibe igual la versión en texto, que
   sí lleva la dirección escrita entera. */
function correoConBoton({ saludo, cuerpo, dato = null, boton, link, pieDelMensaje, marca }) {
  const partes = [
    `<p>${comoTextoHTML(saludo)}</p>`,
    `<p>${comoTextoHTML(cuerpo)}</p>`,
    ...(dato ? [`<p>${comoTextoHTML(dato)}</p>`] : []),
    `<p><a href="${comoTextoHTML(link)}">${comoTextoHTML(boton)}</a></p>`,
    `<p>${comoTextoHTML(pieDelMensaje)}</p>`,
  ];
  if (marca) partes.push(`<hr><p>${comoTextoHTML(marca)}</p>`);
  return partes.join('\n');
}

// LA LÍNEA AL PIE. Todo correo dirigido a un Cliente o a un Asistente lleva adelante la marca de
// la Prestadora y el nombre del producto en una sola línea al pie
// (`docs\REGLAS_PRODUCTOS_CAREONYS.md` §4). El nombre sale de `IDENTIDAD` y no de un parámetro:
// así ningún emisor puede olvidarse de pasarlo y quedarse sin el pie. Los dos correos con formato
// —activación y clave nueva— lo siguen recibiendo por parámetro, porque el pie va adentro del
// armado del HTML. El guion que separa no se traduce: es puntuación, no una frase.
function pie(t) {
  return `\n\n—\n${t('comun.marca', { producto: IDENTIDAD.nombre })}`;
}

// Los días de un turno fijo en el orden de la semana, empezando por el lunes.
const ORDEN_DE_LA_SEMANA = ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo'];

/** «lunes y miércoles», con el nombre de cada día y la conjunción del idioma. */
function diasDeLaSemana(t, dias) {
  const nombres = ORDEN_DE_LA_SEMANA.filter((d) => (dias ?? []).includes(d)).map((d) => t(`comun.dia_${d}`));
  return unirNombres(nombres, t('comun.conjuncion'), '');
}

/** La lista de Pacientes de un turno de guardia, con la conjunción del idioma que corresponda. */
function pacientesDe(t, pacientes) {
  return unirNombres(pacientes, t('comun.conjuncion'), t('comun.paciente_sin_nombre'));
}

/** El renglón que abre casi todos los mensajes de guardia: cuál es, cuándo y para quién. */
function lineaTurnoGuardia(t, d) {
  return t('comun.linea_turno_guardia', {
    fecha: d.fecha,
    horaInicio: d.horaInicio,
    horaFin: d.horaFin,
    pacientes: pacientesDe(t, d.pacientes),
  });
}

/** «3 Asistentes», «1 Asistente» — el número y el sustantivo en el número que le toca. */
function cuantosAsistentes(t, n) {
  return `${n} ${t(n === 1 ? 'comun.asistente_uno' : 'comun.asistente_varios')}`;
}

/** El renglón de la ausencia, con fecha de vuelta o sin ella. */
/** La pregunta por una vuelta que nadie anotó: la de un Asistente y la de un Coordinador. */
function preguntaDeVuelta(t, d, clave, nombre, { asunto = `${clave}.asunto`, cuerpo = `${clave}.cuerpo` } = {}) {
  return {
    asunto: t(asunto, { nombre }),
    texto: [
      t(cuerpo, { nombre, fecha: d.fecha }),
      d.veces > 1 ? t('comun.aviso_repetido_ausencia', { veces: d.veces }) : null,
    ].filter(Boolean).join('\n'),
  };
}

/** La vuelta de unas vacaciones o de un franco que la persona no confirmó, antes o después de la fecha. */
function vueltaPorConfirmar(t, d, clave, nombre) {
  if (d.esFranco) {
    return preguntaDeVuelta(t, d, clave, nombre, {
      asunto: `${clave}.asunto_franco`,
      cuerpo: d.vencida ? `${clave}.cuerpo_franco_vencida` : `${clave}.cuerpo_franco`,
    });
  }
  return preguntaDeVuelta(t, d, clave, nombre, d.vencida ? { cuerpo: `${clave}.cuerpo_vencida` } : {});
}

function lineaDeAusencia(t, d) {
  const asistente = d.asistente ?? t('comun.un_asistente');
  return d.fechaFin
    ? t('comun.ausencia_desde_hasta', { asistente, fechaInicio: d.fechaInicio, fechaFin: d.fechaFin })
    : t('comun.ausencia_desde', { asistente, fechaInicio: d.fechaInicio });
}

/** «Empieza en 3 h» o «Tendría que haber empezado hace 3 h», según el caso. */
function lineaDeArranque(t, d) {
  return t(d.yaEmpezo ? 'comun.tendria_que_haber_empezado' : 'comun.empieza_en', { horas: d.horas });
}

// El mensaje tiene que servir para actuar, no solo para enterarse. Por eso dice en qué punto
// está la búsqueda: si todavía no se le asignó a nadie, si se le asignó a alguien que no respondió,
// o si los que la recibieron la rechazaron. Son tres situaciones con tres acciones distintas. El
// turno se le asigna a uno por vez, así que nunca hay más de una asignación sin responder.
function estadoDeLaBusqueda(t, { sinResponder, rechazos, rechazadaPor }) {
  if (sinResponder) return t('turno_guardia_sin_cubrir.sin_responder');
  if (rechazos === 1) {
    return t('turno_guardia_sin_cubrir.rechazada_una_vez', { asistente: rechazadaPor ?? cuantosAsistentes(t, 1) });
  }
  if (rechazos > 1) {
    return t('turno_guardia_sin_cubrir.rechazada_varias_veces', { rechazos: cuantosAsistentes(t, rechazos) });
  }
  return t('turno_guardia_sin_cubrir.sin_asignar');
}

/** De dónde salió la alerta temprana. La clave sale de la fuente; el texto, de la tabla. */
const CLAVE_POR_FUENTE = {
  [FUENTE_AVISO_TELEFONICO]: 'origen_de_alerta.aviso_telefonico',
  [FUENTE_AVISO_DEMORA_ASISTENTE]: 'origen_de_alerta.aviso_demora_asistente',
  [FUENTE_CALCULO_LLEGADA_TARDIA]: 'origen_de_alerta.calculo_llegada_tardia',
  [FUENTE_SIN_AVISO_NI_SALIDA]: 'origen_de_alerta.sin_aviso_ni_salida',
  [FUENTE_SIN_CONFIRMACION_PREVIA]: 'origen_de_alerta.sin_confirmacion_previa',
};

/** Los tres estados en que puede quedar una postulación. */
const CLAVE_POR_ESTADO_DE_POSTULACION = {
  en_revision: 'estado_postulacion.en_revision',
  aprobado: 'estado_postulacion.aprobado',
  rechazado: 'estado_postulacion.rechazado',
};

/* Cada mensaje, armado. `t` es la frase en el idioma de quien lo va a leer, y ya trae resuelto el
   piso de la Prestadora cuando ella escribió el suyo. */
const ARMADORES = {
  // La llegada tarde calculada nombra al Asistente y a los Pacientes (decisión del Desarrollador);
  // las demás fuentes no usan esos datos y los ignoran.
  origen_de_alerta: (t, { fuente, nombre, pacientes }) => ({
    texto: t(CLAVE_POR_FUENTE[fuente] ?? 'origen_de_alerta.sin_registrar', {
      nombre: nombre || t('comun.un_asistente'),
      pacientes: pacientesDe(t, pacientes ?? []),
    }),
  }),

  turno_guardia_sin_cerrar: (t, d) => ({
    asunto: t('turno_guardia_sin_cerrar.asunto'),
    texto: [
      lineaTurnoGuardia(t, d),
      t('comun.a_cargo', {
        asistente: d.asistente || t('comun.asistente_sin_asignar'),
        atraso: enMinutosUHoras(d.minutosDeAtraso, t),
      }),
      // Un turno con la salida marcada ya está cerrado (la salida pasa por la función de cierre), así
      // que acá nunca llega uno con la salida marcada.
      t('turno_guardia_sin_cerrar.salida_sin_marcar'),
      d.veces > 1 ? t('comun.aviso_repetido_turno_guardia', { veces: d.veces }) : null,
    ].filter(Boolean).join('\n'),
  }),

  turno_guardia_sin_cerrar_grave: (t, d) => ({
    asunto: t('turno_guardia_sin_cerrar_grave.asunto'),
    texto: [
      lineaTurnoGuardia(t, d),
      t('comun.a_cargo', {
        asistente: d.asistente || t('comun.asistente_sin_asignar'),
        atraso: enMinutosUHoras(d.minutosDeAtraso, t),
      }),
      t('turno_guardia_sin_cerrar_grave.hace_falta_autoridad'),
      t('turno_guardia_sin_cerrar_grave.salida_sin_marcar'),
    ].join('\n'),
  }),

  // Lo mismo que arriba, contado para el Cliente. Dice cuál es el turno de guardia y qué pasó, y nada de
  // adentro: ni el escalón de la alarma, ni los minutos de la cuenta interna, ni ningún
  // identificador, ni el nombre de quien estaba asignado. Las claves terminan en `_cliente` por lo
  // mismo que `incidente_relevo_cliente`: son dos textos distintos sobre el mismo hecho, y tenerlos
  // separados es lo que impide que al Cliente le llegue el de adentro.
  turno_guardia_sin_cerrar_cliente: (t, d) => ({
    titulo: t('turno_guardia_sin_cerrar_cliente.titulo'),
    cuerpo: t('turno_guardia_sin_cerrar_cliente.cuerpo', {
      fecha: d.fecha,
      horaInicio: d.horaInicio,
      horaFin: d.horaFin,
      pacientes: pacientesDe(t, d.pacientes),
    }),
  }),

  turno_guardia_sin_cerrar_grave_cliente: (t, d) => ({
    titulo: t('turno_guardia_sin_cerrar_grave_cliente.titulo'),
    cuerpo: t('turno_guardia_sin_cerrar_grave_cliente.cuerpo', {
      fecha: d.fecha,
      horaInicio: d.horaInicio,
      horaFin: d.horaFin,
      pacientes: pacientesDe(t, d.pacientes),
    }),
  }),

  alerta_temprana_turno_guardia_cliente: (t, d) => ({
    titulo: t('alerta_temprana_turno_guardia_cliente.titulo'),
    cuerpo: t('alerta_temprana_turno_guardia_cliente.cuerpo', {
      fecha: d.fecha,
      horaInicio: d.horaInicio,
      horaFin: d.horaFin,
      pacientes: pacientesDe(t, d.pacientes),
    }),
  }),

  turno_guardia_sin_cerrar_respaldo: (t, d) => ({
    texto: t(segunCantidad('turno_guardia_sin_cerrar_respaldo.texto', Math.round(d.minutosDeAtraso)), {
      fecha: d.fecha,
      horaInicio: d.horaInicio,
      horaFin: d.horaFin,
      minutos: Math.round(d.minutosDeAtraso),
    }),
  }),

  escalada_a_respaldo: (t) => ({ asunto: t('escalada_a_respaldo.asunto') }),

  // El cuerpo de estos dos avisos es el mismo que recibe quien coordina, así que el asunto dice
  // por qué le llega a quien lo lee. El de todos los Coordinadores dice los minutos, porque sale
  // cuando la alarma ya lleva ese rato sin resolverse.
  escalada_a_todos_los_coordinadores: (t, d) => ({
    asunto: t(segunCantidad('escalada_a_todos_los_coordinadores.asunto', d.minutos), { minutos: d.minutos }),
  }),

  // La administración recibe la alarma desde el inicio, junto con la primera: su asunto no lleva
  // minutos.
  escalada_a_la_administracion: (t) => ({ asunto: t('escalada_a_la_administracion.asunto') }),

  alerta_temprana_sin_resolver: (t, d) => ({
    asunto: t('alerta_temprana_sin_resolver.asunto'),
    // El origen va adelante del motivo a propósito: quien lee tiene que poder distinguir de un
    // vistazo un aviso que dio una persona de una cuenta que sacó el sistema.
    texto: [
      lineaTurnoGuardia(t, d),
      t(segunCantidad('alerta_temprana_sin_resolver.detalle', Math.round(d.minutos)), {
        origen: d.origen,
        motivo: d.motivo ?? '—',
        minutos: Math.round(d.minutos),
      }),
    ].join('\n'),
  }),

  alerta_temprana_respaldo: (t, d) => ({
    texto: [
      lineaTurnoGuardia(t, d),
      t(segunCantidad('alerta_temprana_respaldo.demora', Math.round(d.minutos)), { minutos: Math.round(d.minutos) }),
    ].join('\n'),
  }),

  aviso_demora_asistente: (t, d) => ({
    asunto: t('aviso_demora_asistente.asunto'),
    texto: t('aviso_demora_asistente.texto', {
      fecha: d.fecha,
      horaInicio: d.horaInicio,
      origen: d.origen,
      motivo: d.motivo,
    }),
  }),

  // Lo que escribió el Asistente no entra acá. Este mensaje sale por WhatsApp o por correo, y lo
  // escribió alguien que está mirando a un Paciente (`celtatech/CLAUDE.md` §6). El texto se lee
  // entrando al Panel, que es donde el permiso se comprueba.
  emergencia_en_turno_guardia: (t, d) => ({
    asunto: t('emergencia_en_turno_guardia.asunto'),
    texto: t('emergencia_en_turno_guardia.texto', { fecha: d.fecha, horaInicio: d.horaInicio }),
  }),

  // Ni lo que decía el mensaje, ni el nombre ni el teléfono de quien escribió: se lee en la
  // conversación. El teléfono que va es el de emergencias médicas del lugar, si hay uno cargado.
  emergencia_por_whatsapp: (t, d) => ({
    asunto: t('emergencia_por_whatsapp.asunto'),
    texto: d.telefono
      ? t('emergencia_por_whatsapp.texto_con_telefono', { telefono: d.telefono })
      : t('emergencia_por_whatsapp.texto'),
  }),

  // Lo mismo: lo que escribió no entra acá. Y el texto no pide nada ni sugiere qué hacer — quien
  // decide es quien coordina.
  relevo_de_emergencia: (t, d) => ({
    asunto: t('relevo_de_emergencia.asunto'),
    texto: t('relevo_de_emergencia.texto', {
      fecha: d.fecha,
      horaInicio: d.horaInicio,
      horaFin: d.horaFin,
    }),
  }),

  // El nivel de escalada no va en el texto: es una cuenta interna. Y este texto es sólo para quien
  // coordina: al Cliente le llega el suyo, `incidente_relevo_cliente`.
  incidente_relevo_sin_resolver: (t, d) => ({
    asunto: t('incidente_relevo_sin_resolver.asunto'),
    texto: [
      lineaTurnoGuardia(t, d),
      t(segunCantidad('incidente_relevo_sin_resolver.demora', Math.round(d.minutos)), { minutos: Math.round(d.minutos) }),
    ].join('\n'),
  }),

  // El Asistente que tenía el turno de guardia llegó cuando el turno ya era de un reemplazo, y la
  // base no pudo decidir sola: decide quien coordina. Reemplaza al texto del relevo que no llegó,
  // que acá sería falso.
  titular_llego_con_reemplazo: (t, d) => ({
    asunto: t('titular_llego_con_reemplazo.asunto'),
    texto: [lineaTurnoGuardia(t, d), t('titular_llego_con_reemplazo.texto')].join('\n'),
  }),

  incidente_relevo_respaldo: (t, d) => ({
    texto: [
      lineaTurnoGuardia(t, d),
      t(segunCantidad('incidente_relevo_respaldo.demora', Math.round(d.minutos)), { minutos: Math.round(d.minutos) }),
    ].join('\n'),
  }),

  convocatoria_de_relevo: (t, d) => ({
    titulo: t('convocatoria_de_relevo.titulo', {
      fecha: d.fecha,
      horaInicio: d.horaInicio,
      horaFin: d.horaFin,
    }),
  }),

  // Al Cliente se le dice lo que le toca saber y nada más: cuál es el turno de guardia y que el relevo
  // todavía no llegó. Nada de adentro del funcionamiento, y con quién hablar si quiere preguntar.
  incidente_relevo_cliente: (t, d) => ({
    titulo: t('incidente_relevo_cliente.titulo'),
    cuerpo: t('incidente_relevo_cliente.cuerpo', {
      fecha: d.fecha,
      horaInicio: d.horaInicio,
      horaFin: d.horaFin,
    }),
  }),

  cambio_de_asistente: (t, d) => {
    const unaSola = d.turnos_guardia.length === 1;
    return {
      asunto: t(unaSola ? 'cambio_de_asistente.asunto_uno' : 'cambio_de_asistente.asunto_varios'),
      texto: [
        d.asistenteAnterior
          ? t(unaSola ? 'cambio_de_asistente.cambio_uno' : 'cambio_de_asistente.cambio_varios', {
            anterior: d.asistenteAnterior,
            // Encabeza la oración en inglés, así que va con mayúscula donde ese idioma la pide.
            nuevo: d.asistenteNuevo ?? t('cambio_de_asistente.asistente_sin_nombre_encabezando'),
          })
          : t(unaSola ? 'cambio_de_asistente.pasa_uno' : 'cambio_de_asistente.pasa_varios', {
            nuevo: d.asistenteNuevo ?? t('cambio_de_asistente.asistente_sin_nombre'),
          }),
        ...d.turnos_guardia.map((turno_guardia) => t('cambio_de_asistente.linea_turno_guardia', {
          fecha: turno_guardia.fecha,
          horaInicio: turno_guardia.horaInicio,
          horaFin: turno_guardia.horaFin,
          pacientes: pacientesDe(t, turno_guardia.pacientes),
        })),
      ].join('\n'),
    };
  },

  // Con el nombre de quien deja de ir, el Cliente sabe quién se va y quién llega. Sin ese nombre
  // queda la frase de siempre, que dice sólo quién la hace.
  cambio_de_asistente_cliente: (t, d) => ({
    titulo: t('cambio_de_asistente_cliente.titulo'),
    cuerpo: d.asistenteAnterior
      ? t(d.turnos_guardia.length === 1 ? 'cambio_de_asistente_cliente.reemplaza_uno' : 'cambio_de_asistente_cliente.reemplaza_varios', {
        cuantas: d.turnos_guardia.length,
        fecha: d.turnos_guardia[0].fecha,
        horaInicio: d.turnos_guardia[0].horaInicio,
        horaFin: d.turnos_guardia[0].horaFin,
        anterior: d.asistenteAnterior,
        nuevo: d.asistenteNuevo ?? t('cambio_de_asistente_cliente.otro_asistente'),
      })
      : d.turnos_guardia.length === 1
      ? t('cambio_de_asistente_cliente.cuerpo_uno', {
        fecha: d.turnos_guardia[0].fecha,
        horaInicio: d.turnos_guardia[0].horaInicio,
        horaFin: d.turnos_guardia[0].horaFin,
        nuevo: d.asistenteNuevo ?? t('cambio_de_asistente_cliente.otro_asistente'),
      })
      : t('cambio_de_asistente_cliente.cuerpo_varios', {
        cuantas: d.turnos_guardia.length,
        fecha: d.turnos_guardia[0].fecha,
        nuevo: d.asistenteNuevo ?? t('cambio_de_asistente_cliente.otro_asistente'),
      }),
  }),

  ausencia_avisada_con_tiempo: (t, d) => ({
    asunto: t('ausencia_avisada_con_tiempo.asunto'),
    texto: [
      lineaDeAusencia(t, d),
      t(d.turnos_guardia === 1
        ? 'ausencia_avisada_con_tiempo.deja_turnos_guardia_uno'
        : 'ausencia_avisada_con_tiempo.deja_turnos_guardia_varios', {
        turnos_guardia: d.turnos_guardia,
        fecha: d.fecha,
        horaInicio: d.horaInicio,
        horaFin: d.horaFin,
        horas: d.horas,
      }),
      d.veces > 1 ? t('comun.aviso_repetido_ausencia', { veces: d.veces }) : null,
    ].filter(Boolean).join('\n'),
  }),

  ausencia_de_golpe: (t, d) => ({
    asunto: t(d.yaEmpezo ? 'ausencia_de_golpe.asunto_ya_empezo' : 'ausencia_de_golpe.asunto'),
    texto: [
      lineaDeAusencia(t, d),
      lineaTurnoGuardia(t, d),
      lineaDeArranque(t, d),
      d.turnos_guardia > 1
        ? t(d.turnos_guardia - 1 === 1 ? 'ausencia_de_golpe.ademas_uno' : 'ausencia_de_golpe.ademas_varios', {
          otras: d.turnos_guardia - 1,
        })
        : null,
      d.veces > 1 ? t('comun.aviso_repetido_ausencia', { veces: d.veces }) : null,
    ].filter(Boolean).join('\n'),
  }),

  vuelta_de_ausencia_sin_confirmar: (t, d) => preguntaDeVuelta(t, d, 'vuelta_de_ausencia_sin_confirmar',
    d.nombre ?? t('comun.un_asistente')),

  vuelta_de_coordinador_sin_confirmar: (t, d) => preguntaDeVuelta(t, d, 'vuelta_de_coordinador_sin_confirmar',
    d.nombre ?? ''),

  vuelta_de_vacaciones_sin_confirmar: (t, d) => vueltaPorConfirmar(t, d,
    'vuelta_de_vacaciones_sin_confirmar', d.nombre ?? t('comun.un_asistente')),

  vuelta_de_vacaciones_de_coordinador_sin_confirmar: (t, d) => vueltaPorConfirmar(t, d,
    'vuelta_de_vacaciones_de_coordinador_sin_confirmar', d.nombre ?? ''),

  plazo_ubicacion_sin_aceptar: (t, d) => {
    const nombre = d.nombre ?? t('comun.un_asistente');
    return {
      asunto: t('plazo_ubicacion_sin_aceptar.asunto', { nombre }),
      texto: t(segunCantidad('plazo_ubicacion_sin_aceptar.texto', d.dias), { nombre, dias: d.dias }),
    };
  },

  // El importe llega ya escrito con su moneda, en el idioma del aviso: el formato del número es del
  // idioma, no de la frase.
  baja_servicio_con_deuda: (t, d) => ({
    asunto: t('baja_servicio_con_deuda.asunto'),
    texto: t(
      Number(d.dias) > 0 ? segunCantidad('baja_servicio_con_deuda.texto', d.dias) : 'baja_servicio_con_deuda.texto_sin_atraso',
      { servicio: d.servicio, importe: d.importe, dias: d.dias }
    ),
  }),

  documento_vencido_con_turnos: (t, d) => {
    const datos = { nombre: d.nombre ?? t('comun.un_asistente'), documentos: d.documentos };
    return {
      asunto: t('documento_vencido_con_turnos.asunto', datos),
      texto: t('documento_vencido_con_turnos.cuerpo', datos),
    };
  },

  cobertura_objetada: (t, d) => ({
    asunto: t('cobertura_objetada.asunto', { nombre: d.nombre ?? t('comun.un_asistente') }),
    texto: t('cobertura_objetada.cuerpo', { nombre: d.nombre ?? t('comun.un_asistente') }),
  }),

  turno_guardia_sin_cubrir: (t, d) => ({
    asunto: t(d.yaEmpezo ? 'turno_guardia_sin_cubrir.asunto_ya_empezo' : 'turno_guardia_sin_cubrir.asunto'),
    texto: [
      lineaTurnoGuardia(t, d),
      lineaDeArranque(t, d),
      estadoDeLaBusqueda(t, d.busqueda),
      d.veces > 1 ? t('comun.aviso_repetido_turno_guardia', { veces: d.veces }) : null,
    ].filter(Boolean).join('\n'),
  }),

  // Un aviso por Servicio con todos sus turnos sin cubrir, un renglón por turno. Los Pacientes que
  // comparten el mismo día y horario ya vienen juntos en un solo renglón.
  turno_sin_cubrir: (t, d) => ({
    asunto: t(segunCantidad('turno_sin_cubrir.asunto', d.turnos.length)),
    texto: d.turnos.map((turno) => t('turno_sin_cubrir.cuerpo', {
      pacientes: pacientesDe(t, turno.pacientes),
      fecha: turno.fecha,
      horaInicio: turno.horaInicio,
      horaFin: turno.horaFin,
    })).join('\n'),
  }),

  // Al Coordinador, cuando la administración le veta una decisión: qué día la tomó, en qué
  // Servicio y el motivo que escribió la administración.
  veto_de_decision: (t, d) => ({
    asunto: t('veto_de_decision.asunto'),
    texto: t('veto_de_decision.texto', { fecha: d.fecha, servicio: d.servicio, motivo: d.motivo }),
  }),

  // Un Cliente revocó desde su aplicación una autorización que había firmado.
  autorizacion_revocada: (t, d) => ({
    asunto: t('autorizacion_revocada.asunto'),
    texto: t(
      d.autorizacion === 'signos_vitales'
        ? 'autorizacion_revocada.texto_signos_vitales'
        : 'autorizacion_revocada.texto_datos_en_el_exterior',
      { cliente: d.cliente, paciente: d.paciente },
    ),
  }),

  incidente_turno_guardia_sin_cubrir: (t, d) => ({
    asunto: t(d.yaEmpezo
      ? 'incidente_turno_guardia_sin_cubrir.asunto_ya_empezo'
      : 'incidente_turno_guardia_sin_cubrir.asunto'),
    texto: [
      lineaTurnoGuardia(t, d),
      lineaDeArranque(t, d),
      d.cubrenFrancos?.length
        ? t('incidente_turno_guardia_sin_cubrir.cubren_francos', {
          nombres: unirNombres(d.cubrenFrancos, t('comun.conjuncion'), ''),
        })
        : null,
      d.candidatos?.length
        ? t('incidente_turno_guardia_sin_cubrir.equipo', {
          nombres: unirNombres(d.candidatos, t('comun.conjuncion'), ''),
        })
        : t('incidente_turno_guardia_sin_cubrir.sin_equipo'),
      d.veces > 1 ? t('incidente_turno_guardia_sin_cubrir.recordatorio_repetido', { veces: d.veces }) : null,
    ].filter(Boolean).join('\n'),
  }),

  alerta_ia_coordinador: (t, d) => ({
    asunto: t(d.esRoja ? 'alerta_ia_coordinador.asunto_roja' : 'alerta_ia_coordinador.asunto_amarilla'),
    texto: t('alerta_ia_coordinador.texto'),
  }),

  alerta_ia_cliente: (t, d) => ({
    titulo: t(d.esRoja ? 'alerta_ia_cliente.titulo_roja' : 'alerta_ia_cliente.titulo_amarilla'),
  }),

  vencimiento_documentos: (t, d) => ({
    asunto: t(d.documentos.length === 1
      ? 'vencimiento_documentos.asunto_uno'
      : 'vencimiento_documentos.asunto_varios', {
      etiqueta: d.etiqueta,
      cuantos: d.documentos.length,
    }),
    texto: `${t(segunCantidad('vencimiento_documentos.encabezado', d.dias), { etiqueta: d.etiqueta, dias: d.dias })}\n\n${
      d.documentos
        .map((x) => t('vencimiento_documentos.linea', {
          nombre: x.nombre,
          fechaVencimiento: x.fechaVencimiento,
        }))
        .join('\n')
    }`,
  }),

  // Los documentos del Asistente, al celular de él: cuando la Prestadora revisa uno y cuando se le
  // acerca o le llega el vencimiento.
  documento_aprobado: (t, d) => ({
    titulo: t('documento_aprobado.titulo', { documento: d.documento }),
    cuerpo: t('documento_aprobado.cuerpo', { documento: d.documento }),
  }),

  documento_observado: (t, d) => ({
    titulo: t('documento_observado.titulo', { documento: d.documento, motivo: d.motivo }),
    cuerpo: t('documento_observado.cuerpo', { documento: d.documento, motivo: d.motivo }),
  }),

  documento_por_vencer: (t, d) => ({
    titulo: t('documento_por_vencer.titulo', { documento: d.documento, fecha: d.fecha }),
    cuerpo: t('documento_por_vencer.cuerpo', { documento: d.documento, fecha: d.fecha }),
  }),

  documento_vencido: (t, d) => ({
    titulo: t('documento_vencido.titulo', { documento: d.documento, fecha: d.fecha }),
    cuerpo: t('documento_vencido.cuerpo', { documento: d.documento, fecha: d.fecha }),
  }),

  codigo_instruccion_personas_autorizadas: (t, d) => ({
    asunto: t('codigo_instruccion_personas_autorizadas.asunto', { remite: d.remite }),
    texto: t('codigo_instruccion_personas_autorizadas.texto', {
      codigo: d.codigo,
      minutos: d.minutos,
      remite: d.remite,
    }),
  }),

  activacion_cuenta: (t, d) => {
    const saludo = t('comun.saludo', { nombre: d.nombre });
    const cuerpo = t('activacion_cuenta.cuerpo', { empresa: d.empresa });
    const pieDelMensaje = t(segunCantidad('activacion_cuenta.pie_de_aviso', d.dias), { dias: d.dias });
    const marca = t('comun.marca', { producto: d.producto });
    return {
      asunto: t('activacion_cuenta.asunto', { empresa: d.empresa }),
      texto: [
        saludo, '', cuerpo, '',
        t('activacion_cuenta.antes_del_enlace'), d.link, '',
        pieDelMensaje, '', '—', marca,
      ].join('\n'),
      html: correoConBoton({
        saludo,
        cuerpo,
        boton: t('activacion_cuenta.boton'),
        link: d.link,
        pieDelMensaje,
        marca,
      }),
    };
  },

  recuperacion_clave: (t, d) => {
    const saludo = t('comun.saludo', { nombre: d.nombre });
    const cuerpo = t('recuperacion_clave.cuerpo', { empresa: d.empresa });
    const pieDelMensaje = t('recuperacion_clave.pie_de_aviso', { horas: d.horas });
    const marca = t('comun.marca', { producto: d.producto });
    return {
      asunto: t('recuperacion_clave.asunto', { empresa: d.empresa }),
      texto: [
        saludo, '', cuerpo, '',
        t('recuperacion_clave.antes_del_enlace'), d.link, '',
        pieDelMensaje, '', '—', marca,
      ].join('\n'),
      html: correoConBoton({
        saludo,
        cuerpo,
        boton: t('recuperacion_clave.boton'),
        link: d.link,
        pieDelMensaje,
        marca,
      }),
    };
  },

  /* No nombra ningún tipo de Asistente: los tipos salen de un catálogo que carga cada Prestadora,
     y escribir uno acá lo dejaría fijo en el código para todas. */
  estado_postulacion: (t, d) => {
    const claveDelEstado = CLAVE_POR_ESTADO_DE_POSTULACION[d.estado];
    return {
      asunto: t('estado_postulacion.asunto', { empresa: d.empresa }),
      texto: [
        t('comun.saludo', { nombre: d.nombre || '' }),
        '',
        claveDelEstado ? t(claveDelEstado, { empresa: d.empresa }) : '',
        '',
        t('estado_postulacion.firma', { empresa: d.empresa }),
      ].join('\n') + pie(t),
    };
  },

  // Los datos de quien se postula no salen en el cuerpo del correo, igual que en
  // `emergencia_en_turno_guardia`: se leen entrando al Panel, que es donde el permiso se comprueba.


  mensaje_del_coordinador: (t) => ({ titulo: t('mensaje_del_coordinador.titulo') }),

  llegada_del_asistente: (t, d) => ({
    titulo: t('llegada_del_asistente.titulo'),
    cuerpo: t('llegada_del_asistente.cuerpo', { asistente: d.asistente, paciente: d.paciente }),
  }),

  reporte_disponible: (t, d) => ({
    titulo: t('reporte_disponible.titulo'),
    cuerpo: t('reporte_disponible.cuerpo', { paciente: d.paciente }),
  }),

  turno_guardia_asignado: (t, d) => ({
    titulo: t('turno_guardia_asignado.titulo'),
    cuerpo: t('turno_guardia_asignado.cuerpo', { fecha: d.fecha, horaInicio: d.horaInicio }),
  }),

  turno_guardia_para_responder: (t, d) => ({
    titulo: t('turno_guardia_para_responder.titulo'),
    cuerpo: t('turno_guardia_para_responder.cuerpo', { fecha: d.fecha, horaInicio: d.horaInicio, horaFin: d.horaFin }),
  }),

  turno_guardia_retirado: (t, d) => ({
    titulo: t('turno_guardia_retirado.titulo'),
    cuerpo: t('turno_guardia_retirado.cuerpo', { fecha: d.fecha, horaInicio: d.horaInicio, horaFin: d.horaFin }),
  }),

  turno_guardia_fijo_para_responder: (t, d) => ({
    titulo: t('turno_guardia_fijo_para_responder.titulo'),
    cuerpo: t('turno_guardia_fijo_para_responder.cuerpo', { dias: diasDeLaSemana(t, d.dias), horaInicio: d.horaInicio, horaFin: d.horaFin }),
  }),

  turno_guardia_fijo_retirado: (t, d) => ({
    titulo: t('turno_guardia_fijo_retirado.titulo'),
    cuerpo: t('turno_guardia_fijo_retirado.cuerpo', { dias: diasDeLaSemana(t, d.dias), horaInicio: d.horaInicio, horaFin: d.horaFin }),
  }),

  reemplazo_para_responder: (t, d) => ({
    titulo: t('reemplazo_para_responder.titulo'),
    cuerpo: d.hasta
      ? t('reemplazo_para_responder.cuerpo', { desde: d.desde, hasta: d.hasta })
      : t('reemplazo_para_responder.cuerpo_sin_fin', { desde: d.desde }),
  }),

  recordatorio_de_turno_guardia: (t, d, idioma) => ({
    titulo: t('recordatorio_de_turno_guardia.titulo'),
    cuerpo: t('recordatorio_de_turno_guardia.cuerpo', { fecha: fechaParaLeer(d.fecha, idioma), horaInicio: d.horaInicio }),
  }),

  recordatorio_del_reporte: (t) => ({
    titulo: t('recordatorio_del_reporte.titulo'),
    cuerpo: t('recordatorio_del_reporte.cuerpo'),
  }),

  // Al Asistente que dejó la guardia sin haber enviado el Reporte de ese turno de guardia.
  reporte_pendiente: (t, d, idioma) => ({
    titulo: t('reporte_pendiente.titulo'),
    cuerpo: t('reporte_pendiente.cuerpo', { fecha: fechaParaLeer(d.fecha, idioma) }),
  }),

  fin_periodo_sin_cargo: (t, d) => ({
    titulo: t('fin_periodo_sin_cargo.titulo'),
    cuerpo: t('fin_periodo_sin_cargo.cuerpo', { dia: d.dia, importe: d.importe }),
  }),

  cobro_no_realizado: (t, d) => ({
    titulo: t('cobro_no_realizado.titulo'),
    cuerpo: t('cobro_no_realizado.cuerpo', { importe: d.importe, dia: d.dia }),
  }),

  // No dice por qué se cerró el servicio: el motivo es del Paciente y de su Cliente. Y no dice
  // nada del desempeño del Asistente, porque este mensaje sale justamente cuando el cierre no
  // tuvo que ver con él.
  cierre_del_servicio: (t) => ({
    titulo: t('cierre_del_servicio.titulo'),
    cuerpo: t('cierre_del_servicio.cuerpo'),
  }),

  /* Los tres mensajes de la entrevista salen por correo, porque quien se postuló todavía no tiene
     ninguna aplicación instalada: lo único que dejó es su correo.

     EL ENLACE NO ES LA SALA. Lleva a una pantalla del producto, que comprueba que sea la hora
     antes de dejar entrar. Por eso el mismo enlace sigue sirviendo si la entrevista se
     reprograma, y por eso el mensaje dice desde cuándo se puede entrar. */
  entrevista_agendada: (t, d) => ({
    titulo: t('entrevista_agendada.titulo', { prestadora: d.prestadora }),
    cuerpo: t('entrevista_agendada.cuerpo', {
      cuando: d.cuando,
      enlace: d.enlace,
      anticipo: d.anticipo,
    }) + pie(t),
  }),

  entrevista_reprogramada: (t, d) => ({
    titulo: t('entrevista_reprogramada.titulo', { prestadora: d.prestadora }),
    cuerpo: t('entrevista_reprogramada.cuerpo', {
      cuando: d.cuando,
      enlace: d.enlace,
      anticipo: d.anticipo,
    }) + pie(t),
  }),

  // No dice por qué se canceló. El motivo es de la Prestadora, y un mensaje automático que lo
  // adelante contesta mal una pregunta que todavía no se hizo.
  entrevista_cancelada: (t, d) => ({
    titulo: t('entrevista_cancelada.titulo', { prestadora: d.prestadora }),
    cuerpo: t('entrevista_cancelada.cuerpo', { cuando: d.cuando }) + pie(t),
  }),

  // Los cuatro mensajes de la seguridad de la cuenta. Salen siempre, sin que nadie los configure:
  // quien recibe uno que no reconoce es la única persona que puede darse cuenta de que alguien más
  // está entrando. Por eso cada uno dice qué hacer, y lo que hay que hacer es siempre lo mismo.
  // Ninguna Prestadora los reescribe, y eso está marcado en la propia tabla.
  //
  // NINGUNO LLEVA EL NÚMERO NI EL CÓDIGO. Son datos sensibles y no viajan por correo. El mensaje
  // dice que el número cambió, no a cuál.
  clave_recuperada: (t, d) => ({
    asunto: t('clave_recuperada.asunto', { prestadora: d.prestadora }),
    texto: t('clave_recuperada.texto', { nombre: d.nombre, prestadora: d.prestadora }) + pie(t),
  }),

  telefono_cambiado: (t, d) => ({
    asunto: t('telefono_cambiado.asunto', { prestadora: d.prestadora }),
    texto: t('telefono_cambiado.texto', { nombre: d.nombre, prestadora: d.prestadora }) + pie(t),
  }),

  entrada_desde_equipo_nuevo: (t, d) => ({
    asunto: t('entrada_desde_equipo_nuevo.asunto', { prestadora: d.prestadora }),
    texto: t('entrada_desde_equipo_nuevo.texto', { nombre: d.nombre }) + pie(t),
  }),

  cambio_de_clave_habilitado: (t, d) => ({
    asunto: t('cambio_de_clave_habilitado.asunto', { prestadora: d.prestadora }),
    texto: t('cambio_de_clave_habilitado.texto', {
      nombre: d.nombre,
      prestadora: d.prestadora,
    }) + pie(t),
  }),

  // Le llega al email anterior cuando el de la cuenta cambia. Es el único que puede darse cuenta si
  // no fue él quien lo cambió. No lleva el email nuevo.
  email_cambiado: (t, d) => ({
    asunto: t('email_cambiado.asunto'),
    texto: t('email_cambiado.texto', { empresa: d.empresa }) + pie(t),
  }),

  // Los dos avisos del borrado del registro de accesos a la información de salud. Le llegan a la
  // Prestadora, al email de contacto. El texto es el mismo; cambia el asunto.
  borrado_del_registro_de_accesos_preaviso: (t, d) => ({
    asunto: t('borrado_del_registro_de_accesos_preaviso.asunto', { anio: d.anio }),
    texto: t('borrado_del_registro_de_accesos_preaviso.texto', { anio: d.anio, fecha: d.fecha }) + pie(t),
  }),

  borrado_del_registro_de_accesos_notificacion: (t, d) => ({
    asunto: t('borrado_del_registro_de_accesos_notificacion.asunto', { anio: d.anio, dias: d.dias }),
    texto: t('borrado_del_registro_de_accesos_notificacion.texto', { anio: d.anio, fecha: d.fecha }) + pie(t),
  }),

  // Lleva el enlace y nada más: lo que hay que leer está del otro lado.
  documento_para_firmar: (t, d) => {
    const marca = t('comun.marca', { producto: d.producto });
    return {
      asunto: t('documento_para_firmar.asunto'),
      texto: [d.link, '', '—', marca].join('\n'),
      html: [
        `<p><a href="${comoTextoHTML(d.link)}">${comoTextoHTML(t('documento_para_firmar.boton'))}</a></p>`,
        `<hr><p>${comoTextoHTML(marca)}</p>`,
      ].join('\n'),
    };
  },

  // Le llega a CeltaTech cuando una cuenta automática entró demasiadas veces. Si es de una
  // Prestadora, la base ya le cambió la contraseña. Ninguna Prestadora lo recibe ni lo reescribe.
  alarma_de_cuenta_automatica: (t, d) => ({
    asunto: t('alarma_de_cuenta_automatica.asunto'),
    texto: t('alarma_de_cuenta_automatica.cuerpo', {
      cuenta: d.cuenta,
      entradas: d.entradas,
      minutos: d.minutos,
    }),
  }),

  // La convocatoria de relevos. Al Asistente le llega sólo la fecha, el horario y la zona del turno
  // de guardia: nunca nada del Paciente.
  consulta_de_relevo: (t, d) => {
    const turno = { fecha: d.fecha, horaInicio: d.horaInicio, horaFin: d.horaFin };
    return {
      titulo: t('consulta_de_relevo.titulo'),
      cuerpo: t('consulta_de_relevo.cuerpo', { ...turno, zona: d.zona }),
      cuerpoSinZona: t('consulta_de_relevo.cuerpo_sin_zona', turno),
    };
  },

  relevo_cerrado: (t) => ({
    titulo: t('relevo_cerrado.titulo'),
    cuerpo: t('relevo_cerrado.cuerpo'),
  }),

  // Al reemplazo que todavía no había llegado: el turno de guardia volvió a quien lo tenía.
  reemplazo_cancelado: (t, d) => ({
    titulo: t('reemplazo_cancelado.titulo'),
    cuerpo: t('reemplazo_cancelado.cuerpo', { fecha: d.fecha, horaInicio: d.horaInicio, horaFin: d.horaFin }),
  }),

  // Al reemplazo que ya estaba trabajando: su turno de guardia termina y lo sigue quien lo tenía.
  reemplazo_relevado: (t, d) => ({
    titulo: t('reemplazo_relevado.titulo'),
    cuerpo: t('reemplazo_relevado.cuerpo', { fecha: d.fecha }),
  }),

  titular_no_vaya: (t, d) => ({
    titulo: t('titular_no_vaya.titulo'),
    cuerpo: t('titular_no_vaya.cuerpo', { fecha: d.fecha, horaInicio: d.horaInicio, horaFin: d.horaFin }),
  }),

  relevo_elegido: (t, d) => ({
    titulo: t('relevo_elegido.titulo'),
    cuerpo: t('relevo_elegido.cuerpo', { fecha: d.fecha, horaInicio: d.horaInicio, horaFin: d.horaFin }),
    motivo: t('relevo_elegido.motivo'),
  }),

  relevo_disponible: (t, d) => {
    const datos = { nombre: d.nombre, fecha: d.fecha, horaInicio: d.horaInicio, horaFin: d.horaFin };
    const conMinutos = d.minutos !== undefined && d.minutos !== null && d.minutos !== '';
    return {
      asunto: t('relevo_disponible.asunto'),
      texto: conMinutos
        ? t('relevo_disponible.texto', { ...datos, minutos: d.minutos })
        : t('relevo_disponible.texto_sin_minutos', datos),
    };
  },

  relevo_sin_nadie: (t, d) => ({
    asunto: t('relevo_sin_nadie.asunto'),
    texto: t('relevo_sin_nadie.texto', { fecha: d.fecha, horaInicio: d.horaInicio, horaFin: d.horaFin }),
  }),

  // Al Coordinador: cuál es el turno de guardia y de dónde salió el aviso. El origen es uno de
  // `ORIGENES_DEL_EGRESO` de `utils/egresoSinRelevo.js`, y cada uno tiene su frase.
  egreso_sin_relevo: (t, d) => ({
    asunto: t('egreso_sin_relevo.asunto'),
    texto: [lineaTurnoGuardia(t, d), t(`egreso_sin_relevo.${d.origen}`)].join('\n'),
  }),

  // Al Cliente, con el mismo criterio que `incidente_relevo_cliente`: cuál es el turno de guardia,
  // qué pasó y con quién hablar.
  egreso_sin_relevo_cliente: (t, d) => ({
    titulo: t('egreso_sin_relevo_cliente.titulo'),
    cuerpo: t('egreso_sin_relevo_cliente.cuerpo', {
      fecha: d.fecha,
      horaInicio: d.horaInicio,
      horaFin: d.horaFin,
    }),
  }),

  // Al Cliente, cuando el Asistente avisa una emergencia o pide un Relevo de emergencia. No dice qué
  // pasó: el detalle es información sensible y se lee en el Panel.
  emergencia_en_turno_guardia_cliente: (t, d) => ({
    titulo: t('emergencia_en_turno_guardia_cliente.titulo'),
    cuerpo: t('emergencia_en_turno_guardia_cliente.cuerpo', { fecha: d.fecha, horaInicio: d.horaInicio, horaFin: d.horaFin }),
  }),

  relevo_de_emergencia_cliente: (t, d) => ({
    titulo: t('relevo_de_emergencia_cliente.titulo'),
    cuerpo: t('relevo_de_emergencia_cliente.cuerpo', { fecha: d.fecha, horaInicio: d.horaInicio, horaFin: d.horaFin }),
  }),

  // Al Coordinador, desde la vuelta de la presencia de `utils/presenciaDelTurnoGuardia.js`: cuál es
  // el turno de guardia y qué pasó.
  presencia_aplicacion_cerrada: (t, d) => ({
    asunto: t('presencia_aplicacion_cerrada.asunto'),
    texto: [lineaTurnoGuardia(t, d), t('presencia_aplicacion_cerrada.texto', { minutos: d.minutos })].join('\n'),
  }),

  presencia_fuera_sin_aviso: (t, d) => ({
    asunto: t('presencia_fuera_sin_aviso.asunto'),
    texto: [lineaTurnoGuardia(t, d), t('presencia_fuera_sin_aviso.texto')].join('\n'),
  }),

  salida_con_el_paciente_excedida: (t, d) => ({
    asunto: t('salida_con_el_paciente_excedida.asunto'),
    texto: [lineaTurnoGuardia(t, d), t('salida_con_el_paciente_excedida.texto', { minutos: d.minutos })].join('\n'),
  }),

  // Al Cliente, cuando el Asistente sale con el Paciente y cuando vuelve.
  salida_con_el_paciente_cliente: (t, d) => ({
    titulo: t('salida_con_el_paciente_cliente.titulo'),
    cuerpo: t('salida_con_el_paciente_cliente.cuerpo', {
      fecha: d.fecha,
      horaInicio: d.horaInicio,
      horaFin: d.horaFin,
      motivo: d.motivo,
    }),
  }),

  vuelta_con_el_paciente_cliente: (t, d) => ({
    titulo: t('vuelta_con_el_paciente_cliente.titulo'),
    cuerpo: t('vuelta_con_el_paciente_cliente.cuerpo', {
      fecha: d.fecha,
      horaInicio: d.horaInicio,
      horaFin: d.horaFin,
    }),
  }),

  paciente_sin_asistente: (t, d) => ({
    asunto: t('paciente_sin_asistente.asunto'),
    texto: [lineaTurnoGuardia(t, d), t('paciente_sin_asistente.texto')].join('\n'),
  }),

  // A la administración, cuando hay historias clínicas con el plazo de conservación cumplido.
  historias_clinicas_vencidas: (t, d) => ({
    asunto: t('historias_clinicas_vencidas.asunto', { cantidad: d.cantidad }),
    texto: t('historias_clinicas_vencidas.texto', { cantidad: d.cantidad }) + pie(t),
  }),
};

/** Las claves del catálogo, para que una prueba pueda recorrerlas sin que nadie las escriba dos veces. */
export const CLAVES_DE_MENSAJE = Object.keys(ARMADORES);

/** Los idiomas del catálogo, en el mismo orden en que los declara `idiomas.js`. */
export const IDIOMAS_DEL_CATALOGO = IDIOMAS_SOPORTADOS;

/**
 * Un mensaje armado: `{ asunto, texto }` para los que salen por correo o WhatsApp, `{ titulo,
 * cuerpo }` para los que llegan al celular.
 *
 * Una clave que no existe rompe acá y no en el buzón de nadie: un mensaje vacío que sale es peor
 * que un proceso que falla, porque el que sale nadie lo mira.
 *
 * @param {string} clave
 * @param {string|null|undefined} idioma
 * @param {object} [datos]
 * @param {string|null} [prestadoraId]  para que salga el texto propio de esa Prestadora, si escribió uno
 */
export function mensajeDelSistema(clave, idioma, datos = {}, prestadoraId = null) {
  const armar = ARMADORES[clave];
  if (!armar) throw new Error(`Aviso desconocido: ${clave}`);
  const idiomaFirme = normalizarIdioma(idioma);
  const t = (claveDelMensaje, valores) => frase(claveDelMensaje, idiomaFirme, valores, prestadoraId);
  return armar(t, datos, idiomaFirme);
}

export { IDIOMA_POR_DEFECTO };
