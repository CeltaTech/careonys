import { describe, expect, it, vi } from 'vitest';
import { TIPOS_DE_ALARMA } from '../alarmasTomadas';
import {
  ALARMA_DE_PRESENCIA,
  ALARMAS_QUE_SUENAN,
  alarmasEnPie,
  alarmasQueSuenan,
  crearReproductor,
  EGRESO_SIN_RELEVO,
  intervaloDeInsistencia,
  minutosDeLaMasVieja,
  PERSONA_EN_LA_PUERTA,
  tiemposDelSonido,
} from '../sonidoDeAlarma';

/* El sonido del Panel mientras una alarma grave sigue abierta y nadie la tomó. Datos inventados. */

const nadieLaTomo = () => null;

const abiertas = {
  incidentesRelevo: [{ id: 'r1', iniciado_at: '2026-11-29T10:00:00Z' }],
  sinCubrir: [{ id: 's1', abierto_at: '2026-11-29T10:05:00Z' }],
  emergencias: [
    { id: 'e1', reportado_at: '2026-11-29T10:10:00Z', relevo_de_emergencia: true },
    { id: 'e2', reportado_at: '2026-11-29T10:10:00Z', relevo_de_emergencia: false },
  ],
};

describe('qué alarmas suenan', () => {
  it('suenan el relevo que no llega, el turno sin cubrir y el relevo de emergencia', () => {
    const suenan = alarmasQueSuenan(abiertas, nadieLaTomo);
    expect(suenan.map((a) => [a.tipo, a.id])).toEqual([
      [TIPOS_DE_ALARMA.INCIDENTE_RELEVO, 'r1'],
      [TIPOS_DE_ALARMA.TURNO_GUARDIA_SIN_CUBRIR, 's1'],
      [TIPOS_DE_ALARMA.EMERGENCIA, 'e1'],
    ]);
  });

  it('una emergencia que no es relevo de emergencia no suena', () => {
    const suenan = alarmasQueSuenan(abiertas, nadieLaTomo);
    expect(suenan.some((a) => a.id === 'e2')).toBe(false);
  });

  it('suena la emergencia que llega por WhatsApp, con su conversación, y calla cuando alguien la toma', () => {
    const emergenciasPorWhatsapp = [{ id: 'w1', reportado_at: '2026-11-29T10:15:00Z', conversacion_id: 'c1' }];
    const tipo = TIPOS_DE_ALARMA.EMERGENCIA_POR_WHATSAPP;
    expect(alarmasQueSuenan({ emergenciasPorWhatsapp }, nadieLaTomo)).toEqual([
      { tipo, id: 'w1', desde: '2026-11-29T10:15:00Z', turno: undefined, conversacion: 'c1' },
    ]);
    expect(alarmasQueSuenan({ emergenciasPorWhatsapp }, () => ({ tomada_por: 'x' }))).toEqual([]);
  });

  it('calla la alarma que alguien tomó, y sólo esa', () => {
    const tomaDe = (tipo, id) => (tipo === TIPOS_DE_ALARMA.INCIDENTE_RELEVO && id === 'r1' ? { tomada_por: 'x' } : null);
    const suenan = alarmasQueSuenan(abiertas, tomaDe);
    expect(suenan.map((a) => a.id)).toEqual(['s1', 'e1']);
  });

  it('suena el Egreso sin relevo sin atender, salvo el que anotó el relevo al entrar', () => {
    const suenan = alarmasQueSuenan({
      egresosSinRelevo: [
        { id: 'g1', detectado_at: '2026-11-29T10:20:00Z', origen: 'boton_del_cliente' },
        { id: 'g2', detectado_at: '2026-11-29T10:20:00Z', origen: 'relevo_sin_nadie' },
        { id: 'g3', detectado_at: '2026-11-29T10:20:00Z', origen: 'ubicacion_fuera', atendido_at: '2026-11-29T10:25:00Z' },
      ],
    }, nadieLaTomo);
    expect(suenan).toEqual([{ tipo: EGRESO_SIN_RELEVO, id: 'g1', desde: '2026-11-29T10:20:00Z' }]);
  });

  it('el Egreso sin relevo no se calla con una toma: sólo al atenderlo', () => {
    const todoTomado = () => ({ tomada_por: 'x' });
    const suenan = alarmasQueSuenan({ egresosSinRelevo: [{ id: 'g1', detectado_at: '2026-11-29T10:20:00Z', origen: 'aplicacion_cerrada' }] }, todoTomado);
    expect(suenan.map((a) => a.id)).toEqual(['g1']);
  });

  it('suena la alarma de presencia abierta hasta que se resuelve, aunque alguien la haya atendido antes', () => {
    const suenan = alarmasQueSuenan({
      presencia: [
        { id: 'p1', abierta_at: '2026-11-29T10:30:00Z' },
        { id: 'p2', abierta_at: '2026-11-29T10:30:00Z', resuelta_at: '2026-11-29T10:35:00Z' },
        { id: 'p3', abierta_at: '2026-11-29T10:30:00Z', atendida_at: '2026-11-29T10:32:00Z' },
      ],
    }, nadieLaTomo);
    expect(suenan.map((a) => a.id)).toEqual(['p1', 'p3']);
    expect(suenan[0]).toEqual({ tipo: ALARMA_DE_PRESENCIA, id: 'p1', desde: '2026-11-29T10:30:00Z' });
  });

  it('la alarma de presencia tomada calla mientras dura la toma', () => {
    const tomadaP1 = (tipo, id) => (tipo === ALARMA_DE_PRESENCIA && id === 'p1' ? { tomada_por: 'x' } : null);
    const suenan = alarmasQueSuenan({
      presencia: [
        { id: 'p1', abierta_at: '2026-11-29T10:30:00Z' },
        { id: 'p2', abierta_at: '2026-11-29T10:31:00Z' },
      ],
    }, tomadaP1);
    expect(suenan.map((a) => a.id)).toEqual(['p2']);
  });

  it('la alarma de presencia es una de las que suenan', () => {
    expect(ALARMAS_QUE_SUENAN).toContain(ALARMA_DE_PRESENCIA);
    expect(ALARMAS_QUE_SUENAN).toHaveLength(7);
  });

  it('el Asistente que espera en la puerta suena hasta que alguien autoriza su pedido, y no se toma', () => {
    expect(ALARMAS_QUE_SUENAN).toContain(PERSONA_EN_LA_PUERTA);
    const todoTomado = () => ({ tomada_por: 'x' });
    const pedidos = [{ id: 'q1', pedidoEn: '2026-11-29T10:40:00Z', turnoGuardiaId: 't9' }];
    expect(alarmasQueSuenan({ pedidos }, todoTomado)).toEqual([
      { tipo: PERSONA_EN_LA_PUERTA, id: 'q1', desde: '2026-11-29T10:40:00Z', turno: 't9' },
    ]);
    expect(alarmasQueSuenan({ pedidos: [] }, nadieLaTomo)).toEqual([]);
  });

  it('sin alarmas abiertas no suena nada', () => {
    expect(alarmasQueSuenan({}, nadieLaTomo)).toEqual([]);
  });
});

