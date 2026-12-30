// ---------------------------------------------------------------------------
// probar_lo_que_no_se_borra.mjs — ¿la base impide borrar un Legajo, un Cliente y un Servicio?
//
// Uso, desde la raíz del producto, con la base local levantada y sembrada:
//   node scripts/probar_lo_que_no_se_borra.mjs
//
// Devuelve 0 si la base se comportó como debe y 1 si no.
//
// POR QUÉ EXISTE. Un Legajo, un Cliente y un Servicio no se borran nunca: se dan de baja. Las
// pruebas del backend contestan con una base de mentira y no ven los disparadores, así que esto se
// comprueba acá, contra la base verdadera y con la sesión de cada uno.
//
// QUÉ PRUEBA:
//   1. Ni la administración ni la Coordinadora borran ninguno de los tres, aunque no tengan
//      historial y la cuenta no haya entrado nunca.
//   2. La otra Prestadora no borra nada de ésta.
//   3. El trabajo sin persona tampoco, si la cuenta ya entró.
//   4. El alta que no llegó a terminar sí se deshace: la que falló por la mitad y la de una
//      importación rechazada. También cuando se borra la cuenta y el Legajo se va con ella.
//
// CÓMO ENTRA. Adentro de la base local, con el rol y los datos de sesión de cada uno. Las cuentas
// son inventadas y las arma la prueba. Todo corre adentro de una transacción que se deshace al
// final: no deja nada escrito.
// ---------------------------------------------------------------------------

import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');

// El contenedor sale de `supabase/config.toml`, como en `probar_aislamiento_en_la_base.mjs`.
const CONTENEDOR = process.env.CONTENEDOR_BASE || (() => {
  const toml = readFileSync(join(RAIZ, 'supabase', 'config.toml'), 'utf8');
  const id = toml.match(/^\s*project_id\s*=\s*"([^"]+)"/m);
  if (!id) throw new Error('No encontré project_id en supabase/config.toml.');
  return `supabase_db_${id[1]}`;
})();

// Los de la siembra.
const PRESTADORA = '11111111-1111-4111-8111-111111111111';
const ADMINISTRADORA = '20000000-0000-4000-8000-000000000002';
const COORDINADORA = '20000000-0000-4000-8000-000000000003';
const CONTRATANTE = 'c0000000-0000-4000-8000-000000000001';
const OTRA_PRESTADORA = '22222222-2222-4222-8222-222222222222';
const ADMINISTRADOR_DE_LA_OTRA = '50000000-0000-4000-8000-000000000001';

// Los que arma la prueba. El Legajo y el Cliente llevan el mismo número que su cuenta.
const id = (n) => `f4000000-0000-4000-8000-00000000000${n}`;
const LEGAJO_SIN_ENTRAR = id(1);
const LEGAJO_QUE_ENTRO = id(2);
const LEGAJO_CON_SU_CUENTA = id(3);
const LEGAJO_IMPORTADO = id(4);
const CLIENTE_SIN_ENTRAR = id(5);
const CLIENTE_QUE_ENTRO = id(6);
const servicioDe = (cliente) => cliente.replace('f4', 'f5');

const PERSONA = (persona) => ({ persona });
const TRABAJO = (prestadora, trabajo = 'alta de Asistente') => ({ prestadora, trabajo });
const LA_BASE = {}; // Sin sesión: mira cómo quedaron las filas, sin que nada las filtre.
const IMPORTACION = 'importación de planillas';

const borrar = (tabla, fila) =>
  `WITH t AS (DELETE FROM public.${tabla} WHERE id = '${fila}' RETURNING 1) SELECT count(*)::text FROM t`;

