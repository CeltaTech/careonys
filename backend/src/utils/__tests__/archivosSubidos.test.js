import test from 'node:test';
import assert from 'node:assert/strict';

import { carpetaDeDocumentos, elContenidoEsDelTipo, extensionDeArchivo, rutaDeDocumentoNuevo } from '../archivosSubidos.js';

const PRESTADORA = '11111111-1111-1111-1111-111111111111';
const ASISTENTE = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

test('extensionDeArchivo', async (t) => {
  await t.test('conoce los tipos que aceptan las rutas de subida', () => {
    assert.equal(extensionDeArchivo('application/pdf'), 'pdf');
    assert.equal(extensionDeArchivo('image/png'), 'png');
    assert.equal(extensionDeArchivo('image/jpeg'), 'jpg');
    assert.equal(extensionDeArchivo('image/webp'), 'webp');
    assert.equal(extensionDeArchivo('image/heic'), 'heic');
  });

  // Las rutas ya filtran el tipo antes de llegar acá, así que este caso no debería ocurrir.
  // Si ocurriera, la extensión no puede quedar vacía: un archivo sin extensión en el depósito
  // no se abre en ningún lado.
  await t.test('ante un tipo desconocido no devuelve vacío', () => {
    assert.equal(extensionDeArchivo('application/octet-stream'), 'jpg');
    assert.equal(extensionDeArchivo(undefined), 'jpg');
  });
});

test('rutaDeDocumentoNuevo', async (t) => {
  await t.test('empieza por la Prestadora y sigue por el Asistente', () => {
    const ruta = rutaDeDocumentoNuevo(PRESTADORA, ASISTENTE, 'pdf');
    assert.ok(ruta.startsWith(`${PRESTADORA}/${ASISTENTE}/`));
    assert.ok(ruta.endsWith('.pdf'));
  });

  await t.test('dos subidas no pisan el mismo nombre', () => {
    assert.notEqual(rutaDeDocumentoNuevo(PRESTADORA, ASISTENTE, 'pdf'), rutaDeDocumentoNuevo(PRESTADORA, ASISTENTE, 'pdf'));
  });

  // Las políticas del depósito leen la Prestadora y el Legajo de las dos primeras carpetas: si
  // se despegan, el Asistente sube un archivo que después no puede volver a mirar.
  await t.test('es la carpeta del Legajo y un nombre de archivo, nada más', () => {
    const ruta = rutaDeDocumentoNuevo(PRESTADORA, ASISTENTE, 'png');
    assert.ok(ruta.startsWith(carpetaDeDocumentos(PRESTADORA, ASISTENTE)));
    assert.equal(ruta.split('/').length, 3);
  });
});

test('elContenidoEsDelTipo', async (t) => {
  const PDF = Buffer.from('%PDF-1.4\n');
  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
  const PAGINA = Buffer.from('<!doctype html><script>alert(1)</script>');

  await t.test('acepta el archivo cuyo contenido es el que declara', () => {
    assert.equal(elContenidoEsDelTipo('application/pdf', PDF), true);
    assert.equal(elContenidoEsDelTipo('image/png', PNG), true);
    assert.equal(elContenidoEsDelTipo('image/jpeg', JPEG), true);
    assert.equal(elContenidoEsDelTipo('image/webp', Buffer.from('RIFF0000WEBPVP8 ')), true);
  });

  await t.test('rechaza una página web que se presenta como documento o como imagen', () => {
    for (const tipo of ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/heic', 'image/gif', 'application/msword']) {
      assert.equal(elContenidoEsDelTipo(tipo, PAGINA), false, tipo);
    }
  });

  await t.test('rechaza un tipo por otro, un archivo vacío y un tipo que no conoce', () => {
    assert.equal(elContenidoEsDelTipo('image/png', JPEG), false);
    assert.equal(elContenidoEsDelTipo('application/pdf', Buffer.alloc(0)), false);
    assert.equal(elContenidoEsDelTipo('application/pdf', undefined), false);
    assert.equal(elContenidoEsDelTipo('text/html', PAGINA), false);
    assert.equal(elContenidoEsDelTipo('constructor', PDF), false);
  });
});
