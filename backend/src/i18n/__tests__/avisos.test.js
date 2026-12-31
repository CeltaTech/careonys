import test from 'node:test';
import assert from 'node:assert/strict';

import { mensajeDelSistema, CLAVES_DE_MENSAJE, IDIOMAS_DEL_CATALOGO } from '../avisos.js';
import {
  IDIOMA_POR_DEFECTO,
  IDIOMAS_SOPORTADOS,
  normalizarIdioma,
  idiomaDePais,
  idiomaDelDestinatario,
} from '../idiomas.js';
// El nombre del producto no se escribe a mano en ningún lado, tampoco acá.
import { IDENTIDAD } from '../../config/identidadProducto.js';
// Las frases ya no están adentro de `avisos.js`: viven en la tabla y se editan desde afuera. Acá se
// carga lo mismo que siembra la migración, porque las pruebas del backend corren sin base levantada.
import { sembrarMensajesDelSistema } from '../mensajesDelSistema.js';
import { filasSembradas } from './mensajesSembrados.js';

sembrarMensajesDelSistema(filasSembradas());

// Lo que hace falta para armar cada mensaje. No se usa para comprobar qué dice —eso lo decide quien
// escribe el catálogo— sino para poder llamarlos a todos y ver que ninguno se rompe ni deja un
// «undefined» a la vista en alguno de los tres idiomas.
const DATOS = {
  origen_de_alerta: { fuente: 'aviso_telefonico' },
  turno_guardia_sin_cerrar: {
    fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00',
    pacientes: ['Elena', 'Alberto'], asistente: 'Marta', minutosDeAtraso: 40,
    salidaMarcada: true, veces: 2,
  },
  turno_guardia_sin_cerrar_grave: {
    fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00',
    pacientes: ['Elena'], asistente: 'Marta', minutosDeAtraso: 300, salidaMarcada: false,
  },
  turno_guardia_sin_cerrar_respaldo: { fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', minutosDeAtraso: 90 },
  // Los tres del Cliente: el turno de guardia y nada más. Ni el Asistente, ni los minutos, ni el
  // identificador — eso lo comprueba la prueba de más abajo.
  turno_guardia_sin_cerrar_cliente: {
    fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'],
  },
  turno_guardia_sin_cerrar_grave_cliente: {
    fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'],
  },
  alerta_temprana_turno_guardia_cliente: {
    fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'],
  },
  escalada_a_respaldo: {},
  escalada_a_todos_los_coordinadores: { minutos: 45 },
  escalada_a_la_administracion: {},
  // Ni la alerta temprana ni el incidente de relevo llevan el identificador del turno de guardia: dicen
  // la fecha, la hora y a quién se atiende, igual que los mensajes de guardia sin cerrar.
  alerta_temprana_sin_resolver: {
    fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'],
    origen: 'un origen', motivo: 'no contesta', minutos: 30,
  },
  alerta_temprana_respaldo: {
    fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'], minutos: 30,
  },
  aviso_demora_asistente: { fecha: '2026-10-07', horaInicio: '08:00', origen: 'un origen', motivo: 'tránsito' },
  incidente_relevo_sin_resolver: {
    fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena', 'Aníbal'], minutos: 45,
  },
  titular_llego_con_reemplazo: {
    fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena', 'Aníbal'],
  },
  incidente_relevo_respaldo: {
    fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'], minutos: 45,
  },
  convocatoria_de_relevo: { fecha: '2026-10-07', horaInicio: '22:00', horaFin: '06:00' },
  // El del Cliente es otro mensaje: no lleva minutos, ni nivel de escalada, ni identificador.
  incidente_relevo_cliente: { fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00' },
  egreso_sin_relevo: {
    fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'], origen: 'boton_del_cliente',
  },
  egreso_sin_relevo_cliente: { fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00' },
  emergencia_en_turno_guardia_cliente: { fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00' },
  relevo_de_emergencia_cliente: { fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00' },
  paciente_sin_asistente: { fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'] },
  cambio_de_asistente: {
    asistenteNuevo: 'Rita Solano', asistenteAnterior: 'Marcos Peña',
    turnos_guardia: [
      { fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'] },
      { fecha: '2026-10-08', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena', 'Aníbal'] },
    ],
  },
  cambio_de_asistente_cliente: {
    asistenteNuevo: 'Rita Solano',
    turnos_guardia: [{ fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'] }],
  },
  turno_guardia_para_responder: { fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00' },
  turno_guardia_retirado: { fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00' },
  turno_guardia_fijo_para_responder: { dias: ['miercoles', 'lunes'], horaInicio: '08:00', horaFin: '14:00' },
  turno_guardia_fijo_retirado: { dias: ['lunes', 'miercoles'], horaInicio: '08:00', horaFin: '14:00' },
  reemplazo_para_responder: { desde: '2026-11-03', hasta: '2026-11-14' },
  ausencia_avisada_con_tiempo: {
    asistente: 'Rita Solano', fechaInicio: '2026-10-07', fechaFin: '2026-10-14',
    fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'],
    turnos_guardia: 3, yaEmpezo: false, horas: 72, veces: 1,
  },
  ausencia_de_golpe: {
    asistente: 'Rita Solano', fechaInicio: '2026-10-07', fechaFin: null,
    fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena', 'Aníbal'],
    turnos_guardia: 1, yaEmpezo: false, horas: 2, veces: 2,
  },
  vuelta_de_ausencia_sin_confirmar: { nombre: 'Rita Solano', fecha: '2026-10-14', veces: 2 },
  vuelta_de_coordinador_sin_confirmar: { nombre: 'Marcos Peña', fecha: '2026-10-14', veces: 1 },
  vuelta_de_vacaciones_sin_confirmar: { nombre: 'Rita Solano', fecha: '2026-10-14', veces: 2 },
  vuelta_de_vacaciones_de_coordinador_sin_confirmar: { nombre: 'Marcos Peña', fecha: '2026-10-14', vencida: true, veces: 1 },
  documento_vencido_con_turnos: { nombre: 'Rita Solano', documentos: 'Matrícula de enfermería' },
  cobertura_objetada: { nombre: 'Rita Solano' },
  plazo_ubicacion_sin_aceptar: { nombre: 'Rita Solano', dias: 30 },
  baja_servicio_con_deuda: { servicio: 'Cuidado nocturno', importe: '$ 4.500,00', dias: 12 },
  turno_guardia_sin_cubrir: {
    fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'],
    yaEmpezo: false, horas: 5,
    busqueda: { sinResponder: false, rechazos: 2 },
    veces: 1,
  },
  turno_sin_cubrir: {
    turnos: [
      { fecha: '2026-10-07', horaInicio: '22:00', horaFin: '06:00', pacientes: ['Elena', 'Aníbal'] },
      { fecha: '2026-10-08', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'] },
    ],
  },
  veto_de_decision: { fecha: '2026-10-07', servicio: 'Cuidado nocturno', motivo: 'El horario es el pactado' },
  autorizacion_revocada: { autorizacion: 'signos_vitales', cliente: 'Ana Gómez', paciente: 'Luis Gómez' },
  incidente_turno_guardia_sin_cubrir: {
    fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'],
    yaEmpezo: false, horas: 12, veces: 2,
    cubrenFrancos: ['Rita Solano'], candidatos: ['Rita Solano', 'Marta Ruiz'],
  },
  // El mensaje no lleva el detalle a propósito: lo que escribió el Asistente es información sensible
  // y se lee entrando al Panel (`celtatech/CLAUDE.md` §6).
  emergencia_en_turno_guardia: { fecha: '2026-10-07', horaInicio: '08:00' },
  emergencia_por_whatsapp: { telefono: '107' },
  // Tampoco lleva el detalle, por lo mismo: el mensaje dice de qué turno se trata y nada más.
  relevo_de_emergencia: { fecha: '2026-10-07', horaInicio: '22:00', horaFin: '06:00' },
  alerta_ia_coordinador: { esRoja: true },
  alerta_ia_cliente: { esRoja: false },
  vencimiento_documentos: {
    etiqueta: 'Carnet sanitario', dias: 30,
    documentos: [{ nombre: 'Marta', fechaVencimiento: '2026-11-01' }],
  },
  documento_aprobado: { documento: 'Carnet sanitario' },
  documento_observado: { documento: 'Carnet sanitario', motivo: 'La imagen no se lee' },
  documento_por_vencer: { documento: 'Carnet sanitario', fecha: '2026-11-01' },
  documento_vencido: { documento: 'Carnet sanitario', fecha: '2026-11-01' },
  codigo_instruccion_personas_autorizadas: { codigo: '123456', minutos: 10, remite: 'Cuidados del Sur' },
  activacion_cuenta: {
    nombre: 'Elena', link: 'https://ejemplo/activar', dias: 7,
    empresa: 'Cuidados del Sur', producto: IDENTIDAD.nombre,
  },
  alarma_de_cuenta_automatica: { cuenta: 'trabajo-ejemplo', entradas: 11, minutos: 60 },
  email_cambiado: { empresa: 'Cuidados del Sur' },
  borrado_del_registro_de_accesos_preaviso: { anio: '2023', fecha: '1/1/2027' },
  borrado_del_registro_de_accesos_notificacion: { anio: '2023', fecha: '1/1/2027', dias: '30' },
  documento_para_firmar: { link: 'https://ejemplo/documento', producto: IDENTIDAD.nombre },
  recuperacion_clave: {
    nombre: 'Elena', link: 'https://ejemplo/clave-nueva', horas: 2,
    empresa: 'Cuidados del Sur', producto: IDENTIDAD.nombre,
  },
  estado_postulacion: { empresa: 'Cuidados del Sur', nombre: 'Marta', estado: 'aprobado' },
  // El mensaje no lleva el documento, el teléfono, el correo ni la situación fiscal de quien se
  // postula: eso se mira entrando al Panel, igual que el detalle de una emergencia.
  mensaje_del_coordinador: {},
  llegada_del_asistente: { asistente: 'Ana Pérez', paciente: 'Rosa Gómez' },
  reporte_disponible: { paciente: 'Rosa Gómez' },
  turno_guardia_asignado: { fecha: '2026-10-07', horaInicio: '08:00' },
  recordatorio_de_turno_guardia: { fecha: '2026-10-07', horaInicio: '08:00' },
  recordatorio_del_reporte: {},
  reporte_pendiente: { fecha: '2026-10-07' },
  fin_periodo_sin_cargo: { dia: '7/10/2026', importe: '4500.00 ARS' },
  cobro_no_realizado: { importe: '4500.00 ARS', dia: '7/10/2026' },
  cierre_del_servicio: {},
  entrevista_agendada: {
    prestadora: 'Cuidados del Sur', cuando: 'martes, 7 de octubre de 2026, 10:00',
    enlace: 'https://ejemplo/entrevista/una-llave', anticipo: 15,
  },
  entrevista_reprogramada: {
    prestadora: 'Cuidados del Sur', cuando: 'jueves, 9 de octubre de 2026, 15:30',
    enlace: 'https://ejemplo/entrevista/una-llave', anticipo: 15,
  },
  entrevista_cancelada: {
    prestadora: 'Cuidados del Sur', cuando: 'martes, 7 de octubre de 2026, 10:00',
  },
  // Los cuatro de la seguridad de la cuenta. Llevan lo mismo y nada más: a quién se le avisa y de
  // parte de quién. Ni el número ni el código entran acá, porque tampoco entran en el mensaje.
  clave_recuperada: { nombre: 'Marta Giménez', prestadora: 'Cuidados del Sur' },
  telefono_cambiado: { nombre: 'Marta Giménez', prestadora: 'Cuidados del Sur' },
  entrada_desde_equipo_nuevo: { nombre: 'Marta Giménez', prestadora: 'Cuidados del Sur' },
  cambio_de_clave_habilitado: { nombre: 'Marta Giménez', prestadora: 'Cuidados del Sur' },

  // La convocatoria de relevos: la fecha, el horario y, al Asistente, la zona. Nada del Paciente.
  consulta_de_relevo: { fecha: 'martes 15 de septiembre', horaInicio: '22:00', horaFin: '06:00', zona: 'Zona Norte' },
  relevo_cerrado: {},
  reemplazo_cancelado: { fecha: '2026-10-07', horaInicio: '22:00', horaFin: '06:00' },
  reemplazo_relevado: { fecha: '2026-10-07' },
  titular_no_vaya: { fecha: 'martes 15 de septiembre', horaInicio: '22:00', horaFin: '06:00' },
  relevo_elegido: { fecha: 'martes 15 de septiembre', horaInicio: '22:00', horaFin: '06:00' },
  relevo_disponible: { nombre: 'Marta Giménez', fecha: 'martes 15 de septiembre', horaInicio: '22:00', horaFin: '06:00', minutos: 25 },
  relevo_sin_nadie: { fecha: 'martes 15 de septiembre', horaInicio: '22:00', horaFin: '06:00' },

  // La presencia durante el turno de guardia y la Salida con el Paciente.
  presencia_aplicacion_cerrada: { fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'], minutos: 15 },
  presencia_fuera_sin_aviso: { fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'] },
  salida_con_el_paciente_excedida: { fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'], minutos: 120 },
  salida_con_el_paciente_cliente: { fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', motivo: 'Consulta médica' },
  vuelta_con_el_paciente_cliente: { fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00' },
  historias_clinicas_vencidas: { cantidad: '3' },
};

// Sin esto, un mensaje que existe en castellano y no en portugués saldría en castellano sin que
// nadie se entere: el catálogo contestaría igual y nadie vería el hueco hasta que lo lea alguien
// que no habla castellano.
test('los tres idiomas tienen exactamente las mismas claves', () => {
  assert.deepEqual([...IDIOMAS_DEL_CATALOGO].sort(), [...IDIOMAS_SOPORTADOS].sort());
  for (const idioma of IDIOMAS_DEL_CATALOGO) {
    for (const clave of CLAVES_DE_MENSAJE) {
      assert.doesNotThrow(() => mensajeDelSistema(clave, idioma, DATOS[clave]), `falta ${clave} en ${idioma}`);
    }
  }
});

test('la lista de datos de prueba cubre todas las claves del catálogo', () => {
  assert.deepEqual([...CLAVES_DE_MENSAJE].sort(), Object.keys(DATOS).sort());
});

test('ningún aviso deja un hueco a la vista en ninguno de los tres idiomas', () => {
  for (const idioma of IDIOMAS_DEL_CATALOGO) {
    for (const clave of CLAVES_DE_MENSAJE) {
      for (const [parte, texto] of Object.entries(mensajeDelSistema(clave, idioma, DATOS[clave]))) {
        assert.equal(typeof texto, 'string', `${clave}.${parte} en ${idioma} no es texto`);
        assert.ok(texto.length > 0, `${clave}.${parte} en ${idioma} está vacío`);
        assert.ok(!texto.includes('undefined'), `${clave}.${parte} en ${idioma} dice «undefined»`);
        assert.ok(!texto.includes('[object Object]'), `${clave}.${parte} en ${idioma} muestra un objeto`);
      }
    }
  }
});

test('un idioma que no está en el catálogo cae en el de por defecto', () => {
  assert.deepEqual(
    mensajeDelSistema('mensaje_del_coordinador', 'fr-FR'),
    mensajeDelSistema('mensaje_del_coordinador', IDIOMA_POR_DEFECTO)
  );
  assert.deepEqual(
    mensajeDelSistema('mensaje_del_coordinador', null),
    mensajeDelSistema('mensaje_del_coordinador', IDIOMA_POR_DEFECTO)
  );
});

test('los tres idiomas dicen cosas distintas', () => {
  const titulos = IDIOMAS_DEL_CATALOGO.map((i) => mensajeDelSistema('mensaje_del_coordinador', i).titulo);
  assert.equal(new Set(titulos).size, IDIOMAS_DEL_CATALOGO.length);
});

test('una clave que no existe se avisa, no se devuelve vacía', () => {
  assert.throws(() => mensajeDelSistema('un_aviso_que_no_existe', 'es-AR'), /un_aviso_que_no_existe/);
});

// Los minutos y los días que configura la Prestadora, o que salen de una cuenta, pueden ser uno.
// Con uno la frase va en singular y con dos en plural, en los tres idiomas.
test('el número de la frase concuerda con la cantidad', () => {
  const turno_guardia = { fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'] };
  const conCantidad = (n) => ({
    turno_guardia_sin_cerrar: { ...turno_guardia, asistente: 'Marta', minutosDeAtraso: n, salidaMarcada: true, veces: 1 },
    turno_guardia_sin_cerrar_respaldo: { ...turno_guardia, minutosDeAtraso: n },
    escalada_a_todos_los_coordinadores: { minutos: n },
    alerta_temprana_sin_resolver: { ...turno_guardia, origen: 'un origen', motivo: 'no contesta', minutos: n },
    alerta_temprana_respaldo: { ...turno_guardia, minutos: n },
    incidente_relevo_sin_resolver: { ...turno_guardia, minutos: n },
    incidente_relevo_respaldo: { ...turno_guardia, minutos: n },
    vencimiento_documentos: {
      etiqueta: 'el Seguro', dias: n, documentos: [{ nombre: 'Marta', fechaVencimiento: '2026-10-08' }],
    },
    activacion_cuenta: {
      nombre: 'Marta', link: 'https://ejemplo.test/activar', dias: n, empresa: 'Cuidados del Sur', producto: 'P',
    },
    plazo_ubicacion_sin_aceptar: { nombre: 'Marta', dias: n },
    baja_servicio_con_deuda: { servicio: 'Cuidado nocturno', importe: '$ 4.500,00', dias: n },
  });
  const SINGULAR = /\b1 (minuto|minute|día|dia|day)\b/;
  const PLURAL_CON_UNO = /\b1 (minutos|minutes|días|dias|days)\b/;
  const PLURAL = /\b2 (minutos|minutes|días|dias|days)\b/;
  for (const idioma of IDIOMAS_DEL_CATALOGO) {
    for (const [clave, datos] of Object.entries(conCantidad(1))) {
      const todo = Object.values(mensajeDelSistema(clave, idioma, datos)).join('\n');
      assert.match(todo, SINGULAR, `${clave} en ${idioma} con uno: ${todo}`);
      assert.doesNotMatch(todo, PLURAL_CON_UNO, `${clave} en ${idioma} con uno: ${todo}`);
      assert.ok(!todo.includes('[falta:'), `${clave} en ${idioma} con uno: ${todo}`);
    }
    for (const [clave, datos] of Object.entries(conCantidad(2))) {
      const todo = Object.values(mensajeDelSistema(clave, idioma, datos)).join('\n');
      assert.match(todo, PLURAL, `${clave} en ${idioma} con dos: ${todo}`);
    }
  }
});

test('cuando se sabe quién deja la guardia, el Cliente lee los dos nombres', () => {
  const turno_guardia = { fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'] };
  for (const idioma of IDIOMAS_DEL_CATALOGO) {
    for (const turnos_guardia of [[turno_guardia], [turno_guardia, { ...turno_guardia, fecha: '2026-10-08' }]]) {
      const { cuerpo } = mensajeDelSistema('cambio_de_asistente_cliente', idioma, {
        asistenteNuevo: 'Rita Solano', asistenteAnterior: 'Marcos Peña', turnos_guardia,
      });
      assert.ok(cuerpo.includes('Rita Solano'), `${idioma} no nombra al nuevo`);
      assert.ok(cuerpo.includes('Marcos Peña'), `${idioma} no nombra a quien deja`);
      assert.ok(!cuerpo.includes('{{'), `${idioma} deja un marcador sin reemplazar`);
    }
  }
});

// Los tres mensajes de guardia que le llegan al Cliente, probados rompiéndolos a propósito.
const MENSAJES_DE_TURNO_GUARDIA_PARA_EL_CLIENTE = [
  'turno_guardia_sin_cerrar_cliente',
  'turno_guardia_sin_cerrar_grave_cliente',
  'alerta_temprana_turno_guardia_cliente',
];

test('una guardia sin Pacientes cargados se nombra igual, sin dejar el renglón cortado', () => {
  for (const idioma of IDIOMAS_DEL_CATALOGO) {
    for (const clave of MENSAJES_DE_TURNO_GUARDIA_PARA_EL_CLIENTE) {
      const { cuerpo } = mensajeDelSistema(clave, idioma, { ...DATOS[clave], pacientes: [] });
      assert.equal(cuerpo.includes('undefined'), false, `${clave} en ${idioma} deja un hueco`);
      assert.equal(/\s,/.test(cuerpo), false, `${clave} en ${idioma} deja una coma suelta`);
    }
  }
});

test('nada de adentro entra en el texto del Cliente', () => {
  // El mensaje de quien coordina lleva el nombre del Asistente, los minutos de la cuenta interna,
  // el escalón y el identificador del turno de guardia. Si alguno se cuela acá, el Cliente está viendo
  // lo que no es suyo.
  const deAdentro = {
    fecha: '2026-10-07',
    horaInicio: '08:00',
    horaFin: '16:00',
    pacientes: ['Marta Giménez'],
    asistente: 'Rocío Paz',
    minutosDeAtraso: 137,
    veces: 4,
    salidaMarcada: false,
    id: 'turno-guardia-uuid-0001',
    motivo: 'sin marcar salida',
  };
  for (const idioma of IDIOMAS_DEL_CATALOGO) {
    for (const clave of MENSAJES_DE_TURNO_GUARDIA_PARA_EL_CLIENTE) {
      const { titulo, cuerpo } = mensajeDelSistema(clave, idioma, deAdentro);
      assert.ok(cuerpo.includes('Marta Giménez'), `${clave} en ${idioma} no nombra al Paciente`);
      const texto = `${titulo} ${cuerpo}`;
      for (const prohibido of ['Rocío Paz', '137', 'turno-guardia-uuid-0001', 'sin marcar salida']) {
        assert.equal(texto.includes(prohibido), false, `${clave} en ${idioma} filtró ${prohibido}`);
      }
    }
  }
});

test('normalizarIdioma deja pasar los tres y devuelve el de por defecto para el resto', () => {
  for (const idioma of IDIOMAS_SOPORTADOS) assert.equal(normalizarIdioma(idioma), idioma);
  assert.equal(normalizarIdioma('fr-FR'), IDIOMA_POR_DEFECTO);
  assert.equal(normalizarIdioma(undefined), IDIOMA_POR_DEFECTO);
});

test('el idioma sale del país cuando nadie eligió uno', () => {
  assert.equal(idiomaDePais('BR'), 'pt-BR');
  assert.equal(idiomaDePais('br'), 'pt-BR');
  assert.equal(idiomaDePais(' US '), 'en');
  assert.equal(idiomaDePais('AR'), IDIOMA_POR_DEFECTO);
  // Un país sin idioma conocido no deja el mensaje sin texto: sale en el de por defecto.
  assert.equal(idiomaDePais('XX'), IDIOMA_POR_DEFECTO);
  assert.equal(idiomaDePais(null), IDIOMA_POR_DEFECTO);
});

test('lo que la persona eligió gana sobre el idioma del lugar', () => {
  assert.equal(idiomaDelDestinatario('en', 'pt-BR'), 'en');
  assert.equal(idiomaDelDestinatario(null, 'pt-BR'), 'pt-BR');
  assert.equal(idiomaDelDestinatario('fr-FR', 'pt-BR'), 'pt-BR');
  assert.equal(idiomaDelDestinatario(null, null), IDIOMA_POR_DEFECTO);
});