// Cada paso: qué se hace, quién lo hace, qué se le pide a la base y qué tiene que contestar.
const PASOS = [
  // 1. Las personas.
  ['la administración borra un Legajo', PERSONA(ADMINISTRADORA), borrar('asistentes', LEGAJO_SIN_ENTRAR), 'legajo_no_se_borra'],
  ['la administración borra un Cliente', PERSONA(ADMINISTRADORA), borrar('clientes', CLIENTE_SIN_ENTRAR), 'cliente_no_se_borra'],
  ['la administración borra un Servicio', PERSONA(ADMINISTRADORA), borrar('servicios', servicioDe(CLIENTE_SIN_ENTRAR)), 'servicio_no_se_borra'],
  ['la Coordinadora borra un Servicio a su cargo', PERSONA(COORDINADORA), borrar('servicios', servicioDe(CLIENTE_QUE_ENTRO)), 'servicio_no_se_borra'],

  // 2. La otra Prestadora: no los ve, así que no borra ninguno.
  ['la otra Prestadora borra el Legajo', PERSONA(ADMINISTRADOR_DE_LA_OTRA), borrar('asistentes', LEGAJO_SIN_ENTRAR), '0'],
  ['el trabajo de la otra Prestadora borra el Legajo', TRABAJO(OTRA_PRESTADORA), borrar('asistentes', LEGAJO_SIN_ENTRAR), '0'],

  // 3. El trabajo sin persona, con una cuenta que ya entró.
  ['el trabajo borra un Legajo que ya entró', TRABAJO(PRESTADORA), borrar('asistentes', LEGAJO_QUE_ENTRO), 'legajo_no_se_borra'],
  ['el trabajo borra el Servicio de un Cliente que ya entró', TRABAJO(PRESTADORA), borrar('servicios', servicioDe(CLIENTE_QUE_ENTRO)), 'servicio_no_se_borra'],
  ['el trabajo borra un Cliente que ya entró', TRABAJO(PRESTADORA), borrar('clientes', CLIENTE_QUE_ENTRO), 'cliente_no_se_borra'],

  // 4. El alta que no llegó a terminar.
  ['se deshace el Legajo de un alta cortada', TRABAJO(PRESTADORA), borrar('asistentes', LEGAJO_SIN_ENTRAR), '1'],
  ['se deshace el Servicio de un alta cortada', TRABAJO(PRESTADORA), borrar('servicios', servicioDe(CLIENTE_SIN_ENTRAR)), '1'],
  ['se deshace el Cliente de un alta cortada', TRABAJO(PRESTADORA), borrar('clientes', CLIENTE_SIN_ENTRAR), '1'],
  ['se rechaza un Legajo importado', TRABAJO(PRESTADORA, IMPORTACION), borrar('asistentes', LEGAJO_IMPORTADO), '1'],
  ['se borra la cuenta de un alta cortada', TRABAJO(PRESTADORA), `SELECT public.deshacer_el_alta_de_la_cuenta('${LEGAJO_CON_SU_CUENTA}')::text`, 'true'],
  ['quedan sólo los que ya entraron', LA_BASE, `
    SELECT concat_ws('/',
      (SELECT count(*) FROM public.asistentes WHERE id::text LIKE 'f4%'),
      (SELECT count(*) FROM public.clientes WHERE id::text LIKE 'f4%'),
      (SELECT count(*) FROM public.servicios WHERE id::text LIKE 'f5%'))`, '1/1/1'],
];

// Un CUIL inventado, con su dígito verificador.
const PESOS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
const cuil = (n) => {
  for (let documento = 20900000 + n * 100; ; documento += 1) {
    const base = `27${documento}`;
    const resto = 11 - ([...base].reduce((suma, cifra, i) => suma + Number(cifra) * PESOS[i], 0) % 11);
    if (resto < 10) return base + resto;
  }
};

const texto = (v) => (v == null ? 'NULL' : `'${v}'`);
const cuentas = [
  [LEGAJO_SIN_ENTRAR, 'asistente', false],
  [LEGAJO_QUE_ENTRO, 'asistente', true],
  [LEGAJO_CON_SU_CUENTA, 'asistente', false],
  [LEGAJO_IMPORTADO, 'asistente', false],
  [CLIENTE_SIN_ENTRAR, 'cliente', false],
  [CLIENTE_QUE_ENTRO, 'cliente', true],
];
const legajos = cuentas.filter(([, rol]) => rol === 'asistente').map(([cuenta]) => cuenta);
const clientes = cuentas.filter(([, rol]) => rol === 'cliente').map(([cuenta]) => cuenta);

