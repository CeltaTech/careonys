/**
 * La frontera de la pieza del pago a los Asistentes, en el backend y en el Panel.
 *
 * La pieza tiene que poder salir algún día como software aparte, que hable con el producto por API.
 * Para eso no puede depender de nada del producto por dentro. Esta prueba falla si:
 * - un archivo de la pieza del backend importa algo de afuera de su carpeta;
 * - un archivo de la pieza del Panel importa algo de afuera sin pasar por su puente;
 * - un archivo de la pieza (salvo el puente del Panel) escribe el nombre de una tabla del producto;
 * - el producto entra a la pieza por otro archivo que no sea su entrada.
 *
 * Corre con las pruebas del backend, así que también corre antes de cada publicación del backend.
 * Las pruebas de la propia pieza quedan afuera: arman la cadena entera a propósito.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const MIGRACIONES = path.join(RAIZ, 'supabase', 'migrations');

const BACKEND = path.join(RAIZ, 'backend', 'src');
const PIEZA_BACKEND = path.join(BACKEND, 'pagoAsistentes');
const ENTRADA_BACKEND = path.join(PIEZA_BACKEND, 'index.js');

const PANEL = path.join(RAIZ, 'panel', 'src');
const PIEZA_PANEL = path.join(PANEL, 'pagoAsistentes');
const ENTRADA_PANEL = path.join(PIEZA_PANEL, 'index.js');
const PUENTE_PANEL = path.join(PIEZA_PANEL, 'producto.js');

// Las únicas tablas que la pieza puede nombrar: las suyas.
const TABLAS_DE_LA_PIEZA = new Set([
  'conceptos_liquidacion',
  'configuracion_pago_asistentes',
  'escalas_legales',
  'liquidaciones_asistente',
  'liquidaciones_asistente_items',
  'datos_bancarios_asistente',
  'frecuencia_pago_asistente',
  'tipos_de_cambio_del_resumen_de_pago',
]);

const ES_CODIGO = /\.(js|jsx|mjs)$/;
// Lo que guarda accesos no se abre nunca, ni para revisar sus importaciones.
const NO_SE_ABRE = /^(no[ _]?commit|no hacer commit|no pushear|referencianohacercommit|node_modules|credencial|seed)/i;

function archivosDe(carpeta, { sinPruebas = false } = {}) {
  return fs.readdirSync(carpeta, { withFileTypes: true }).flatMap((entrada) => {
    if (NO_SE_ABRE.test(entrada.name) || entrada.name.startsWith('.env')) return [];
    if (sinPruebas && entrada.isDirectory() && entrada.name === '__tests__') return [];
    const ruta = path.join(carpeta, entrada.name);
    if (entrada.isDirectory()) return archivosDe(ruta, { sinPruebas });
    return ES_CODIGO.test(entrada.name) ? [ruta] : [];
  });
}

function importacionesDe(texto) {
  const encontradas = [];
  for (const patron of [
    /\bfrom\s+['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /^\s*import\s+['"]([^'"]+)['"]/gm,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ]) {
    for (const coincidencia of texto.matchAll(patron)) encontradas.push(coincidencia[1]);
  }
  return encontradas;
}

const adentroDe = (carpeta, ruta) => ruta === carpeta || ruta.startsWith(carpeta + path.sep);

// Las tablas del producto salen de las migraciones: todas las creadas o renombradas, menos las de la pieza.
function tablasDelProducto() {
  const tablas = new Set();
  for (const nombre of fs.readdirSync(MIGRACIONES).filter((n) => n.endsWith('.sql'))) {
    const sql = fs.readFileSync(path.join(MIGRACIONES, nombre), 'utf8');
    for (const patron of [
      /create\s+table\s+(?:if\s+not\s+exists\s+)?(?:"?\w+"?\.)?"?(\w+)"?/gi,
      /rename\s+to\s+"?(\w+)"?/gi,
    ]) {
      for (const coincidencia of sql.matchAll(patron)) tablas.add(coincidencia[1].toLowerCase());
    }
  }
  for (const propia of TABLAS_DE_LA_PIEZA) tablas.delete(propia);
  return tablas;
}

// Una tabla se nombra cuando aparece sola entre comillas, o como parte de una dirección de la base.
function tablasNombradas(texto, tablas) {
  const nombradas = new Set();
  for (const coincidencia of texto.matchAll(/(['"`])([a-z_][a-z0-9_]*)\1/g)) {
    if (tablas.has(coincidencia[2])) nombradas.add(coincidencia[2]);
  }
  for (const coincidencia of texto.matchAll(/\/rest\/v1\/([a-z_][a-z0-9_]*)/g)) {
    if (tablas.has(coincidencia[1])) nombradas.add(coincidencia[1]);
  }
  return [...nombradas];
}

function importacionesHaciaAfuera(archivos, carpeta, { salvo = null } = {}) {
  const fuera = [];
  for (const archivo of archivos) {
    if (archivo === salvo) continue;
    for (const destino of importacionesDe(fs.readFileSync(archivo, 'utf8'))) {
      if (!destino.startsWith('.')) continue;
      if (!adentroDe(carpeta, path.resolve(path.dirname(archivo), destino))) {
        fuera.push(`${path.relative(RAIZ, archivo)} → ${destino}`);
      }
    }
  }
  return fuera;
}

function entradasPorOtraPuerta(archivos, pieza, entrada) {
  const porOtraPuerta = [];
  for (const archivo of archivos) {
    if (adentroDe(pieza, archivo)) continue;
    for (const destino of importacionesDe(fs.readFileSync(archivo, 'utf8'))) {
      if (!destino.startsWith('.')) continue;
      const resuelto = path.resolve(path.dirname(archivo), destino);
      if (adentroDe(pieza, resuelto) && resuelto !== entrada) {
        porOtraPuerta.push(`${path.relative(RAIZ, archivo)} → ${destino}`);
      }
    }
  }
  return porOtraPuerta;
}

const TABLAS = tablasDelProducto();

test('las migraciones dan una lista de tablas del producto que se puede usar', () => {
  assert.ok(TABLAS.size > 100, `se esperaban más de 100 tablas del producto y salieron ${TABLAS.size}`);
  assert.ok(TABLAS.has('asistentes'));
  assert.ok(!TABLAS.has('liquidaciones_asistente'));
});

test('la pieza del backend tiene su entrada e importa sólo de su carpeta o de paquetes', () => {
  assert.ok(fs.existsSync(ENTRADA_BACKEND));
  assert.deepEqual(importacionesHaciaAfuera(archivosDe(PIEZA_BACKEND, { sinPruebas: true }), PIEZA_BACKEND), []);
});

test('la pieza del Panel tiene su entrada y su puente, y fuera del puente importa sólo de su carpeta', () => {
  assert.ok(fs.existsSync(ENTRADA_PANEL));
  assert.ok(fs.existsSync(PUENTE_PANEL));
  assert.deepEqual(
    importacionesHaciaAfuera(archivosDe(PIEZA_PANEL, { sinPruebas: true }), PIEZA_PANEL, { salvo: PUENTE_PANEL }),
    [],
  );
});

test('ningún archivo de la pieza nombra una tabla del producto', () => {
  const archivos = [
    ...archivosDe(PIEZA_BACKEND, { sinPruebas: true }),
    ...archivosDe(PIEZA_PANEL, { sinPruebas: true }).filter((archivo) => archivo !== PUENTE_PANEL),
  ];
  const nombradas = archivos.flatMap((archivo) =>
    tablasNombradas(fs.readFileSync(archivo, 'utf8'), TABLAS).map((tabla) => `${path.relative(RAIZ, archivo)} → ${tabla}`),
  );
  assert.deepEqual(nombradas, []);
});

test('el producto entra a la pieza sólo por su entrada', () => {
  assert.deepEqual(entradasPorOtraPuerta(archivosDe(BACKEND, { sinPruebas: true }), PIEZA_BACKEND, ENTRADA_BACKEND), []);
  assert.deepEqual(entradasPorOtraPuerta(archivosDe(PANEL, { sinPruebas: true }), PIEZA_PANEL, ENTRADA_PANEL), []);
});
