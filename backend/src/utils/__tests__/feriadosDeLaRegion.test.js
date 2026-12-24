// Los feriados de los demás países, contra las listas publicadas de 2026 y 2027 y, en Ecuador,
// contra el calendario oficial de 2025 a 2030.
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { cargarLosFeriadosDeLaRegion, feriadosQueFijaLaLey } from '../cargaDeLosFeriados.js';
import { FERIADOS_DE_LA_REGION } from '../../config/feriadosDeLaRegion.js';

const dePais = (pais, anio) => feriadosQueFijaLaLey(anio, FERIADOS_DE_LA_REGION.find((p) => p.pais === pais));
const lista = (anio, texto) => texto.trim().split(/\s+/)
  .map((f) => { const [d, m] = f.split('/'); return `${anio}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`; });

const LISTAS = {
  BR: {
    2026: '1/1 3/4 21/4 1/5 7/9 12/10 2/11 15/11 20/11 25/12',
    2027: '1/1 26/3 21/4 1/5 7/9 12/10 2/11 15/11 20/11 25/12',
  },
  CL: {
    2026: '1/1 3/4 4/4 1/5 21/5 21/6 29/6 16/7 15/8 18/9 19/9 12/10 31/10 1/11 8/12 25/12',
    2027: '1/1 26/3 27/3 1/5 21/5 21/6 28/6 16/7 15/8 17/9 18/9 19/9 11/10 31/10 1/11 8/12 25/12',
  },
  CO: {
    2026: '1/1 12/1 23/3 2/4 3/4 1/5 18/5 8/6 15/6 29/6 13/7 20/7 7/8 17/8 12/10 2/11 16/11 8/12 25/12',
    2027: '1/1 11/1 22/3 25/3 26/3 1/5 10/5 31/5 7/6 5/7 12/7 20/7 7/8 16/8 18/10 1/11 15/11 8/12 25/12',
  },
  CR: {
    2026: '1/1 2/4 3/4 11/4 1/5 25/7 2/8 15/8 31/8 15/9 1/12 25/12',
    2027: '1/1 25/3 26/3 11/4 1/5 25/7 2/8 15/8 31/8 15/9 1/12 25/12',
  },
  EC: {
    2026: '1/1 16/2 17/2 3/4 1/5 25/5 10/8 9/10 2/11 3/11 25/12',
    2027: '1/1 8/2 9/2 26/3 30/4 24/5 9/8 8/10 1/11 2/11 25/12',
  },
  MX: {
    2026: '1/1 2/2 16/3 1/5 16/9 16/11 25/12',
    2027: '1/1 1/2 15/3 1/5 16/9 15/11 25/12',
  },
  PA: {
    2026: '1/1 9/1 17/2 3/4 1/5 3/11 5/11 10/11 28/11 8/12 20/12 21/12 25/12',
    2027: '1/1 9/1 9/2 26/3 1/5 3/11 5/11 10/11 28/11 29/11 8/12 20/12 25/12',
  },
  PE: {
    2026: '1/1 2/4 3/4 1/5 7/6 29/6 23/7 28/7 29/7 6/8 30/8 8/10 1/11 8/12 9/12 25/12',
    2027: '1/1 25/3 26/3 1/5 7/6 29/6 23/7 28/7 29/7 6/8 30/8 8/10 1/11 8/12 9/12 25/12',
  },
  UY: {
    2026: '1/1 1/5 18/7 25/8 25/12',
    2027: '1/1 1/5 18/7 25/8 25/12',
  },
};

describe('los feriados que fija la ley de cada país', () => {
  for (const { pais } of FERIADOS_DE_LA_REGION) {
    for (const anio of [2026, 2027]) {
      it(`${pais} ${anio}`, () => {
        assert.deepEqual(dePais(pais, anio), lista(anio, LISTAS[pais][anio]));
      });
    }
  }

  it('Ecuador: los traslados del calendario oficial', () => {
    const oficiales = {
      2025: '2/5 23/5 11/8 10/10 3/11 4/11', 2028: '26/5 11/8 2/11 3/11',
      2029: '30/4 25/5 8/10 1/11 2/11', 2030: '3/5 9/8 11/10 1/11 4/11',
    };
    for (const [anio, texto] of Object.entries(oficiales)) {
      const calculados = dePais('EC', Number(anio));
      for (const fecha of lista(anio, texto)) assert.ok(calculados.includes(fecha), fecha);
    }
  });

  it('Chile: el solsticio, y los días que dependen de en cuál cae otro', () => {
    assert.ok(dePais('CL', 2023).includes('2023-06-21'));
    assert.ok(dePais('CL', 2024).includes('2024-06-20'));
    assert.ok(dePais('CL', 2025).includes('2025-06-20'));
    assert.ok(dePais('CL', 2023).includes('2023-01-02'));
    assert.ok(dePais('CL', 2024).includes('2024-09-20'));
    assert.ok(dePais('CL', 2029).includes('2029-09-17'));
    assert.ok(!dePais('CL', 2026).includes('2026-01-02'));
  });

  it('Uruguay: el 1 de marzo, sólo cuando cambia el gobierno', () => {
    const conCambio = [2025, 2026, 2029, 2030, 2035].filter((a) => dePais('UY', a).includes(`${a}-03-01`));
    assert.deepEqual(conCambio, [2025, 2030, 2035]);
  });

  it('México: el 1 de octubre, cada seis años desde 2024', () => {
    const conCambio = [2024, 2025, 2026, 2027, 2030].filter((a) => dePais('MX', a).includes(`${a}-10-01`));
    assert.deepEqual(conCambio, [2024, 2030]);
  });

  it('Colombia: dos feriados que caen el mismo lunes no se repiten', () => {
    assert.equal(dePais('CO', 2030).filter((f) => f === '2030-07-01').length, 1);
  });
});

describe('cargarLosFeriadosDeLaRegion', () => {
  const ahora = new Date('2026-12-23T15:00:00Z');

  function base({ falla } = {}) {
    const llamadas = [];
    const conexion = () => ({
      rpc: async (funcion, datos) => {
        llamadas.push({ funcion, ...datos });
        if (datos.p_pais === falla) return { data: null, error: { message: 'no' } };
        return { data: { anotados: datos.p_fechas.length, confirmados: 0, borrados: 0 }, error: null };
      },
    });
    return { conexion, llamadas };
  }

  it('anota el año en curso y el siguiente de cada país, como calculados', async () => {
    const { conexion, llamadas } = base();
    await cargarLosFeriadosDeLaRegion({ conexion, regiones: () => ['una'], ahora });
    assert.equal(llamadas.length, FERIADOS_DE_LA_REGION.length * 2);
    assert.ok(llamadas.every((l) => l.funcion === 'anotar_feriados_del_anio' && l.p_origen === 'calculado'));
    assert.deepEqual(llamadas.slice(0, 2).map((l) => l.p_anio), [2026, 2027]);
  });

  it('si un país falla, carga los demás y dice cuál falló', async (t) => {
    t.mock.method(console, 'error', () => {});
    const { conexion, llamadas } = base({ falla: 'CL' });
    await assert.rejects(cargarLosFeriadosDeLaRegion({ conexion, regiones: () => ['una'], ahora }), /de: CL\./);
    const paises = new Set(llamadas.map((l) => l.p_pais));
    for (const { pais } of FERIADOS_DE_LA_REGION) assert.ok(paises.has(pais), pais);
  });
});