const SQL = `
BEGIN;

-- Hace un pedido con la sesión de quien se diga y contesta el valor o el motivo del rechazo.
CREATE FUNCTION pg_temp.hacer(p_persona uuid, p_prestadora uuid, p_trabajo text, p_pedido text) RETURNS text
LANGUAGE plpgsql AS $f$
DECLARE v text;
BEGIN
  BEGIN
    IF p_persona IS NOT NULL THEN
      PERFORM set_config('request.jwt.claims',
        jsonb_build_object('sub', p_persona, 'role', 'authenticated')::text, true);
      SET LOCAL ROLE authenticated;
    ELSIF p_prestadora IS NOT NULL THEN
      PERFORM set_config('request.jwt.claims',
        jsonb_build_object('role', 'trabajo_sin_persona', 'prestadora_id', p_prestadora, 'trabajo', p_trabajo)::text, true);
      SET LOCAL ROLE trabajo_sin_persona;
    END IF;
    EXECUTE p_pedido INTO v;
  EXCEPTION WHEN OTHERS THEN
    v := SQLERRM;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  RETURN COALESCE(v, 'nada');
END; $f$;

INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, created_at, updated_at, last_sign_in_at)
VALUES ${cuentas.map(([cuenta, , entro], i) => `('00000000-0000-0000-0000-000000000000', '${cuenta}', 'authenticated', 'authenticated', 'no-se-borra-${i}@ejemplo.test', '', now(), now(), ${entro ? 'now()' : 'NULL'})`).join(',\n  ')};
INSERT INTO public.usuarios (id, rol, nombre, prestadora_id)
VALUES ${cuentas.map(([cuenta, rol]) => `('${cuenta}', '${rol}', 'Prueba de borrado', '${PRESTADORA}')`).join(',\n  ')};
INSERT INTO public.asistentes (id, usuario_id, prestadora_id, nombre, genero, dni, documento_tipo, documento_numero, pendiente_conformidad)
VALUES ${legajos.map((l, i) => `('${l}', '${l}', '${PRESTADORA}', 'Prueba de borrado', 'femenino', '${cuil(i).slice(2, 10)}', 'cuil', '${cuil(i)}', ${l === LEGAJO_IMPORTADO})`).join(',\n  ')};
INSERT INTO public.clientes (id, usuario_id, prestadora_id, contratante_persona_id)
VALUES ${clientes.map((c) => `('${c}', '${c}', '${PRESTADORA}', '${CONTRATANTE}')`).join(',\n  ')};
INSERT INTO public.servicios (id, prestadora_id, cliente_id, etiqueta, coordinador_id, vigente_desde)
VALUES ${clientes.map((c) => `('${servicioDe(c)}', '${PRESTADORA}', '${c}', 'Prueba de borrado', '${COORDINADORA}', current_date)`).join(',\n  ')};

${PASOS.map(([, quien, pedir]) => `SELECT 'PASO:' || replace(pg_temp.hacer(${texto(quien.persona)}, ${texto(quien.prestadora)}, ${texto(quien.trabajo)}, $pedido$${pedir}$pedido$), E'\\n', ' ');`).join('\n')}

ROLLBACK;
`;

const corrida = spawnSync(
  'docker',
  ['exec', '-i', CONTENEDOR, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qtA'],
  { input: SQL, encoding: 'utf8' },
);
if (corrida.error || corrida.status !== 0) {
  console.error('La prueba no pudo correr hasta el final.');
  console.error(corrida.error?.message ?? corrida.stderr.trim());
  process.exit(1);
}

const obtenido = corrida.stdout.split(/\r?\n/).filter((r) => r.startsWith('PASO:')).map((r) => r.slice(5));
const fallas = [];
if (obtenido.length !== PASOS.length) {
  fallas.push(`La prueba anotó ${obtenido.length} resultados y se esperaban ${PASOS.length}.`);
}
PASOS.forEach(([que, , , valor], i) => {
  if (obtenido[i] !== valor) fallas.push(`${que}: se esperaba «${valor}» y la base contestó «${obtenido[i]}».`);
});

if (fallas.length) {
  for (const f of fallas) console.error(f);
  process.exit(1);
}
console.log(`La base no deja borrar un Legajo, un Cliente ni un Servicio (${PASOS.length} pasos), y sigue deshaciendo el alta que no llegó a terminar.`);
