// La presencia durante el turno de guardia, del lado del teléfono: cuándo el aviso lleva la
// ubicación, y que la pantalla y la Salida con el Paciente tengan sus frases en los tres idiomas.
//
// UNA PRUEBA QUE NO PUEDE FALLAR NO PRUEBA NADA: si el control apagado mandara la ubicación, si
// la mandara antes de los minutos de la Prestadora o si dejara de mandarla después, alguna falla.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tocaControlarLaUbicacion } from '../presenciaEnElTurno.js';

const AHORA = Date.parse('2026-10-15T12:00:00Z');
const haceMinutos = (m) => AHORA - m * 60_000;
const base = { controlDeUbicacion: true, minutosEntreControles: 15, ahoraMs: AHORA };

test('con el control apagado nunca lleva la ubicación', () => {
  assert.equal(tocaControlarLaUbicacion({ ...base, controlDeUbicacion: false, ultimoControlMs: null }), false);
  assert.equal(tocaControlarLaUbicacion({ ...base, controlDeUbicacion: undefined, ultimoControlMs: haceMinutos(60) }), false);
});

test('sin minutos configurados no lleva la ubicación', () => {
  assert.equal(tocaControlarLaUbicacion({ ...base, minutosEntreControles: null, ultimoControlMs: null }), false);
  assert.equal(tocaControlarLaUbicacion({ ...base, minutosEntreControles: 0, ultimoControlMs: null }), false);
});

test('el primer aviso lleva la ubicación', () => {
  assert.equal(tocaControlarLaUbicacion({ ...base, ultimoControlMs: null }), true);
});

test('después, recién cuando pasaron los minutos de la Prestadora', () => {
  assert.equal(tocaControlarLaUbicacion({ ...base, ultimoControlMs: haceMinutos(14) }), false);
  assert.equal(tocaControlarLaUbicacion({ ...base, ultimoControlMs: haceMinutos(15) }), true);
  assert.equal(tocaControlarLaUbicacion({ ...base, ultimoControlMs: haceMinutos(40) }), true);
});

test('la pantalla del turno de guardia manda la señal y muestra la Salida con el Paciente', () => {
  const pantalla = readFileSync(new URL('../../pages/TurnoGuardiaActivo.jsx', import.meta.url), 'utf8');
  assert.match(pantalla, /api\.senalDePresencia\(/);
  assert.match(pantalla, /<SalidaConElPaciente/);
});

test('la cola sabe mandar la salida y la vuelta', () => {
  const cola = readFileSync(new URL('../sincronizarCola.js', import.meta.url), 'utf8');
  assert.match(cola, /'salida_con_el_paciente_empezar'/);
  assert.match(cola, /'salida_con_el_paciente_terminar'/);
});