// Tiempos inventados, distintos de los de fábrica: si el Panel usara números propios, no darían.
const FILA = {
  segundos_entre_sonidos_al_principio: 40,
  minutos_hasta_el_sonido_mas_rapido: 20,
  segundos_entre_sonidos_mas_rapido: 10,
};
const TIEMPOS = tiemposDelSonido(FILA);

describe('los tiempos del sonido', () => {
  it('salen de la fila de configuración de la Prestadora', () => {
    expect(TIEMPOS).toEqual({ alPrincipioSegundos: 40, minutosHastaElMasRapido: 20, masRapidoSegundos: 10 });
  });

  it('sin fila, o con un tiempo que no sirve, no hay tiempos: el Panel no los inventa', () => {
    expect(tiemposDelSonido(null)).toBe(null);
    expect(tiemposDelSonido({ ...FILA, segundos_entre_sonidos_mas_rapido: 0 })).toBe(null);
    expect(tiemposDelSonido({ ...FILA, minutos_hasta_el_sonido_mas_rapido: undefined })).toBe(null);
    expect(tiemposDelSonido({ ...FILA, segundos_entre_sonidos_al_principio: '40' })).toBe(null);
  });
});

describe('cada cuánto insiste', () => {
  it('se acelera cuanto más rato lleva abierta, con los tiempos de la Prestadora', () => {
    expect(intervaloDeInsistencia(0, TIEMPOS)).toBe(40000);
    expect(intervaloDeInsistencia(10, TIEMPOS)).toBe(25000);
    expect(intervaloDeInsistencia(20, TIEMPOS)).toBe(10000);
    expect(intervaloDeInsistencia(600, TIEMPOS)).toBe(10000);
  });

  it('nunca espera más que al principio ni menos que al ritmo más rápido', () => {
    for (let minutos = 0; minutos <= 60; minutos += 0.5) {
      const espera = intervaloDeInsistencia(minutos, TIEMPOS);
      expect(espera).toBeLessThanOrEqual(40000);
      expect(espera).toBeGreaterThanOrEqual(10000);
    }
  });

  it('un valor ilegible insiste al ritmo del principio, no deja de sonar', () => {
    expect(intervaloDeInsistencia(Number.NaN, TIEMPOS)).toBe(40000);
    expect(intervaloDeInsistencia(undefined, TIEMPOS)).toBe(40000);
  });

  it('sin tiempos no calcula ninguna espera', () => {
    expect(intervaloDeInsistencia(10, null)).toBe(null);
  });

  it('mide desde la alarma más vieja', () => {
    const ahora = new Date('2026-11-29T10:20:00Z');
    const suenan = alarmasQueSuenan(abiertas, nadieLaTomo);
    expect(minutosDeLaMasVieja(suenan, ahora)).toBe(20);
    expect(minutosDeLaMasVieja([], ahora)).toBe(null);
    expect(minutosDeLaMasVieja([{ id: 'x', desde: null }], ahora)).toBe(0);
  });
});

