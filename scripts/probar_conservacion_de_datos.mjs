// ---------------------------------------------------------------------------
// probar_conservacion_de_datos.mjs — ¿el motor de conservación decide por el país y lo explica?
//
// Uso, desde la raíz del producto, con la base local levantada:
//   node scripts/probar_conservacion_de_datos.mjs
//
// Devuelve 0 si todo se cumplió y 1 si algo falló.
//
// QUÉ HACE. Crea dos Prestadoras inventadas, una de Argentina y otra de un país inventado «ZZ» con
// una regla inventada: dos años desde el último registro. Les carga el mismo Paciente con las mismas
// fechas —un registro de 2014 y el último de mayo de 2023— y comprueba:
//   1. que el motor decide distinto en cada una y cita la regla que aplicó: en Argentina no venció
//      (diez años desde la última atención, Ley 26.529), y en ZZ sí (la regla inventada). Y que
//      cada país con su regla cargada da, con esas mismas fechas, su propio vencimiento y su
//      propia norma; en Panamá, además, que sin fecha de fallecimiento no hay vencimiento y con
//      ella corre desde ese día;
//   2. que el aviso diario está pendiente sólo en ZZ;
//   3. que ni el Paciente ni una versión del registro clínico se pueden borrar por fuera;
//   4. que la fecha de fallecimiento no acepta una fecha futura y que su cambio queda registrado;
//   5. que la administración de ZZ ve la historia vencida, no la puede borrar mientras está
//      congelada, no puede congelar más de diez años, y la borra al levantar el congelamiento;
//   6. que no alcanza al Paciente de la otra Prestadora;
//   7. que después del borrado quedan el Paciente y la persona, y la historia de Argentina intacta;
//   8. que la historia clínica que vuelve con un respaldo restaurado se vuelve a borrar;
//   9. que el trabajo automático la vuelve a borrar solo, con la cuenta del trabajo de esa sola
//      Prestadora, que lo anota en el registro de actividad, y que quien inició sesión no puede
//      llamarlo.
//
// CÓMO ENTRA. Adentro de la base local, como dueño para cargar los datos y como `authenticated` para
// actuar como la administración. Los datos viejos se cargan sin disparar los
// controles de alta, porque simulan registros de hace años. No usa contraseñas ni claves, y todo
// corre adentro de una transacción que se deshace al final. Si la migración del motor todavía no
// está aplicada en la base local, la corre adentro de esa misma transacción, y lo mismo con la de
// la reaplicación de los borrados y con la de los plazos de cada país.
//
// POR QUÉ PUEDE FALLAR. Cada comprobación exige un resultado positivo —una fila con la regla, un
// error con su motivo—, no sólo la ausencia de algo: una base que lo niega todo no pasa.
// ---------------------------------------------------------------------------

import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const MIGRACION = join(RAIZ, 'supabase', 'migrations', '20270601001000_el_motor_de_conservacion.sql');

const CONTENEDOR = process.env.CONTENEDOR_BASE || (() => {
  const toml = readFileSync(join(RAIZ, 'supabase', 'config.toml'), 'utf8');
  const id = toml.match(/^\s*project_id\s*=\s*"([^"]+)"/m);
  if (!id) throw new Error('No encontré project_id en supabase/config.toml.');
  return `supabase_db_${id[1]}`;
})();

