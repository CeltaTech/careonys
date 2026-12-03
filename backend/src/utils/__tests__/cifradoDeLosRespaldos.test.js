import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Decrypter, generateIdentity, identityToRecipient } from 'age-encryption';

import { cifradorDeLaPrestadora, cifradorConLaClave, clavePrivadaDeLaPrestadora } from '../cifradoDeLosRespaldos.js';

// Una conexión de mentira que contesta las funciones de la clave como la base de verdad.
function conexionCon(respuestas) {
  const llamadas = [];
  return {
    llamadas,
    async rpc(nombre, argumentos) {
      llamadas.push({ nombre, argumentos });
      const r = respuestas[nombre];
      return typeof r === 'function' ? r(argumentos) : r;
    },
  };
}

describe('el cifrado de los respaldos', () => {
  it('si la base no entrega la clave, o entrega algo que no es una clave, no hay cifrador', async () => {
    await assert.rejects(
      cifradorDeLaPrestadora(conexionCon({ clave_publica_del_respaldo: { error: { message: 'sin permiso' } } })),
      /no tiene clave/,
    );
    await assert.rejects(
      cifradorDeLaPrestadora(conexionCon({ clave_publica_del_respaldo: { data: 'texto' } })),
      /no tiene clave/,
    );
  });

  it('con la clave guardada cifra con ella, y no fabrica otra', async () => {
    const propia = await generateIdentity();
    const conexion = conexionCon({ clave_publica_del_respaldo: { data: await identityToRecipient(propia) } });
    const cifrar = await cifradorDeLaPrestadora(conexion);
    const cuerpo = await cifrar(Buffer.from('datos de mentira'));
    assert.equal(cuerpo.includes(Buffer.from('datos de mentira')), false);
    assert.equal(conexion.llamadas.some((l) => l.nombre === 'guardar_la_clave_del_respaldo'), false);

    const abre = new Decrypter();
    abre.addIdentity(propia);
    assert.equal(await abre.decrypt(new Uint8Array(cuerpo), 'text'), 'datos de mentira');

    const noAbre = new Decrypter();
    noAbre.addIdentity(await generateIdentity());
    await assert.rejects(noAbre.decrypt(new Uint8Array(cuerpo)));
  });

  it('sin clave guardada fabrica una, y cifra con la que la base dice que quedó', async () => {
    const yaGuardada = await generateIdentity();
    let entregada;
    const conexion = conexionCon({
      clave_publica_del_respaldo: { data: null },
      // Otro respaldo guardó la suya primero: la base devuelve ésa.
      guardar_la_clave_del_respaldo: async (a) => { entregada = a; return { data: await identityToRecipient(yaGuardada) }; },
    });
    const cifrar = await cifradorDeLaPrestadora(conexion);
    assert.match(entregada.p_publica, /^age1/);
    assert.match(entregada.p_privada, /^AGE-SECRET-KEY-1/);

    const abre = new Decrypter();
    abre.addIdentity(yaGuardada);
    assert.equal(await abre.decrypt(new Uint8Array(await cifrar(Buffer.from('x'))), 'text'), 'x');
  });

  it('si la base no guarda la clave, no hay cifrador', async () => {
    const conexion = conexionCon({
      clave_publica_del_respaldo: { data: null },
      guardar_la_clave_del_respaldo: { error: { message: 'mal formada' } },
    });
    await assert.rejects(cifradorDeLaPrestadora(conexion), /no tiene clave/);
  });

  it('cifra con una clave dada, para la prueba de restauración', async () => {
    const propia = await generateIdentity();
    const cuerpo = await cifradorConLaClave(await identityToRecipient(propia))(Buffer.from('y'));
    const abre = new Decrypter();
    abre.addIdentity(propia);
    assert.equal(await abre.decrypt(new Uint8Array(cuerpo), 'text'), 'y');
  });

  it('la mitad que abre sale de la base, y si no está o no es una clave, falla', async () => {
    const propia = await generateIdentity();
    assert.equal(await clavePrivadaDeLaPrestadora(conexionCon({ clave_privada_del_respaldo: { data: propia } })), propia);
    await assert.rejects(clavePrivadaDeLaPrestadora(conexionCon({ clave_privada_del_respaldo: { data: null } })), /no tiene clave guardada/);
    await assert.rejects(clavePrivadaDeLaPrestadora(conexionCon({ clave_privada_del_respaldo: { error: { message: 'x' } } })), /no entregó/);
  });
});
