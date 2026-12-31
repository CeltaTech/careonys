// ---------------------------------------------------------------------------
// probar_un_solo_administrador.mjs — la base hace cumplir la regla
//
// Uso, desde la raíz del producto:
//   node scripts/probar_un_solo_administrador.mjs            (contra la base enlazada)
//   node scripts/probar_un_solo_administrador.mjs --local    (contra la base local)
//
// Devuelve 0 si todo dio lo esperado y 1 si no.
//
// QUÉ PRUEBA.
//   - Una Prestadora tiene un solo Administrador en actividad. Con el anterior desactivado se puede
//     nombrar a otro, y otra Prestadora tiene el suyo.
//
// Prestadoras y cuentas inventadas, en una transacción que termina en ROLLBACK: no queda nada.
// ---------------------------------------------------------------------------

import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const DESTINO = process.argv.includes('--local') ? '--local' : '--linked';

const SQL = String.raw`
BEGIN;

-- Da de alta una Prestadora inventada, con la referencia de CeltaTech o sin ella.
CREATE FUNCTION pg_temp.prestadora(p_id uuid, p_nombre text, p_referencia text) RETURNS text
LANGUAGE plpgsql AS $f$
DECLARE v text := 'ok';
BEGIN
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('role', 'trabajo_sin_persona', 'prestadora_id', p_id)::text, true);
  BEGIN
    INSERT INTO prestadoras (id, razon_social, nombre_fantasia, moneda, referencia_celtatech)
    VALUES (p_id, 'Prestadora inventada S.A.', p_nombre, 'ARS', p_referencia);
  EXCEPTION WHEN unique_violation THEN GET STACKED DIAGNOSTICS v = CONSTRAINT_NAME;
  END;
  PERFORM set_config('request.jwt.claims', '', true);
  RETURN v;
END;
$f$;

CREATE FUNCTION pg_temp.administrador(p_id uuid, p_prestadora uuid) RETURNS text
LANGUAGE plpgsql AS $f$
DECLARE v text := 'ok';
BEGIN
  INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change,
    email_change_token_current, phone_change, phone_change_token, reauthentication_token)
  VALUES ('00000000-0000-0000-0000-000000000000', p_id, 'authenticated', 'authenticated',
    p_id::text || '@acceso.careonys.invalid', '', now(), now(), '', '', '', '', '', '', '', '');
  INSERT INTO usuarios (id, rol, nombre, prestadora_id, email)
  VALUES (p_id, 'admin_prestadora', 'Administrador inventado', p_prestadora, p_id::text || '@ejemplo.invalid');
  RETURN v;
EXCEPTION WHEN unique_violation THEN GET STACKED DIAGNOSTICS v = CONSTRAINT_NAME; RETURN v;
END;
$f$;

DO $prueba$
DECLARE
  c_admin  CONSTANT text := 'usuarios_un_solo_administrador_por_prestadora';
  v_marca text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  v_a uuid := gen_random_uuid();
  v_b uuid := gen_random_uuid();
  v_admin uuid := gen_random_uuid();
  v_fallas text[] := '{}';
  v_r text;
BEGIN
  v_r := pg_temp.prestadora(v_a, 'Inventada A ' || v_marca, 'ref-a-' || v_marca);
  IF v_r <> 'ok' THEN v_fallas := v_fallas || format('el alta con un nombre cualquiera contestó %s', v_r); END IF;
  v_r := pg_temp.prestadora(v_b, 'Inventada B ' || v_marca, NULL);
  IF v_r <> 'ok' THEN v_fallas := v_fallas || format('la segunda alta contestó %s', v_r); END IF;

  v_r := pg_temp.administrador(v_admin, v_a);
  IF v_r <> 'ok' THEN v_fallas := v_fallas || format('el primer Administrador contestó %s', v_r); END IF;
  v_r := pg_temp.administrador(gen_random_uuid(), v_a);
  IF v_r <> c_admin THEN v_fallas := v_fallas || format('el segundo Administrador contestó %s', v_r); END IF;
  v_r := pg_temp.administrador(gen_random_uuid(), v_b);
  IF v_r <> 'ok' THEN v_fallas := v_fallas || format('el Administrador de otra Prestadora contestó %s', v_r); END IF;
  UPDATE usuarios SET desactivada_en = now(), motivo_de_la_desactivacion = 'Motivo inventado' WHERE id = v_admin;
  v_r := pg_temp.administrador(gen_random_uuid(), v_a);
  IF v_r <> 'ok' THEN v_fallas := v_fallas || format('el que reemplaza al desactivado contestó %s', v_r); END IF;

  PERFORM set_config('prueba.fallas', array_to_string(v_fallas, ' | '), true);
END;
$prueba$;

SELECT current_setting('prueba.fallas', true) AS fallas;

ROLLBACK;
`;

const carpeta = mkdtempSync(join(tmpdir(), 'un-administrador-'));
const archivo = join(carpeta, 'prueba.sql');
writeFileSync(archivo, SQL);

let salida;
try {
  salida = execFileSync('supabase', ['db', 'query', DESTINO, '-o', 'json', '-f', archivo], {
    encoding: 'utf8',
    timeout: 120_000,
    shell: process.platform === 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
} catch (error) {
  console.error('La prueba no pudo correr:', error.stderr || error.message);
  process.exit(1);
} finally {
  rmSync(carpeta, { recursive: true, force: true });
}

const encontrado = salida.match(/"fallas"\s*:\s*"([^"]*)"/);
if (!encontrado) {
  console.error('La prueba no devolvió resultado:', salida);
  process.exit(1);
}
if (encontrado[1]) {
  console.error('FALLA:', encontrado[1]);
  process.exit(1);
}
console.log('Cada Prestadora tiene un solo Administrador en actividad.');
