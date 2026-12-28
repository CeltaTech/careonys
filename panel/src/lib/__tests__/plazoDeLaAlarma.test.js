// El plazo de cada alarma en la barra de arriba: de dónde sale y de qué color se muestra.
//
// UNA PRUEBA QUE NO PUEDE FALLAR NO PRUEBA NADA: si el ámbar se adelanta o se atrasa, si el rojo
// aparece antes de vencer, si el respaldo cuenta sin que la Prestadora lo haya elegido, o si una
// alarma tomada siguiera mostrando la escalada, alguna de estas falla.

import { describe, it, expect } from 'vitest';
import {
  COLUMNAS_DE_LA_ESCALADA,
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
const ESCALADA = { respaldo: 15, todos: 45, emergencia: 20 };

describe('la escalada sale de la configuración', () => {
  it('sin Coordinador de respaldo elegido, el respaldo no cuenta', () => {
    expect(
      escaladaDeLaFila({ coordinador_backup_id: null, minutos_antes_backup: 15, minutos_antes_todos_los_coordinadores: 45 }),
    ).toEqual({ respaldo: null, todos: 45, emergencia: null });
  });

  it('con respaldo elegido, cuenta', () => {
    expect(
      escaladaDeLaFila({ coordinador_backup_id: 'c-1', minutos_antes_backup: 15, minutos_antes_todos_los_coordinadores: 45 }),
    ).toEqual({ respaldo: 15, todos: 45, emergencia: null });
  });

  it('cualquier Coordinador en una emergencia cuenta sólo si está en sí, también a los cero minutos', () => {
    const fila = (activo, minutos) => escaladaDeLaFila({
      cualquier_coordinador_en_emergencia: activo,
      minutos_cualquier_coordinador_en_emergencia: minutos,
    }).emergencia;
    expect(fila(true, 20)).toBe(20);
    expect(fila(true, 0)).toBe(0);
    expect(fila(false, 20)).toBeNull();
  });

  it('se piden las columnas de las que sale cada minuto', () => {
    expect(COLUMNAS_DE_LA_ESCALADA).toContain('cualquier_coordinador_en_emergencia');
    expect(COLUMNAS_DE_LA_ESCALADA).toContain('minutos_cualquier_coordinador_en_emergencia');
  });

  it('sin fila no hay escalada', () => {
    expect(escaladaDeLaFila(null)).toBeNull();
  });

  it('el primer escalón depende de la clase de alarma', () => {
    const minuto = (tipo, clave, escalada = ESCALADA) => minutoDelPrimerEscalon({ tipo, situacion: { clave } }, escalada);
    expect(minuto(TIPOS_DE_ALARMA.INCIDENTE_RELEVO, 'relevo_que_no_llego')).toBe(15);
    expect(minuto(TIPOS_DE_ALARMA.INCIDENTE_RELEVO, 'relevo_que_no_llego', { respaldo: null, todos: 45 })).toBe(45);
    expect(minuto(TIPOS_DE_ALARMA.INCIDENTE_RELEVO, 'paciente_sin_asistente', { ...ESCALADA, respaldo: null })).toBe(20);
    expect(minuto(TIPOS_DE_ALARMA.TURNO_GUARDIA_SIN_CUBRIR, 'turno_proximo_sin_asistente')).toBe(45);
    expect(minuto(TIPOS_DE_ALARMA.EMERGENCIA, null)).toBe(20);
    expect(minuto(EGRESO_SIN_RELEVO, 'paciente_sin_asistente')).toBe(20);
    expect(minuto(EGRESO_SIN_RELEVO, 'asistente_fuera_del_domicilio')).toBe(45);
    expect(minuto(TIPOS_DE_ALARMA.EMERGENCIA, null, { ...ESCALADA, emergencia: null })).toBeNull();
    expect(minuto(PERSONA_EN_LA_PUERTA, null)).toBeNull();
  });

  it('manda lo que la Prestadora puso en la situación de esa alarma', () => {
    const alarma = { tipo: TIPOS_DE_ALARMA.TURNO_GUARDIA_SIN_CUBRIR, situacion: { clave: 'turno_proximo_sin_asistente' } };
    const minuto = (cambios) => minutoDelPrimerEscalon(alarma, ESCALADA, [
      { id: 's-1', clave: 'turno_proximo_sin_asistente', clase: 'urgencia', activo: true, acciones: [], ...cambios },
    ]);
    const demas = (modo, minutos) => ({ acciones: [{ accion: 'avisar_a_los_demas_coordinadores', modo, minutos }] });
    expect(minuto(demas('sola', 5))).toBe(5);
    expect(minuto(demas('sola', null))).toBe(45);
    expect(minuto(demas('persona', null))).toBeNull();
    expect(minuto({})).toBeNull();
    expect(minuto({ ...demas('sola', 5), activo: false })).toBe(45);
    expect(minuto({ clase: 'emergencia' })).toBe(20);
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
    const plazo = plazoDeLaAlarma({ tipo: TIPOS_DE_ALARMA.ALARMA_DE_PRESENCIA, desde: haceMinutos(7) }, { escalada: ESCALADA, ahora: AHORA });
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
