import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { nombresDeClientes } from '../nombresDeClientes.js';

function baseFalsa(respuesta) {
  const pedidos = [];
  return {
    pedidos,
    rpc: async (funcion, parametros) => {
      pedidos.push([funcion, parametros]);
      return respuesta;
    },
  };
}

const DOS = { data: [{ cliente_id: 'c-1', nombre: 'Prueba, Ana' }, { cliente_id: 'c-2', nombre: null }], error: null };

describe('el nombre visible de los Clientes', () => {
  it('una sola consulta para toda la lista, sin repetir ni pedir vacíos', async () => {
    const db = baseFalsa(DOS);
    const { nombres, error } = await nombresDeClientes(db, ['c-1', 'c-2', 'c-1', null]);
    assert.equal(error, null);
    assert.deepEqual(db.pedidos, [['nombres_de_los_clientes', { p_clientes: ['c-1', 'c-2'] }]]);
    assert.deepEqual([...nombres], [['c-1', 'Prueba, Ana'], ['c-2', null]]);
  });

  it('sin lista pide los de todos', async () => {
    const db = baseFalsa(DOS);
    await nombresDeClientes(db);
    assert.deepEqual(db.pedidos, [['nombres_de_los_clientes', { p_clientes: null }]]);
  });

  it('con la lista vacía no consulta', async () => {
    const db = baseFalsa(DOS);
    const { nombres } = await nombresDeClientes(db, []);
    assert.equal(nombres.size, 0);
    assert.equal(db.pedidos.length, 0);
  });

  it('devuelve la falla y ningún nombre', async () => {
    const falla = { message: 'falla inventada' };
    const { nombres, error } = await nombresDeClientes(baseFalsa({ data: null, error: falla }), ['c-1']);
    assert.equal(error, falla);
    assert.equal(nombres.size, 0);
  });
});
