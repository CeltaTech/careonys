// La fecha de un turno de guardia se dice en el idioma de quien mira, y no como la guarda la base.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fechaVisible } from '../fechaVisible.js';
import { cuandoEsElTurnoGuardia } from '../nombresDelTurnoGuardia.js';

const turno = { fecha: '2030-03-05', hora_inicio: '08:00:00', hora_fin: '20:00:00' };
const t = { inicio: { hoy: 'Hoy' } };

test('una fecha sola no se corre de día y sale en el orden del idioma', () => {
  assert.equal(fechaVisible('2030-03-05', 'es-AR'), '5/3/2030');
  assert.equal(fechaVisible(null, 'es-AR'), '—');
  assert.equal(fechaVisible('cualquiera', 'es-AR'), '—');
});

test('cuándo es el turno de guardia: «Hoy», o la fecha escrita', () => {
  assert.equal(cuandoEsElTurnoGuardia(turno, t, '2030-03-05', 'es-AR'), 'Hoy · 08:00–20:00');
  assert.equal(cuandoEsElTurnoGuardia(turno, t, '2030-03-04', 'es-AR'), '5/3/2030 · 08:00–20:00');
});
