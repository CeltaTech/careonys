// ---------------------------------------------------------------------------
// verificar_identidad.mjs — el guardarraíl de la Etapa 0.5
//
// Uso, desde la raíz del repo:
//   node scripts/verificar_identidad.mjs
//
// Comprueba cuatro cosas y devuelve código de salida 1 si alguna falla:
//
//   1. SINCRONÍA — los archivos que existen repetidos en varias carpetas son
//      idénticos byte a byte a su original. Si alguien edita una sola copia,
//      esto lo caza. La lista de cuáles son está en copias_entre_apps.mjs.
//
//   2. LITERAL — el nombre del producto no aparece escrito a mano en ninguna
//      parte del código. Es lo importante: sin esto, cambiar el nombre vuelve a
//      ser una cacería por todo el repo. El 2026-07-24 había 12 hardcodes
//      documentados; el 2026-07-27, sin que nadie los agregara a propósito, eran
//      más de 30. Una lista escrita a mano se desactualiza sola; un chequeo que
//      falla el build, no.
//
//   3. ARCHIVOS DE MARCA — en marca/archivos/ están todos los que hacen falta y
//      cada imagen tiene la medida que pide el lugar donde se usa. La lista está
//      en archivos_de_marca.mjs.
//
//   4. COLOR — el color de la marca no aparece escrito a mano: sale de
//      identidadProducto.js. Es lo mismo que el literal, aplicado al color.
//
// QUÉ NO REVISA, a propósito:
//   - Archivos .md — la documentación nombra al producto y está bien que lo haga.
//   - Líneas que son solo comentario (//, *, --, #) — un comentario que explica
//     algo nombrando al producto se lee mejor así y no llega a ninguna pantalla.
//     Es una heurística por línea, no un parser: un comentario de bloque cuyo
//     texto arranque en la misma línea del código no se saltea.
//   - Los directorios de la lista DIRECTORIOS_IGNORADOS (dependencias, builds,
//     material que no se despliega).
//
// Cuando este script falla legítimamente porque un archivo nuevo tiene que
// nombrar al producto, la respuesta correcta casi siempre es usar el marcador
// {{producto}}, no agregar el archivo a ARCHIVOS_PERMITIDOS.
// ---------------------------------------------------------------------------

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { GRUPOS, TODAS_LAS_RUTAS, copiasDespegadas } from './copias_entre_apps.mjs';
import { problemasDeLosArchivosDeMarca } from './archivos_de_marca.mjs';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');

// El literal a perseguir sale de la config, no está escrito acá: si mañana el
// producto se llama distinto, este script persigue el nombre nuevo sin tocarlo.
const { IDENTIDAD } = await import(
  new URL('../backend/src/config/identidadProducto.js', import.meta.url)
);
const LITERALES = [...new Set([IDENTIDAD.nombre, IDENTIDAD.nombreCorto, IDENTIDAD.codigo])]
  .filter(Boolean)
  .map((valor) => valor.toLowerCase());

const DIRECTORIOS_IGNORADOS = new Set([
  'node_modules',
  '.git',
  '.github',        // nombres de servicio de infraestructura (Railway), no texto de producto
  '.claude',
  '.playwright-mcp',
  '.wrangler',      // estado local de la CLI de Cloudflare — guarda el nombre del proyecto de Pages
  '.temp',          // ídem, pero de la CLI de Supabase (supabase/.temp) — está en .gitignore
  'dist',
  'build',
  'coverage',
  'docs',
  'marca',          // los originales de la marca y el material de diseño recibido
  'No hacer commit',
]);

const EXTENSIONES_REVISADAS = new Set([
  '.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx',
  '.html', '.json', '.css', '.sql', '.yml', '.yaml',
]);

// Única lista blanca. Que sea corta es la señal de que la etapa está bien hecha.
const ARCHIVOS_PERMITIDOS = new Set([
  ...TODAS_LAS_RUTAS,
  'scripts/verificar_identidad.mjs',
  'scripts/sincronizar_copias.mjs',
  'scripts/copias_entre_apps.mjs',
  'scripts/archivos_de_marca.mjs',
  // El código con el que CeltaTech conoce al producto. Es nombre guardado, no marca: no cambia
  // cuando cambia la marca, y éste es el único archivo del código que lo escribe.
  'backend/src/config/codigoEnCeltaTech.js',
]);

const INICIOS_DE_COMENTARIO = ['//', '*', '/*', '--', '#'];

function esLineaDeComentario(linea) {
  const limpia = linea.trimStart();
  return INICIOS_DE_COMENTARIO.some((inicio) => limpia.startsWith(inicio));
}

// Las migraciones tienen escritas claves de función que arrancan con el código
// del producto en CeltaTech —`careonys.algo.algo`—, y una migración aplicada no
// se edita nunca. Este chequeo las deja pasar, también cuando la migración arma
// la clave por partes (`'careonys.' || modalidad`) o la describe con una
// expresión (`'^careonys(\.[a-z_]+)'`): lo que persigue es la marca visible en
// una pantalla, no un identificador guardado. En el código de JavaScript la clave
// sale de backend/src/config/codigoEnCeltaTech.js y no se escribe a mano.
const CLAVE_DE_ENTITLEMENT = new RegExp(`\\b${IDENTIDAD.codigo}(?=\\.|\\(\\\\\\.)`, 'gi');

