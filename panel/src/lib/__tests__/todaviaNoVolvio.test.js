/** Hasta cuándo se puede corregir la vuelta de una ausencia: mientras la persona no volvió. */
import { describe, expect, it } from 'vitest';
import { todaviaNoVolvio } from '../ausenciaQueTapa.js';

describe('si la persona todavía no volvió', () => {
  const HOY = '2026-03-10';
  it.each([
    ['sin vuelta anotada', null, true],
    ['con la vuelta confirmada para mañana', '2026-03-11', true],
    ['el día en que vuelve', '2026-03-10', false],
    ['después de volver', '2026-03-09', false],
  ])('%s', (_, fecha_vuelta_real, esperado) => {
    expect(todaviaNoVolvio({ fecha_vuelta_real }, HOY)).toBe(esperado);
  });
});
