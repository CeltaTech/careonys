/**
 * La restauración probada de los respaldos de los datos, con constancia.
 *
 * QUÉ HACE. Toma el respaldo más nuevo de cada Prestadora, lo abre, levanta una base aparte en
 * Docker —construida desde cero con las migraciones, con otro nombre y otros puertos que la base
 * local de trabajo, y sin la siembra de prueba—, carga adentro todas las filas y revisa la base
 * restaurada (`src/utils/restauracionDelRespaldo.js`). Deja la constancia en un archivo y apaga y
 * borra la base aparte al terminar, salga bien o mal. Cada semana el flujo automático
 * `.github/workflows/restauracion-semanal.yml` lo corre con `--generar si`, sin ninguna clave, y
 * guarda la constancia en el registro de esa corrida. Los respaldos reales los restaura cada semana
 * `scripts/restauracion_semanal_real.ps1`, con el entorno del servidor que trae `railway run`: la clave para abrir el respaldo de cada Prestadora la entrega
 * la base, a la cuenta de la copia de respaldo de esa misma Prestadora, de a una por vez. Ninguna
 * clave pasa por un archivo ni por la línea de comandos.
 *
 * DE DÓNDE SALE EL RESPALDO. Tres formas:
 *
 *   Del depósito principal (R2), el más nuevo de cada Prestadora, con las variables R2_* cargadas:
 *     node scripts/restaurar_respaldo.mjs --constancia <archivo.json>
 *
 *   Un archivo ya bajado, de R2 o de B2, con la Prestadora de la que es:
 *     node scripts/restaurar_respaldo.mjs --prestadora <id> --archivo <respaldo .json.gz.age> --constancia <archivo.json>
 *
 *   Generado en el momento desde la base local de trabajo, para probar la cadena entera sin la
 *   clave de ninguna Prestadora: lo arma `leerLosDatos` con el pase de la copia de respaldo —el
 *   mismo código que el respaldo nocturno—, lo cifra con una clave de un solo uso y lo vuelve a
 *   abrir. La base local tiene que estar levantada:
 *     node scripts/restaurar_respaldo.mjs --generar si --constancia <archivo.json>
 *
 * LA CLAVE. La clave para abrir el respaldo de una Prestadora sale de la base y no se imprime
 * nunca. Si la base no la entrega, la restauración queda `roto`: abrir el respaldo es la primera
 * parte de la prueba.
 *
 * DESPUÉS DE VOLVER A PONER UN RESPALDO EN LA BASE DE TRABAJO. Un respaldo anterior a un borrado
 * por vencimiento trae de vuelta las historias clínicas que ya se habían borrado. El registro de
 * esos borrados no viaja en el respaldo, así que queda en la base. No hay que correr nada: un
 * trabajo automático del backend, cada hora, vuelve a borrar lo que el respaldo trajo de vuelta en
 * cada Prestadora y lo anota en el registro de actividad. Lo escrito después del borrado se queda.
 *
 * Devuelve 0 sólo si la restauración quedó `bien`.
 */
