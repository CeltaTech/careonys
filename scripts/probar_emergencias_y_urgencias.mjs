// ---------------------------------------------------------------------------
// probar_emergencias_y_urgencias.mjs — las listas de emergencias y urgencias de cada Prestadora:
// quién las ve, quién las cambia y con qué nace una Prestadora nueva.
//
// Uso, desde la raíz del producto y con la base local levantada:
//   node scripts/probar_emergencias_y_urgencias.mjs
//
// Devuelve 0 si todo dio lo esperado y 1 si no. Trabaja sólo contra la base local, adentro de una
// transacción que termina en ROLLBACK, con la primera Prestadora sembrada y otra inventada.
//
// Puede fallar: cada cuenta se compara con el número exacto, y cada prohibición se intenta de verdad.
// ---------------------------------------------------------------------------

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const CONTENEDOR = process.env.CONTENEDOR_BASE || `supabase_db_${
  readFileSync(join(RAIZ, 'supabase', 'config.toml'), 'utf8').match(/^\s*project_id\s*=\s*"([^"]+)"/m)[1]}`;

const SQL = String.raw`
BEGIN;
-- Corre una orden con la sesión de una persona. Contesta las filas que tocó o lo que contó, o el
-- código del rechazo.
CREATE FUNCTION pg_temp.como(p_persona uuid, p_orden text) RETURNS text
LANGUAGE plpgsql AS $f$
DECLARE v text; n int;
BEGIN
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', p_persona, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN
    IF p_orden ILIKE 'SELECT%' THEN EXECUTE p_orden INTO v;
    ELSE EXECUTE p_orden; GET DIAGNOSTICS n = ROW_COUNT; v := n::text;
    END IF;
  EXCEPTION WHEN OTHERS THEN v := SQLSTATE;
  END;
  RESET ROLE;
  RETURN v;
END;
$f$;

CREATE FUNCTION pg_temp.cuenta(p_rol text, p_prestadora uuid) RETURNS uuid
LANGUAGE plpgsql AS $f$
DECLARE v uuid := gen_random_uuid();
BEGIN
  INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change,
    email_change_token_current, phone_change, phone_change_token, reauthentication_token)
  VALUES ('00000000-0000-0000-0000-000000000000', v, 'authenticated', 'authenticated',
    v::text || '@acceso.careonys.invalid', '', now(), now(), '', '', '', '', '', '', '', '');
  INSERT INTO usuarios (id, rol, nombre, prestadora_id, email)
  VALUES (v, p_rol, 'Persona inventada', p_prestadora, v::text || '@ejemplo.invalid');
  RETURN v;
END;
$f$;

DO $prueba$
DECLARE
  v_a uuid; v_b uuid := gen_random_uuid();
  v_admin uuid; v_coord uuid; v_asist uuid; v_admin_b uuid;
  v_sit uuid; v_sit_b uuid; v_turno uuid;
  v_fallas text[] := '{}';
  v_r text; v_n int; v_m int; c record;
BEGIN
  SELECT a.prestadora_id, a.usuario_id INTO v_a, v_asist
    FROM asistentes a JOIN usuarios u ON u.id = a.usuario_id AND u.desactivada_en IS NULL
   WHERE EXISTS (SELECT 1 FROM turnos_guardia t WHERE t.prestadora_id = a.prestadora_id)
     AND EXISTS (SELECT 1 FROM usuarios x WHERE x.prestadora_id = a.prestadora_id AND x.rol = 'admin_prestadora' AND x.desactivada_en IS NULL)
   ORDER BY a.prestadora_id, a.id LIMIT 1;
  SELECT id INTO v_admin FROM usuarios WHERE prestadora_id = v_a AND rol = 'admin_prestadora' AND desactivada_en IS NULL LIMIT 1;
  SELECT id INTO v_turno FROM turnos_guardia WHERE prestadora_id = v_a LIMIT 1;
  IF v_admin IS NULL OR v_asist IS NULL OR v_turno IS NULL THEN RAISE EXCEPTION 'Faltan los datos sembrados'; END IF;
  v_coord := pg_temp.cuenta('coordinador', v_a);

  -- La Prestadora nueva nace con sus dos listas.
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'trabajo_sin_persona', 'prestadora_id', v_b)::text, true);
  INSERT INTO prestadoras (id, razon_social, nombre_fantasia, moneda) VALUES (v_b, 'Prestadora inventada S.A.', 'Prestadora inventada', 'ARS');
  PERFORM set_config('request.jwt.claims', '', true);
  v_admin_b := pg_temp.cuenta('admin_prestadora', v_b);
  SELECT count(*) FILTER (WHERE clase = 'emergencia'), count(*) FILTER (WHERE clase = 'urgencia') INTO v_n, v_m
    FROM situaciones_de_alarma WHERE prestadora_id = v_b;
  IF v_n <> 6 OR v_m <> 4 THEN v_fallas := v_fallas || format('La nueva nació con %s emergencias y %s urgencias', v_n, v_m); END IF;
  SELECT count(*) INTO v_n FROM acciones_de_situacion WHERE prestadora_id = v_b;
  IF v_n <> 12 THEN v_fallas := v_fallas || format('La nueva nació con %s acciones', v_n); END IF;
  SELECT id INTO v_sit_b FROM situaciones_de_alarma WHERE prestadora_id = v_b AND clave = 'incendio';

  -- Una propia, agregada por la administración.
  v_r := pg_temp.como(v_admin, format('INSERT INTO situaciones_de_alarma (prestadora_id, nombre, clase, la_elige_el_asistente, orden) VALUES (%L, ''Caída del Paciente'', ''emergencia'', true, 70)', v_a));
  IF v_r <> '1' THEN v_fallas := v_fallas || ('La administración no pudo agregar una situación: ' || v_r); END IF;
  SELECT id INTO v_sit FROM situaciones_de_alarma WHERE prestadora_id = v_a AND nombre = 'Caída del Paciente';

  FOR c IN SELECT * FROM (VALUES
    ('la administración ve las suyas', v_admin, 'SELECT count(*) FROM situaciones_de_alarma', '11'),
    ('el Coordinador ve las de su Prestadora', v_coord, 'SELECT count(*) FROM situaciones_de_alarma', '11'),
    ('el Asistente ve sólo las que elige', v_asist, 'SELECT count(*) FROM situaciones_de_alarma', '5'),
    ('la otra administración ve sólo las suyas', v_admin_b, 'SELECT count(*) FROM situaciones_de_alarma', '10'),
    ('el Asistente no ve las acciones', v_asist, 'SELECT count(*) FROM acciones_de_situacion', '0'),
    ('el Coordinador ve las acciones', v_coord, 'SELECT count(*) FROM acciones_de_situacion', '12'),
    ('el Coordinador no cambia una situación', v_coord, format('UPDATE situaciones_de_alarma SET activo = false WHERE id = %L', v_sit), '0'),
    ('el Coordinador no borra una situación', v_coord, format('DELETE FROM situaciones_de_alarma WHERE id = %L', v_sit), '0'),
    ('el Coordinador no agrega una situación', v_coord, format('INSERT INTO situaciones_de_alarma (prestadora_id, nombre, clase, la_elige_el_asistente) VALUES (%L, ''x'', ''urgencia'', true)', v_a), '42501'),
    ('el Asistente no cambia una situación', v_asist, format('UPDATE situaciones_de_alarma SET activo = false WHERE id = %L', v_sit), '0'),
    ('la administración no alcanza la lista de otra', v_admin, format('UPDATE situaciones_de_alarma SET activo = false WHERE id = %L', v_sit_b), '0'),
    ('la administración no escribe en otra', v_admin, format('INSERT INTO situaciones_de_alarma (prestadora_id, nombre, clase, la_elige_el_asistente) VALUES (%L, ''x'', ''urgencia'', true)', v_b), '42501'),
    ('una acción no cuelga de la situación de otra', v_admin, format('INSERT INTO acciones_de_situacion (prestadora_id, situacion_id, accion, modo) VALUES (%L, %L, ''buscar_reemplazo'', ''persona'')', v_a, v_sit_b), '23503'),
    ('la administración pasa una de lista', v_admin, format('UPDATE situaciones_de_alarma SET clase = ''urgencia'' WHERE id = %L', v_sit), '1'),
    ('la administración le pone una acción', v_admin, format('INSERT INTO acciones_de_situacion (prestadora_id, situacion_id, accion, modo, minutos) VALUES (%L, %L, ''avisar_al_cliente'', ''sola'', 5)', v_a, v_sit), '1'),
    ('nadie anota a mano una acción hecha', v_admin, format('INSERT INTO acciones_de_alarma_ejecutadas (prestadora_id, tipo, referencia_id, accion) VALUES (%L, ''emergencia_turno_guardia'', %L, ''avisar_al_cliente'')', v_a, v_turno), '42501')
  ) AS casos(que, quien, orden, esperado) LOOP
    v_r := pg_temp.como(c.quien, c.orden);
    IF v_r IS DISTINCT FROM c.esperado THEN v_fallas := v_fallas || format('%s: esperaba %s y dio %s', c.que, c.esperado, v_r); END IF;
  END LOOP;

  -- Una emergencia dice qué pasó con la situación o con el detalle, y la situación citada no se borra.
  BEGIN
    INSERT INTO emergencias_turno_guardia (prestadora_id, turno_guardia_id, reportado_por) VALUES (v_a, v_turno, v_asist);
    v_fallas := v_fallas || 'Entró una emergencia sin situación ni detalle'::text;
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  INSERT INTO emergencias_turno_guardia (prestadora_id, turno_guardia_id, reportado_por, situacion_id) VALUES (v_a, v_turno, v_asist, v_sit);
  v_r := pg_temp.como(v_admin, format('DELETE FROM situaciones_de_alarma WHERE id = %L', v_sit));
  IF v_r <> '23503' THEN v_fallas := v_fallas || ('Se borró una situación citada: ' || v_r); END IF;

  -- La lectura de salud, que es por donde lee el Panel, entrega la situación.
  v_r := pg_temp.como(v_admin, format($q$SELECT (public.leer_informacion_de_salud('emergencias_turno_guardia', 'prueba', ARRAY['id','situacion_id'])::text LIKE '%%%s%%')::text$q$, v_sit));
  IF v_r IS DISTINCT FROM 'true' THEN v_fallas := v_fallas || ('El Panel no recibe la situación: ' || coalesce(v_r, 'vacío')); END IF;

  IF cardinality(v_fallas) > 0 THEN RAISE EXCEPTION E'FALLAS:\n%', array_to_string(v_fallas, E'\n'); END IF;
END;
$prueba$;
ROLLBACK;
`;

try {
  execFileSync('docker', ['exec', '-i', CONTENEDOR, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-q'], {
    input: SQL, stdio: ['pipe', 'pipe', 'pipe'], timeout: 60_000,
  });
  console.log('Emergencias y urgencias: las listas, sus permisos y el alta de una Prestadora nueva dieron lo esperado.');
} catch (e) {
  console.error(String(e.stderr ?? e.message));
  process.exit(1);
}
