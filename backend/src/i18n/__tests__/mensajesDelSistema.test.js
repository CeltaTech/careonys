import test from 'node:test';
import assert from 'node:assert/strict';

import { filasSembradas } from './mensajesSembrados.js';
import {
  sembrarMensajesDelSistema,
  hayMensajesCargados,
  clavesCargadas,
  frase,
} from '../mensajesDelSistema.js';
import { IDIOMAS_SOPORTADOS, IDIOMA_POR_DEFECTO } from '../idiomas.js';
import { mensajeDelSistema, CLAVES_DE_MENSAJE } from '../avisos.js';

const FILAS = filasSembradas();

// Una Prestadora inventada, que no existe en ninguna base.
const UNA_PRESTADORA = '00000000-0000-4000-8000-000000000001';
const OTRA_PRESTADORA = '00000000-0000-4000-8000-000000000002';

test('la base siembra todas las piezas, y la siembra sigue teniendo la forma que la prueba lee', () => {
  // Si alguien cambia la forma de la siembra, esto se cae y hay que arreglarlo a propósito: es
  // justamente lo que impide que la prueba quede leyendo nada.
  assert.ok(FILAS.length > 100, `se leyeron ${FILAS.length} filas de la foto de la base`);
  assert.equal(new Set(FILAS.map((f) => f.clave)).size, FILAS.length, 'hay claves repetidas');
});

test('cada pieza sembrada trae los tres idiomas y ninguno vacío', () => {
  for (const fila of FILAS) {
    for (const idioma of IDIOMAS_SOPORTADOS) {
      const texto = fila.i18n[idioma];
      assert.equal(typeof texto, 'string', `${fila.clave} no trae ${idioma}`);
      assert.notEqual(texto.trim(), '', `${fila.clave} tiene vacío el ${idioma}`);
    }
  }
});

test('los cuatro avisos de la seguridad de la cuenta no los reescribe ninguna Prestadora', () => {
  const cerrados = FILAS.filter((f) => f.admite_texto_propio === false).map((f) => f.clave);
  for (const deLaSeguridad of [
    'clave_recuperada',
    'telefono_cambiado',
    'entrada_desde_equipo_nuevo',
    'cambio_de_clave_habilitado',
  ]) {
    assert.ok(
      cerrados.some((clave) => clave.startsWith(`${deLaSeguridad}.`)),
      `${deLaSeguridad} quedó abierto a texto propio`
    );
  }
  // Y la gramática compartida tampoco: no es un mensaje, son las partes con las que se arman todos.
  assert.ok(cerrados.some((clave) => clave.startsWith('comun.')), 'la gramática común quedó abierta');
});

test('sin nada cargado, una frase que falta avisa y deja una marca a la vista', () => {
  sembrarMensajesDelSistema([]);
  assert.equal(hayMensajesCargados(), false);
  const salida = frase('comun.conjuncion', IDIOMA_POR_DEFECTO);
  assert.notEqual(salida.trim(), '', 'una frase que falta no puede devolver un hueco mudo');
  assert.ok(salida.includes('comun.conjuncion'), 'la marca tiene que decir qué falta');
});

test('lo sembrado se carga y queda entero', () => {
  sembrarMensajesDelSistema(FILAS);
  assert.equal(hayMensajesCargados(), true);
  assert.equal(clavesCargadas().length, FILAS.length);
});

test('todas las claves que pide el código están sembradas, en los tres idiomas', () => {
  sembrarMensajesDelSistema(FILAS);
  for (const idioma of IDIOMAS_SOPORTADOS) {
    for (const clave of CLAVES_DE_MENSAJE) {
      const armado = mensajeDelSistema(clave, idioma, DATOS_MINIMOS[clave] ?? {});
      for (const [parte, texto] of Object.entries(armado)) {
        assert.ok(
          !texto.includes('[falta:'),
          `${clave}.${parte} en ${idioma} pide una frase que la migración no siembra: ${texto}`
        );
      }
    }
  }
});

