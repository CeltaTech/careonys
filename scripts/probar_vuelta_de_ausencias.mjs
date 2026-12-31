// ---------------------------------------------------------------------------
// probar_vuelta_de_ausencias.mjs — ¿cómo vuelve una persona de un franco o de unas vacaciones?
//
// Uso, desde la raíz del producto, con la base local levantada y sembrada:
//   node scripts/probar_vuelta_de_ausencias.mjs
//
// Devuelve 0 si la base se comportó como debe y 1 si no.
//
// QUÉ PRUEBA. Que el franco anota solo la vuelta; que el Asistente y el Coordinador confirman la
// vuelta de sus vacaciones, y sólo de las suyas; que correr las vacaciones obliga a confirmar otra
// vez; y que las demás ausencias siguen como estaban. Todo corre en una transacción que se deshace.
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
CREATE TEMP TABLE v AS SELECT '11111111-1111-4111-8111-111111111111'::uuid prestadora,
  '20000000-0000-4000-8000-000000000002'::uuid admin, '20000000-0000-4000-8000-000000000003'::uuid coord,
  '50000000-0000-4000-8000-000000000001'::uuid ajeno, a.id asistente, a.usuario_id,
  interno.hoy_de_la_prestadora(a.prestadora_id) hoy
  FROM asistentes a WHERE a.prestadora_id = '11111111-1111-4111-8111-111111111111' AND a.usuario_id IS NOT NULL
  ORDER BY a.id LIMIT 1;
