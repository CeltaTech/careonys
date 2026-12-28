// En el turno de guardia activo, una lectura que falla no se muestra como una lista vacía: «no hay
// órdenes vigentes» dicho por falta de señal sería falso.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const turno = readFileSync(new URL('../../pages/TurnoGuardiaActivo.jsx', import.meta.url), 'utf8');

for (const [nombre, vaciar, error] of [
  ['los reportes anteriores', /setReportes\(\[\]\)/, 'errorReportes'],
  ['la medicación', /setOrdenesMedicacion\(\[\]\)/, 'errorMedicacion'],
]) {
  test(`${nombre}: el error se dice con Reintentar y no como lista vacía`, () => {
    assert.doesNotMatch(turno, vaciar);
    const cartel = turno.split(`{${error} && (`)[1]?.split('\n              )}')[0] ?? '';
    assert.match(cartel, /role="alert"/);
    assert.match(cartel, /t\.comun\.reintentar/);
    assert.ok(turno.includes(`=== null && !${error} &&`), 'el cargando no convive con el error');
  });
}
