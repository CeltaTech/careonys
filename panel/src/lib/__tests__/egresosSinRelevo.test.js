import { describe, expect, it, vi } from 'vitest';

/* El Egreso sin relevo en el Panel: la lista, el Legajo y el botón «Atender». Con el sistema roto
   —atender uno ya atendido, perder el nombre del Asistente o filtrar por otra Prestadora— alguna
   de estas pruebas falla. Datos inventados. */

const respuestas = new Map();
const pedidos = [];

function consulta(tabla) {
  const pedido = { tabla, filtros: [], cambios: null };
  pedidos.push(pedido);
  const cadena = {
    select: () => cadena,
    update: (cambios) => { pedido.cambios = cambios; return cadena; },
    eq: (columna, valor) => { pedido.filtros.push(['eq', columna, valor]); return cadena; },
    is: (columna, valor) => { pedido.filtros.push(['is', columna, valor]); return cadena; },
    in: (columna, valor) => { pedido.filtros.push(['in', columna, valor]); return cadena; },
    order: () => cadena,
    then: (listo, fallo) => Promise.resolve(respuestas.get(tabla) ?? { data: [], error: null }).then(listo, fallo),
  };
  return cadena;
}

vi.mock('../supabaseClient', () => ({ supabase: { from: (tabla) => consulta(tabla) } }));

import {
  ORIGENES_DEL_EGRESO,
  atenderEgresoSinRelevo,
  cargarEgresosSinAtender,
  filasDeLosEgresos,
} from '../egresosSinRelevo';

describe('el Egreso sin relevo en el Panel', () => {
  it('une cada egreso con su turno de guardia, sus Pacientes y el Asistente', () => {
    const turnos = new Map([['tg1', { id: 'tg1', fecha: '2026-11-29', pacientes_nombres: ['Rosa Inventada'] }]]);
    const [fila] = filasDeLosEgresos([{ id: 'e1', turno_guardia_id: 'tg1', asistente_id: 'a1' }], turnos, { a1: 'Ana Ficticia' });
    expect(fila.asistente_nombre).toBe('Ana Ficticia');
    expect(fila.pacientes_nombres).toEqual(['Rosa Inventada']);
  });

  it('un dato que no llegó queda en nulo, sin inventarlo', () => {
    const [fila] = filasDeLosEgresos([{ id: 'e1', turno_guardia_id: 'tgX', asistente_id: 'aX' }], new Map(), {});
    expect(fila.turno_guardia).toBeNull();
    expect(fila.asistente_nombre).toBeNull();
    expect(fila.pacientes_nombres).toEqual([]);
  });

  it('la lista pide sólo los de esta Prestadora que nadie atendió', async () => {
    pedidos.length = 0;
    await cargarEgresosSinAtender('p1');
    const pedido = pedidos.find((p) => p.tabla === 'egresos_sin_relevo');
    expect(pedido.filtros).toContainEqual(['eq', 'prestadora_id', 'p1']);
    expect(pedido.filtros).toContainEqual(['is', 'atendido_at', null]);
  });

  it('atender anota quién y cuándo, y sólo si nadie lo atendió antes', async () => {
    pedidos.length = 0;
    respuestas.set('egresos_sin_relevo', { data: [{ id: 'e1' }], error: null });
    expect(await atenderEgresoSinRelevo('e1', 'u1')).toBe(true);
    const pedido = pedidos.at(-1);
    expect(pedido.cambios.atendido_por).toBe('u1');
    expect(typeof pedido.cambios.atendido_at).toBe('string');
    expect(pedido.filtros).toContainEqual(['is', 'atendido_at', null]);
  });

  it('si ya lo había atendido otra persona, contesta que no', async () => {
    respuestas.set('egresos_sin_relevo', { data: [], error: null });
    expect(await atenderEgresoSinRelevo('e1', 'u1')).toBe(false);
  });

  it('los orígenes son los cuatro que hace cumplir la base', () => {
    expect(Object.values(ORIGENES_DEL_EGRESO).sort()).toEqual(
      ['aplicacion_cerrada', 'boton_del_cliente', 'relevo_sin_nadie', 'ubicacion_fuera'],
    );
  });
});
