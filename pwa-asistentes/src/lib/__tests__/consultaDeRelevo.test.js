// La consulta de relevo en la aplicación del Asistente: qué estado muestra, cómo valida los
// minutos, qué manda al contestar y qué frase dice.
//
// UNA PRUEBA QUE NO PUEDE FALLAR NO PRUEBA NADA: si la pantalla deja pasar minutos vacíos o
// inventados, si manda el punto del teléfono cuando contesta que no puede, si un rechazo conocido
// se muestra como error, si la frase deja ver algo del Paciente o si falta un texto en un idioma,
// alguna de estas falla.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { T } from '../../i18n/translations.js';
import {
  cuerpoDeLaRespuesta,
  estadoDeLaConsulta,
  estadoTrasElRechazo,
  fraseDeLaConsulta,
  fraseDeLaRespuesta,
  leerMinutos,
} from '../consultaDeRelevo.js';
import { horaCorta } from '../horaCorta.js';

const pantalla = readFileSync(new URL('../../pages/ConsultaDeRelevo.jsx', import.meta.url), 'utf8');
const inicio = readFileSync(new URL('../../pages/Inicio.jsx', import.meta.url), 'utf8');
const rutas = readFileSync(new URL('../../App.jsx', import.meta.url), 'utf8');

const CLAVES = [
  'titulo', 'pregunta', 'pregunta_sin_zona', 'puedo', 'no_puedo', 'minutos', 'enviar', 'enviando',
  'falta_minutos', 'minutos_invalidos', 'resuelta', 'cerrada', 'contestada', 'contestada_puede',
  'contestada_puede_sin_minutos', 'contestada_no_puede', 'inicio_titulo', 'ver_consulta',
];

for (const idioma of Object.keys(T)) {
  test(`${idioma}: trae todos los textos de la consulta de relevo`, () => {
    for (const clave of CLAVES) assert.ok(T[idioma].consulta_relevo?.[clave], `${idioma}.${clave}`);
    assert.ok(T[idioma].comun.volver && T[idioma].comun.cancelar && T[idioma].comun.reintentar);
  });
}

test('es-AR: la vacía dice que ya está resuelta', () => {
  assert.equal(T['es-AR'].consulta_relevo.resuelta, 'Esta consulta ya está resuelta.');
});

test('los minutos: vacío, letras, decimales, negativos y más de un día no pasan', () => {
  assert.deepEqual(leerMinutos(''), { falta: 'falta_minutos' });
  assert.deepEqual(leerMinutos('   '), { falta: 'falta_minutos' });
  assert.deepEqual(leerMinutos(undefined), { falta: 'falta_minutos' });
  assert.deepEqual(leerMinutos('veinte'), { falta: 'minutos_invalidos' });
  assert.deepEqual(leerMinutos('12.5'), { falta: 'minutos_invalidos' });
  assert.deepEqual(leerMinutos('-5'), { falta: 'minutos_invalidos' });
  assert.deepEqual(leerMinutos('1441'), { falta: 'minutos_invalidos' });
  assert.deepEqual(leerMinutos('0'), { minutos: 0 });
  assert.deepEqual(leerMinutos(' 25 '), { minutos: 25 });
  assert.deepEqual(leerMinutos('1440'), { minutos: 1440 });
});

test('el cuerpo: si puede lleva minutos y el punto; si no puede, sólo la respuesta', () => {
  assert.deepEqual(cuerpoDeLaRespuesta('disponible', 30, { lat: -34.6, lng: -58.4 }), {
    respuesta: 'disponible', minutos: 30, lat: -34.6, lng: -58.4,
  });
  assert.deepEqual(cuerpoDeLaRespuesta('disponible', 30, null), { respuesta: 'disponible', minutos: 30 });
  assert.deepEqual(cuerpoDeLaRespuesta('disponible', 30, { lat: 'x' }), { respuesta: 'disponible', minutos: 30 });
  assert.deepEqual(cuerpoDeLaRespuesta('no_disponible', 30, { lat: -34.6, lng: -58.4 }), { respuesta: 'no_disponible' });
});

test('el estado de la consulta', () => {
  assert.equal(estadoDeLaConsulta(null), 'vacia');
  assert.equal(estadoDeLaConsulta(undefined), 'vacia');
  assert.equal(estadoDeLaConsulta({}), 'vacia');
  assert.equal(estadoDeLaConsulta({ id: 'c1', fecha: '2030-03-05' }), 'pendiente');
  assert.equal(estadoDeLaConsulta({ id: 'c1', respuesta: 'disponible', minutos: 10 }), 'contestada');
  assert.equal(estadoDeLaConsulta({ id: 'c1', cerrada: true }), 'cerrada');
  assert.equal(estadoDeLaConsulta({ id: 'c1', estado: 'cerrada', respuesta: 'disponible' }), 'cerrada');
  assert.equal(estadoDeLaConsulta({ id: 'c1', descartada_at: '2030-03-05T10:00:00Z' }), 'cerrada');
});

