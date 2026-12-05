// Ninguna tabla de una Prestadora nace sin el freno de solo lectura.
//
// Cuando una Prestadora está suspendida o cancelada, la base rechaza toda carga, cambio o borrado
// que haga una persona con sesión: lo hace el disparador `zz_freno_de_solo_lectura`, que tiene que
// estar en cada tabla de `public` con columna de Prestadora. Las únicas que no lo llevan son las de
// la lista libre —las anotaciones de auditoría y lo que hace falta para entrar, salir y cuidar la
// propia cuenta—, que vive en un solo lugar: la función `interno.tablas_libres_del_solo_lectura()`.
//
// Y pasados los días de consulta, la base tampoco deja leer: lo hace la política restrictiva
// `zz_lectura_durante_la_suspension`, que tiene que estar en cada tabla de `public` con columna de
// Prestadora y en la de las Prestadoras, sin excepción, y dejar pasar sólo lo que decide
// `interno.puede_leer_en_la_suspension()` y las funciones de exportación.
//
// Este control lee el esquema declarado (`supabase/schemas/*.sql`) y corta la publicación si una
// tabla de `public` con columna de Prestadora no tiene el disparador y tampoco está en la lista
// libre, si una de esas tablas no lleva la política de lectura, si la tabla de las Prestadoras no lo tiene, o si la lista libre nombra una tabla que no
// existe. Sin dependencias: corre con Node solo.
//
// Uso: node scripts/verificar_freno_de_solo_lectura.mjs [carpeta del esquema]
// La carpeta se puede cambiar para probar el control contra una copia rota a propósito.

import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const CARPETA_ESQUEMA = process.argv[2] ?? join(RAIZ, 'supabase', 'schemas');

const DISPARADOR = 'zz_freno_de_solo_lectura';

const esquema = readdirSync(CARPETA_ESQUEMA)
  .filter((nombre) => nombre.endsWith('.sql'))
  .sort()
  .map((nombre) => readFileSync(join(CARPETA_ESQUEMA, nombre), 'utf8').replace(/\r\n/g, '\n'))
  .join('\n');

// Las tablas de `public` y cuáles tienen columna de Prestadora.
const tablas = new Set();
const conPrestadora = new Set();
for (const m of esquema.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?"?public"?\."?([a-z_][a-z0-9_]*)"? \(\n([\s\S]*?)\n\);/g)) {
  tablas.add(m[1]);
  if (/^\s+"?prestadora_id"? /m.test(m[2])) conPrestadora.add(m[1]);
}

// La lista libre, leída del cuerpo de la función que la guarda.
const funcion = esquema.match(
  /CREATE OR REPLACE FUNCTION "?interno"?\."?tablas_libres_del_solo_lectura"?\(\)[\s\S]*?AS \$\$([\s\S]*?)\$\$;/,
);
const libres = new Set(funcion ? [...funcion[1].matchAll(/'([a-z_][a-z0-9_]*)'/g)].map((m) => m[1]) : []);

// Las tablas que llevan el disparador, con la función que corresponde.
const conFreno = new Map();
for (const m of esquema.matchAll(
  new RegExp(
    `CREATE (?:OR REPLACE )?TRIGGER "?${DISPARADOR}"? BEFORE INSERT OR DELETE OR UPDATE ON "?public"?\\."?([a-z_][a-z0-9_]*)"? FOR EACH ROW EXECUTE FUNCTION "?interno"?\\."?frenar_si_esta_en_solo_lectura"?\\(([^)]*)\\);`,
    'g',
  ),
)) {
  conFreno.set(m[1], m[2]);
}

