import { describe, expect, it } from 'vitest';
import { desdeCuandoEstaEnPie, destinoDeLaDecision, esperaLaDecision } from '../decisionDelRelevo.js';
import { alarmasEnPie } from '../sonidoDeAlarma.js';
import { destinoDeLaAlarma } from '../../components/layout/barraSuperior/destinoDeLaAlarma.js';

/* La alarma de relevo que espera decidir quién se queda. Datos inventados. */

const resueltaSinDecidir = {
  id: 'inc-1',
  iniciado_at: '2026-12-12T08:00:00Z',
  resuelto_at: '2026-12-12T08:20:00Z',
  titular_llego_at: '2026-12-12T08:40:00Z',
  titular_decision: null,
  turno_guardia_entrante_id: 'turno-1',
};

describe('la alarma que espera la decisión', () => {
  it('espera mientras llegó el Asistente que faltaba y nadie decidió', () => {
    expect(esperaLaDecision(resueltaSinDecidir)).toBe(true);
    expect(esperaLaDecision({ ...resueltaSinDecidir, titular_decision: 'reemplazo' })).toBe(false);
    expect(esperaLaDecision({ ...resueltaSinDecidir, titular_llego_at: null })).toBe(false);
  });

  it('está en pie desde que llegó el Asistente que faltaba', () => {
    expect(desdeCuandoEstaEnPie(resueltaSinDecidir)).toBe('2026-12-12T08:40:00Z');
    expect(desdeCuandoEstaEnPie({ ...resueltaSinDecidir, titular_llego_at: null })).toBe('2026-12-12T08:00:00Z');
  });

  it('suena y lleva a continuidad con la alarma señalada', () => {
    const [alarma] = alarmasEnPie({ incidentesRelevo: [resueltaSinDecidir] });
    expect(alarma.suena).toBe(true);
    expect(alarma.esperaLaDecision).toBe(true);
    expect(destinoDeLaAlarma(alarma)).toBe(destinoDeLaDecision('inc-1'));
    expect(destinoDeLaDecision('inc-1')).toBe('/turnos-guardia?vista=continuidad&alarma=inc-1');
  });

  it('la alarma de relevo de siempre sigue llevando a su turno de guardia', () => {
    const [alarma] = alarmasEnPie({ incidentesRelevo: [{ ...resueltaSinDecidir, resuelto_at: null, titular_llego_at: null }] });
    expect(destinoDeLaAlarma(alarma)).toBe('/turnos-guardia?turno=turno-1');
  });
});
