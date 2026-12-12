// El turno de guardia que cubrió el Coordinador porque el Asistente no fue, en la aplicación del
// Asistente: lo ve con su estado en la lista, se entera de que quedó como falta suya, y ya no le
// quedan los botones de antes de llegar.
//
// UNA PRUEBA QUE NO PUEDE FALLAR NO PRUEBA NADA: si falta alguna frase en un idioma, si la pantalla
// vuelve a ofrecerle confirmar, avisar la salida o marcar la llegada en ese turno, o si deja de
// decirle por qué, alguna de estas falla.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { T } from '../../i18n/translations.js';

const pantalla = readFileSync(new URL('../../pages/TurnoGuardiaActivo.jsx', import.meta.url), 'utf8');

test('el estado y el aviso, en los tres idiomas', () => {
  assert.equal(T['es-AR'].turnos_guardia.estado_cubierta_por_el_coordinador, 'Cubierta por el Coordinador');
  assert.equal(T.en.turnos_guardia.estado_cubierta_por_el_coordinador, 'Covered by the Coordinator');
  assert.equal(T['pt-BR'].turnos_guardia.estado_cubierta_por_el_coordinador, 'Coberto pelo Coordenador');
  for (const idioma of Object.keys(T)) assert.ok(T[idioma].turno_guardia_activo.cubierta_por_el_coordinador, idioma);
});

test('la pantalla reconoce el estado guardado', () => {
  assert.match(pantalla, /const cubiertaPorElCoordinador = turno_guardia\.estado === 'cubierta_por_el_coordinador';/);
});

test('ningún bloque de antes de llegar se dibuja en el turno cubierto', () => {
  const bloques = pantalla.match(/\{[^{}\n]*!turno_guardia\.checkin_at && !checkinPendiente && !pasandoCheckin[^{}\n]*\(/g) ?? [];
  assert.equal(bloques.length, 3);
  for (const b of bloques) assert.match(b, /!cubiertaPorElCoordinador/);
});

test('le dice que el turno quedó como falta suya, en lugar de «turno cerrado»', () => {
  assert.match(pantalla, /\{cubiertaPorElCoordinador && \(\s*<div className="alert alert-alerta" role="status">\{t\.turno_guardia_activo\.cubierta_por_el_coordinador\}/);
  assert.match(pantalla, /estado !== 'salida_sin_reporte' && !cubiertaPorElCoordinador && \(/);
});