CREATE FUNCTION pg_temp.como(u uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', jsonb_build_object('role','authenticated','sub',u)::text, true) $$;
CREATE FUNCTION pg_temp.intentar(q text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE r text; BEGIN EXECUTE q INTO r; RETURN coalesce(r, 'nada'); EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.anotar(c text, e text, r text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO resultados (caso, esperado, recibido) VALUES (c, e, r) $$;
CREATE FUNCTION pg_temp.confirmar(a uuid) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.intentar(format('SELECT confirmar_mi_vuelta(%L)', a)) $$;
GRANT ALL ON resultados, v TO authenticated, anon;
GRANT ALL ON SEQUENCE resultados_orden_seq TO authenticated, anon;
GRANT EXECUTE ON FUNCTION pg_temp.como(uuid), pg_temp.intentar(text), pg_temp.anotar(text,text,text), pg_temp.confirmar(uuid) TO authenticated, anon;
DELETE FROM ausencias WHERE asistente_id IN (SELECT asistente FROM v) OR usuario_id IN (SELECT coord FROM v);

SET LOCAL ROLE authenticated;
SELECT pg_temp.como(admin) FROM v;
INSERT INTO ausencias (id, prestadora_id, asistente_id, tipo, fecha_inicio, fecha_fin)
  SELECT x.id::uuid, prestadora, asistente, x.tipo, hoy + x.d, hoy + x.h FROM v, (VALUES
    ('a0000000-0000-4000-8000-000000000001', 'franco', 40, 41),
    ('a0000000-0000-4000-8000-000000000002', 'vacaciones', -10, 2),
    ('a0000000-0000-4000-8000-000000000003', 'otra_licencia', -30, -20),
    ('a0000000-0000-4000-8000-000000000004', 'vacaciones', 60, 70)) x(id, tipo, d, h);
INSERT INTO ausencias (id, prestadora_id, usuario_id, tipo, fecha_inicio, fecha_fin)
  SELECT 'a0000000-0000-4000-8000-000000000005', prestadora, coord, 'vacaciones', hoy - 10, hoy - 3 FROM v;

SELECT pg_temp.anotar('el franco vuelve solo al día siguiente', '1', (a.fecha_vuelta_real - a.fecha_fin)::text)
  FROM ausencias a WHERE id = 'a0000000-0000-4000-8000-000000000001';
UPDATE ausencias SET fecha_fin = fecha_fin + 3 WHERE id = 'a0000000-0000-4000-8000-000000000001';
SELECT pg_temp.anotar('al correr el franco se corre la vuelta', '1', (a.fecha_vuelta_real - a.fecha_fin)::text)
  FROM ausencias a WHERE id = 'a0000000-0000-4000-8000-000000000001';
SELECT pg_temp.anotar('las demás ausencias no anotan la vuelta solas', '0', count(fecha_vuelta_real)::text)
  FROM ausencias a WHERE id IN ('a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000005');
SELECT pg_temp.anotar('el Administrador no confirma la vuelta de otro', 'no_encontrado', pg_temp.confirmar('a0000000-0000-4000-8000-000000000002'));

SELECT pg_temp.como(coord) FROM v;
SELECT pg_temp.anotar('el Coordinador no confirma la vuelta de un Asistente', 'no_encontrado', pg_temp.confirmar('a0000000-0000-4000-8000-000000000002'));
SELECT pg_temp.anotar('el Coordinador ve las suyas, para hoy', '5 0', (SELECT right(ausencia_id::text, 1) || ' ' || (vuelve_el - hoy) FROM mi_vuelta_de_vacaciones(), v));
SELECT pg_temp.anotar('el Coordinador confirma con la fecha pasada', hoy::text, pg_temp.confirmar('a0000000-0000-4000-8000-000000000005')) FROM v;
SELECT pg_temp.anotar('no le queda nada por confirmar', '0', (SELECT count(*)::text FROM mi_vuelta_de_vacaciones()));

SELECT pg_temp.como(usuario_id) FROM v;
SELECT pg_temp.anotar('el Asistente ve las que está gozando', '2 3', (SELECT right(ausencia_id::text, 1) || ' ' || (vuelve_el - hoy) FROM mi_vuelta_de_vacaciones(), v));
SELECT pg_temp.anotar('no confirma las que no empezaron', 'no_encontrado', pg_temp.confirmar('a0000000-0000-4000-8000-000000000004'));
SELECT pg_temp.anotar('no confirma la vuelta de una licencia', 'no_encontrado', pg_temp.confirmar('a0000000-0000-4000-8000-000000000003'));
SELECT pg_temp.anotar('el Asistente confirma la vuelta', (hoy + 3)::text, pg_temp.confirmar('a0000000-0000-4000-8000-000000000002')) FROM v;
SELECT pg_temp.anotar('confirmar dos veces no es un error', (hoy + 3)::text, pg_temp.confirmar('a0000000-0000-4000-8000-000000000002')) FROM v;

SELECT pg_temp.como(ajeno) FROM v;
SELECT pg_temp.anotar('otra Prestadora no confirma nada', 'no_encontrado', pg_temp.confirmar('a0000000-0000-4000-8000-000000000002'));

SELECT pg_temp.como(admin) FROM v;
SELECT pg_temp.anotar('las del Coordinador terminaron ayer y duraron 10 días', '-1 10', (a.fecha_fin - hoy) || ' ' || a.dias_computados::int)
  FROM ausencias a, v WHERE a.id = 'a0000000-0000-4000-8000-000000000005';
UPDATE ausencias SET fecha_fin = fecha_fin + 5 WHERE id = 'a0000000-0000-4000-8000-000000000002';
SELECT pg_temp.anotar('al correr las vacaciones hay que confirmar otra vez', 'nada', coalesce(fecha_vuelta_real::text, 'nada'))
  FROM ausencias WHERE id = 'a0000000-0000-4000-8000-000000000002';
UPDATE ausencias a SET fecha_fin = hoy, fecha_vuelta_real = hoy + 1 FROM v WHERE a.id = 'a0000000-0000-4000-8000-000000000002';
SELECT pg_temp.anotar('la vuelta anotada desde el Panel queda', '1', (fecha_vuelta_real - hoy)::text)
  FROM ausencias, v WHERE id = 'a0000000-0000-4000-8000-000000000002';

SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);
SELECT pg_temp.anotar('sin sesión no se pregunta', 'permission denied for function mi_vuelta_de_vacaciones', pg_temp.intentar('SELECT count(*) FROM mi_vuelta_de_vacaciones()'));
SELECT pg_temp.anotar('sin sesión no se confirma', 'permission denied for function confirmar_mi_vuelta', pg_temp.confirmar('a0000000-0000-4000-8000-000000000002'));

RESET ROLE;
SELECT 'PASO:' || json_build_object('caso', caso, 'esperado', esperado, 'recibido', recibido) FROM resultados ORDER BY orden;
ROLLBACK;
`;

const CASOS = 19;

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
console.log(`Los francos vuelven solos y cada persona confirma sólo la vuelta de sus vacaciones (${CASOS} casos).`);
