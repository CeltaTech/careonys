// Publica a CeltaTech la lista de funciones que Careonys sabe hacer.
//
// CeltaTech arma sus planes con esta lista, sin saber qué hace cada función por dentro
// (`celtatech/docs/MODELO_COMERCIAL_CELTATECH.md`, «Quién declara qué»). El envío es
// `PUT /v1/productos/careonys/entitlements`, con el pase de producto como en la consulta de
// funciones del mismo contrato.
//
// Se corre desde la raíz del producto, cada vez que cambia la lista de funciones de la base:
//   node --env-file=<archivo de variables> scripts/publicar_catalogo_de_funciones.mjs
// y para ver qué se mandaría, sin mandar nada:
//   node --env-file=<archivo de variables> scripts/publicar_catalogo_de_funciones.mjs --en-seco
//
// Lo que necesita, en variables de entorno:
//   - las de la base que ya usa el backend (la lista se lee con la cuenta automática de la lista,
//     que sólo lee listas: nunca con una llave que alcance a todas las Prestadoras);
//   - CELTATECH_API_URL, la dirección de la API de CeltaTech, sin el `/v1`;
//   - CELTATECH_TOKEN_DE_PRODUCTO, el pase de producto que entrega CeltaTech. No hace falta en seco.
//
// La base dice `funcion` y el contrato dice `feature`: se traduce acá, al armar el envío, y en
// ningún otro lado.
import { fileURLToPath } from 'node:url';
import { CODIGO_EN_CELTATECH } from '../backend/src/config/codigoEnCeltaTech.js';

const PRODUCTO = CODIGO_EN_CELTATECH;
const TIPO_DEL_CONTRATO = { funcion: 'feature', limite: 'limite' };
const IDIOMAS = ['es-AR', 'en', 'pt-BR'];

/** Lee la lista de funciones de la base, en su orden. */
export async function leerElCatalogo() {
  const BACKEND = new URL('../backend/src/', import.meta.url).href;
  const { sinPrestadora } = await import(`${BACKEND}db/connection.js`);
  const { data, error } = await sinPrestadora('publicar el catálogo de funciones')
    .from('catalogo_de_funciones')
    .select('clave, tipo, modo, unidad, necesita, descripcion, orden')
    .order('orden');
  if (error) throw new Error(`No se pudo leer la lista de funciones: ${error.message}`);
  return data ?? [];
}

/**
 * Arma el envío con la forma del contrato: una entrada por clave, con su tipo, unidad,
 * descripción en los tres idiomas, modo y lo que necesita. Falla si una fila no se puede publicar,
 * para no mandar a CeltaTech una lista a medias.
 */
export function armarElEnvio(filas) {
  if (!Array.isArray(filas) || filas.length === 0) throw new Error('La lista de funciones está vacía');
  const entitlements = {};
  for (const fila of filas) {
    const tipo = TIPO_DEL_CONTRATO[fila.tipo];
    if (!tipo) throw new Error(`La función ${fila.clave} tiene un tipo que el contrato no conoce: ${fila.tipo}`);
    const descripcion = {};
    for (const idioma of IDIOMAS) {
      const textoDelIdioma = fila.descripcion?.[idioma];
      if (typeof textoDelIdioma !== 'string' || !textoDelIdioma.trim()) {
        throw new Error(`La función ${fila.clave} no tiene descripción en ${idioma}`);
      }
      descripcion[idioma] = textoDelIdioma;
    }
    entitlements[fila.clave] = {
      tipo,
      unidad: fila.unidad ?? null,
      descripcion,
      modo: fila.modo ?? null,
      necesita: Array.isArray(fila.necesita) ? fila.necesita : [],
    };
  }
  return { producto: PRODUCTO, entitlements };
}

/** Hace el envío. `pedir` es `fetch`; las pruebas pasan el suyo. */
export async function publicar(envio, { direccion, pase, pedir = fetch }) {
  if (!direccion) throw new Error('Falta CELTATECH_API_URL');
  if (!pase) throw new Error('Falta CELTATECH_TOKEN_DE_PRODUCTO');
  const destino = `${direccion.replace(/\/+$/, '')}/v1/productos/${PRODUCTO}/entitlements`;
  const respuesta = await pedir(destino, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pase}` },
    body: JSON.stringify(envio),
  });
  if (!respuesta.ok) throw new Error(`CeltaTech no aceptó la lista: contestó ${respuesta.status}`);
  return { destino, estado: respuesta.status };
}

async function principal() {
  const enSeco = process.argv.includes('--en-seco');
  const envio = armarElEnvio(await leerElCatalogo());
  const cantidad = Object.keys(envio.entitlements).length;

  if (enSeco) {
    console.log(`En seco: no se manda nada. Se mandarían ${cantidad} funciones a PUT /v1/productos/${PRODUCTO}/entitlements:`);
    console.log(JSON.stringify(envio, null, 2));
    return;
  }

  const { destino, estado } = await publicar(envio, {
    direccion: process.env.CELTATECH_API_URL,
    pase: process.env.CELTATECH_TOKEN_DE_PRODUCTO,
  });
  console.log(`Publicadas ${cantidad} funciones en ${destino} (respuesta ${estado}).`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  principal().then(
    () => process.exit(0),
    (error) => {
      console.error(error.message);
      process.exit(1);
    },
  );
}
