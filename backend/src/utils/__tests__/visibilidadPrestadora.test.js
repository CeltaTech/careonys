import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { visibilidadDeLaPrestadora } from '../visibilidadPrestadora.js';
import { visibilidadDeFabrica } from '../catalogoVisibilidad.js';

function base(respuesta) {
  const consulta = { select: () => consulta, eq: async () => respuesta };
  return { from: () => consulta };
}

describe('lo que muestra una Prestadora', () => {
  it('sin nada configurado valen los valores de fábrica', async () => {
    assert.deepEqual(await visibilidadDeLaPrestadora(base({ data: [], error: null }), 'p-1'), visibilidadDeFabrica());
  });

  it('una opción apagada queda apagada', async () => {
    const [clave] = Object.entries(visibilidadDeFabrica()).find(([, visible]) => visible);
    const efectiva = await visibilidadDeLaPrestadora(base({ data: [{ clave, visible: false }], error: null }), 'p-1');
    assert.equal(efectiva[clave], false);
  });

  it('si la lectura falla, lanza: no contesta los valores de fábrica', async () => {
    await assert.rejects(
      visibilidadDeLaPrestadora(base({ data: null, error: new Error('la base no contestó') }), 'p-1'),
      /la base no contestó/
    );
  });
});
