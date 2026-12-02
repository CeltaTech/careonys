import { describe, it, expect, vi } from 'vitest';

vi.mock('../supabaseClient', () => ({ supabase: {} }));

import { turnosCubiertosPorSuplente } from '../turnosCubiertosPorSuplente';

describe('turnosCubiertosPorSuplente', () => {
  it('marca el turno de guardia que hoy tiene el Asistente que lo tomó como suplente', () => {
    const turnos = [
      { id: 't1', asistente_id: 'suplente' },
      { id: 't2', asistente_id: 'titular' },
    ];
    const reasignaciones = [{ turno_guardia_id: 't1', asistente_nuevo_id: 'suplente' }];
    expect([...turnosCubiertosPorSuplente(turnos, reasignaciones)]).toEqual(['t1']);
  });

  it('no lo marca si después se le asignó a otro Asistente', () => {
    const turnos = [{ id: 't1', asistente_id: 'otro' }];
    const reasignaciones = [{ turno_guardia_id: 't1', asistente_nuevo_id: 'suplente' }];
    expect(turnosCubiertosPorSuplente(turnos, reasignaciones).size).toBe(0);
  });

  it('no lo marca si el turno de guardia quedó sin Asistente', () => {
    const turnos = [{ id: 't1', asistente_id: null }];
    const reasignaciones = [{ turno_guardia_id: 't1', asistente_nuevo_id: 'suplente' }];
    expect(turnosCubiertosPorSuplente(turnos, reasignaciones).size).toBe(0);
  });

  it('no confunde la reasignación de un turno de guardia con la de otro', () => {
    const turnos = [{ id: 't2', asistente_id: 'suplente' }];
    const reasignaciones = [{ turno_guardia_id: 't1', asistente_nuevo_id: 'suplente' }];
    expect(turnosCubiertosPorSuplente(turnos, reasignaciones).size).toBe(0);
  });
});
