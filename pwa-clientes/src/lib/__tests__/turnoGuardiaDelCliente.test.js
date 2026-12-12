// El turno de guardia que cubrió el Coordinador porque el Asistente no fue: el Cliente lo ve
// cubierto, en sus tres idiomas, y sin el nombre ni las horas del Asistente que faltó.
//
// UNA PRUEBA QUE NO PUEDE FALLAR NO PRUEBA NADA: si falta el texto en un idioma, si la tarjeta
// vuelve a mostrar al Asistente en ese turno, o si deja de mostrarlo en los demás, alguna falla.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { muestraAlAsistente, CUBIERTA_POR_EL_COORDINADOR } from '../turnoGuardiaDelCliente.js';
import { T } from '../../i18n/translations.js';

test('el estado nuevo tiene su texto en los tres idiomas', () => {
  assert.equal(T['es-AR'].turnos_guardia.estado_cubierta_por_el_coordinador, 'Cubierto por el Coordinador');
  assert.equal(T.en.turnos_guardia.estado_cubierta_por_el_coordinador, 'Covered by the Coordinator');
  assert.equal(T['pt-BR'].turnos_guardia.estado_cubierta_por_el_coordinador, 'Coberto pelo Coordenador');
});

test('el texto no nombra al Asistente', () => {
  for (const idioma of ['es-AR', 'en', 'pt-BR']) {
    assert.doesNotMatch(T[idioma].turnos_guardia.estado_cubierta_por_el_coordinador, /Asistente|Assistant|Assistente/);
  }
});

test('el turno cubierto por el Coordinador no muestra al Asistente; los demás sí', () => {
  assert.equal(muestraAlAsistente({ estado: CUBIERTA_POR_EL_COORDINADOR }), false);
  for (const estado of ['programada', 'activa', 'completada', 'ausente', 'cancelada']) {
    assert.equal(muestraAlAsistente({ estado }), true, estado);
  }
});

test('la tarjeta de la semana pregunta antes de mostrar el nombre y las horas', () => {
  const pagina = readFileSync(new URL('../../pages/TurnosGuardia.jsx', import.meta.url), 'utf8');
  assert.match(pagina, /muestraAlAsistente\(g\) && \(\s*<div className="tarjeta-paciente">\{g\.asistente/);
  assert.match(pagina, /muestraAlAsistente\(g\) && g\.checkin_at/);
  assert.match(pagina, /muestraAlAsistente\(g\) && g\.checkout_at/);
});

test('el turno que terminó sin Reporte el Cliente lo ve completado; los demás, como están', async () => {
  const { estadoParaElCliente } = await import('../turnoGuardiaDelCliente.js');
  assert.equal(estadoParaElCliente({ estado: 'salida_sin_reporte' }), 'completada');
  for (const estado of ['programada', 'activa', 'completada', 'ausente', 'cancelada', CUBIERTA_POR_EL_COORDINADOR]) {
    assert.equal(estadoParaElCliente({ estado }), estado, estado);
  }
});

test('la tarjeta de la semana traduce el estado que ve el Cliente, no el guardado', () => {
  const pagina = readFileSync(new URL('../../pages/TurnosGuardia.jsx', import.meta.url), 'utf8');
  assert.match(pagina, /`estado_\$\{estadoParaElCliente\(g\)\}`/);
  assert.doesNotMatch(pagina, /`estado_\$\{g\.estado\}`/);
});

// Los estados que admite la base para un turno de guardia. Si la base suma uno y la aplicación
// no tiene su texto, el Cliente ve una raya en lugar del estado.
const ESTADOS_DE_LA_BASE = [
  'programada', 'activa', 'completada', 'cancelada', 'ausente', 'pausada', 'suspendida',
  'salida_sin_reporte', CUBIERTA_POR_EL_COORDINADOR,
];

test('todo estado que el Cliente puede ver tiene su texto en los tres idiomas', async () => {
  const { estadoParaElCliente } = await import('../turnoGuardiaDelCliente.js');
  for (const idioma of ['es-AR', 'en', 'pt-BR']) {
    for (const estado of ESTADOS_DE_LA_BASE) {
      assert.ok(T[idioma].turnos_guardia[`estado_${estadoParaElCliente({ estado })}`], `${idioma} ${estado}`);
    }
  }
});
