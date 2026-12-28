// Lo que se calcula para mostrar las emergencias y las urgencias de cada Prestadora.

import { describe, it, expect } from 'vitest';
import {
  ACCIONES,
  CLASES,
  MINUTOS_DE_ESPERA,
  MODOS,
  bordesDeLaRepeticion,
  conLaAccion,
  enMinutos,
  esperaGeneral,
  laOtraClase,
  minutosValidos,
  modoQueRige,
  modosQueSeOfrecen,
  repeticionGeneral,
} from '../situacionesDeAlarma';

const { DEMAS_COORDINADORES, CLIENTE, REEMPLAZO } = ACCIONES;
const con = (accion, modo, minutos = null) => ({ acciones: [{ accion, modo, minutos }] });
const CON_GENERAL = { minutos_antes_todos_los_coordinadores: 45, minutos_insistencia_emergencia: 2 };
const SIN_GENERAL = { minutos_antes_todos_los_coordinadores: null };

describe('los números', () => {
  it('una emergencia insiste hasta cada 10 minutos y una urgencia hasta una vez por día', () => {
    expect(minutosValidos('10', bordesDeLaRepeticion(CLASES.EMERGENCIA))).toBe(true);
    expect(minutosValidos('11', bordesDeLaRepeticion(CLASES.EMERGENCIA))).toBe(false);
    expect(minutosValidos('1440', bordesDeLaRepeticion(CLASES.URGENCIA))).toBe(true);
    expect(minutosValidos('0', bordesDeLaRepeticion(CLASES.URGENCIA))).toBe(false);
  });

  it('una espera puede ser cero, no puede ser negativa ni partida', () => {
    expect(minutosValidos('0', MINUTOS_DE_ESPERA)).toBe(true);
    expect(minutosValidos('-1', MINUTOS_DE_ESPERA)).toBe(false);
    expect(minutosValidos('2.5', MINUTOS_DE_ESPERA)).toBe(false);
  });

  it('vacío vale y viaja nulo; cero viaja cero', () => {
    expect(minutosValidos('', MINUTOS_DE_ESPERA)).toBe(true);
    expect(enMinutos('')).toBeNull();
    expect(enMinutos('0')).toBe(0);
  });

  it('el valor general se conoce sólo cuando es un número único', () => {
    expect(esperaGeneral(DEMAS_COORDINADORES, CON_GENERAL)).toBe(45);
    expect(esperaGeneral(DEMAS_COORDINADORES, SIN_GENERAL)).toBeNull();
    expect(esperaGeneral(CLIENTE, SIN_GENERAL)).toBe(0);
    expect(esperaGeneral(REEMPLAZO, CON_GENERAL)).toBeUndefined();
    expect(repeticionGeneral(CLASES.EMERGENCIA, CON_GENERAL)).toBe(2);
    expect(repeticionGeneral(CLASES.URGENCIA, CON_GENERAL)).toBeUndefined();
  });
});

describe('cómo se hace una acción', () => {
  it('sin fila no se hace', () => {
    expect(modoQueRige({ acciones: [] }, CLIENTE, { generales: CON_GENERAL })).toBeNull();
  });

  it('buscar reemplazo sola se ofrece y rige sólo con la búsqueda automática contratada', () => {
    expect(modosQueSeOfrecen(REEMPLAZO, false)).toEqual([null, MODOS.PERSONA]);
    expect(modosQueSeOfrecen(REEMPLAZO, true)).toContain(MODOS.SOLA);
    expect(modosQueSeOfrecen(CLIENTE, false)).toContain(MODOS.SOLA);
    const guardada = con(REEMPLAZO, MODOS.SOLA);
    expect(modoQueRige(guardada, REEMPLAZO, { generales: CON_GENERAL, conRelevoAutomatico: false })).toBe(MODOS.PERSONA);
    expect(modoQueRige(guardada, REEMPLAZO, { generales: CON_GENERAL, conRelevoAutomatico: true })).toBe(MODOS.SOLA);
  });

  it('avisar solo a los demás Coordinadores sin ninguna espera se ve como no', () => {
    expect(modoQueRige(con(DEMAS_COORDINADORES, MODOS.SOLA), DEMAS_COORDINADORES, { generales: SIN_GENERAL })).toBeNull();
    expect(modoQueRige(con(DEMAS_COORDINADORES, MODOS.SOLA, 0), DEMAS_COORDINADORES, { generales: SIN_GENERAL })).toBe(MODOS.SOLA);
    expect(modoQueRige(con(DEMAS_COORDINADORES, MODOS.SOLA), DEMAS_COORDINADORES, { generales: CON_GENERAL })).toBe(MODOS.SOLA);
  });

  it('cambiar una acción no toca las otras, y los minutos quedan sólo si se hace sola', () => {
    const situacion = { acciones: [{ accion: CLIENTE, modo: MODOS.SOLA, minutos: 5 }, { accion: REEMPLAZO, modo: MODOS.PERSONA, minutos: null }] };
    expect(conLaAccion(situacion, CLIENTE, MODOS.PERSONA, 5).acciones).toEqual([
      { accion: REEMPLAZO, modo: MODOS.PERSONA, minutos: null },
      { accion: CLIENTE, modo: MODOS.PERSONA, minutos: null },
    ]);
    expect(conLaAccion(situacion, CLIENTE, null).acciones.map((a) => a.accion)).toEqual([REEMPLAZO]);
  });

  it('la otra lista', () => {
    expect(laOtraClase(CLASES.EMERGENCIA)).toBe(CLASES.URGENCIA);
    expect(laOtraClase(CLASES.URGENCIA)).toBe(CLASES.EMERGENCIA);
  });
});
