/* La restauración probada de los respaldos de los datos.
   ======================================================

   QUÉ RESUELVE. Abrir un respaldo y contar sus filas (`comprobacionDeRestauracion.js`) no prueba
   que se pueda volver a poner en una base. Esto lo pone: levanta una base aparte, construida desde
   cero con las migraciones —la estructura no viaja en el respaldo—, carga adentro las filas del
   respaldo de cada Prestadora y revisa lo que quedó. Lo corre `scripts/restaurar_respaldo.mjs`,
   todas las semanas, porque el art. 51 del DS 016-2024-JUS peruano exige copias semanales con
   verificación de integridad (paso 126 de docs/PLAN_HASTA_PRODUCCION.md).

   QUÉ SE REVISA EN LA BASE RESTAURADA, y cualquiera de las cuatro cosas la rompe:
     1. que cada tabla tenga exactamente las filas que traía el respaldo;
     2. que ninguna fila apunte a otra que no está —la integridad de las referencias, que durante la
        carga queda en suspenso para poder cargar las tablas en cualquier orden—;
     3. que toda tabla de `public` tenga la protección por fila encendida y al menos una política;
     4. que la estructura reciba todo lo que trae el respaldo: ninguna tabla ni columna que la base
        ya no tenga.
   Y una restauración que no trae filas en las tablas principales no prueba nada: queda
   `no_probado`, como en la revisión del respaldo abierto.

   LOS CATÁLOGOS GENERALES —las tablas sin Prestadora a las que apuntan sus datos— viajan enteros
   en el respaldo de cada una y reemplazan los que la base aparte trae de las migraciones: ahí
   nacen con otros identificadores, y sin reemplazarlos las filas que los usan quedan apuntando a
   nada. Lo mismo las FILAS COMUNES de una tabla de las Prestadoras —las que no tienen Prestadora,
   como los mensajes del sistema o los tipos de Asistente que trae el producto—: viajan en cada
   respaldo y reemplazan las de la base aparte.

   ACÁ ESTÁ LO QUE SE PUEDE PROBAR SIN BASE: armar las órdenes, leer las respuestas y decidir el
   resultado. Lo que habla con Docker y con los depósitos está en el programa.

   NO SALE NINGÚN DATO DE NADIE. La constancia lleva fechas, nombres de archivo, nombres de tabla y
   cantidades sumadas entre todas las Prestadoras. Nunca una fila, una clave ni el identificador de
   una Prestadora: el registro del flujo automático de este repositorio lo puede leer cualquiera. */

import { gunzipSync } from 'node:zlib';
import { Decrypter } from 'age-encryption';
import { elegirElUltimoRespaldo } from './comprobacionDeRestauracion.js';

/** Las tablas que una restauración tiene que traer con filas para probar algo. */
export const TABLAS_PRINCIPALES = Object.freeze([
  'public.prestadoras',
  'public.usuarios',
  'public.asistentes',
  'public.clientes',
  'public.pacientes',
  'public.servicios',
  'public.turnos_guardia',
  'auth.users',
]);

const CLAVE_PRIVADA = /AGE-SECRET-KEY-1[0-9A-Z]+/g;
const CARPETA_DE_DATOS = /^datos\/([0-9a-f-]{36})\//;
const NOMBRE_DE_TABLA = /^(public|auth)\.[a-z_][a-z0-9_]*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// --- Abrir ---------------------------------------------------------------------------------------

/** Las claves privadas que hay en un texto. Nunca se imprimen. */
export function clavesPrivadasDelTexto(texto) {
  return String(texto ?? '').match(CLAVE_PRIVADA) ?? [];
}

/** Descifra un archivo de los depósitos con cualquiera de las claves dadas. */
export async function descifrarElArchivo(cifrado, privadas) {
  if (!privadas?.length) throw new Error('No hay ninguna clave privada para abrir el respaldo.');
  const descifrador = new Decrypter();
  for (const privada of privadas) descifrador.addIdentity(privada);
  try {
    return Buffer.from(await descifrador.decrypt(new Uint8Array(cifrado)));
  } catch {
    throw new Error('No se pudo abrir: el archivo no está cifrado con ninguna de esas claves, o está dañado.');
  }
}

/** Descifra, descomprime y lee un respaldo de los datos. */
export async function abrirElRespaldo(cifrado, privadas) {
  const abierto = await descifrarElArchivo(cifrado, privadas);
  return JSON.parse(gunzipSync(abierto).toString('utf8'));
}

