import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/supabaseClient', () => ({ supabase: {} }));

import {
  asignacionVigenteFueraDeLaSugerencia,
  coberturaPorDia,
  ejeDeLaDireccion,
  fueraDeLaSugerencia,
  historialDelTurno,
  horasDeLaSemanaPorAsistente,
  horasParaMostrar,
  vistaDeLaDireccion,
} from '../semanaDeGuardias';

const turno = (extra) => ({
  id: 'g1',
  asistente_id: 'a1',
  fecha: '2026-11-02',
  hora_inicio: '08:00:00',
  hora_fin: '16:00:00',
  dias_hasta_el_fin: 0,
  estado: 'programada',
  ...extra,
});

const SEMANA = ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08'];

describe('vista y eje de la dirección', () => {
  it('sin vista o con una desconocida, la semana', () => {
    expect(vistaDeLaDireccion(null)).toBe('semana');
    expect(vistaDeLaDireccion('cualquiera')).toBe('semana');
    expect(vistaDeLaDireccion('emergencias')).toBe('emergencias');
    expect(vistaDeLaDireccion('verificacion')).toBe('verificacion');
  });

  it('el eje sólo acepta Asistente o Paciente', () => {
    expect(ejeDeLaDireccion('paciente')).toBe('paciente');
    expect(ejeDeLaDireccion('asistente')).toBe('asistente');
    expect(ejeDeLaDireccion('servicio')).toBeNull();
    expect(ejeDeLaDireccion(undefined)).toBeNull();
  });
});

describe('horas de la semana por Asistente', () => {
  it('suma los turnos de cada Asistente y no cuenta los cancelados ni los sin cubrir', () => {
    const horas = horasDeLaSemanaPorAsistente(
      [
        turno({ id: 'g1' }),
        turno({ id: 'g2', fecha: '2026-11-03', hora_inicio: '20:00:00', hora_fin: '08:00:00', dias_hasta_el_fin: 1 }),
        turno({ id: 'g3', estado: 'cancelada' }),
        turno({ id: 'g4', asistente_id: null }),
        turno({ id: 'g5', asistente_id: 'a2', hora_fin: '12:00:00' }),
      ],
      SEMANA,
    );
    expect(horas.get('a1')).toBe(20);
    expect(horas.get('a2')).toBe(4);
    expect(horas.has(null)).toBe(false);
  });

  it('de un turno que sigue después de la semana suma sólo la parte de adentro', () => {
    const horas = horasDeLaSemanaPorAsistente(
      [turno({ fecha: '2026-11-08', hora_inicio: '20:00:00', hora_fin: '08:00:00', dias_hasta_el_fin: 1 })],
      SEMANA,
    );
    expect(horas.get('a1')).toBe(4);
  });

  it('un turno fuera de la semana no suma', () => {
    const horas = horasDeLaSemanaPorAsistente([turno({ fecha: '2026-11-20' })], SEMANA);
    expect(horas.size).toBe(0);
  });

  it('redondea a medias horas para mostrar', () => {
    expect(horasParaMostrar(7.76)).toBe(8);
    expect(horasParaMostrar(7.3)).toBe(7.5);
    expect(horasParaMostrar(undefined)).toBe(0);
  });
});

describe('cobertura por día', () => {
  it('cuenta cubiertos sobre el total y deja afuera los cancelados', () => {
    const cobertura = coberturaPorDia(
      [
        turno({ id: 'g1' }),
        turno({ id: 'g2', asistente_id: null }),
        turno({ id: 'g3', estado: 'cancelada', asistente_id: null }),
        turno({ id: 'g4', fecha: '2026-11-03' }),
      ],
      ['2026-11-02', '2026-11-03', '2026-11-04'],
    );
    expect(cobertura['2026-11-02']).toEqual({ cubiertos: 1, total: 2 });
    expect(cobertura['2026-11-03']).toEqual({ cubiertos: 1, total: 1 });
    expect(cobertura['2026-11-04']).toEqual({ cubiertos: 0, total: 0 });
  });

  it('un turno de dos días cuenta en los dos', () => {
    const cobertura = coberturaPorDia(
      [turno({ asistente_id: null, hora_inicio: '20:00:00', hora_fin: '08:00:00', dias_hasta_el_fin: 1 })],
      ['2026-11-02', '2026-11-03'],
    );
    expect(cobertura['2026-11-02'].total).toBe(1);
    expect(cobertura['2026-11-03'].total).toBe(1);
  });
});