// El dominio sobre el que se le habla al servicio de acceso. No existe ni puede
// existir, no llega a ninguna pantalla y no se cambia nunca: cambiarlo es perder
// todas las cuentas, porque el servicio de acceso deja de encontrarlas
// (`backend/src/config/direccionDeAcceso.js`). Es de lo que se guarda para siempre,
// como las claves de arriba, y por eso se deja pasar. La siembra lo arma en SQL
// porque de ese lado no se puede importar el archivo donde esa forma se decide.
const DOMINIO_DEL_ACCESO = new RegExp(`acceso\\.${IDENTIDAD.nombre}\\.invalid`, 'gi');

function sinClavesDeEntitlement(linea, rutaRelativa) {
  const sinDominio = linea.replace(DOMINIO_DEL_ACCESO, '');
  if (extname(rutaRelativa) !== '.sql') return sinDominio;
  return sinDominio.replace(CLAVE_DE_ENTITLEMENT, '');
}

function* recorrer(directorio) {
  for (const entrada of readdirSync(directorio)) {
    if (DIRECTORIOS_IGNORADOS.has(entrada)) continue;
    const ruta = join(directorio, entrada);
    if (statSync(ruta).isDirectory()) {
      yield* recorrer(ruta);
    } else if (EXTENSIONES_REVISADAS.has(extname(entrada))) {
      yield ruta;
    }
  }
}

// --- 1. Sincronía de los archivos repetidos --------------------------------

// Primero que estén los originales de la marca: si falta uno, comparar sus copias no dice nada.
const problemasDeMarca = problemasDeLosArchivosDeMarca();
const fallasSincronia = problemasDeMarca.length > 0 ? [] : copiasDespegadas();

// --- 2 y 4. El literal y el color escritos a mano ------------------------------------------

const fallasLiteral = [];
const fallasColor = [];
const COLOR_DE_MARCA = IDENTIDAD.colorPrimario.toLowerCase();
for (const rutaAbsoluta of recorrer(RAIZ)) {
  const rutaRelativa = relative(RAIZ, rutaAbsoluta).split(sep).join('/');
  if (ARCHIVOS_PERMITIDOS.has(rutaRelativa)) continue;

  const lineas = readFileSync(rutaAbsoluta, 'utf8').split(/\r?\n/);
  lineas.forEach((linea, indice) => {
    if (esLineaDeComentario(linea)) return;
    if (linea.toLowerCase().includes(COLOR_DE_MARCA)) {
      fallasColor.push({ ruta: rutaRelativa, numero: indice + 1, texto: linea.trim() });
    }
    const enMinuscula = sinClavesDeEntitlement(linea, rutaRelativa).toLowerCase();
    if (LITERALES.some((literal) => enMinuscula.includes(literal))) {
      fallasLiteral.push({ ruta: rutaRelativa, numero: indice + 1, texto: linea.trim() });
    }
  });
}

// --- Informe ----------------------------------------------------------------

if (problemasDeMarca.length > 0) {
  console.error('\n✗ La marca está incompleta:\n');
  for (const problema of problemasDeMarca) console.error(`    ${problema}`);
}

if (fallasColor.length > 0) {
  console.error('\n✗ El color de la marca está escrito a mano:\n');
  for (const falla of fallasColor) console.error(`    ${falla.ruta}:${falla.numero}  ${falla.texto.slice(0, 110)}`);
  console.error('\n  Usar IDENTIDAD.colorPrimario, o el marcador {{colorPrimario}} en un .html.\n');
}

if (fallasSincronia.length > 0) {
  console.error('\n✗ Hay copias que no coinciden con su original:\n');
  for (const falla of fallasSincronia) {
    console.error(`    ${falla.copia}`);
    console.error(`      (${falla.que} — el original es ${falla.original})`);
  }
  console.error('\n  Se edita siempre el original y después se corre:');
  console.error('    node scripts/sincronizar_copias.mjs\n');
}

if (fallasLiteral.length > 0) {
  console.error(`\n✗ El nombre del producto está escrito a mano en ${fallasLiteral.length} lugar(es):\n`);
  let archivoAnterior = null;
  for (const falla of fallasLiteral) {
    if (falla.ruta !== archivoAnterior) {
      console.error(`  ${falla.ruta}`);
      archivoAnterior = falla.ruta;
    }
    const recorte = falla.texto.length > 110 ? `${falla.texto.slice(0, 110)}…` : falla.texto;
    console.error(`    ${String(falla.numero).padStart(5)}  ${recorte}`);
  }
  console.error('\n  Usar el marcador {{producto}} (o {{productoCorto}} / {{dominio}}) y dejar que');
  console.error('  identidadProducto.js lo resuelva. Ver celtatech/docs/PLAN_SEPARACION_CELTATECH.md, Etapa 0.5.\n');
}

if ([problemasDeMarca, fallasSincronia, fallasLiteral, fallasColor].every((f) => f.length === 0)) {
  // El número se cuenta, no se escribe: agregar un grupo a copias_entre_apps.mjs no tiene que
  // obligar a acordarse de corregir este cartel.
  const cuantasCopias = GRUPOS.reduce((total, g) => total + g.copias.length, 0);
  console.log(
    `✓ ${cuantasCopias} copias sincronizadas (${GRUPOS.length} grupos), la marca completa, y ningún nombre ni color del producto escrito a mano.`
  );
  process.exit(0);
}

process.exit(1);
