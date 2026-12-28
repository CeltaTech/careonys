// La salida que autoriza quien coordina ya cierra el turno de guardia: el teléfono lo vuelve a leer
// antes de pedir la ubicación, y la espera de esa autorización dice cuando no puede preguntar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { salidaYaRegistrada } from '../salidaYaRegistrada.js';

const leer = (ruta) => readFileSync(new URL(ruta, import.meta.url), 'utf8');
const turno = leer('../../pages/TurnoGuardiaActivo.jsx');
const pase = leer('../../components/PaseDeTurnoGuardia.jsx');
const asignaciones = leer('../../pages/AsignacionesSinResponder.jsx');

test('la salida está registrada sólo si el turno leído la trae', () => {
  assert.equal(salidaYaRegistrada({ turno_guardia: { checkout_at: '2030-03-05T20:00:00Z' } }), true);
  assert.equal(salidaYaRegistrada({ turno_guardia: { checkout_at: null } }), false);
  assert.equal(salidaYaRegistrada(null), false);
});

test('al cerrar con autorización se vuelve a leer el turno antes de pedir la ubicación', () => {
  const cierre = turno.slice(turno.indexOf('async function alCerrarTurnoGuardia'));
  const leido = cierre.indexOf('salidaYaRegistrada(');
  assert.ok(leido > 0 && leido < cierre.indexOf('obtenerUbicacion()'));
});

test('la espera de la autorización dice el error y ofrece reintentar', () => {
  const sondeo = pase.slice(pase.indexOf('async function mirar'), pase.indexOf('setInterval(mirar'));
  assert.match(sondeo, /setError\(mensajeDeError\(/);
  const espera = pase.slice(pase.indexOf("{paso === 'esperando' && ("), pase.indexOf("{paso === 'sin_comprobar' &&"));
  assert.match(espera, /t\.comun\.reintentar/);
});

test('las asignaciones ofrecen reintentar aunque la lista ya estuviera cargada', () => {
  assert.match(asignaciones, /\{errorCarga && \([\s\S]*?t\.comun\.reintentar/);
  assert.doesNotMatch(asignaciones, /asignaciones === null && \(\s*<button/);
});
