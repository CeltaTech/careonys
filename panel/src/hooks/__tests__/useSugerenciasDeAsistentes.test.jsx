/** Lo que la lista de sugerencias le pide a la base. Datos inventados. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const base = vi.hoisted(() => ({ tablas: {}, funciones: {}, errores: {}, pedidos: [] }));

vi.mock('../../lib/supabaseClient', () => ({
  supabase: {
    from(tabla) {
      const respuesta = { data: base.tablas[tabla] ?? [], error: null };
      const consulta = new Proxy({}, {
        get(_, metodo) {
          if (metodo === 'then') return (resolver, rechazar) => Promise.resolve(respuesta).then(resolver, rechazar);
          if (metodo === 'maybeSingle') return async () => ({ data: respuesta.data[0] ?? null, error: null });
          return () => consulta;
        },
      });
      return consulta;
    },
    rpc: async (funcion, argumentos) => {
      base.pedidos.push({ funcion, argumentos });
      const error = base.errores[funcion] ?? null;
      return { data: error ? null : base.funciones[funcion] ?? [], error };
    },
  },
}));
vi.mock('../../i18n/LocaleContext', () => ({ useLocale: () => ({ t: {} }) }));
vi.mock('../usePrestadoraActual', () => ({ usePrestadoraActual: () => 'p-1' }));
vi.mock('../../lib/distanciasDeAsistentes', () => ({ cargarDistanciasDeAsistentes: async () => ({}) }));

import { cargarSugerencias } from '../useSugerenciasDeAsistentes';
import { grupoDe, sugerenciasPara } from '../../lib/sugerenciasDeAsistentes';

const ALCANCE = 'asistentes_que_alcanza_la_sesion';
const DOCUMENTOS = 'documentos_que_bloquean_a_los_asistentes';
const activo = (id, nombre, canales = ['directa']) => ({ id, nombre, estado: 'activo', canales, disponible: true });
const DE_NOCHE = {
  fecha: '2030-03-10', hora_inicio: '22:00', hora_fin: '06:00', dias_hasta_el_fin: 1, servicio_id: 's-1', paciente_ids: ['pa-1'],
};
const pedidosDe = (funcion) => base.pedidos.filter((p) => p.funcion === funcion).map((p) => p.argumentos);

beforeEach(() => {
  base.tablas = { asistentes: [activo('a-1', 'Ana Prueba'), activo('a-2', 'Beatriz Prueba')] };
  base.funciones = { [ALCANCE]: ['a-1', 'a-2'] };
  base.errores = {};
  base.pedidos = [];
});

describe('el Lugar', () => {
  it.each([
    ['un turno', { huecos: [DE_NOCHE] }],
    ['un turno fijo', { huecos: [{ ...DE_NOCHE, es_serie: true }] }],
  ])('para %s, quien la sesión no alcanza no entra en ninguna cuenta', async (_, entrada) => {
    base.funciones[ALCANCE] = ['a-2'];
    const { datos } = await cargarSugerencias('p-1', entrada);
    expect(datos.asistentes.map((a) => a.id)).toEqual(['a-2']);
    expect(pedidosDe(DOCUMENTOS)[0].p_asistentes).toEqual(['a-2']);
  });

  const nombres = async (entrada) =>
    (await cargarSugerencias('p-1', entrada)).datos.asistentes.map((a) => a.id);
  const conEstado = (estado) => ({ ...DE_NOCHE, id: `g-${estado}`, estado });

  it('en el relevo de un turno ausente no se oculta a nadie', async () => {
    base.funciones[ALCANCE] = ['a-2'];
    base.tablas.turnos_guardia = [conEstado('ausente')];
    expect(await nombres({ idsHuecos: ['g-ausente'] })).toEqual(['a-1', 'a-2']);
  });

  it('un turno programado sigue exigiendo Lugar, aunque se elija junto con uno ausente', async () => {
    base.funciones[ALCANCE] = ['a-2'];
    base.tablas.turnos_guardia = [conEstado('programada')];
    expect(await nombres({ idsHuecos: ['g-programada'] })).toEqual(['a-2']);
    base.tablas.turnos_guardia = [conEstado('programada'), conEstado('ausente')];
    expect(await nombres({ idsHuecos: ['g-programada', 'g-ausente'] })).toEqual(['a-2']);
  });

  it('donde la pantalla dice que la base no lo exige, no se oculta a nadie', async () => {
    base.funciones[ALCANCE] = ['a-2'];
    expect(await nombres({ huecos: [DE_NOCHE], exigeLugar: false })).toEqual(['a-1', 'a-2']);
  });

  it('si la base no contesta, es un error y no la lista completa', async () => {
    base.errores[ALCANCE] = new Error('sin respuesta');
    await expect(cargarSugerencias('p-1', { huecos: [DE_NOCHE] })).rejects.toThrow('sin respuesta');
  });
});

describe('los documentos', () => {
  it('se miran el día en que termina el turno', async () => {
    await cargarSugerencias('p-1', { huecos: [DE_NOCHE] });
    expect(pedidosDe(DOCUMENTOS)).toEqual([
      { p_asistentes: ['a-1', 'a-2'], p_dia: '2030-03-11', p_paciente: 'pa-1', p_servicio: 's-1' },
    ]);
  });

  it('en un turno fijo, el día desde el que rige', async () => {
    await cargarSugerencias('p-1', { huecos: [{ ...DE_NOCHE, es_serie: true }] });
    expect(pedidosDe(DOCUMENTOS)[0].p_dia).toBe('2030-03-10');
  });

  it('a quien la base rechaza no se lo propone', async () => {
    base.funciones[DOCUMENTOS] = [{ asistente_id: 'a-1', documentos: ['Certificado'] }];
    const { huecos, datos } = await cargarSugerencias('p-1', { huecos: [DE_NOCHE] });
    const grupos = Object.fromEntries(sugerenciasPara(huecos, datos).map((c) => [c.asistente.id, grupoDe(c)]));
    expect(grupos).toEqual({ 'a-1': 1, 'a-2': 0 });
  });

  it('si la base no contesta, es un error', async () => {
    base.errores[DOCUMENTOS] = new Error('sin respuesta');
    await expect(cargarSugerencias('p-1', { huecos: [DE_NOCHE] })).rejects.toThrow('sin respuesta');
  });
});

describe('la modalidad', () => {
  it('un turno que todavía no existe se mira en la directa', async () => {
    const { huecos } = await cargarSugerencias('p-1', { huecos: [DE_NOCHE] });
    expect(huecos[0].canal_modalidad).toBe('directa');
  });

  it('un turno fijo sin turnos pendientes usa la suya', async () => {
    base.tablas.series_turnos_guardia = [{ canal_modalidad: 'intermediacion' }];
    const { huecos, datos } = await cargarSugerencias('p-1', { idsHuecos: [], serieId: 'se-1' });
    expect(sugerenciasPara(huecos, datos).map(grupoDe)).toEqual([2, 2]);
  });
});
