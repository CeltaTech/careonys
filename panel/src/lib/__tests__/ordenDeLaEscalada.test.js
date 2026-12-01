import { describe, expect, it } from 'vitest';
import { ESCALONES, escalonesQueCorresponden, esEscalon, ordenDeLaEscalada } from '../ordenDeLaEscalada';

const claves = (config) => ordenDeLaEscalada(config).map((e) => e.clave);

const COMPLETA = {
  coordinadorBackupId: 'c-1',
  minutosAntesBackup: 15,
  faseAutomaticaActiva: true,
  minutosAntesFaseAutomatica: 120,
};

describe('ordenDeLaEscalada', () => {
  it('con todo encendido, el orden lo deciden los minutos', () => {
    expect(claves(COMPLETA)).toEqual(['insistencia', 'administracion', 'respaldo', 'fase_automatica']);
  });

  it('y se da vuelta si la Prestadora sale a buscar antes de pasar al respaldo', () => {
    expect(claves({ ...COMPLETA, minutosAntesFaseAutomatica: 10 }))
      .toEqual(['insistencia', 'administracion', 'fase_automatica', 'respaldo']);
  });

  it('sin respaldo elegido, ese escalón no existe', () => {
    expect(claves({ ...COMPLETA, coordinadorBackupId: null }))
      .toEqual(['insistencia', 'administracion', 'fase_automatica']);
  });

  it('sin la fase automática activada, el sistema no sale a buscar nada', () => {
    expect(claves({ ...COMPLETA, faseAutomaticaActiva: false }))
      .toEqual(['insistencia', 'administracion', 'respaldo']);
  });

  it('la insistencia y la administración siempre están, y siempre desde el minuto cero', () => {
    expect(ordenDeLaEscalada({})).toEqual([
      { clave: 'insistencia', minuto: 0 },
      { clave: 'administracion', minuto: 0 },
    ]);
  });

  it('dos escalones en el mismo minuto salen los dos, en el orden en que los corre el backend', () => {
    expect(claves({ ...COMPLETA, minutosAntesFaseAutomatica: 15 }))
      .toEqual(['insistencia', 'administracion', 'respaldo', 'fase_automatica']);
  });

  it('un minuto que todavía no es un número queda al final, porque no se sabe cuándo pasa', () => {
    // Pasa mientras alguien está borrando el campo para escribir otro valor.
    expect(claves({ ...COMPLETA, minutosAntesBackup: '' }))
      .toEqual(['insistencia', 'administracion', 'fase_automatica', 'respaldo']);
  });

  it('el minuto que se muestra es el que se cargó', () => {
    expect(ordenDeLaEscalada(COMPLETA)).toEqual([
      { clave: 'insistencia', minuto: 0 },
      { clave: 'administracion', minuto: 0 },
      { clave: 'respaldo', minuto: 15 },
      { clave: 'fase_automatica', minuto: 120 },
    ]);
  });

  it('el aviso a todos los Coordinadores se muestra donde le toca por su minuto', () => {
    expect(claves({ ...COMPLETA, minutosAntesTodosLosCoordinadores: 45 }))
      .toEqual(['insistencia', 'administracion', 'respaldo', 'todos_los_coordinadores', 'fase_automatica']);
  });

  it('el campo vacío apaga el aviso a todos los Coordinadores, y no lo manda al final', () => {
    expect(claves({ ...COMPLETA, minutosAntesTodosLosCoordinadores: '' }))
      .toEqual(['insistencia', 'administracion', 'respaldo', 'fase_automatica']);
  });
});

const CONFIG = { minutos_antes_todos_los_coordinadores: 45 };

describe('escalonesQueCorresponden', () => {
  it('la administración recibe la alarma en el minuto cero, junto con la primera alarma', () => {
    expect(escalonesQueCorresponden(CONFIG, 0)).toEqual([ESCALONES.ADMINISTRACION]);
  });

  it('también en la vuelta que abre la alarma, cuando la premura da apenas menos de cero', () => {
    expect(escalonesQueCorresponden(CONFIG, -0.2)).toEqual([ESCALONES.ADMINISTRACION]);
  });

  it('antes del minuto del equipo, sólo la administración', () => {
    expect(escalonesQueCorresponden(CONFIG, 44)).toEqual([ESCALONES.ADMINISTRACION]);
  });

  it('cumplido el minuto exacto del equipo, también todos los Coordinadores', () => {
    expect(escalonesQueCorresponden(CONFIG, 45))
      .toEqual([ESCALONES.ADMINISTRACION, ESCALONES.TODOS_LOS_COORDINADORES]);
  });

  it('una alarma vieja alcanza todos los escalones de una vez', () => {
    // Pasa cuando el proceso de fondo estuvo caído: no se sube de a un escalón por vuelta.
    expect(escalonesQueCorresponden(CONFIG, 600))
      .toEqual([ESCALONES.ADMINISTRACION, ESCALONES.TODOS_LOS_COORDINADORES]);
  });

  it('sin minuto para el equipo, ese escalón está apagado y la administración igual recibe la alarma', () => {
    expect(escalonesQueCorresponden({ minutos_antes_todos_los_coordinadores: null }, 10000))
      .toEqual([ESCALONES.ADMINISTRACION]);
    expect(escalonesQueCorresponden(undefined, 0)).toEqual([ESCALONES.ADMINISTRACION]);
    expect(escalonesQueCorresponden({}, 10000)).toEqual([ESCALONES.ADMINISTRACION]);
  });

  it('una premura que no es un número no hace subir nada', () => {
    expect(escalonesQueCorresponden(CONFIG, NaN)).toEqual([]);
    expect(escalonesQueCorresponden(CONFIG, undefined)).toEqual([]);
  });
});

describe('esEscalon', () => {
  it('reconoce los tres que el producto guarda', () => {
    expect(esEscalon('coordinador_respaldo')).toBe(true);
    expect(esEscalon('todos_los_coordinadores')).toBe(true);
    expect(esEscalon('administracion')).toBe(true);
  });

  it('y nada más', () => {
    expect(esEscalon('insistencia')).toBe(false);
    expect(esEscalon(undefined)).toBe(false);
  });
});