describe('asignación fuera de la sugerencia', () => {
  const candidatos = [
    { asistente: { id: 'a1' } },
    { asistente: { id: 'a2' }, desaconsejado: true },
    { asistente: { id: 'a3' }, bloqueado: true },
  ];

  it('una propuesta sin advertencias no sale de la sugerencia', () => {
    expect(fueraDeLaSugerencia(candidatos, 'a1')).toBe(false);
  });

  it('con advertencias, bloqueada o fuera de la lista, sí', () => {
    expect(fueraDeLaSugerencia(candidatos, 'a2')).toBe(true);
    expect(fueraDeLaSugerencia(candidatos, 'a3')).toBe(true);
    expect(fueraDeLaSugerencia(candidatos, 'a9')).toBe(true);
  });

  it('sin candidatos o sin Asistente no se puede saber, y no se marca', () => {
    expect(fueraDeLaSugerencia([], 'a1')).toBe(false);
    expect(fueraDeLaSugerencia(null, 'a1')).toBe(false);
    expect(fueraDeLaSugerencia(candidatos, null)).toBe(false);
  });
});

describe('historia del turno de guardia', () => {
  it('junta asignaciones, emergencias y momentos, de lo más nuevo a lo más viejo', () => {
    const eventos = historialDelTurno(
      [
        { id: 's1', asistente_id: 'a1', asignado_at: '2026-11-01T10:00:00Z', estado: 'rechazada', respondida_at: '2026-11-01T11:00:00Z' },
        { id: 's2', asistente_id: 'a2', asignado_at: '2026-11-01T12:00:00Z', estado: 'aceptada', respondida_at: '2026-11-01T13:00:00Z' },
        { id: 's3', asistente_id: 'a3', asignado_at: '2026-11-01T09:00:00Z', estado: 'retirada', retirada_at: '2026-11-01T09:30:00Z' },
      ],
      [{ id: 'e1', asistente_nuevo_id: 'a4', motivo: 'Fiebre', created_at: '2026-11-02T09:00:00Z' }],
      { asistente_id: 'a4', checkin_at: '2026-11-02T09:40:00Z', cerrada_at: '2026-11-02T17:00:00Z' },
    );
    expect(eventos.map((e) => e.clave)).toEqual([
      'cierre', 'llegada', 'emergencia', 'aceptada', 'asignada', 'rechazada', 'asignada', 'retirada', 'asignada',
    ]);
    expect(eventos[2]).toMatchObject({ asistenteId: 'a4', motivo: 'Fiebre' });
    expect(new Set(eventos.map((e) => e.id)).size).toBe(eventos.length);
  });

  it('sin datos, vacía', () => {
    expect(historialDelTurno(null, null, null)).toEqual([]);
  });

  it('la marca fuera de la sugerencia es la de la asignación vigente, la más reciente', () => {
    const vieja = { id: 's1', asistente_id: 'a1', asignado_at: '2026-11-01T10:00:00Z', fuera_de_la_sugerencia: true };
    const nueva = { id: 's2', asistente_id: 'a2', asignado_at: '2026-11-01T12:00:00Z', fuera_de_la_sugerencia: false };
    expect(asignacionVigenteFueraDeLaSugerencia(historialDelTurno([vieja, nueva], [], null))).toBe(false);
    expect(asignacionVigenteFueraDeLaSugerencia(historialDelTurno([vieja], [], null))).toBe(true);
    const emergencia = { id: 'e1', asistente_nuevo_id: 'a3', motivo: 'Fiebre', created_at: '2026-11-02T09:00:00Z', fuera_de_la_sugerencia: true };
    expect(asignacionVigenteFueraDeLaSugerencia(historialDelTurno([nueva], [emergencia], null))).toBe(true);
    expect(asignacionVigenteFueraDeLaSugerencia([])).toBe(false);
    expect(asignacionVigenteFueraDeLaSugerencia(null)).toBe(false);
  });
});
