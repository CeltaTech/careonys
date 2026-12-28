// Ninguna de estas pantallas muestra la fecha del turno de guardia como la guarda la base.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { diaEnPalabras } from '../fechaEnPalabras.js';

test('el día se dice en palabras y sin correrse', () => {
  assert.equal(diaEnPalabras('2030-03-05', 'es-AR'), '5 de marzo de 2030');
});

for (const pagina of ['PacienteDetalle', 'ReporteDetalle', 'Reportes']) {
  test(`${pagina}: la fecha del turno de guardia pasa por el formateador`, () => {
    const texto = readFileSync(new URL(`../../pages/${pagina}.jsx`, import.meta.url), 'utf8');
    assert.doesNotMatch(texto, /\{(\w+\.turnos_guardia\?|turno_guardia)\.fecha\}/);
    assert.match(texto, /diaEnPalabras\(/);
  });
}
