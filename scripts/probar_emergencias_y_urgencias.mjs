// ---------------------------------------------------------------------------
// probar_emergencias_y_urgencias.mjs — las listas de emergencias y urgencias de cada Prestadora:
// quién las ve, quién las cambia y con qué nace una Prestadora nueva. Y quién modifica un turno de
// guardia asignado, también por haber tomado una alarma.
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

-- Quién modifica un turno de guardia asignado: la administración, el Coordinador del Servicio, su
-- suplente mientras dura la suplencia, y quien tomó una emergencia o una urgencia, hasta que se resuelve.
DO $turnos$
DECLARE
  v_p uuid; v_admin uuid; v_titular uuid; v_otro uuid; v_servicio uuid; v_turno uuid; v_vecino uuid;
  v_alarma uuid; v_ausencia uuid; v_tipo text; v_tocar text; v_tocar_vecino text;
  v_fallas text[] := '{}';
BEGIN
  SELECT t.prestadora_id, t.id, t.servicio_id INTO v_p, v_turno, v_servicio
    FROM turnos_guardia t JOIN servicios s ON s.id = t.servicio_id AND s.estado = 'vigente'
   WHERE t.estado = 'programada' AND t.asistente_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM turnos_guardia o WHERE o.servicio_id = t.servicio_id AND o.id <> t.id AND o.estado = 'programada')
     AND EXISTS (SELECT 1 FROM usuarios x WHERE x.prestadora_id = t.prestadora_id AND x.rol = 'admin_prestadora' AND x.desactivada_en IS NULL)
   ORDER BY t.id LIMIT 1;
  IF v_turno IS NULL THEN RAISE EXCEPTION 'Faltan turnos de guardia sembrados'; END IF;
  SELECT id INTO v_vecino FROM turnos_guardia WHERE servicio_id = v_servicio AND id <> v_turno AND estado = 'programada' LIMIT 1;
  SELECT id INTO v_admin FROM usuarios WHERE prestadora_id = v_p AND rol = 'admin_prestadora' AND desactivada_en IS NULL LIMIT 1;
  v_titular := pg_temp.cuenta('coordinador', v_p);
  v_otro := pg_temp.cuenta('coordinador', v_p);
  v_tocar := format('UPDATE turnos_guardia SET fecha = fecha WHERE id = %L', v_turno);
  v_tocar_vecino := format('UPDATE turnos_guardia SET fecha = fecha WHERE id = %L', v_vecino);

  CREATE TEMP TABLE vistos (que text, esperado text, dio text);
  INSERT INTO vistos VALUES
    ('la administración asigna el Servicio', '1', pg_temp.como(v_admin, format('UPDATE servicios SET coordinador_id = %L WHERE id = %L', v_titular, v_servicio))),
    ('la administración modifica el turno', '1', pg_temp.como(v_admin, v_tocar)),
    ('el Coordinador del Servicio lo modifica', '1', pg_temp.como(v_titular, v_tocar)),
    ('otro Coordinador no lo modifica', '0', pg_temp.como(v_otro, v_tocar));

  FOREACH v_tipo IN ARRAY ARRAY['incidente_relevo', 'emergencia_turno_guardia'] LOOP
    IF v_tipo = 'incidente_relevo' THEN
      INSERT INTO incidentes_relevo (prestadora_id, turno_guardia_entrante_id) VALUES (v_p, v_turno) RETURNING id INTO v_alarma;
    ELSE
      INSERT INTO emergencias_turno_guardia (prestadora_id, turno_guardia_id, reportado_por, detalle)
      VALUES (v_p, v_turno, v_admin, 'Prueba') RETURNING id INTO v_alarma;
    END IF;
    INSERT INTO vistos VALUES (v_tipo || ': sin tomarla no lo modifica', '0', pg_temp.como(v_otro, v_tocar));
    INSERT INTO alarmas_tomadas (prestadora_id, tipo, referencia_id, tomada_por, vence_at)
    VALUES (v_p, v_tipo, v_alarma, v_otro, now() + interval '1 hour');
    INSERT INTO vistos VALUES
      (v_tipo || ': quien la tomó lo modifica', '1', pg_temp.como(v_otro, v_tocar)),
      (v_tipo || ': quien la tomó no modifica otro turno del Servicio', '0', pg_temp.como(v_otro, v_tocar_vecino));
    IF v_tipo = 'incidente_relevo' THEN
      INSERT INTO vistos VALUES (v_tipo || ': quien la tomó la resuelve', '1', pg_temp.como(v_otro, format(
        'UPDATE incidentes_relevo SET resuelto_at = now(), resuelto_por_tipo = ''coordinador'' WHERE id = %L', v_alarma)));
    ELSE
      INSERT INTO vistos VALUES (v_tipo || ': quien la tomó la resuelve', '1', pg_temp.como(v_otro, format(
        'SELECT jsonb_array_length(public.modificar_informacion_de_salud(''emergencias_turno_guardia'', ''prueba'', %L, %L))',
        jsonb_build_object('atendida_at', now(), 'atendida_por', v_otro),
        jsonb_build_array(jsonb_build_object('columna', 'id', 'op', 'eq', 'valor', v_alarma)))));
    END IF;
    INSERT INTO vistos VALUES
      (v_tipo || ': resuelta, ya no lo modifica', '0', pg_temp.como(v_otro, v_tocar)),
      (v_tipo || ': resuelta, todavía lo ve', '1', pg_temp.como(v_otro, format('SELECT count(*) FROM turnos_guardia WHERE id = %L', v_turno)));
  END LOOP;

  INSERT INTO ausencias (prestadora_id, usuario_id, tipo, fecha_inicio, fecha_fin, coordinador_que_cubre_id)
  VALUES (v_p, v_titular, 'enfermedad_inculpable', interno.hoy_de_la_prestadora(v_p) - 2, interno.hoy_de_la_prestadora(v_p) + 3, v_otro)
  RETURNING id INTO v_ausencia;
  INSERT INTO vistos VALUES
    ('el suplente lo modifica durante la suplencia', '1', pg_temp.como(v_otro, v_tocar)),
    ('el Panel sabe que el suplente coordina el Servicio', 'true', pg_temp.como(v_otro, format('SELECT (%L = ANY (public.servicios_que_coordino()))::text', v_servicio)));
  UPDATE ausencias SET fecha_vuelta_real = interno.hoy_de_la_prestadora(v_p) WHERE id = v_ausencia;
  INSERT INTO vistos VALUES
    ('terminada la suplencia, no lo modifica', '0', pg_temp.como(v_otro, v_tocar)),
    ('un Coordinador no se asigna el Servicio', 'P0001', pg_temp.como(v_titular, format('UPDATE servicios SET coordinador_id = %L WHERE id = %L', v_otro, v_servicio))),
    ('la administración le pasa el Servicio a otro', '1', pg_temp.como(v_admin, format('UPDATE servicios SET coordinador_id = %L WHERE id = %L', v_otro, v_servicio)));
  INSERT INTO vistos VALUES
    ('el Coordinador nuevo lo modifica', '1', pg_temp.como(v_otro, v_tocar)),
    ('el anterior ya no lo modifica', '0', pg_temp.como(v_titular, v_tocar));

  SELECT coalesce(array_agg(format('%s: esperaba %s y dio %s', que, esperado, dio)), '{}') INTO v_fallas
    FROM vistos WHERE dio IS DISTINCT FROM esperado;
  IF cardinality(v_fallas) > 0 THEN RAISE EXCEPTION E'FALLAS:\n%', array_to_string(v_fallas, E'\n'); END IF;
END;
$turnos$;
ROLLBACK;
`;

try {
  execFileSync('docker', ['exec', '-i', CONTENEDOR, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-q'], {
    input: SQL, stdio: ['pipe', 'pipe', 'pipe'], timeout: 60_000,
  });
  console.log('Emergencias y urgencias: las listas, sus permisos, el alta de una Prestadora nueva y quién modifica un turno de guardia dieron lo esperado.');
} catch (e) {
  console.error(String(e.stderr ?? e.message));
  process.exit(1);
}
