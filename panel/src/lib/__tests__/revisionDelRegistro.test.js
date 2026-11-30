import { beforeEach, describe, expect, it, vi } from 'vitest';

const llamadas = [];
vi.mock('../apiPanel', () => ({
  llamarApiPanel: vi.fn(async (path, opciones) => {
    llamadas.push({ path, opciones });
    if (path.startsWith('/auditoria/constancias-de-revision') && opciones?.method === 'POST') {
      return { constancia: { id: 'co-1', persona: 'Persona Inventada' } };
    }
    return {};
  }),
}));

const {
  periodoPorDefecto,
  ultimaConstancia,
  textoDeLosMotivos,
  traerAccesosFueraDeLoNormal,
  traerResumenPorPersona,
  firmarConstancia,
} = await import('../revisionDelRegistro');

const HOY = '2026-11-30';

describe('periodoPorDefecto', () => {
  it('sin ninguna constancia, mira ayer', () => {
    expect(periodoPorDefecto([], HOY)).toEqual({ desde: '2026-11-29', hasta: '2026-11-29' });
  });

  it('con constancias, mira desde el día siguiente a la última hasta ayer', () => {
    const constancias = [
      { desde: '2026-11-01', hasta: '2026-11-15', revisado_en: '2026-11-16T10:00:00Z' },
      { desde: '2026-10-01', hasta: '2026-10-31', revisado_en: '2026-11-01T10:00:00Z' },
    ];
    expect(periodoPorDefecto(constancias, HOY)).toEqual({ desde: '2026-11-16', hasta: '2026-11-29' });
  });

  it('si ya está revisado hasta ayer, muestra el período de la última constancia', () => {
    const constancias = [{ desde: '2026-11-16', hasta: '2026-11-29', revisado_en: '2026-11-30T09:00:00Z' }];
    expect(periodoPorDefecto(constancias, HOY)).toEqual({ desde: '2026-11-16', hasta: '2026-11-29' });
  });

  it('cruza el fin de mes', () => {
    const constancias = [{ desde: '2026-10-01', hasta: '2026-10-31' }];
    expect(periodoPorDefecto(constancias, '2026-11-03')).toEqual({ desde: '2026-11-01', hasta: '2026-11-02' });
  });
});

describe('ultimaConstancia', () => {
  it('es la que cubre hasta más adelante, y entre iguales la firmada después', () => {
    const vieja = { id: 'a', hasta: '2026-11-15', revisado_en: '2026-11-16T10:00:00Z' };
    const nueva = { id: 'b', hasta: '2026-11-15', revisado_en: '2026-11-20T10:00:00Z' };
    const anterior = { id: 'c', hasta: '2026-10-31', revisado_en: '2026-11-25T10:00:00Z' };
    expect(ultimaConstancia([anterior, vieja, nueva]).id).toBe('b');
  });

  it('sin constancias no hay ninguna', () => {
    expect(ultimaConstancia([])).toBeNull();
    expect(ultimaConstancia(undefined)).toBeNull();
  });
});

describe('textoDeLosMotivos', () => {
  const t = { auditoria: { motivos_fuera_de_lo_normal: { fuera_del_horario: 'Fuera del horario', volumen_inusual: 'Volumen inusual' } } };

  it('escribe cada motivo en el idioma de quien mira', () => {
    expect(textoDeLosMotivos(['fuera_del_horario', 'volumen_inusual'], t)).toBe('Fuera del horario, Volumen inusual');
  });

  it('no muestra como código un motivo que no conoce', () => {
    expect(textoDeLosMotivos(['otro_motivo'], t)).toBe('');
    expect(textoDeLosMotivos(undefined, t)).toBe('');
  });
});

describe('las llamadas al backend', () => {
  beforeEach(() => { llamadas.length = 0; });

  it('piden el período elegido', async () => {
    await traerAccesosFueraDeLoNormal({ desde: '2026-11-01', hasta: '2026-11-15' });
    await traerResumenPorPersona({ desde: '2026-11-01', hasta: '2026-11-15' });
    expect(llamadas.map((l) => l.path)).toEqual([
      '/auditoria/accesos-fuera-de-lo-normal?desde=2026-11-01&hasta=2026-11-15',
      '/auditoria/resumen-por-persona?desde=2026-11-01&hasta=2026-11-15',
    ]);
  });

  it('firmar la constancia manda sólo el período', async () => {
    const constancia = await firmarConstancia({ desde: '2026-11-01', hasta: '2026-11-15', otra: 'x' });
    expect(constancia.id).toBe('co-1');
    expect(llamadas[0].opciones.method).toBe('POST');
    expect(JSON.parse(llamadas[0].opciones.body)).toEqual({ desde: '2026-11-01', hasta: '2026-11-15' });
  });
});
