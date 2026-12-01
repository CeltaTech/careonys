// El plazo de cada alarma en la barra de arriba: de dónde sale y de qué color se muestra.
//
// UNA PRUEBA QUE NO PUEDE FALLAR NO PRUEBA NADA: si el ámbar se adelanta o se atrasa, si el rojo
// aparece antes de vencer, si el respaldo cuenta sin que la Prestadora lo haya elegido, o si una
// alarma tomada siguiera mostrando la escalada, alguna de estas falla.

import { describe, it, expect } from 'vitest';
import {
  TONOS,
  escaladaDeLaFila,
  minutoDelPrimerEscalon,
  plazoDeLaAlarma,
  ordenarPorPlazo,
} from '../plazoDeLaAlarma.js';
import { TIPOS_DE_ALARMA } from '../alarmasTomadas.js';
import { EGRESO_SIN_RELEVO, PERSONA_EN_LA_PUERTA } from '../sonidoDeAlarma.js';

const AHORA = new Date('2026-12-01T15:00:00Z');
const haceMinutos = (m) => new Date(AHORA.getTime() - m * 60000).toISOString();
const ESCALADA = { respaldo: 15, todos: 45 };

describe('la escalada sale de la configuración', () => {
  it('sin Coordinador de respaldo elegido, el respaldo no cuenta', () => {
    expect(
      escaladaDeLaFila({ coordinador_backup_id: null, minutos_antes_backup: 15, minutos_antes_todos_los_coordinadores: 45 }),
    ).toEqual({ respaldo: null, todos: 45 });
  });

  it('con respaldo elegido, cuenta', () => {
    expect(
      escaladaDeLaFila({ coordinador_backup_id: 'c-1', minutos_antes_backup: 15, minutos_antes_todos_los_coordinadores: 45 }),
    ).toEqual({ respaldo: 15, todos: 45 });
  });

  it('sin fila no hay escalada', () => {
    expect(escaladaDeLaFila(null)).toBeNull();
  });

  it('el primer escalón depende de la clase de alarma', () => {
    expect(minutoDelPrimerEscalon(TIPOS_DE_ALARMA.INCIDENTE_RELEVO, ESCALADA)).toBe(15);
    expect(minutoDelPrimerEscalon(TIPOS_DE_ALARMA.INCIDENTE_RELEVO, { respaldo: null, todos: 45 })).toBe(45);
    expect(minutoDelPrimerEscalon(TIPOS_DE_ALARMA.TURNO_GUARDIA_SIN_CUBRIR, ESCALADA)).toBe(45);
    expect(minutoDelPrimerEscalon(TIPOS_DE_ALARMA.EMERGENCIA, ESCALADA)).toBe(45);
    expect(minutoDelPrimerEscalon(EGRESO_SIN_RELEVO, ESCALADA)).toBeNull();
    expect(minutoDelPrimerEscalon(PERSONA_EN_LA_PUERTA, ESCALADA)).toBeNull();
  });
});

describe('el color del plazo', () => {
  const relevo = (minutos) => ({ tipo: TIPOS_DE_ALARMA.INCIDENTE_RELEVO, desde: haceMinutos(minutos) });

  it('verde mientras sobra tiempo', () => {
    const plazo = plazoDeLaAlarma(relevo(5), { escalada: ESCALADA, ahora: AHORA });
    expect(plazo).toMatchObject({ tono: TONOS.VERDE, minutos: 10, motivo: 'escalada' });
  });

  it('ámbar en la última quinta parte', () => {
    expect(plazoDeLaAlarma(relevo(11), { escalada: ESCALADA, ahora: AHORA }).tono).toBe(TONOS.VERDE);
    expect(plazoDeLaAlarma(relevo(12), { escalada: ESCALADA, ahora: AHORA }).tono).toBe(TONOS.AMBAR);
    expect(plazoDeLaAlarma(relevo(14), { escalada: ESCALADA, ahora: AHORA })).toMatchObject({ tono: TONOS.AMBAR, minutos: 1 });
  });

  it('rojo sólo al vencerse, y cuenta cuánto hace', () => {
    expect(plazoDeLaAlarma(relevo(20), { escalada: ESCALADA, ahora: AHORA })).toMatchObject({ tono: TONOS.VENCIDO, minutos: 5 });
  });

  it('sin escalada no hay color: dice cuánto hace que empezó', () => {
    const plazo = plazoDeLaAlarma({ tipo: EGRESO_SIN_RELEVO, desde: haceMinutos(7) }, { escalada: ESCALADA, ahora: AHORA });
    expect(plazo).toEqual({ tono: TONOS.NEUTRO, limite: null, minutos: 7, motivo: null });
  });

  it('una alarma tomada cuenta hasta el fin de la toma, no la escalada', () => {
    const toma = { tomada_at: haceMinutos(10), vence_at: new Date(AHORA.getTime() + 50 * 60000).toISOString() };
    const plazo = plazoDeLaAlarma(relevo(30), { escalada: ESCALADA, toma, ahora: AHORA });
    expect(plazo).toMatchObject({ tono: TONOS.VERDE, minutos: 50, motivo: 'toma' });
  });

  it('una toma con vencimiento inflado se corta en la regla de la Prestadora', () => {
    const toma = { tomada_at: haceMinutos(58), vence_at: new Date(AHORA.getTime() + 365 * 24 * 60 * 60000).toISOString() };
    const plazo = plazoDeLaAlarma(relevo(60), { toma, ahora: AHORA });
    expect(plazo).toMatchObject({ tono: TONOS.AMBAR, minutos: 2, motivo: 'toma' });
  });
});

describe('el orden de la lista', () => {
  it('vencidas primero, después la que vence antes, al final las sin plazo', () => {
    const conPlazo = [
      { id: 'sin', desde: haceMinutos(90), plazo: { tono: TONOS.NEUTRO, limite: null } },
      { id: 'verde-tarde', desde: haceMinutos(1), plazo: { tono: TONOS.VERDE, limite: new Date(AHORA.getTime() + 40 * 60000) } },
      { id: 'verde-pronto', desde: haceMinutos(1), plazo: { tono: TONOS.VERDE, limite: new Date(AHORA.getTime() + 10 * 60000) } },
      { id: 'vencida', desde: haceMinutos(50), plazo: { tono: TONOS.VENCIDO, limite: haceMinutos(5) } },
      { id: 'ambar', desde: haceMinutos(13), plazo: { tono: TONOS.AMBAR, limite: new Date(AHORA.getTime() + 2 * 60000) } },
    ];
    expect(ordenarPorPlazo(conPlazo).map((a) => a.id)).toEqual(['vencida', 'ambar', 'verde-pronto', 'verde-tarde', 'sin']);
  });
});
