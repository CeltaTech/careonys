// El enlace temporal de un archivo privado, y el de la foto del Asistente.
//
// Se prueba con un depósito de mentira que anota qué se pidió firmar, en qué depósito y por cuánto
// tiempo, y contesta lo que la prueba le prepara.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SEGUNDOS_DEL_ENLACE,
  SEGUNDOS_DEL_ENLACE_DE_LA_FOTO,
  conLaFotoDelAsistente,
  enlaceDeLaFotoDelAsistente,
  enlaceTemporal,
} from '../enlaceTemporal.js';

const RUTA = '11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/perfil';

function depositoDeMentira({ contestar = (ruta) => ({ data: { signedUrl: `https://enlace.test/${ruta}?firma` }, error: null }) } = {}) {
  const pedidos = [];
  return {
    pedidos,
    storage: {
      from(deposito) {
        return {
          async createSignedUrl(ruta, segundos) {
            pedidos.push({ deposito, ruta, segundos });
            return contestar(ruta);
          },
        };
      },
    },
  };
}

function enSilencio(hacer) {
  const original = console.error;
  console.error = () => {};
  return Promise.resolve(hacer()).finally(() => {
    console.error = original;
  });
}

test('el enlace se pide al depósito con la ruta y dura lo que se indica', async () => {
  const db = depositoDeMentira();
  assert.equal(await enlaceTemporal(db, 'un-deposito', 'a/b.pdf'), 'https://enlace.test/a/b.pdf?firma');
  assert.deepEqual(db.pedidos, [{ deposito: 'un-deposito', ruta: 'a/b.pdf', segundos: SEGUNDOS_DEL_ENLACE }]);
});

test('sin ruta no se pide nada', async () => {
  const db = depositoDeMentira();
  assert.equal(await enlaceTemporal(db, 'un-deposito', null), null);
  assert.equal(await enlaceTemporal(db, 'un-deposito', ''), null);
  assert.equal(db.pedidos.length, 0);
});

test('si el depósito no deja verlo, es nulo y el texto del error no sale', async () => {
  const db = depositoDeMentira({ contestar: () => ({ data: null, error: { message: 'Object not found en storage.objects' } }) });
  const enlace = await enSilencio(() => enlaceTemporal(db, 'un-deposito', 'a/b.pdf'));
  assert.equal(enlace, null);
});

test('si el depósito lanza, es nulo y no lanza', async () => {
  const db = depositoDeMentira({ contestar: () => { throw new Error('se cortó la conexión'); } });
  const enlace = await enSilencio(() => enlaceTemporal(db, 'un-deposito', 'a/b.pdf'));
  assert.equal(enlace, null);
});

test('la foto del Asistente se firma en el depósito de fotos de identidad', async () => {
  const db = depositoDeMentira();
  assert.equal(await enlaceDeLaFotoDelAsistente(db, RUTA), `https://enlace.test/${RUTA}?firma`);
  assert.deepEqual(db.pedidos, [{ deposito: 'fotos-identidad', ruta: RUTA, segundos: SEGUNDOS_DEL_ENLACE_DE_LA_FOTO }]);
});

test('una foto guardada como dirección completa se devuelve como está', async () => {
  const db = depositoDeMentira();
  assert.equal(await enlaceDeLaFotoDelAsistente(db, 'https://fotos.test/ana.jpg'), 'https://fotos.test/ana.jpg');
  assert.equal(await enlaceDeLaFotoDelAsistente(db, 'http://fotos.test/ana.jpg'), 'http://fotos.test/ana.jpg');
  assert.equal(db.pedidos.length, 0);
});

test('sin foto, nulo', async () => {
  const db = depositoDeMentira();
  assert.equal(await enlaceDeLaFotoDelAsistente(db, null), null);
  assert.equal(await enlaceDeLaFotoDelAsistente(db, '   '), null);
  assert.equal(db.pedidos.length, 0);
});

test('una foto que no se puede firmar sale nula, nunca como ruta', async () => {
  const db = depositoDeMentira({ contestar: () => ({ data: null, error: { message: 'permission denied' } }) });
  const enlace = await enSilencio(() => enlaceDeLaFotoDelAsistente(db, RUTA));
  assert.equal(enlace, null);
});

test('el Asistente sale con el enlace en lugar de la ruta, y sin tocar lo demás', async () => {
  const db = depositoDeMentira();
  const asistente = { id: 'a1', nombre: 'Ana Pérez', foto_url: RUTA };
  assert.deepEqual(await conLaFotoDelAsistente(db, asistente), {
    id: 'a1', nombre: 'Ana Pérez', foto_url: `https://enlace.test/${RUTA}?firma`,
  });
  assert.equal(asistente.foto_url, RUTA);
});

test('sin Asistente, o sin la columna de la foto, sale como vino', async () => {
  const db = depositoDeMentira();
  assert.equal(await conLaFotoDelAsistente(db, null), null);
  assert.deepEqual(await conLaFotoDelAsistente(db, { id: 'a1', nombre: 'Ana' }), { id: 'a1', nombre: 'Ana' });
  assert.equal(db.pedidos.length, 0);
});
