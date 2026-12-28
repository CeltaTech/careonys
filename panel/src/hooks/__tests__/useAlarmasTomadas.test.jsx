/** Tomar una alarma que ya está tomada: a nombre propio no es un error; a nombre de otra persona, sí.
    Datos inventados. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

const base = vi.hoisted(() => ({ tomas: [], error: null, inserciones: [] }));

vi.mock('../../lib/supabaseClient', () => ({
  supabase: {
    from(tabla) {
      const consulta = {
        select: () => consulta,
        eq: () => consulta,
        is: () => consulta,
        order: async () => ({ data: tabla === 'alarmas_tomadas_quien_la_tomo' ? base.tomas : [], error: null }),
        maybeSingle: async () => ({ data: null, error: null }),
        insert: async (fila) => {
          base.inserciones.push(fila);
          return { error: base.error };
        },
      };
      return consulta;
    },
  },
}));
vi.mock('../usePrestadoraActual', () => ({ usePrestadoraActual: () => 'p-1' }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ usuario: { id: 'u-1' } }) }));

import { useAlarmasTomadas } from '../useAlarmasTomadas';

const TIPO = 'emergencia_turno_guardia';
const YA_TOMADA = { code: '23505', message: 'alarma_tomada_por_otra_persona' };
const toma = (tomada_por, minutosAtras = 1) => ({
  id: 't-1',
  tipo: TIPO,
  referencia_id: 'e-1',
  tomada_por,
  tomada_at: new Date(Date.now() - minutosAtras * 60000).toISOString(),
  vence_at: new Date(Date.now() + (60 - minutosAtras) * 60000).toISOString(),
  soltada_at: null,
});

function gancho() {
  let devuelto;
  function Prueba() {
    devuelto = useAlarmasTomadas();
    return null;
  }
  renderToStaticMarkup(<Prueba />);
  return devuelto;
}

beforeEach(() => {
  base.tomas = [];
  base.error = null;
  base.inserciones = [];
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('tomar la alarma al actuar', () => {
  it('la toma a nombre de quien actuó', async () => {
    expect(await gancho().tomarAlActuar(TIPO, 'e-1')).toBeNull();
    expect(base.inserciones).toEqual([{ prestadora_id: 'p-1', tipo: TIPO, referencia_id: 'e-1', tomada_por: 'u-1' }]);
  });

  it('si ya estaba a su nombre, no devuelve error', async () => {
    base.error = YA_TOMADA;
    base.tomas = [toma('u-1')];
    expect(await gancho().tomarAlActuar(TIPO, 'e-1')).toBeNull();
  });

  it('si la tiene otra persona, devuelve el error', async () => {
    base.error = YA_TOMADA;
    base.tomas = [toma('u-2')];
    expect(await gancho().tomarAlActuar(TIPO, 'e-1')).toBe(YA_TOMADA);
  });

  it('otro error no se calla aunque la alarma esté a su nombre', async () => {
    base.error = { code: '42501' };
    base.tomas = [toma('u-1')];
    expect(await gancho().tomarAlActuar(TIPO, 'e-1')).toEqual({ code: '42501' });
  });
});