/** El respaldo más nuevo de cada Prestadora, de una lista de claves del depósito. */
export function losUltimosPorPrestadora(claves) {
  const porPrestadora = new Map();
  for (const clave of claves) {
    const m = CARPETA_DE_DATOS.exec(clave);
    if (!m) continue;
    if (!porPrestadora.has(m[1])) porPrestadora.set(m[1], []);
    porPrestadora.get(m[1]).push(clave);
  }
  const ultimos = [];
  for (const [prestadora, lista] of [...porPrestadora].sort(([a], [b]) => a.localeCompare(b))) {
    try {
      ultimos.push({ prestadora, clave: elegirElUltimoRespaldo(lista) });
    } catch {
      // Una carpeta sin ningún respaldo de los datos no es una Prestadora respaldada.
    }
  }
  return ultimos;
}

// --- La base aparte ------------------------------------------------------------------------------

/**
 * La configuración de la base aparte: otro nombre de proyecto, otros puertos y sin la siembra de
 * prueba, para que no se cruce con la base local de trabajo ni traiga filas que no son del respaldo.
 */
export function configuracionAislada(toml, { proyecto, desplazamiento }) {
  if (!/^[a-z0-9_-]+$/.test(proyecto)) throw new Error('Nombre de proyecto inválido para la base aparte.');
  const conNombre = toml.replace(/^(\s*project_id\s*=\s*)"[^"]*"/m, `$1"${proyecto}"`);
  if (conNombre === toml) throw new Error('No encontré el nombre del proyecto en la configuración de la base.');
  const conPuertos = conNombre.replace(
    /^(\s*(?:[a-z0-9]+_)?port\s*=\s*)(\d+)/gm,
    (_, antes, puerto) => `${antes}${Number(puerto) + desplazamiento}`,
  );
  const sinSiembra = conPuertos.replace(/(\[db\.seed\][^[]*?\benabled\s*=\s*)true/, '$1false');
  if (!/\[db\.seed\][^[]*?\benabled\s*=\s*false/.test(sinSiembra)) {
    throw new Error('No pude apagar la siembra de prueba en la base aparte.');
  }
  return sinSiembra;
}

// --- Las órdenes para la base --------------------------------------------------------------------

const nombre = (texto) => `"${String(texto).replace(/"/g, '""')}"`;
const tablaCitada = (tabla) => tabla.split('.').map(nombre).join('.');
const literal = (texto) => `'${String(texto).replace(/'/g, "''")}'`;
const listaDeUuid = (ids) => `${literal(`{${ids.join(',')}}`)}::uuid[]`;

function exigirTabla(tabla) {
  if (!NOMBRE_DE_TABLA.test(tabla)) throw new Error(`Nombre de tabla inesperado en el respaldo: ${tabla}`);
}

/** Pide las columnas de las tablas, en la base restaurada. Contesta `tabla|columna|generada|identidad`. */
export function sqlDeLasColumnas(tablas) {
  tablas.forEach(exigirTabla);
  return `SELECT n.nspname || '.' || c.relname, a.attname, (a.attgenerated <> ''), (a.attidentity = 'a')
  FROM pg_catalog.pg_attribute a
  JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
 WHERE a.attnum > 0 AND NOT a.attisdropped AND c.relkind IN ('r', 'p')
   AND n.nspname || '.' || c.relname = ANY (${literal(`{${tablas.join(',')}}`)}::text[])
 ORDER BY 1, a.attnum;`;
}

/** Lee la respuesta de `sqlDeLasColumnas`. */
export function leerLasColumnas(renglones) {
  const columnas = {};
  for (const [tabla, columna, generada, identidad] of renglones) {
    (columnas[tabla] ??= []).push({ nombre: columna, generada: generada === 't', identidadSiempre: identidad === 't' });
  }
  return columnas;
}

/**
 * Los catálogos generales del respaldo: las tablas de `public`, salvo la de las Prestadoras, que
 * no tienen columna de Prestadora. Son comunes a todas, viajan enteros en el respaldo de cada una y
 * reemplazan los que la base aparte trae de las migraciones, que nacen con otros identificadores.
 */
export function tablasGenerales(columnas) {
  return Object.entries(columnas)
    .filter(([tabla, lista]) => tabla.startsWith('public.') && tabla !== 'public.prestadoras'
      && !lista.some((c) => c.nombre === 'prestadora_id'))
    .map(([tabla]) => tabla)
    .sort();
}

/**
 * Las filas de cada tabla, sumando los respaldos. Las de un catálogo general, y las filas comunes
 * —las que no tienen Prestadora— de una tabla de las Prestadoras, viajan en el respaldo de cada
 * una: entran una sola vez.
 */
function filasPorTabla(respaldos, generales) {
  const general = new Set(generales);
  const porTabla = new Map();
  for (const contenido of respaldos) {
    for (const [tabla, filas] of Object.entries(contenido.tablas)) {
      if (!porTabla.has(tabla)) porTabla.set(tabla, []);
      if (Array.isArray(filas)) porTabla.get(tabla).push(...filas);
    }
  }
  for (const [tabla, filas] of porTabla) {
    const esComun = general.has(tabla) ? () => true : (fila) => fila?.prestadora_id === null;
    const comunes = new Map();
    const propias = [];
    for (const fila of filas) {
      if (esComun(fila)) comunes.set(JSON.stringify(fila), fila);
      else propias.push(fila);
    }
    porTabla.set(tabla, [...propias, ...comunes.values()]);
  }
  return porTabla;
}

function etiquetaQueNoAparece(textos) {
  for (let n = 0; ; n += 1) {
    const etiqueta = `$restauracion${n}$`;
    if (!textos.some((t) => t.includes(etiqueta))) return etiqueta;
  }
}

/**
 * Las órdenes que cargan las filas de los respaldos en la base restaurada. Todas en una sola
 * transacción: o entra todo o no entra nada. Con la replicación como modo de la sesión, la base no
 * corre los disparadores ni revisa las referencias mientras carga, así el orden de las tablas no
 * importa y ninguna regla de alta se vuelve a aplicar sobre filas que ya existían. Las referencias
 * se revisan enteras después (`sqlDeLaComprobacion`).
 *
 * Devuelve también lo que no se pudo cargar: una tabla o una columna del respaldo que la base ya
 * no tiene es un dato que la restauración pierde.
 */
export function sqlDeLaRestauracion(respaldos, columnas) {
  const faltantes = [];
  const ordenes = [];
  const generales = new Set(tablasGenerales(columnas));
  for (const [tabla, filas] of filasPorTabla(respaldos, generales)) {
    exigirTabla(tabla);
    const deLaTabla = columnas[tabla];
    // Lo común que la base aparte trae de las migraciones se reemplaza por lo del respaldo.
    if (generales.has(tabla)) ordenes.push(`DELETE FROM ${tablaCitada(tabla)};`);
    else if (deLaTabla?.some((c) => c.nombre === 'prestadora_id')) {
      ordenes.push(`DELETE FROM ${tablaCitada(tabla)} WHERE prestadora_id IS NULL;`);
    }
    if (filas.length === 0) continue;
    if (!deLaTabla) {
      faltantes.push(`${tabla}: la base restaurada no tiene esa tabla.`);
      continue;
    }
    const enElRespaldo = new Set(filas.flatMap((fila) => Object.keys(fila ?? {})));
    const conocidas = new Set(deLaTabla.map((c) => c.nombre));
    const sobrantes = [...enElRespaldo].filter((c) => !conocidas.has(c)).sort();
    if (sobrantes.length > 0) faltantes.push(`${tabla}: la base restaurada no tiene ${sobrantes.join(', ')}.`);
    const cargadas = deLaTabla.filter((c) => !c.generada && enElRespaldo.has(c.nombre));
    const lista = cargadas.map((c) => nombre(c.nombre)).join(', ');
    const json = JSON.stringify(filas);
    const etiqueta = etiquetaQueNoAparece([json]);
    const sobreescribir = cargadas.some((c) => c.identidadSiempre) ? ' OVERRIDING SYSTEM VALUE' : '';
    ordenes.push(
      `INSERT INTO ${tablaCitada(tabla)} (${lista})${sobreescribir} SELECT ${lista} FROM jsonb_populate_recordset(NULL::${tablaCitada(tabla)}, ${etiqueta}${json}${etiqueta}::jsonb);`,
    );
  }
  const sql = ['BEGIN;', 'SET LOCAL session_replication_role = replica;', ...ordenes, 'COMMIT;'].join('\n');
  return { sql, faltantes };
}

/** Cuántas filas tiene que haber de cada tabla, sumando los respaldos; lo común, una vez. */
export function filasEsperadas(respaldos, generales = []) {
  for (const contenido of respaldos) Object.keys(contenido.tablas).forEach(exigirTabla);
  return Object.fromEntries([...filasPorTabla(respaldos, generales)].map(([tabla, filas]) => [tabla, filas.length]));
}

/**
 * Las órdenes que revisan la base restaurada. Contestan renglones `tipo|...`:
 *   conteo|tabla|filas         las filas de las Prestadoras restauradas, tabla por tabla;
 *   huerfanas|referencia|tabla|filas   las filas que apuntan a otra que no está;
 *   proteccion|tabla|encendida|políticas   cada tabla de `public`;
 *   migraciones|cantidad       cuántas migraciones construyeron la base.
 * `existentes` son las tablas que la base restaurada tiene; `generales`, los catálogos generales,
 * que se cuentan enteros. De las demás se cuentan también las filas comunes, sin Prestadora.
 */
export function sqlDeLaComprobacion(respaldos, existentes, generales = []) {
  const prestadoras = respaldos.map((c) => c.prestadora);
  const cuentas = respaldos.flatMap((c) => (c.tablas['auth.users'] ?? []).map((u) => u.id));
  [...prestadoras, ...cuentas].forEach((id) => {
    if (!UUID.test(id)) throw new Error('El respaldo trae un identificador que no es válido.');
  });
  const hay = new Set(existentes);
  const tablas = [...new Set(respaldos.flatMap((c) => Object.keys(c.tablas)))].sort();
  tablas.forEach(exigirTabla);

  const general = new Set(generales);
  const filtro = (tabla) => {
    if (general.has(tabla)) return 'true';
    if (tabla === 'public.prestadoras') return `t.id = ANY (${listaDeUuid(prestadoras)})`;
    if (tabla === 'auth.users') return `t.id = ANY (${listaDeUuid(cuentas)})`;
    if (tabla.startsWith('auth.')) return `t.user_id = ANY (${listaDeUuid(cuentas)})`;
    return `(t.prestadora_id = ANY (${listaDeUuid(prestadoras)}) OR t.prestadora_id IS NULL)`;
  };
  // Una tabla que la base restaurada no tiene ya quedó entre los faltantes: no se cuenta.
  const conteos = tablas.filter((tabla) => hay.has(tabla)).map(
    (tabla) => `SELECT 'conteo', ${literal(tabla)}, count(*) FROM ${tablaCitada(tabla)} t WHERE ${filtro(tabla)};`,
  );

  return `${conteos.join('\n')}
CREATE TEMP TABLE huerfanas (referencia text, tabla text, filas bigint);
DO $huerfanas$
DECLARE
  r record;
  v_filas bigint;
BEGIN
  FOR r IN
    SELECT k.conname, k.conrelid::regclass AS hija, k.confrelid::regclass AS madre,
           (SELECT string_agg(format('h.%I IS NOT NULL', a.attname), ' AND ')
              FROM unnest(k.conkey) x(n) JOIN pg_catalog.pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = x.n) AS completas,
           (SELECT string_agg(format('m.%I = h.%I', am.attname, ah.attname), ' AND ')
              FROM unnest(k.conkey, k.confkey) x(nh, nm)
              JOIN pg_catalog.pg_attribute ah ON ah.attrelid = k.conrelid AND ah.attnum = x.nh
              JOIN pg_catalog.pg_attribute am ON am.attrelid = k.confrelid AND am.attnum = x.nm) AS iguales
      FROM pg_catalog.pg_constraint k
      JOIN pg_catalog.pg_class c ON c.oid = k.conrelid
     WHERE k.contype = 'f' AND c.relnamespace IN ('public'::regnamespace, 'auth'::regnamespace)
  LOOP
    EXECUTE format('SELECT count(*) FROM %s h WHERE %s AND NOT EXISTS (SELECT 1 FROM %s m WHERE %s)',
                   r.hija, r.completas, r.madre, r.iguales)
       INTO v_filas;
    IF v_filas > 0 THEN
      INSERT INTO huerfanas VALUES (r.conname, r.hija::text, v_filas);
    END IF;
  END LOOP;
END;
$huerfanas$;
SELECT 'huerfanas', referencia, tabla, filas FROM huerfanas ORDER BY 2;
SELECT 'proteccion', c.relname, c.relrowsecurity,
       (SELECT count(*) FROM pg_catalog.pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname)
  FROM pg_catalog.pg_class c
 WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND NOT c.relispartition
 ORDER BY 2;
SELECT 'migraciones', count(*) FROM supabase_migrations.schema_migrations;`;
}

/** Lee la respuesta de `sqlDeLaComprobacion`. */
export function leerLaComprobacion(renglones) {
  const resultado = { conteos: {}, huerfanas: [], proteccion: [], migraciones: 0 };
  for (const [tipo, ...resto] of renglones) {
    if (tipo === 'conteo') resultado.conteos[resto[0]] = Number(resto[1]);
    else if (tipo === 'huerfanas') resultado.huerfanas.push({ referencia: resto[0], tabla: resto[1], filas: Number(resto[2]) });
    else if (tipo === 'proteccion') resultado.proteccion.push({ tabla: resto[0], encendida: resto[1] === 't', politicas: Number(resto[2]) });
    else if (tipo === 'migraciones') resultado.migraciones = Number(resto[0]);
  }
  return resultado;
}

// --- El resultado --------------------------------------------------------------------------------

/**
 * Decide el resultado de la restauración: `roto`, `no_probado` o `bien`, con los motivos.
 *
 * `revisiones` son los veredictos de `revisarElRespaldo` de cada respaldo abierto; `faltantes`, lo
 * que la base no pudo recibir; `comprobacion`, lo leído de la base restaurada.
 */
export function decidirLaRestauracion({ esperadas, revisiones = [], faltantes = [], comprobacion }) {
  const motivos = [];
  for (const r of revisiones) {
    if (r.estado === 'roto') motivos.push(...r.motivos);
  }
  motivos.push(...faltantes);

  for (const [tabla, filas] of Object.entries(esperadas).sort()) {
    const restauradas = comprobacion.conteos[tabla];
    if (restauradas !== filas) {
      motivos.push(`${tabla}: el respaldo trae ${filas} filas y la base restaurada tiene ${restauradas ?? 0}.`);
    }
  }
  for (const h of comprobacion.huerfanas) {
    motivos.push(`${h.tabla}: ${h.filas} filas apuntan a otra que no está (${h.referencia}).`);
  }
  const desprotegidas = comprobacion.proteccion.filter((p) => !p.encendida || p.politicas === 0);
  for (const p of desprotegidas) {
    motivos.push(`public.${p.tabla}: ${p.encendida ? 'no tiene ninguna política' : 'tiene la protección por fila apagada'}.`);
  }
  if (comprobacion.proteccion.length === 0) motivos.push('La base restaurada no tiene ninguna tabla en public.');

  if (motivos.length > 0) return { estado: 'roto', motivos };

  const vacias = TABLAS_PRINCIPALES.filter((tabla) => !(comprobacion.conteos[tabla] > 0));
  if (vacias.length > 0) {
    return {
      estado: 'no_probado',
      motivos: [`La base restaurada no tiene filas en ${vacias.join(', ')}: una restauración vacía pasa esta misma revisión.`],
    };
  }

  const filas = Object.values(comprobacion.conteos).reduce((n, f) => n + f, 0);
  const politicas = comprobacion.proteccion.reduce((n, p) => n + p.politicas, 0);
  return {
    estado: 'bien',
    motivos: [
      `${Object.keys(esperadas).length} tablas y ${filas} filas restauradas, iguales al respaldo; ninguna referencia rota; `
      + `${comprobacion.proteccion.length} tablas de public con la protección por fila encendida y ${politicas} políticas.`,
    ],
  };
}

/** La constancia que queda de cada restauración. Sin ningún dato de nadie. */
export function armarLaConstancia({ fecha, origen, respaldos = [], resultado, comprobacion }) {
  const filasPorTabla = Object.fromEntries(Object.entries(comprobacion?.conteos ?? {}).sort());
  return {
    fecha: fecha.toISOString(),
    origen,
    respaldos: respaldos.map((r) => ({ archivo: r.archivo, hecho_en: r.hecho_en ?? null })),
    prestadoras: respaldos.length,
    resultado: resultado.estado,
    motivos: resultado.motivos,
    migraciones: comprobacion?.migraciones ?? 0,
    tablas_protegidas: (comprobacion?.proteccion ?? []).filter((p) => p.encendida && p.politicas > 0).length,
    politicas: (comprobacion?.proteccion ?? []).reduce((n, p) => n + p.politicas, 0),
    filas_por_tabla: filasPorTabla,
  };
}
