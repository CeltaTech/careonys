/**
 * Abre un respaldo de una Prestadora y lo revisa.
 *
 * LA CLAVE SALE DE LA BASE. Lo corre quien tiene cargado el entorno del servidor. La clave para
 * abrir el respaldo la entrega la base a la cuenta de la copia de respaldo de esa Prestadora, y
 * sólo la de esa Prestadora. El programa nunca la imprime.
 *
 * DOS USOS.
 *
 *   Los datos, el respaldo más nuevo de una Prestadora, bajado del depósito principal (R2) con las
 *   variables R2_* del respaldo cargadas en el entorno:
 *
 *     node scripts/abrir_respaldo.mjs --prestadora <id>
 *
 *   O un archivo ya bajado a mano, de R2 o de B2:
 *
 *     node scripts/abrir_respaldo.mjs --prestadora <id> --archivo <respaldo .json.gz.age>
 *
 *   Revisa que sea de esa Prestadora, que no traiga ninguna fila de otra y que traiga filas, y
 *   muestra cuántas filas hay por tabla. Con `--salida <archivo.json>` además deja el contenido
 *   abierto en ese archivo, que es lo que se usa para restaurar.
 *
 *   Un archivo de la copia de los archivos (`archivos/...`), que también sube cifrado:
 *
 *     node scripts/abrir_respaldo.mjs --prestadora <id> --copia si --archivo <archivo bajado> --salida <archivo abierto>
 *
 * NO IMPRIME NINGÚN DATO DE NADIE. Nombres de tabla y cantidades. Nunca una fila ni una clave.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { S3Client, ListObjectsV2Command, GetObjectCommand } from '@aws-sdk/client-s3';
import { elegirElUltimoRespaldo, revisarElRespaldo } from '../src/utils/comprobacionDeRestauracion.js';
import { descifrarElArchivo } from '../src/utils/restauracionDelRespaldo.js';
import { clavePrivadaDeLaPrestadora } from '../src/utils/cifradoDeLosRespaldos.js';
import { enLaPrestadora } from '../src/db/connection.js';

const PRESTADORA = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function opciones(argumentos) {
  const salida = {};
  for (let i = 0; i < argumentos.length; i += 2) {
    const nombre = argumentos[i];
    if (!nombre.startsWith('--') || argumentos[i + 1] === undefined) throw new Error(`Opción mal escrita: ${nombre}`);
    salida[nombre.slice(2)] = argumentos[i + 1];
  }
  return salida;
}

function requireEnv(nombre) {
  const valor = process.env[nombre];
  if (!valor) throw new Error(`Falta la variable de entorno ${nombre}`);
  return valor;
}

async function bajarElUltimo(prestadora) {
  const cliente = new S3Client({
    endpoint: requireEnv('R2_ENDPOINT'),
    region: 'auto',
    credentials: { accessKeyId: requireEnv('R2_ACCESS_KEY_ID'), secretAccessKey: requireEnv('R2_SECRET_ACCESS_KEY') },
  });
  const bucket = requireEnv('R2_BUCKET');
  const claves = [];
  let siguiente;
  do {
    const r = await cliente.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: `datos/${prestadora}/`, ContinuationToken: siguiente }));
    for (const o of r.Contents ?? []) claves.push(o.Key);
    siguiente = r.IsTruncated ? r.NextContinuationToken : undefined;
  } while (siguiente);
  const clave = elegirElUltimoRespaldo(claves);
  const objeto = await cliente.send(new GetObjectCommand({ Bucket: bucket, Key: clave }));
  console.log(`Respaldo: ${clave.slice(clave.lastIndexOf('/') + 1)}`);
  return Buffer.from(await objeto.Body.transformToByteArray());
}

async function main() {
  const o = opciones(process.argv.slice(2));
  if (!PRESTADORA.test(o.prestadora ?? '')) throw new Error('Falta --prestadora, con el identificador de la Prestadora.');
  const copia = o.copia === 'si';
  if (copia && !(o.archivo && o.salida)) throw new Error('Para un archivo de la copia, faltan --archivo y --salida.');

  const privada = await enLaPrestadora(o.prestadora, 'apertura de un respaldo', (conexion) => clavePrivadaDeLaPrestadora(conexion), {
    rol: 'copia_de_respaldo',
  });

  const cifrado = o.archivo ? await readFile(o.archivo) : await bajarElUltimo(o.prestadora);
  const abierto = await descifrarElArchivo(cifrado, [privada]);

  if (copia) {
    await writeFile(o.salida, abierto);
    console.log(`Archivo abierto: ${abierto.length} bytes.`);
    return;
  }

  const texto = gunzipSync(abierto).toString('utf8');
  const { estado, motivos, filasPorTabla } = revisarElRespaldo(JSON.parse(texto), o.prestadora);
  for (const [tabla, filas] of Object.entries(filasPorTabla).sort()) console.log(`  ${tabla}: ${filas}`);
  console.log(`\nResultado: ${estado}`);
  for (const motivo of motivos) console.log(`  ${motivo}`);
  if (o.salida) {
    await writeFile(o.salida, texto);
    console.log(`Contenido abierto en ${o.salida}`);
  }
  if (estado !== 'bien') process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