import { readFile, writeFile, mkdtemp, mkdir, cp, rm, readdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { randomBytes } from 'node:crypto';
import { generateX25519Identity, identityToRecipient } from 'age-encryption';
import { S3Client, ListObjectsV2Command, GetObjectCommand } from '@aws-sdk/client-s3';
import { IDENTIDAD } from '../src/config/identidadProducto.js';
import { leerLosDatos } from '../src/utils/respaldoDeLosDatos.js';
import { cifradorConLaClave, clavePrivadaDeLaPrestadora } from '../src/utils/cifradoDeLosRespaldos.js';
import { enLaPrestadora } from '../src/db/connection.js';
import { revisarElRespaldo } from '../src/utils/comprobacionDeRestauracion.js';
import {
  abrirElRespaldo,
  armarLaConstancia,
  configuracionAislada,
  decidirLaRestauracion,
  filasEsperadas,
  leerLaComprobacion,
  leerLasColumnas,
  losUltimosPorPrestadora,
  sqlDeLaComprobacion,
  sqlDeLaRestauracion,
  sqlDeLasColumnas,
  tablasGenerales,
} from '../src/utils/restauracionDelRespaldo.js';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PRESTADORA = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// Los puertos de la base aparte quedan corridos de los de la base local de trabajo.
const DESPLAZAMIENTO_DE_PUERTOS = 500;
const TOPE_DE_SALIDA = 1024 * 1024 * 1024;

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

/** Corre órdenes en la base de un contenedor, como dueño de la base, y devuelve los renglones. */
function psql(contenedor, sql) {
  const r = spawnSync(
    'docker',
    ['exec', '-i', contenedor, 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qtA', '-F', '|'],
    { input: sql, encoding: 'utf8', maxBuffer: TOPE_DE_SALIDA },
  );
  if (r.status !== 0) {
    // El texto de la base no sale entero: puede traer el contenido de una fila.
    const primera = (r.stderr || r.error?.message || '').split('\n').find((l) => l.includes('ERROR')) ?? 'sin detalle';
    throw new Error(`La base no aceptó la orden: ${primera.replace(/DETAIL:.*$/, '').slice(0, 300)}`);
  }
  return r.stdout.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => l.split('|'));
}

function supabase(args, workdir) {
  const r = spawnSync('supabase', [...args, '--workdir', workdir], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32', timeout: 15 * 60 * 1000,
  });
  if (r.status !== 0) throw new Error(`supabase ${args.join(' ')} falló: ${(r.stderr || r.error?.message || '').trim().split('\n').slice(-3).join(' ')}`);
}

function proyectoLocal(toml) {
  const id = toml.match(/^\s*project_id\s*=\s*"([^"]+)"/m);
  if (!id) throw new Error('No encontré project_id en supabase/config.toml.');
  return id[1];
}

// --- De dónde sale el respaldo -------------------------------------------------------------------

