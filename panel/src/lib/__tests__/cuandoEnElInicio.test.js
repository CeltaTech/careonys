import { describe, expect, it } from 'vitest';
import { cuandoDelCaso } from '../cuandoEnElInicio';

const HOY = '2026-12-01';

describe('cuandoDelCaso', () => {
  it('sin momento no dice nada', () => {
    expect(cuandoDelCaso(null, HOY)).toBeNull();
    expect(cuandoDelCaso('', HOY)).toBeNull();
  });

  it('un turno de guardia de hoy toma la hora escrita, sin correrla', () => {
    const r = cuandoDelCaso('2026-12-01T08:00', HOY, { locale: 'es-AR' });
    expect(r.relativo).toBe('hoy');
    expect(r.hora).toBe('08:00');
  });

  it('reconoce ayer y mañana', () => {
    expect(cuandoDelCaso('2026-11-30T23:30', HOY).relativo).toBe('ayer');
    expect(cuandoDelCaso('2026-12-02T06:00', HOY).relativo).toBe('manana');
  });

  it('más lejos no es relativo y lleva la fecha con día y mes', () => {
    const r = cuandoDelCaso('2026-11-20T10:15', HOY, { locale: 'es-AR' });
    expect(r.relativo).toBeNull();
    expect(r.fecha).toBe('20/11');
    expect(r.hora).toBe('10:15');
  });

  it('una fecha sola no tiene hora', () => {
    const r = cuandoDelCaso('2026-12-01', HOY, { locale: 'es-AR' });
    expect(r.relativo).toBe('hoy');
    expect(r.hora).toBe('');
  });

  it('con soloDia no muestra la hora aunque la tenga', () => {
    expect(cuandoDelCaso('2026-12-01T08:00', HOY, { soloDia: true }).hora).toBe('');
  });

  it('un momento con zona lleva hora', () => {
    const r = cuandoDelCaso('2026-12-01T12:00:00Z', HOY, { locale: 'es-AR' });
    expect(r.hora).toMatch(/^\d{2}:\d{2}$/);
  });
});
