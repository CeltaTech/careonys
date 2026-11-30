import { describe, expect, it, vi } from 'vitest';

/* Las alarmas de presencia en el Panel: la lista y el botón «Atender». Con el sistema roto
   —atender una ya atendida, mostrar una resuelta o filtrar por otra Prestadora— alguna de estas
   pruebas falla. Datos inventados. */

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
  CLASES_DE_ALARMA_DE_PRESENCIA,
  atenderAlarmaDePresencia,
  cargarAlarmasDePresenciaSinAtender,
  filasDeLasAlarmas,
} from '../alarmasDePresencia';

describe('las alarmas de presencia en el Panel', () => {
  it('une cada alarma con su turno de guardia, sus Pacientes y el Asistente del turno', () => {
    const turnos = new Map([['tg1', { id: 'tg1', asistente_id: 'a1', pacientes_nombres: ['Rosa Inventada'] }]]);
    const [fila] = filasDeLasAlarmas([{ id: 'p1', turno_guardia_id: 'tg1' }], turnos, { a1: 'Ana Ficticia' });
    expect(fila.asistente_nombre).toBe('Ana Ficticia');
    expect(fila.pacientes_nombres).toEqual(['Rosa Inventada']);
  });

  it('un dato que no llegó queda en nulo, sin inventarlo', () => {
    const [fila] = filasDeLasAlarmas([{ id: 'p1', turno_guardia_id: 'tgX' }], new Map(), {});
    expect(fila.turno_guardia).toBeNull();
    expect(fila.asistente_nombre).toBeNull();
    expect(fila.pacientes_nombres).toEqual([]);
  });

  it('la lista pide sólo las de esta Prestadora abiertas y sin atender', async () => {
    pedidos.length = 0;
    await cargarAlarmasDePresenciaSinAtender('p1');
    const pedido = pedidos.find((p) => p.tabla === 'alarmas_de_presencia');
    expect(pedido.filtros).toContainEqual(['eq', 'prestadora_id', 'p1']);
    expect(pedido.filtros).toContainEqual(['is', 'resuelta_at', null]);
    expect(pedido.filtros).toContainEqual(['is', 'atendida_at', null]);
  });

  it('atender anota quién y cuándo, y sólo si nadie la atendió antes', async () => {
    pedidos.length = 0;
    respuestas.set('alarmas_de_presencia', { data: [{ id: 'p1' }], error: null });
    expect(await atenderAlarmaDePresencia('p1', 'u1')).toBe(true);
    const pedido = pedidos.at(-1);
    expect(pedido.cambios.atendida_por).toBe('u1');
    expect(typeof pedido.cambios.atendida_at).toBe('string');
    expect(pedido.filtros).toContainEqual(['is', 'atendida_at', null]);
  });

  it('si ya la había atendido otra persona, contesta que no', async () => {
    respuestas.set('alarmas_de_presencia', { data: [], error: null });
    expect(await atenderAlarmaDePresencia('p1', 'u1')).toBe(false);
  });

  it('las clases son las tres que hace cumplir la base', () => {
    expect(Object.values(CLASES_DE_ALARMA_DE_PRESENCIA).sort()).toEqual(
      ['aplicacion_cerrada', 'fuera_sin_aviso', 'salida_excedida'],
    );
  });
});