/** La conexión de la copia de respaldo, pero adentro de la base local: el mismo pase, sin contraseña. */
function conexionDeCopiaLocal(contenedor, prestadora) {
  const pase = JSON.stringify({ role: 'copia_de_respaldo', prestadora_id: prestadora });
  const encabezado = `BEGIN;\nSET LOCAL ROLE copia_de_respaldo;\n\\o /dev/null\nSELECT set_config('request.jwt.claims', '${pase}', true);\n\\o\n`;
  return {
    async rpc(funcion, argumentos = {}) {
      try {
        if (funcion === 'tablas_del_respaldo') {
          const filas = psql(contenedor, `${encabezado}SELECT public.tablas_del_respaldo();\nROLLBACK;`);
          return { data: filas.map(([t]) => t), error: null };
        }
        if (funcion === 'filas_del_respaldo') {
          const { p_tabla: tabla, p_desde: desde, p_cantidad: cantidad } = argumentos;
          const consulta = `SELECT public.filas_del_respaldo('${String(tabla).replace(/'/g, "''")}', ${Number(desde)}, ${Number(cantidad)});`;
          const r = spawnSync(
            'docker',
            ['exec', '-i', contenedor, 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qtA'],
            { input: `${encabezado}${consulta}\nROLLBACK;`, encoding: 'utf8', maxBuffer: TOPE_DE_SALIDA },
          );
          if (r.status !== 0) throw new Error('la base no entregó las filas');
          return { data: JSON.parse(r.stdout.trim() || '[]'), error: null };
        }
        throw new Error(`función desconocida ${funcion}`);
      } catch (err) {
        return { data: null, error: { message: err.message } };
      }
    },
  };
}

async function generarDesdeLaBaseLocal(toml) {
  const contenedor = `supabase_db_${proyectoLocal(toml)}`;
  const prestadoras = psql(contenedor, 'SELECT id FROM public.prestadoras ORDER BY id;').map(([id]) => id);
  // La base aparte se construye con las mismas migraciones que tiene la base de donde sale el respaldo.
  const migraciones = new Set(psql(contenedor, 'SELECT version FROM supabase_migrations.schema_migrations;').map(([v]) => v));
  if (prestadoras.length === 0) throw new Error('La base local no tiene ninguna Prestadora para respaldar.');
  // Una clave de un solo uso: se cifra y se abre igual que un respaldo de verdad, y no queda guardada.
  const privada = await generateX25519Identity();
  const publica = await identityToRecipient(privada);
  const ahora = new Date();
  const respaldos = [];
  for (const prestadora of prestadoras) {
    const cifrar = cifradorConLaClave(publica);
    const tablas = await leerLosDatos(conexionDeCopiaLocal(contenedor, prestadora));
    const contenido = { producto: IDENTIDAD.codigo, prestadora, hecho_en: ahora.toISOString(), tablas };
    const cifrado = await cifrar(gzipSync(Buffer.from(JSON.stringify(contenido))));
    respaldos.push({
      archivo: `${IDENTIDAD.codigo}_datos_${ahora.toISOString().replace(/[:.]/g, '-')}.json.gz.age`,
      prestadora,
      contenido: await abrirElRespaldo(cifrado, [privada]),
    });
  }
  return { origen: 'generado en el momento desde la base local', respaldos, migraciones };
}

/** La clave para abrir el respaldo de una Prestadora, pedida con la cuenta de su copia de respaldo. */
async function clavesDeLaPrestadora(prestadora) {
  const privada = await enLaPrestadora(prestadora, 'restauración del respaldo', (conexion) => clavePrivadaDeLaPrestadora(conexion), {
    rol: 'copia_de_respaldo',
  });
  return [privada];
}

async function bajarDelDeposito() {
  const cliente = new S3Client({
    endpoint: requireEnv('R2_ENDPOINT'),
    region: 'auto',
    credentials: { accessKeyId: requireEnv('R2_ACCESS_KEY_ID'), secretAccessKey: requireEnv('R2_SECRET_ACCESS_KEY') },
  });
  const bucket = requireEnv('R2_BUCKET');
  const claves = [];
  let siguiente;
  do {
    const r = await cliente.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: 'datos/', ContinuationToken: siguiente }));
    for (const o of r.Contents ?? []) claves.push(o.Key);
    siguiente = r.IsTruncated ? r.NextContinuationToken : undefined;
  } while (siguiente);
  const ultimos = losUltimosPorPrestadora(claves);
  if (ultimos.length === 0) throw new Error('No hay ningún respaldo de los datos en el depósito.');
  const respaldos = [];
  for (const { prestadora, clave } of ultimos) {
    const objeto = await cliente.send(new GetObjectCommand({ Bucket: bucket, Key: clave }));
    const cifrado = Buffer.from(await objeto.Body.transformToByteArray());
    respaldos.push({ archivo: basename(clave), prestadora, contenido: await abrirElRespaldo(cifrado, await clavesDeLaPrestadora(prestadora)) });
  }
  return { origen: 'depósito principal de respaldo', respaldos };
}

async function abrirUnArchivo(ruta, prestadora) {
  if (!PRESTADORA.test(prestadora ?? '')) throw new Error('Falta --prestadora, con el identificador de la Prestadora del archivo.');
  const contenido = await abrirElRespaldo(await readFile(ruta), await clavesDeLaPrestadora(prestadora));
  if (contenido?.prestadora !== prestadora) throw new Error('El archivo no es de esa Prestadora.');
  return { origen: 'archivo bajado del depósito', respaldos: [{ archivo: basename(ruta), prestadora: contenido.prestadora, contenido }] };
}

// --- La base aparte ------------------------------------------------------------------------------

/**
 * `migraciones`, si viene, son las versiones con que se construye la base aparte; sin ella, todas
 * las del repositorio, que son las que tiene la base de producción.
 */
