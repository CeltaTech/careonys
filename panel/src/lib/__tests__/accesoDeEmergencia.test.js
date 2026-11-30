import { beforeEach, describe, expect, it, vi } from 'vitest';

const llamadas = [];
const alcance = new Map();
let saludLeida = [];

vi.mock('../supabaseClient', () => ({
  supabase: {
    rpc: vi.fn(async (funcion, parametros) => {
      llamadas.push({ funcion, parametros });
      if (!alcance.has(parametros.p_paciente)) return { data: null, error: { code: '500' } };
      return { data: alcance.get(parametros.p_paciente), error: null };
    }),
  },
}));

vi.mock('../apiPanel', () => ({
  llamarApiPanel: vi.fn(async (path, opciones) => {
    llamadas.push({ path, opciones });
    return { id: 'acc-1', hasta: '2026-11-30T15:30:00Z' };
  }),
}));

vi.mock('../informacionDeSalud', () => ({
  informacionDeSalud: {
    from: (tabla) => ({
      select: (columnas) => ({
        in: async (columna, ids) => {
          llamadas.push({ tabla, columnas, columna, ids });
          return { data: saludLeida, error: null };
        },
      }),
    }),
  },
}));

const { pacientesSinAlcance, abrirAccesoDeEmergencia } = await import('../accesoDeEmergencia');

beforeEach(() => {
  llamadas.length = 0;
  alcance.clear();
  saludLeida = [];
});

describe('pacientesSinAlcance', () => {
  it('marca sólo a los Pacientes que la sesión no alcanza', async () => {
    alcance.set('p-1', false);
    alcance.set('p-2', true);
    const tapados = await pacientesSinAlcance(['p-1', 'p-2']);
    expect([...tapados]).toEqual(['p-1']);
    expect(llamadas.map((l) => l.funcion)).toEqual([
      'alcanza_la_informacion_de_salud_la_sesion',
      'alcanza_la_informacion_de_salud_la_sesion',
    ]);
  });

  it('si la pregunta falla, no ofrece el botón', async () => {
    const tapados = await pacientesSinAlcance(['p-3']);
    expect(tapados.size).toBe(0);
  });

  it('sin Pacientes no pregunta nada', async () => {
    expect((await pacientesSinAlcance([])).size).toBe(0);
    expect(llamadas).toEqual([]);
  });
});

describe('abrirAccesoDeEmergencia', () => {
  it('abre el acceso con el Paciente y el motivo, y lee la información por el camino que la anota', async () => {
    saludLeida = [{ paciente_id: 'p-1', patologias: 'Inventada', nivel_complejidad: 'alta' }];
    const { hasta, salud } = await abrirAccesoDeEmergencia('p-1', 'Urgencia inventada');
    expect(hasta).toBe('2026-11-30T15:30:00Z');
    expect(salud).toEqual(saludLeida[0]);

    const [apertura, lectura] = llamadas;
    expect(apertura.path).toBe('/acceso-de-emergencia');
    expect(apertura.opciones.method).toBe('POST');
    expect(JSON.parse(apertura.opciones.body)).toEqual({ pacienteId: 'p-1', motivo: 'Urgencia inventada' });
    expect(lectura).toMatchObject({ tabla: 'informacion_de_salud_del_paciente', columna: 'paciente_id', ids: ['p-1'] });
  });

  it('si el Paciente no tiene información cargada, devuelve la hora igual', async () => {
    const { hasta, salud } = await abrirAccesoDeEmergencia('p-1', 'Urgencia inventada');
    expect(hasta).toBe('2026-11-30T15:30:00Z');
    expect(salud).toBeNull();
  });
});
