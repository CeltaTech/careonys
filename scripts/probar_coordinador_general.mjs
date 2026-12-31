// ---------------------------------------------------------------------------
// probar_coordinador_general.mjs — ¿hasta dónde llega el Coordinador general?
//
// Uso, desde la raíz del producto, con la base local levantada y sembrada:
//   node scripts/probar_coordinador_general.mjs
//
// Devuelve 0 si la base se comportó como debe y 1 si no.
//
// QUÉ PRUEBA. Que la persona nombrada ve lo mismo que el Administrador en Servicios, Clientes,
// Pacientes, turnos y Asistentes; que asigna, quita y veta; que no recibe la facturación ni puede
// nombrar a nadie; y que los demás coordinadores, la otra Prestadora y quien no inició sesión
// siguen como estaban. Todo corre en una transacción que se deshace al final.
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

const SQL = String.raw`
BEGIN;
CREATE TEMP TABLE resultados (orden serial, caso text, esperado text, recibido text);
CREATE TEMP TABLE v (admin uuid, coord uuid, general uuid, otra uuid, ajena uuid, servicio uuid);
CREATE FUNCTION pg_temp.como(u uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', jsonb_build_object('role','authenticated','sub',u)::text, true) $$;
CREATE FUNCTION pg_temp.intentar(q text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE n int; BEGIN EXECUTE q; GET DIAGNOSTICS n = ROW_COUNT; RETURN n::text; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.anotar(c text, e text, r text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO resultados (caso, esperado, recibido) VALUES (c, e, r) $$;
CREATE FUNCTION pg_temp.alcance() RETURNS text LANGUAGE sql AS $$
  SELECT concat_ws(' ', (SELECT count(*) FROM servicios), (SELECT count(*) FROM clientes), (SELECT count(*) FROM pacientes),
                        (SELECT count(*) FROM turnos_guardia), (SELECT count(*) FROM asistentes)) $$;
GRANT ALL ON resultados, v TO authenticated, anon;
GRANT ALL ON SEQUENCE resultados_orden_seq TO authenticated, anon;
GRANT EXECUTE ON FUNCTION pg_temp.como(uuid), pg_temp.intentar(text), pg_temp.anotar(text,text,text), pg_temp.alcance() TO authenticated, anon;

-- La Prestadora de la siembra, una coordinadora inventada sin Servicios y otra que será la general.
INSERT INTO v VALUES ('20000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000003',
  gen_random_uuid(), gen_random_uuid(), '50000000-0000-4000-8000-000000000002', NULL);
INSERT INTO auth.users (instance_id, id, aud, role, email, created_at, updated_at)
  SELECT '00000000-0000-0000-0000-000000000000', x, 'authenticated', 'authenticated', x || '@ejemplo.test', now(), now()
    FROM v, unnest(ARRAY[general, otra]) x;
INSERT INTO usuarios (id, rol, nombre, prestadora_id)
  SELECT x, 'coordinador', 'Coordinadora inventada', '11111111-1111-4111-8111-111111111111' FROM v, unnest(ARRAY[general, otra]) x;
UPDATE v SET servicio = (SELECT id FROM servicios WHERE prestadora_id = '11111111-1111-4111-8111-111111111111'
                          AND estado = 'vigente' ORDER BY id LIMIT 1);
CREATE TEMP TABLE antes AS SELECT 'x'::text AS admin; GRANT ALL ON antes TO authenticated;

SET LOCAL ROLE authenticated;
SELECT pg_temp.como(general) FROM v;
SELECT pg_temp.anotar('sin nombrar no alcanza nada', '0 0 0 0 0', pg_temp.alcance());
SELECT pg_temp.anotar('no puede nombrarse', '0', pg_temp.intentar(format('UPDATE configuracion_coordinacion SET coordinador_general_id = %L', general))) FROM v;

SELECT pg_temp.como(admin) FROM v;
UPDATE antes SET admin = pg_temp.alcance();
SELECT pg_temp.anotar('la Prestadora tiene datos para mirar', 'false', (admin LIKE '0 %')::text) FROM antes;
SELECT pg_temp.anotar('no se nombra a alguien de otra Prestadora', 'el_asignado_no_coordina_en_la_prestadora',
  pg_temp.intentar(format($q$INSERT INTO configuracion_coordinacion VALUES ('11111111-1111-4111-8111-111111111111', %L)
    ON CONFLICT (prestadora_id) DO UPDATE SET coordinador_general_id = EXCLUDED.coordinador_general_id$q$, ajena))) FROM v;
SELECT pg_temp.anotar('el Administrador nombra', '1',
  pg_temp.intentar(format($q$INSERT INTO configuracion_coordinacion VALUES ('11111111-1111-4111-8111-111111111111', %L)
    ON CONFLICT (prestadora_id) DO UPDATE SET coordinador_general_id = EXCLUDED.coordinador_general_id$q$, general))) FROM v;

SELECT pg_temp.como(otra) FROM v;
SELECT pg_temp.anotar('otra coordinadora sigue sin alcanzar nada', '0 0 0 0 0', pg_temp.alcance());
SELECT pg_temp.como(coord) FROM v;
SELECT pg_temp.anotar('una coordinadora no reparte Servicios', 'el_coordinador_lo_asigna_la_administracion',
  pg_temp.intentar(format('UPDATE servicios SET coordinador_id = %L WHERE id = %L', otra, servicio))) FROM v;

SELECT pg_temp.como(general) FROM v;
SELECT pg_temp.anotar('la general alcanza lo mismo que el Administrador', admin, pg_temp.alcance()) FROM antes;
SELECT pg_temp.anotar('gestiona Servicios', 'true', interno.tiene_permiso('gestionar_servicios')::text);
SELECT pg_temp.anotar('no recibe la facturación', 'false', interno.tiene_permiso('ver_facturacion_cliente')::text);
SELECT pg_temp.anotar('recibe la lista de coordinadores', 'true', (count(*) >= 3)::text) FROM v, coordinadores_sugeridos_para_el_servicio(v.servicio);
SELECT pg_temp.anotar('le asigna un Servicio a otra', '1',
  pg_temp.intentar(format('UPDATE servicios SET coordinador_id = %L WHERE id = %L', otra, servicio))) FROM v;
SELECT pg_temp.anotar('no nombra a otra general', '0', pg_temp.intentar('UPDATE configuracion_coordinacion SET coordinador_general_id = NULL'));

SELECT pg_temp.como(otra) FROM v;
SELECT pg_temp.anotar('la asignada ve ese Servicio y ninguno más', '1', (SELECT count(*) FROM servicios)::text);
SELECT pg_temp.como(general) FROM v;
SELECT pg_temp.anotar('se lo quita y lo toma', '1',
  pg_temp.intentar(format('UPDATE servicios SET coordinador_id = %L WHERE id = %L', general, servicio))) FROM v;

RESET ROLE;
INSERT INTO decisiones_de_coordinacion (id, prestadora_id, servicio_id, clase, rango, transaccion, decidida_por)
  SELECT d.id, '11111111-1111-4111-8111-111111111111', servicio, 'servicio', 1, 1, d.quien
    FROM v, LATERAL (VALUES ('a0000000-0000-4000-8000-000000000001'::uuid, coord), ('a0000000-0000-4000-8000-000000000002'::uuid, general)) d(id, quien);
SET LOCAL ROLE authenticated;
SELECT pg_temp.anotar('ve la decisión de otra', '1', (SELECT count(*) FROM decisiones_de_coordinacion WHERE id = 'a0000000-0000-4000-8000-000000000001')::text);
SELECT pg_temp.anotar('no veta la propia', 'sin_permiso', pg_temp.intentar($q$SELECT vetar_decision('a0000000-0000-4000-8000-000000000002', 'Motivo inventado')$q$));
SELECT pg_temp.anotar('veta la de otra', '1', pg_temp.intentar($q$SELECT vetar_decision('a0000000-0000-4000-8000-000000000001', 'Motivo inventado')$q$));

SELECT pg_temp.como(ajena) FROM v;
SELECT pg_temp.anotar('otra Prestadora no ve ese Servicio', '0', (SELECT count(*) FROM servicios s, v WHERE s.id = v.servicio)::text);
SELECT pg_temp.anotar('ni quién es la general', '0', (SELECT count(*) FROM configuracion_coordinacion WHERE prestadora_id = '11111111-1111-4111-8111-111111111111')::text);
RESET ROLE;
SELECT pg_temp.anotar('sin sesión no se pregunta', 'false', has_function_privilege('anon', 'public.soy_coordinador_general()', 'execute')::text);
UPDATE usuarios SET desactivada_en = now(), motivo_de_la_desactivacion = 'Motivo inventado' WHERE id = (SELECT general FROM v);
SET LOCAL ROLE authenticated;
SELECT pg_temp.como(general) FROM v;
SELECT pg_temp.anotar('desactivada deja de alcanzar', '0 0 0 0 0', pg_temp.alcance());
RESET ROLE;

SELECT 'PASO:' || jsonb_build_object('caso', caso, 'esperado', esperado, 'recibido', recibido)::text FROM resultados ORDER BY orden;
ROLLBACK;
`;

const CASOS = 22;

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

const resultados = corrida.stdout.split(/\r?\n/).filter((r) => r.startsWith('PASO:')).map((r) => JSON.parse(r.slice(5)));
const fallas = resultados
  .filter((r) => r.recibido !== r.esperado)
  .map((r) => `${r.caso}: se esperaba «${r.esperado}» y la base contestó «${r.recibido ?? 'nada'}».`);
if (resultados.length !== CASOS) {
  fallas.push(`La prueba anotó ${resultados.length} resultados y se esperaban ${CASOS}.`);
}

if (fallas.length) {
  for (const f of fallas) console.error(f);
  process.exit(1);
}
console.log(`El Coordinador general alcanza lo de todos los coordinadores de su Prestadora, y nadie más (${CASOS} casos).`);