function correr(sql) {
  return spawnSync(
    'docker',
    ['exec', '-i', CONTENEDOR, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qtA'],
    { input: sql, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
}

const yaEsta = correr(
  "SELECT to_regprocedure('interno.conservacion_de_historias_clinicas(uuid)') IS NOT NULL;",
);
if (yaEsta.status !== 0) {
  console.error(`La base local no contestó:\n${yaEsta.stderr || yaEsta.error?.message}`);
  process.exit(1);
}
const REAPLICACION = join(RAIZ, 'supabase', 'migrations',
  '20270601005000_los_borrados_de_historias_clinicas_se_reaplican_solos.sql');
const yaEstaLaReaplicacion = correr(
  "SELECT to_regprocedure('public.reaplicar_borrados_de_historia_clinica()') IS NOT NULL;",
);
const migracion = (yaEsta.stdout.trim() === 't' ? '' : readFileSync(MIGRACION, 'utf8'))
  + (yaEstaLaReaplicacion.stdout.trim() === 't' ? '' : `
${readFileSync(REAPLICACION, 'utf8')}`)
  // Volver a correrla no cambia nada: lo que ya está cargado se saltea.
  + `\n${readFileSync(join(RAIZ, 'supabase', 'migrations',
    '20270601008500_la_conservacion_de_la_historia_clinica_por_pais.sql'), 'utf8')}`;

const AR = 'aaaaaaaa-0000-4000-8000-000000000001';
const ZZ = 'aaaaaaaa-0000-4000-8000-000000000002';
const PAC_AR = 'cccccccc-0000-4000-8000-000000000001';
const PAC_ZZ = 'cccccccc-0000-4000-8000-000000000002';
const ADMIN_ZZ = 'dddddddd-0000-4000-8000-000000000002';

// Lo que cada país tiene que decidir con el último registro del 2023-05-01. `null` es que no vence.
const PAISES = [
  ['BR', '2043-05-01', 'Lei 13.787/2018, art. 6'],
  ['CL', '2038-05-01', 'Decreto 41/2012, art. 11'],
  ['CO', '2038-05-01', 'Resolución 1995/1999, modificada por la Resolución 839/2017'],
  ['MX', null, 'NOM-004-SSA3-2012, num. 5.4'],
  ['PA', null, 'Ley 68 de 2003, art. 49'],
  ['PE', '2043-05-01', 'NTS 139-MINSA/2018/DGAIN, num. 5.3.1'],
  ['UY', null, 'Decreto 242/017, art. 13'],
].map(([pais, vence, fuente], i) => ({
  pais, vence, fuente,
  prestadora: `aaaaaaaa-0000-4000-8000-0000000001${10 + i}`,
  persona: `bbbbbbbb-0000-4000-8000-0000000001${10 + i}`,
  paciente: `cccccccc-0000-4000-8000-0000000001${10 + i}`,
}));
const filas = (armar) => PAISES.map(armar).join(',\n  ');

const prueba = `
INSERT INTO reglas_de_conservacion
  (jurisdiccion, clase_de_registro, tramo, hecho_de_inicio, plazo_meses, al_vencer, fuente, vigencia_desde)
VALUES ('ZZ', 'historia_clinica', 1, 'ultimo_registro', 24, 'avisar', 'Norma inventada ZZ 1/2020, art. 3', DATE '2020-01-01');

SET LOCAL session_replication_role = replica;
INSERT INTO prestadoras (id, razon_social, nombre_fantasia, moneda, pais, zona_horaria) VALUES
  ('${AR}', 'Prueba AR SA', 'Prueba AR', 'ARS', 'AR', 'America/Argentina/Buenos_Aires'),
  ('${ZZ}', 'Prueba ZZ SA', 'Prueba ZZ', 'ARS', 'ZZ', 'America/Argentina/Buenos_Aires');
INSERT INTO personas (id, prestadora_id, clase, nombre, apellido, fecha_nacimiento) VALUES
  ('bbbbbbbb-0000-4000-8000-000000000001', '${AR}', 'fisica', 'Ana', 'Inventada', DATE '1940-02-02'),
  ('bbbbbbbb-0000-4000-8000-000000000002', '${ZZ}', 'fisica', 'Ana', 'Inventada', DATE '1940-02-02');
INSERT INTO pacientes (id, prestadora_id, persona_id) VALUES
  ('${PAC_AR}', '${AR}', 'bbbbbbbb-0000-4000-8000-000000000001'),
  ('${PAC_ZZ}', '${ZZ}', 'bbbbbbbb-0000-4000-8000-000000000002');
INSERT INTO alertas (prestadora_id, paciente_id, nivel, created_at)
SELECT p, c, 'amarilla', f
  FROM (VALUES ('${AR}'::uuid, '${PAC_AR}'::uuid), ('${ZZ}'::uuid, '${PAC_ZZ}'::uuid)) x(p, c),
       (VALUES (TIMESTAMPTZ '2014-03-10 12:00-03'), (TIMESTAMPTZ '2023-05-01 12:00-03')) y(f);
INSERT INTO prestadoras (id, razon_social, nombre_fantasia, moneda, pais, zona_horaria) VALUES
  ${filas((x) => `('${x.prestadora}', 'Prueba ${x.pais} SA', 'Prueba ${x.pais}', 'ARS', '${x.pais}', 'America/Argentina/Buenos_Aires')`)};
INSERT INTO personas (id, prestadora_id, clase, nombre, apellido, fecha_nacimiento) VALUES
  ${filas((x) => `('${x.persona}', '${x.prestadora}', 'fisica', 'Ana', 'Inventada', DATE '1940-02-02')`)};
INSERT INTO pacientes (id, prestadora_id, persona_id) VALUES
  ${filas((x) => `('${x.paciente}', '${x.prestadora}', '${x.persona}')`)};
INSERT INTO alertas (prestadora_id, paciente_id, nivel, created_at) VALUES
  ${filas((x) => ['2014-03-10', '2023-05-01'].map((f) => `('${x.prestadora}', '${x.paciente}', 'amarilla', TIMESTAMPTZ '${f} 12:00-03')`).join(', '))};
SET LOCAL session_replication_role = origin;

-- 1. Mismas fechas, dos decisiones, cada una con su regla.
DO $$
DECLARE ar record; zz record;
BEGIN
  SELECT * INTO ar FROM interno.conservacion_de_historias_clinicas('${AR}');
  SELECT * INTO zz FROM interno.conservacion_de_historias_clinicas('${ZZ}');
  IF ar.vencida OR ar.fuente <> 'Ley 26.529, art. 18' OR ar.hecho_de_inicio <> 'ultima_atencion'
     OR ar.inicio <> DATE '2023-05-01' OR ar.vence_el <> DATE '2033-05-01' THEN
    RAISE EXCEPTION 'FALLA: Argentina decidió %', row_to_json(ar);
  END IF;
  IF NOT zz.vencida OR zz.fuente <> 'Norma inventada ZZ 1/2020, art. 3' OR zz.hecho_de_inicio <> 'ultimo_registro'
     OR zz.inicio <> DATE '2023-05-01' OR zz.vence_el <> DATE '2025-05-01' THEN
    RAISE EXCEPTION 'FALLA: ZZ decidió %', row_to_json(zz);
  END IF;
  RAISE NOTICE 'ok: AR no vencida, vence el % por «%»; ZZ vencida el % por «%»',
    ar.vence_el, ar.fuente, zz.vence_el, zz.fuente;
END $$;
${PAISES.map((x) => `DO $$
DECLARE r record;
BEGIN
  SELECT * INTO STRICT r FROM interno.conservacion_de_historias_clinicas('${x.prestadora}');
  IF r.vencida IS NOT FALSE OR r.fuente IS DISTINCT FROM '${x.fuente}'
     OR r.vence_el IS DISTINCT FROM ${x.vence ? `DATE '${x.vence}'` : 'NULL::date'} THEN
    RAISE EXCEPTION 'FALLA: ${x.pais} decidió %', row_to_json(r);
  END IF;
  RAISE NOTICE 'ok: ${x.pais} ${x.vence ? `vence el ${x.vence}` : 'no vence'} por «%»', r.fuente;
END $$;`).join('\n')}
DO $$
DECLARE r record;
BEGIN
  UPDATE personas SET fecha_fallecimiento = DATE '2024-01-15' WHERE id = '${PAISES.find((x) => x.pais === 'PA').persona}';
  SELECT * INTO STRICT r FROM interno.conservacion_de_historias_clinicas('${PAISES.find((x) => x.pais === 'PA').prestadora}');
  IF r.vence_el IS DISTINCT FROM DATE '2044-01-15' THEN
    RAISE EXCEPTION 'FALLA: PA con fallecimiento decidió %', row_to_json(r);
  END IF;
  RAISE NOTICE 'ok: PA con fecha de fallecimiento vence el %', r.vence_el;
END $$;

-- 2. El aviso, sólo donde venció.
DO $$ BEGIN
  IF interno.aviso_de_historias_clinicas_vencidas_pendiente('${AR}') <> 0
     OR interno.aviso_de_historias_clinicas_vencidas_pendiente('${ZZ}') <> 1 THEN
    RAISE EXCEPTION 'FALLA: el aviso pendiente no es 0 en AR y 1 en ZZ';
  END IF;
  RAISE NOTICE 'ok: aviso pendiente sólo en ZZ';
END $$;

-- 3. Las protecciones, por fuera del borrado.
DO $$ BEGIN
  DELETE FROM pacientes WHERE id = '${PAC_ZZ}';
  RAISE EXCEPTION 'FALLA: el Paciente se borró';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'paciente_no_se_borra' THEN RAISE; END IF;
  RAISE NOTICE 'ok: el Paciente no se borra';
END $$;
INSERT INTO alertas (prestadora_id, paciente_id, nivel) VALUES ('${AR}', '${PAC_AR}', 'verde');
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM versiones_registro_clinico WHERE tabla = 'alertas' AND prestadora_id = '${AR}') THEN
    RAISE EXCEPTION 'FALLA: la alerta nueva no se versionó';
  END IF;
  DELETE FROM versiones_registro_clinico WHERE prestadora_id = '${AR}';
  RAISE EXCEPTION 'FALLA: la versión se borró';
EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'ok: la alerta se versiona y su versión no se borra';
END $$;

-- 4. La fecha de fallecimiento.
DO $$ BEGIN
  UPDATE personas SET fecha_fallecimiento = DATE '2999-01-01' WHERE id = 'bbbbbbbb-0000-4000-8000-000000000002';
  RAISE EXCEPTION 'FALLA: aceptó una fecha de fallecimiento futura';
EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: fecha de fallecimiento futura rechazada';
END $$;

INSERT INTO auth.users (id, instance_id, aud, role, email)
VALUES ('${ADMIN_ZZ}', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin.zz@ejemplo.invalid');
INSERT INTO usuarios (id, rol, nombre, prestadora_id) VALUES ('${ADMIN_ZZ}', 'admin_prestadora', 'Admin ZZ', '${ZZ}');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"${ADMIN_ZZ}","role":"authenticated"}', true);

UPDATE personas SET fecha_fallecimiento = DATE '2023-06-01' WHERE id = 'bbbbbbbb-0000-4000-8000-000000000002';

-- 5. La administración de ZZ: lista, congelamiento, borrado.
DO $$
DECLARE v record; v_id uuid;
BEGIN
  SELECT * INTO v FROM historias_clinicas_vencidas();
  IF v.paciente_id IS DISTINCT FROM '${PAC_ZZ}'::uuid OR v.fuente <> 'Norma inventada ZZ 1/2020, art. 3' THEN
    RAISE EXCEPTION 'FALLA: la lista de vencidas de ZZ trae %', row_to_json(v);
  END IF;
  v_id := congelar_por_reclamo('${PAC_ZZ}', 'Queja inventada', current_date + 30);
  BEGIN
    PERFORM * FROM borrar_historia_clinica('${PAC_ZZ}');
    RAISE EXCEPTION 'FALLA: borró una historia congelada';
  EXCEPTION WHEN object_not_in_prerequisite_state THEN
    IF SQLERRM <> 'historia_congelada' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM congelar_por_reclamo('${PAC_ZZ}', 'Otra', (current_date + interval '11 years')::date);
    RAISE EXCEPTION 'FALLA: aceptó un congelamiento de más de diez años';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  IF (SELECT count(*) FROM congelamientos_vigentes()) <> 1 THEN
    RAISE EXCEPTION 'FALLA: los congelamientos vigentes no son uno';
  END IF;
  PERFORM levantar_congelamiento(v_id);
  PERFORM * FROM borrar_historia_clinica('${PAC_ZZ}');
  RAISE NOTICE 'ok: congelada no se borra, más de diez años no, levantada se borra';
END $$;

-- 6. No alcanza a la otra Prestadora.
DO $$ BEGIN
  PERFORM * FROM borrar_historia_clinica('${PAC_AR}');
  RAISE EXCEPTION 'FALLA: borró en otra Prestadora';
EXCEPTION WHEN no_data_found THEN RAISE NOTICE 'ok: no alcanza al Paciente de AR';
END $$;

RESET ROLE;

-- 7. Lo que queda.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM alertas WHERE prestadora_id = '${ZZ}')
     OR EXISTS (SELECT 1 FROM versiones_registro_clinico WHERE prestadora_id = '${ZZ}') THEN
    RAISE EXCEPTION 'FALLA: quedó historia clínica en ZZ';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pacientes WHERE id = '${PAC_ZZ}')
     OR NOT EXISTS (SELECT 1 FROM personas WHERE id = 'bbbbbbbb-0000-4000-8000-000000000002') THEN
    RAISE EXCEPTION 'FALLA: se borró el Paciente o la persona';
  END IF;
  IF (SELECT count(*) FROM alertas WHERE prestadora_id = '${AR}') <> 3 THEN
    RAISE EXCEPTION 'FALLA: se tocó la historia de AR';
  END IF;
  IF (SELECT array_agg(accion ORDER BY accion) FROM registro_actividad WHERE prestadora_id = '${ZZ}')
     <> ARRAY['alta_de_congelamiento', 'borrado_de_historia_clinica', 'cambio_de_fecha_de_fallecimiento',
              'levantamiento_de_congelamiento'] THEN
    RAISE EXCEPTION 'FALLA: el registro de actividad de ZZ no tiene las cuatro acciones';
  END IF;
  RAISE NOTICE 'ok: queda el Paciente y su persona, AR intacta, cuatro acciones registradas';
END $$;

-- 8. El respaldo restaurado trae la historia de vuelta, y se vuelve a borrar.
SET LOCAL session_replication_role = replica;
INSERT INTO alertas (prestadora_id, paciente_id, nivel, created_at)
VALUES ('${ZZ}', '${PAC_ZZ}', 'roja', TIMESTAMPTZ '2014-03-10 12:00-03');
SET LOCAL session_replication_role = origin;
DO $$
DECLARE v_cuantos integer;
BEGIN
  -- En dos sentencias: una sola consulta no vería lo que borra la función que llama.
  v_cuantos := interno.reaplicar_borrados_de_historia_clinica('${ZZ}');
  IF v_cuantos < 1 OR EXISTS (SELECT 1 FROM alertas WHERE prestadora_id = '${ZZ}') THEN
    RAISE EXCEPTION 'FALLA: no se volvió a borrar lo que trajo el respaldo';
  END IF;
  RAISE NOTICE 'ok: lo que trajo el respaldo se volvió a borrar';
END $$;

-- 9. El trabajo automático lo hace solo, con la cuenta del trabajo de esa sola Prestadora, y lo
--    anota. Quien inició sesión no puede llamarlo.
SET LOCAL session_replication_role = replica;
INSERT INTO alertas (prestadora_id, paciente_id, nivel, created_at)
VALUES ('${ZZ}', '${PAC_ZZ}', 'roja', TIMESTAMPTZ '2014-03-10 12:00-03');
SET LOCAL session_replication_role = origin;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"${ADMIN_ZZ}","role":"authenticated"}', true);
DO $$ BEGIN
  PERFORM reaplicar_borrados_de_historia_clinica();
  RAISE EXCEPTION 'FALLA: quien inició sesión pudo llamar la reaplicación';
EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'ok: quien inició sesión no puede llamar la reaplicación';
END $$;
RESET ROLE;
SET LOCAL ROLE trabajo_sin_persona;
SELECT set_config('request.jwt.claims', '{"role":"trabajo_sin_persona","prestadora_id":"${ZZ}"}', true);
DO $$
DECLARE v_cuantos integer;
BEGIN
  v_cuantos := reaplicar_borrados_de_historia_clinica();
  IF v_cuantos < 1 THEN
    RAISE EXCEPTION 'FALLA: el trabajo no volvió a borrar lo que trajo el respaldo';
  END IF;
  -- Sin nada que volvió, no borra nada y no anota nada.
  IF reaplicar_borrados_de_historia_clinica() <> 0 THEN
    RAISE EXCEPTION 'FALLA: la segunda vuelta borró algo';
  END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM alertas WHERE prestadora_id = '${ZZ}') THEN
    RAISE EXCEPTION 'FALLA: quedó en ZZ lo que trajo el respaldo';
  END IF;
  IF (SELECT count(*) FROM alertas WHERE prestadora_id = '${AR}') <> 3 THEN
    RAISE EXCEPTION 'FALLA: el trabajo tocó la historia de AR';
  END IF;
  IF (SELECT count(*) FROM registro_actividad
       WHERE prestadora_id = '${ZZ}' AND accion = 'borrado_de_historia_clinica_reaplicado'
         AND (detalle->>'renglones')::int >= 1) <> 1 THEN
    RAISE EXCEPTION 'FALLA: la reaplicación no quedó anotada una sola vez';
  END IF;
  RAISE NOTICE 'ok: el trabajo lo volvió a borrar, lo anotó una vez y no tocó AR';
END $$;
`;

const r = correr(`BEGIN;\n${migracion}\n${prueba}\nROLLBACK;\n`);
const avisos = (r.stderr || '').split('\n').filter((l) => l.startsWith('NOTICE:  ok:'));
for (const aviso of avisos) console.log(aviso.replace(/^NOTICE:\s+/, ''));
if (r.status !== 0) {
  const error = (r.stderr || '').split('\n').find((l) => l.startsWith('ERROR:')) || r.error?.message;
  console.error(error);
  process.exit(1);
}
console.log('Motor de conservación: todo se cumplió.');