async function restaurarEnBaseAparte(toml, respaldos, migraciones) {
  const proyecto = `${proyectoLocal(toml)}_restauracion_${randomBytes(3).toString('hex')}`;
  const carpeta = await mkdtemp(join(tmpdir(), 'restauracion-'));
  await mkdir(join(carpeta, 'supabase'));
  await writeFile(join(carpeta, 'supabase', 'config.toml'), configuracionAislada(toml, { proyecto, desplazamiento: DESPLAZAMIENTO_DE_PUERTOS }));
  const origen = join(RAIZ, 'supabase', 'migrations');
  await mkdir(join(carpeta, 'supabase', 'migrations'));
  for (const archivo of await readdir(origen)) {
    if (!archivo.endsWith('.sql') || (migraciones && !migraciones.has(archivo.split('_')[0]))) continue;
    await cp(join(origen, archivo), join(carpeta, 'supabase', 'migrations', archivo));
  }
  const contenedor = `supabase_db_${proyecto}`;
  console.log('Levantando la base aparte desde las migraciones…');
  try {
    supabase(['db', 'start'], carpeta);
    const tablas = [...new Set(respaldos.flatMap((r) => Object.keys(r.contenido.tablas)))];
    const columnas = leerLasColumnas(psql(contenedor, sqlDeLasColumnas(tablas)));
    const generales = tablasGenerales(columnas);
    const { sql, faltantes } = sqlDeLaRestauracion(respaldos.map((r) => r.contenido), columnas);
    console.log('Cargando las filas del respaldo…');
    psql(contenedor, sql);
    console.log('Revisando la base restaurada…');
    const comprobacion = leerLaComprobacion(psql(contenedor, sqlDeLaComprobacion(respaldos.map((r) => r.contenido), Object.keys(columnas), generales)));
    return { faltantes, comprobacion, generales };
  } finally {
    try {
      supabase(['stop', '--no-backup'], carpeta);
    } catch (err) {
      console.error(`No se pudo apagar la base aparte: ${err.message}`);
    }
    await rm(carpeta, { recursive: true, force: true });
  }
}

// --- Todo junto ----------------------------------------------------------------------------------

async function main() {
  const o = opciones(process.argv.slice(2));
  const rutaConstancia = o.constancia ?? 'constancia_de_restauracion.json';
  const fecha = new Date();
  const toml = await readFile(join(RAIZ, 'supabase', 'config.toml'), 'utf8');

  let origen = o.generar ? 'generado en el momento desde la base local' : o.archivo ? 'archivo bajado del depósito' : 'depósito principal de respaldo';
  let respaldos = [];
  let migraciones;
  let resultado;
  let comprobacion;
  try {
    if (o.generar) {
      ({ origen, respaldos, migraciones } = await generarDesdeLaBaseLocal(toml));
    } else {
      ({ origen, respaldos } = o.archivo ? await abrirUnArchivo(o.archivo, o.prestadora) : await bajarDelDeposito());
    }

    if (!resultado) {
      const revisiones = respaldos.map((r) => revisarElRespaldo(r.contenido, r.prestadora));
      const contenidos = respaldos.map((r) => r.contenido);
      const restaurada = await restaurarEnBaseAparte(toml, respaldos, migraciones);
      comprobacion = restaurada.comprobacion;
      resultado = decidirLaRestauracion({ esperadas: filasEsperadas(contenidos, restaurada.generales), revisiones, faltantes: restaurada.faltantes, comprobacion });
    }
  } catch (err) {
    resultado = { estado: 'roto', motivos: [err.message] };
  }

  const constancia = armarLaConstancia({
    fecha,
    origen,
    respaldos: respaldos.map((r) => ({ archivo: r.archivo, hecho_en: r.contenido?.hecho_en })),
    resultado,
    comprobacion,
  });
  await writeFile(rutaConstancia, `${JSON.stringify(constancia, null, 2)}\n`);

  for (const [tabla, filas] of Object.entries(constancia.filas_por_tabla)) console.log(`  ${tabla}: ${filas}`);
  console.log(`\nRespaldos: ${constancia.respaldos.map((r) => r.archivo).join(', ') || 'ninguno'} (${origen})`);
  console.log(`Resultado: ${resultado.estado}`);
  for (const motivo of resultado.motivos) console.log(`  ${motivo}`);
  console.log(`Constancia en ${rutaConstancia}`);
  if (resultado.estado !== 'bien') process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