test('la vuelta sin confirmar tiene su frase para el franco y para las vacaciones, antes y después de la fecha', () => {
  sembrarMensajesDelSistema(FILAS);
  for (const idioma of IDIOMAS_SOPORTADOS) {
    for (const clave of ['vuelta_de_vacaciones_sin_confirmar', 'vuelta_de_vacaciones_de_coordinador_sin_confirmar']) {
      const textos = new Set();
      for (const esFranco of [true, false]) {
        for (const vencida of [true, false]) {
          const { asunto, texto } = mensajeDelSistema(clave, idioma, { nombre: 'Rita Solano', fecha: '2026-10-14', esFranco, vencida, veces: 1 });
          assert.ok(!`${asunto}${texto}`.includes('[falta:'), `${clave} en ${idioma}: ${asunto} ${texto}`);
          textos.add(texto);
        }
      }
      assert.equal(textos.size, 4, `${clave} en ${idioma} repite una frase`);
    }
  }
});

test('un marcador sin valor no deja un hueco mudo', () => {
  sembrarMensajesDelSistema(FILAS);
  const salida = frase('comun.marca', IDIOMA_POR_DEFECTO, {});
  assert.ok(salida.includes('producto'), 'el marcador sin valor tiene que quedar a la vista');
});

test('el texto propio de una Prestadora gana, y no se le escapa a ninguna otra', () => {
  sembrarMensajesDelSistema([
    ...FILAS,
    {
      clave: 'mensaje_del_coordinador.titulo',
      prestadora_id: UNA_PRESTADORA,
      activo: true,
      i18n: { 'es-AR': 'Aviso de la coordinación' },
    },
  ]);
  const delProducto = frase('mensaje_del_coordinador.titulo', 'es-AR');
  assert.equal(frase('mensaje_del_coordinador.titulo', 'es-AR', {}, UNA_PRESTADORA), 'Aviso de la coordinación');
  assert.equal(frase('mensaje_del_coordinador.titulo', 'es-AR', {}, OTRA_PRESTADORA), delProducto);
  // Escribió el suyo en castellano y nada más: a quien se le habla en inglés le sale el del
  // producto, que sí está en los tres. Media frase de cada uno sería peor que ninguna.
  assert.equal(
    frase('mensaje_del_coordinador.titulo', 'en', {}, UNA_PRESTADORA),
    frase('mensaje_del_coordinador.titulo', 'en')
  );
});

test('una fila apagada no sale', () => {
  sembrarMensajesDelSistema([
    ...FILAS,
    {
      clave: 'mensaje_del_coordinador.titulo',
      prestadora_id: UNA_PRESTADORA,
      activo: false,
      i18n: { 'es-AR': 'Esto no tiene que salir' },
    },
  ]);
  assert.notEqual(
    frase('mensaje_del_coordinador.titulo', 'es-AR', {}, UNA_PRESTADORA),
    'Esto no tiene que salir'
  );
});

