/**
 * Desde qué día alguien alcanza la edad mínima para trabajar.
 *
 *   npm test --prefix backend
 *
 * Qué daría con el sistema roto: si el día del cumpleaños se contara mal, o si la fecha se tomara en
 * la hora universal y no en la de la Prestadora, falla alguna de estas. Datos inventados.
 */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';

process.env.SUPABASE_URL ||= 'http://127.0.0.1:1/de-mentira';
const { edadMinimaNoAlcanzada, noCumplio } = await import('../edadMinimaParaTrabajar.js');

const ESCALA = {
  tipo: 'edad_minima_para_trabajar', categoria: 'general', valor: '18',
  vigencia_desde: '2020-01-01', vigencia_hasta: null, jurisdiccion: 'AR',
};

/** Una base de mentira: cada tabla contesta sus filas, sin importar los filtros. */
function base({ pais = 'AR', escalas = [ESCALA], falla = null } = {}) {
  const filas = { prestadoras: { pais, zona_horaria: 'America/Argentina/Buenos_Aires' }, escalas_legales: escalas };
  return {
    from(tabla) {
      const contesta = { data: filas[tabla], error: tabla === 'escalas_legales' ? falla : null };
      const consulta = {
        select: () => consulta,
        eq: () => consulta,
        maybeSingle: async () => contesta,
        then: (listo) => listo(contesta),
      };
      return consulta;
    },
  };
}

describe('la edad mínima para trabajar', () => {
  it('se alcanza el mismo día del cumpleaños', () => {
    assert.equal(noCumplio(18, '2008-05-10', '2026-05-09'), true);
    assert.equal(noCumplio(18, '2008-05-10', '2026-05-10'), false);
  });

  it('quien nació un 29 de febrero la alcanza el 1 de marzo si el año no es bisiesto', () => {
    assert.equal(noCumplio(18, '2008-02-29', '2026-02-28'), true);
    assert.equal(noCumplio(18, '2008-02-29', '2026-03-01'), false);
  });

  it('cuenta con el día de la Prestadora y no con el universal', async () => {
    // Las 01:00 universales del 10 son las 22:00 del 9 en la Argentina.
    const ahora = new Date('2026-05-10T01:00:00Z');
    assert.equal(await edadMinimaNoAlcanzada(base(), 'p', '2008-05-10', ahora), 18);
    assert.equal(await edadMinimaNoAlcanzada(base(), 'p', '2008-05-09', ahora), null);
  });

  it('usa la escala vigente ese día', async () => {
    const escalas = [
      { ...ESCALA, valor: '16', vigencia_hasta: '2026-01-01' },
      { ...ESCALA, valor: '18', vigencia_desde: '2026-01-02' },
    ];
    assert.equal(await edadMinimaNoAlcanzada(base({ escalas }), 'p', '2008-12-01', new Date('2025-06-01T15:00:00Z')), null);
    assert.equal(await edadMinimaNoAlcanzada(base({ escalas }), 'p', '2008-12-01', new Date('2026-06-01T15:00:00Z')), 18);
  });

  it('sin escala, sin país o sin fecha no rechaza a nadie', async () => {
    assert.equal(await edadMinimaNoAlcanzada(base({ escalas: [] }), 'p', '2020-01-01'), null);
    assert.equal(await edadMinimaNoAlcanzada(base({ pais: null }), 'p', '2020-01-01'), null);
    assert.equal(await edadMinimaNoAlcanzada(base(), 'p', null), null);
  });

  it('si la escala no se pudo leer, corta en vez de dejar pasar', async () => {
    const falla = new Error('sin permiso');
    await assert.rejects(edadMinimaNoAlcanzada(base({ falla, escalas: null }), 'p', '2020-01-01'), falla);
  });
});