test('la pantalla pide esa consulta y no la lista de abiertas, donde la contestada no está', () => {
  assert.match(pantalla, /\.consultaDeRelevo\(consultaId\)/);
  assert.doesNotMatch(pantalla, /consultasDeRelevo\(/);
});

test('Inicio no vacía las consultas cuando no se pudieron volver a leer', () => {
  assert.doesNotMatch(inicio, /setConsultas\(\[\]\)/);
});

test('un rechazo conocido cambia el estado; cualquier otro es un error', () => {
  assert.equal(estadoTrasElRechazo({ motivo: 'ya_resuelta' }), 'contestada');
  assert.equal(estadoTrasElRechazo({ motivo: 'ya_cerrada' }), 'cerrada');
  assert.equal(estadoTrasElRechazo({ motivo: 'no_encontrado' }), 'vacia');
  assert.equal(estadoTrasElRechazo({ motivo: 'faltan_datos' }), null);
  assert.equal(estadoTrasElRechazo(new Error('red')), null);
  assert.equal(estadoTrasElRechazo(undefined), null);
});

test('la hora corta', () => {
  assert.equal(horaCorta('08:00:00'), '8');
  assert.equal(horaCorta('08:30'), '8:30');
  assert.equal(horaCorta('20:00'), '20');
  assert.equal(horaCorta(null), '');
});

test('la frase dice día, horario y zona, y nada del Paciente aunque venga', () => {
  // 2030-03-05 es martes.
  const consulta = {
    id: 'c1', fecha: '2030-03-05', hora_inicio: '08:00:00', hora_fin: '20:00:00', zona: 'Palermo',
    paciente_nombre: 'Persona Inventada', domicilio: 'Calle Falsa 123',
  };
  const frase = fraseDeLaConsulta(consulta, T['es-AR'], 'es-AR');
  assert.equal(frase, '¿Puede cubrir un turno de guardia el martes 5, de 8 a 20, en Palermo?');
  assert.ok(!frase.includes('Persona Inventada'));
  assert.ok(!frase.includes('Calle Falsa'));
  const sinZona = fraseDeLaConsulta({ ...consulta, zona: undefined }, T['es-AR'], 'es-AR');
  assert.equal(sinZona, '¿Puede cubrir un turno de guardia el martes 5, de 8 a 20?');
  for (const idioma of Object.keys(T)) {
    const otra = fraseDeLaConsulta(consulta, T[idioma], idioma);
    assert.ok(!/\{\w+\}/.test(otra), `${idioma}: quedó un hueco sin rellenar: ${otra}`);
  }
});

test('lo que contestó, dicho', () => {
  const es = T['es-AR'];
  assert.equal(fraseDeLaRespuesta({ respuesta: 'disponible', minutos: 25 }, es), 'Contestó que puede y que llega en 25 minutos.');
  assert.equal(fraseDeLaRespuesta({ respuesta: 'no_disponible' }, es), es.consulta_relevo.contestada_no_puede);
  assert.equal(fraseDeLaRespuesta({}, es), es.consulta_relevo.contestada);
});

test('la pantalla: no lee datos del Paciente, apaga los botones y valida al pie del campo', () => {
  assert.ok(!/paciente/i.test(pantalla.replace(/\/\/.*$/gm, '')), 'la pantalla nombra al Paciente fuera de un comentario');
  assert.ok(!/domicilio|direccion/i.test(pantalla));
  assert.ok((pantalla.match(/disabled=\{enviando\}/g) ?? []).length >= 3);
  assert.ok(pantalla.includes('className="form-error" role="alert"'));
  assert.ok(pantalla.includes('aria-invalid'));
  assert.ok(pantalla.includes('obtenerUbicacion'));
  assert.ok(pantalla.includes('api.responderConsultaDeRelevo'));
  assert.ok(pantalla.includes('estadoTrasElRechazo'));
  // Los cuatro estados más los dos propios.
  for (const estado of ['estado-cargando', 'estado-vacio', "'cerrada'", "'contestada'", "'pendiente'", 't.comun.reintentar']) {
    assert.ok(pantalla.includes(estado), estado);
  }
});

test('la ruta y el aviso en Inicio existen', () => {
  assert.ok(rutas.includes('path="relevo/:consultaId"'));
  assert.ok(inicio.includes('api\n      .consultasDeRelevo()') || inicio.includes('api.consultasDeRelevo()'));
  assert.ok(inicio.includes('/relevo/${consulta.id}'));
});