// Lo mínimo para poder llamar a cada mensaje. No comprueba qué dice: sólo que ninguna pieza falte.
const DATOS_MINIMOS = {
  historias_clinicas_vencidas: { cantidad: '3' },
  alarma_de_cuenta_automatica: { cuenta: 'trabajo-ejemplo', entradas: 11, minutos: 60 },
  consulta_de_relevo: { fecha: '2026-10-07', horaInicio: '22:00', horaFin: '06:00', zona: 'Zona Norte' },
  reemplazo_cancelado: { fecha: '2026-10-07', horaInicio: '22:00', horaFin: '06:00' },
  reemplazo_relevado: { fecha: '2026-10-07' },
  titular_no_vaya: { fecha: '2026-10-07', horaInicio: '22:00', horaFin: '06:00' },
  relevo_elegido: { fecha: '2026-10-07', horaInicio: '22:00', horaFin: '06:00' },
  presencia_aplicacion_cerrada: { fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'], minutos: 12 },
  presencia_fuera_sin_aviso: { fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'] },
  salida_con_el_paciente_excedida: { fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'], minutos: 130 },
  salida_con_el_paciente_cliente: { fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', motivo: 'Consulta médica' },
  vuelta_con_el_paciente_cliente: { fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00' },
  relevo_disponible: { nombre: 'Marta', fecha: '2026-10-07', horaInicio: '22:00', horaFin: '06:00', minutos: 25 },
  relevo_sin_nadie: { fecha: '2026-10-07', horaInicio: '22:00', horaFin: '06:00' },
  email_cambiado: { empresa: 'Cuidados del Sur' },
  borrado_del_registro_de_accesos_preaviso: { anio: '2023', fecha: '1/1/2027' },
  borrado_del_registro_de_accesos_notificacion: { anio: '2023', fecha: '1/1/2027', dias: '30' },
  documento_para_firmar: { link: 'https://ejemplo/documento', producto: 'un producto' },
  origen_de_alerta: { fuente: 'aviso_telefonico' },
  turno_sin_cubrir: { turnos: [{ fecha: '2026-10-07', horaInicio: '22:00', horaFin: '06:00', pacientes: ['Elena', 'Aníbal'] }] },
  veto_de_decision: { fecha: '2026-10-07', servicio: 'Cuidado nocturno', motivo: 'El horario es el pactado' },
  autorizacion_revocada: { autorizacion: 'signos_vitales', cliente: 'Ana Gómez', paciente: 'Luis Gómez' },
  turno_guardia_sin_cerrar: {
    fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'],
    asistente: 'Marta', minutosDeAtraso: 40, salidaMarcada: true, veces: 2,
  },
  turno_guardia_sin_cerrar_grave: {
    fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'],
    asistente: 'Marta', minutosDeAtraso: 300, salidaMarcada: false,
  },
  turno_guardia_sin_cerrar_respaldo: { fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', minutosDeAtraso: 90 },
  turno_guardia_sin_cerrar_cliente: { fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'] },
  turno_guardia_sin_cerrar_grave_cliente: { fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'] },
  alerta_temprana_turno_guardia_cliente: { fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'] },
  escalada_a_respaldo: {},
  escalada_a_todos_los_coordinadores: { minutos: 45 },
  escalada_a_la_administracion: {},
  alerta_temprana_sin_resolver: {
    fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'],
    origen: 'un origen', motivo: 'no contesta', minutos: 30,
  },
  alerta_temprana_respaldo: {
    fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'], minutos: 30,
  },
  aviso_demora_asistente: { fecha: '2026-10-07', horaInicio: '08:00', origen: 'un origen', motivo: 'tránsito' },
  incidente_relevo_sin_resolver: {
    fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'], minutos: 45,
  },
  titular_llego_con_reemplazo: {
    fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'],
  },
  incidente_relevo_respaldo: {
    fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'], minutos: 45,
  },
  convocatoria_de_relevo: { fecha: '2026-10-07', horaInicio: '22:00', horaFin: '06:00' },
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
    turnos_guardia: [{ fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'] }],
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
    fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'],
    turnos_guardia: 2, yaEmpezo: false, horas: 2, veces: 2,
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
    yaEmpezo: false, horas: 5, veces: 1,
    busqueda: { sinResponder: false, rechazos: 2 },
  },
  incidente_turno_guardia_sin_cubrir: {
    fecha: '2026-10-07', horaInicio: '08:00', horaFin: '16:00', pacientes: ['Elena'],
    yaEmpezo: false, horas: 12, veces: 2,
    cubrenFrancos: ['Rita Solano'], candidatos: ['Rita Solano', 'Marta Ruiz'],
  },
  emergencia_en_turno_guardia: { fecha: '2026-10-07', horaInicio: '08:00' },
  emergencia_por_whatsapp: { telefono: '107' },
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
    nombre: 'Elena', link: 'https://ejemplo/activar', codigo: 'cuidados-del-sur', dias: 7,
    empresa: 'Cuidados del Sur', producto: 'un producto',
  },
  recuperacion_clave: {
    nombre: 'Elena', link: 'https://ejemplo/clave-nueva', horas: 2,
    empresa: 'Cuidados del Sur', producto: 'un producto',
  },
  estado_postulacion: { empresa: 'Cuidados del Sur', nombre: 'Marta', estado: 'aprobado' },
  mensaje_del_coordinador: {},
  llegada_del_asistente: { asistente: 'Ana Pérez', paciente: 'Rosa Gómez' },
  reporte_disponible: { paciente: 'Rosa Gómez' },
  turno_guardia_asignado: { fecha: '2026-10-07', horaInicio: '08:00' },
  recordatorio_de_turno_guardia: { fecha: '2026-10-07', horaInicio: '08:00' },
  recordatorio_del_reporte: {},
  reporte_pendiente: {},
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
  entrevista_cancelada: { prestadora: 'Cuidados del Sur', cuando: 'martes, 7 de octubre de 2026, 10:00' },
  clave_recuperada: { nombre: 'Marta Giménez', prestadora: 'Cuidados del Sur' },
  telefono_cambiado: { nombre: 'Marta Giménez', prestadora: 'Cuidados del Sur' },
  entrada_desde_equipo_nuevo: { nombre: 'Marta Giménez', prestadora: 'Cuidados del Sur' },
  cambio_de_clave_habilitado: { nombre: 'Marta Giménez', prestadora: 'Cuidados del Sur' },
};