// Las tablas que llevan la política de lectura durante la suspensión, con su condición exacta.
const POLITICA = 'zz_lectura_durante_la_suspension';
const CONDICION = `(((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")))`;
const NUCLEO = `(CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")`;
// Las únicas que además dejan leer la fila propia: la cuenta, su Prestadora y lo que hace falta para
// entrar, salir, reconocer el equipo y cambiar la contraseña. Ninguna otra se agrega sin decisión.
const CON_FILA_PROPIA = new Set([
  'cambios_de_clave_habilitados', 'codigos_al_telefono', 'configuracion_prestadora', 'desafios_de_llave',
  'equipos_conocidos', 'llaves_de_dispositivo', 'pedidos_de_clave_nueva', 'permisos_de_acceso',
  'prestadoras', 'tokens_recuperacion_clave', 'usuarios',
]);
const conLectura = new Map();
for (const m of esquema.matchAll(
  new RegExp(`CREATE POLICY "${POLITICA}" ON "public"\\."([a-z_][a-z0-9_]*)" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (.*);$`, 'gm'),
)) {
  conLectura.set(m[1], m[2]);
}

const fallas = [];
for (const tabla of [...new Set([...conPrestadora, 'prestadoras'])].sort()) {
  if (!conLectura.has(tabla)) {
    fallas.push(`La tabla public.${tabla} no lleva la política de lectura durante la suspensión.`);
  } else if (conLectura.get(tabla) !== CONDICION && !(
    CON_FILA_PROPIA.has(tabla) && /^\(\(\([^()]*= \( SELECT "(?:interno"\."prestadora_actual|auth"\."uid)"\(\) AS "(?:prestadora_actual|uid)"\)\) OR /.test(conLectura.get(tabla))
      && conLectura.get(tabla).endsWith(` OR ${NUCLEO}))`)
  )) {
    fallas.push(`La política de lectura durante la suspensión de public.${tabla} no tiene la condición de todas.`);
  }
}
if (conLectura.size === 0) fallas.push('No se encontró ninguna política de lectura durante la suspensión: la lectura no sirve.');
if (!funcion) fallas.push('No se encontró la lista libre, interno.tablas_libres_del_solo_lectura(), en el esquema declarado.');
for (const tabla of [...conPrestadora].sort()) {
  if (!conFreno.has(tabla) && !libres.has(tabla)) {
    fallas.push(`La tabla public.${tabla} tiene columna de Prestadora y no lleva el freno de solo lectura.`);
  }
}
for (const tabla of [...libres].sort()) {
  if (!conPrestadora.has(tabla)) fallas.push(`La lista libre nombra public.${tabla}, que no es una tabla con columna de Prestadora.`);
  if (conFreno.has(tabla)) fallas.push(`La tabla public.${tabla} está en la lista libre y además lleva el freno.`);
}
if (conFreno.get('prestadoras') !== "'id'") {
  fallas.push("La tabla public.prestadoras no lleva el freno de solo lectura con la columna 'id'.");
}

// Una lectura que no encuentra nada no prueba nada.
if (conPrestadora.size === 0) fallas.push('No se encontró ninguna tabla con columna de Prestadora: la lectura no sirve.');
if (conFreno.size === 0) fallas.push('No se encontró ningún freno de solo lectura: la lectura no sirve.');

if (fallas.length > 0) {
  console.error('El freno de solo lectura no cubre todas las tablas de las Prestadoras:\n');
  for (const falla of fallas) console.error(`  - ${falla}`);
  console.error('\nCada tabla nueva con columna de Prestadora lleva el disparador zz_freno_de_solo_lectura,');
  console.error('o entra en interno.tablas_libres_del_solo_lectura() si es una anotación de auditoría o');
  console.error('hace falta para entrar, salir y cuidar la propia cuenta. Y toda tabla con columna de Prestadora');
  console.error('lleva además la política restrictiva zz_lectura_durante_la_suspension.');
  process.exit(1);
}

console.log(
  `Freno de solo lectura: ${conFreno.size} tablas lo llevan y ${libres.size} están en la lista libre, ` +
    `de ${conPrestadora.size} con columna de Prestadora; ${conLectura.size} llevan la política de lectura durante la suspensión.`,
);