describe('el reproductor', () => {
  it('sin Web Audio no hace nada y no rompe', () => {
    const r = crearReproductor({});
    expect(() => r.despertar()).not.toThrow();
    expect(r.sonar()).toBe(false);
  });

  it('con el audio habilitado toca dos tonos', () => {
    const nodo = () => ({ connect: vi.fn((d) => d), start: vi.fn(), stop: vi.fn(), frequency: {}, gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() } });
    const osciladores = [];
    class ContextoFalso {
      state = 'running';
      currentTime = 0;
      destination = {};
      createOscillator() { const o = nodo(); osciladores.push(o); return o; }
      createGain() { return nodo(); }
    }
    const r = crearReproductor({ AudioContext: ContextoFalso });
    expect(r.sonar()).toBe(true);
    expect(osciladores).toHaveLength(2);
    expect(osciladores.every((o) => o.start.mock.calls.length === 1)).toBe(true);
  });

  it('suspendido, no suena hasta que lo despierta un gesto', () => {
    const resume = vi.fn(() => Promise.resolve());
    class ContextoDormido { state = 'suspended'; resume = resume; }
    const r = crearReproductor({ AudioContext: ContextoDormido });
    expect(r.sonar()).toBe(false);
    r.despertar();
    expect(resume).toHaveBeenCalled();
  });
});

describe('las alarmas en pie', () => {
  it('trae también las tomadas y las emergencias que no suenan, con el turno de guardia de cada una', () => {
    const enPie = alarmasEnPie({
      ...abiertas,
      incidentesRelevo: [{ id: 'r1', iniciado_at: '2026-11-29T10:00:00Z', turno_guardia_entrante_id: 't1', turno_guardia_saliente_id: 't0' }],
    });
    expect(enPie.map((a) => [a.id, a.turno, a.suena, a.seToma])).toEqual([
      ['r1', 't1', true, true],
      ['s1', undefined, true, true],
      ['e1', undefined, true, true],
      ['e2', undefined, false, true],
    ]);
  });

  it('el Egreso sin relevo y la persona en la puerta no se toman', () => {
    const enPie = alarmasEnPie({
      egresosSinRelevo: [{ id: 'g1', detectado_at: '2026-11-29T10:20:00Z', origen: 'boton_del_cliente' }],
      pedidos: [{ id: 'q1', pedidoEn: '2026-11-29T10:40:00Z', turnoGuardiaId: 't9' }],
    });
    expect(enPie.map((a) => [a.tipo, a.seToma])).toEqual([
      [EGRESO_SIN_RELEVO, false],
      [PERSONA_EN_LA_PUERTA, false],
    ]);
    expect(enPie[1].pedido).toEqual({ id: 'q1', pedidoEn: '2026-11-29T10:40:00Z', turnoGuardiaId: 't9' });
  });
});
