// El Paciente nunca queda solo: las piezas que deciden sin tocar la base.
//
//   - qué turno de guardia corre cuando el Cliente aprieta «Paciente sin Asistente», y qué le pasó;
//   - desde cuándo cuenta el plazo del aviso al Cliente cuando el Asistente no vino;
//   - si ese plazo ya venció, con el cero como «en el momento» y sin plazo como «nunca».
//
// Datos inventados.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QUE_PASO, turnoGuardiaQueCorre } from '../pacienteSinAsistente.js';
import { ORIGENES_DEL_EGRESO } from '../egresoSinRelevo.js';
import { desdeCuandoNoVino, vencioElPlazoDelCliente } from '../revisarNotificacionesCoordinador.js';

const ZONA = 'America/Argentina/Buenos_Aires';
// 7 de octubre de 2026, 10:00 en Buenos Aires.
const AHORA = new Date('2026-10-07T13:00:00Z');

const turno = (cambios) => ({
  id: 'tg-1', fecha: '2026-10-07', hora_inicio: '08:00', hora_fin: '16:00', dias_hasta_el_fin: 0,
  estado: 'programada', checkin_at: null, checkout_at: null, asistente_id: 'as-1', ...cambios,
});

test('el Asistente que marcó la llegada y no la salida se fue', () => {
  const encontrado = turnoGuardiaQueCorre(
    [turno({ estado: 'activa', checkin_at: '2026-10-07T11:00:00Z' })], AHORA, ZONA);
  assert.equal(encontrado.quePaso, QUE_PASO.SE_FUE);
});

test('el turno empezado sin llegada marcada es que no vino', () => {
  const encontrado = turnoGuardiaQueCorre([turno({})], AHORA, ZONA);
  assert.equal(encontrado.quePaso, QUE_PASO.NO_VINO);
});

test('el turno ya ausente se informa como ausente', () => {
  const encontrado = turnoGuardiaQueCorre([turno({ estado: 'ausente' })], AHORA, ZONA);
  assert.equal(encontrado.quePaso, QUE_PASO.YA_AUSENTE);
});

test('con un relevo superpuesto gana el Asistente que sigue adentro', () => {
  const encontrado = turnoGuardiaQueCorre([
    turno({ id: 'tg-relevo', estado: 'programada' }),
    turno({ id: 'tg-titular', estado: 'activa', checkin_at: '2026-10-07T11:00:00Z' }),
  ], AHORA, ZONA);
  assert.equal(encontrado.turno_guardia.id, 'tg-titular');
  assert.equal(encontrado.quePaso, QUE_PASO.SE_FUE);
});

test('sin turno corriendo no hay a quién reclamarle', () => {
  assert.equal(turnoGuardiaQueCorre([turno({ hora_inicio: '14:00', hora_fin: '20:00' })], AHORA, ZONA), null);
  assert.equal(turnoGuardiaQueCorre([turno({ hora_inicio: '02:00', hora_fin: '06:00' })], AHORA, ZONA), null);
  assert.equal(turnoGuardiaQueCorre([turno({ estado: 'cancelada' })], AHORA, ZONA), null);
  assert.equal(turnoGuardiaQueCorre([turno({ estado: 'activa', checkin_at: '2026-10-07T11:00:00Z', checkout_at: '2026-10-07T12:00:00Z' })], AHORA, ZONA), null);
  assert.equal(turnoGuardiaQueCorre([], AHORA, ZONA), null);
  assert.equal(turnoGuardiaQueCorre(null, AHORA, ZONA), null);
});

test('la guardia que cruza la medianoche corre después de las 0', () => {
  const madrugada = new Date('2026-10-08T05:00:00Z'); // 2:00 del 8 en Buenos Aires
  const encontrado = turnoGuardiaQueCorre(
    [turno({ hora_inicio: '22:00', hora_fin: '06:00', dias_hasta_el_fin: 1 })], madrugada, ZONA);
  assert.equal(encontrado.quePaso, QUE_PASO.NO_VINO);
});

test('el plazo del que no vino nunca cuenta antes de la hora de inicio', () => {
  const inicio = new Date('2026-10-07T11:00:00Z');
  const antes = { iniciado_at: '2026-10-07T10:30:00Z' };
  const despues = { iniciado_at: '2026-10-07T11:20:00Z' };
  assert.equal(desdeCuandoNoVino(antes, { inicio }).getTime(), inicio.getTime());
  assert.equal(desdeCuandoNoVino(despues, { inicio }).getTime(), new Date(despues.iniciado_at).getTime());
  assert.equal(desdeCuandoNoVino(null, { inicio }).getTime(), inicio.getTime());
  assert.equal(desdeCuandoNoVino(despues, {}).getTime(), new Date(despues.iniciado_at).getTime());
});

test('el plazo del Cliente: el cero es en el momento y sin plazo no vence nunca', () => {
  const desde = new Date('2026-10-07T12:00:00Z');
  assert.equal(vencioElPlazoDelCliente({ desde, minutos: 0, ahora: desde }), true);
  assert.equal(vencioElPlazoDelCliente({ desde, minutos: 60, ahora: AHORA }), true);
  assert.equal(vencioElPlazoDelCliente({ desde, minutos: 61, ahora: AHORA }), false);
  assert.equal(vencioElPlazoDelCliente({ desde, minutos: null, ahora: AHORA }), false);
  assert.equal(vencioElPlazoDelCliente({ desde, minutos: undefined, ahora: AHORA }), false);
  assert.equal(vencioElPlazoDelCliente({ desde, minutos: -5, ahora: AHORA }), false);
  assert.equal(vencioElPlazoDelCliente({ desde: null, minutos: 0, ahora: AHORA }), false);
});

test('los orígenes del Egreso sin relevo son los cuatro que acepta la base', () => {
  assert.deepEqual(Object.values(ORIGENES_DEL_EGRESO).sort(),
    ['aplicacion_cerrada', 'boton_del_cliente', 'relevo_sin_nadie', 'ubicacion_fuera']);
});
