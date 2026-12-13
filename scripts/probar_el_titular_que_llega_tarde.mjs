// ---------------------------------------------------------------------------
// probar_el_titular_que_llega_tarde.mjs — ¿qué pasa cuando el titular llega a un turno que ya se
// le dio a un reemplazo?
//
// Uso, desde la raíz del producto:
//   node scripts/probar_el_titular_que_llega_tarde.mjs            (contra la base enlazada)
//   node scripts/probar_el_titular_que_llega_tarde.mjs --local    (contra la base local levantada)
//
// Devuelve 0 si todo dio lo esperado y 1 si no.
//
// QUÉ PRUEBA. Lo que fija el plan para el titular que llega tarde:
//
//   - avisó la demora y el reemplazo todavía no llegó: el turno vuelve al titular, empezado a la
//     hora en que llegó, y al reemplazo se le cancela;
//   - avisó la demora y el reemplazo ya llegó: el turno sigue con el reemplazo;
//   - no avisó: el turno no cambia y decide el Coordinador. Si elige al reemplazo, no cambia
//     nada; si elige al titular y el reemplazo no llegó, el turno vuelve al titular; si elige al
//     titular y el reemplazo ya trabajaba, el turno del reemplazo se cierra y el titular sigue en
//     un turno nuevo que nace de aquél; si la hora de fin ya pasó, no hay turno nuevo;
//   - el Coordinador no decide antes de que el titular llegue, ni dos veces;
//   - nadie escribe la decisión directo en la tabla;
//   - el reemplazo no puede marcarse como titular, y otra Prestadora no alcanza nada.
//
// Lo que hace que la prueba pueda fallar: cada resultado se compara con el esperado exacto, y
// después de cada caso se mira cómo quedaron el turno y la alarma.
//
// CON QUÉ DATOS. Uno de los turnos de guardia ya cargados de la Prestadora de prueba, dos de sus
// Asistentes con cuenta activa (titular y reemplazo) y su Administrador. La segunda Prestadora se
// inventa adentro de la prueba. Todo adentro de una transacción que termina en ROLLBACK, y cada
// caso se deshace antes del siguiente.
// ---------------------------------------------------------------------------

import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const RAIZ_DEL_PRODUCTO = fileURLToPath(new URL('..', import.meta.url));
const { IDENTIDAD } = await import(new URL('../backend/src/config/identidadProducto.js', import.meta.url));

// El contenedor sale de `supabase/config.toml`, como en `probar_aislamiento_en_la_base.mjs`.
const CONTENEDOR = process.env.CONTENEDOR_BASE || (() => {
  const toml = readFileSync(join(RAIZ_DEL_PRODUCTO, 'supabase', 'config.toml'), 'utf8');
  const id = toml.match(/^\s*project_id\s*=\s*"([^"]+)"/m);
  if (!id) throw new Error('No encontré project_id en supabase/config.toml.');
  return `supabase_db_${id[1]}`;
})();

const DESTINO = process.argv.includes('--local') ? '--local' : '--linked';

const SQL = String.raw`
BEGIN;

CREATE FUNCTION pg_temp.entrar(p_persona uuid) RETURNS void
LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', p_persona, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
END;
$f$;

-- El titular marca su llegada. Contesta el resultado o el motivo del rechazo.
CREATE FUNCTION pg_temp.llega(p_persona uuid, p_turno uuid) RETURNS text
LANGUAGE plpgsql AS $f$
DECLARE v text;
BEGIN
  PERFORM pg_temp.entrar(p_persona);
  BEGIN
    v := public.el_titular_llega_al_turno_reasignado(p_turno, -34.6, -58.4);
  EXCEPTION WHEN OTHERS THEN v := SQLERRM;
  END;
  RESET ROLE;
  RETURN v;
END;
$f$;

-- El Coordinador decide. Contesta quién se queda o el motivo del rechazo.
CREATE FUNCTION pg_temp.decide(p_persona uuid, p_incidente uuid, p_se_queda text) RETURNS text
LANGUAGE plpgsql AS $f$
DECLARE v text;
BEGIN
  PERFORM pg_temp.entrar(p_persona);
  BEGIN
    v := public.decidir_quien_se_queda(p_incidente, p_se_queda)->>'se_queda';
  EXCEPTION WHEN OTHERS THEN v := SQLERRM;
  END;
  RESET ROLE;
  RETURN v;
END;
$f$;

-- Escribe la decisión directo en la tabla. Contesta cuántas filas cambió o el motivo del rechazo.
CREATE FUNCTION pg_temp.escribe_directo(p_persona uuid, p_incidente uuid) RETURNS text
LANGUAGE plpgsql AS $f$
DECLARE v text; n int;
BEGIN
  PERFORM pg_temp.entrar(p_persona);
  BEGIN
    UPDATE incidentes_relevo SET titular_decision = 'titular', titular_decidido_at = now()
     WHERE id = p_incidente;
    GET DIAGNOSTICS n = ROW_COUNT;
    v := n::text;
  EXCEPTION WHEN OTHERS THEN v := SQLERRM;
  END;
  RESET ROLE;
  RETURN v;
END;
$f$;

-- Arma el caso: el turno, asignado al reemplazo, con su horario alrededor de ahora; la alarma ya
-- resuelta con el reemplazo elegido; y, si se pide, el aviso de demora del titular y la llegada
-- del reemplazo. Devuelve la alarma.
CREATE FUNCTION pg_temp.armar(p_prestadora uuid, p_turno uuid, p_titular uuid, p_reemplazo uuid,
                              p_aviso boolean, p_reemplazo_llego boolean,
                              p_desde interval, p_dura interval) RETURNS uuid
LANGUAGE plpgsql AS $f$
DECLARE
  v_zona text := interno.zona_horaria_de_la_prestadora(p_prestadora);
  v_ini timestamp := date_trunc('minute', now() AT TIME ZONE v_zona) - p_desde;
  v_fin timestamp := v_ini + p_dura;
  v_inc uuid;
BEGIN
  -- El caso se arma sin disparadores: el turno sembrado puede estar empezado o cerrado, y acá se lo
  -- deja como si recién se hubiera elegido al reemplazo. Lo que se prueba después corre con todos.
  PERFORM set_config('session_replication_role', 'replica', true);
  UPDATE turnos_guardia
     SET asistente_id = p_reemplazo, estado = 'programada', checkin_at = NULL,
         checkin_lat = NULL, checkin_lng = NULL, checkout_at = NULL, cerrada_at = NULL,
         cerrada_origen = NULL, cerrada_por = NULL, cerrada_motivo = NULL, cerrada_motivo_id = NULL,
         fecha = v_ini::date, hora_inicio = v_ini::time, hora_fin = v_fin::time,
         dias_hasta_el_fin = (v_fin::date - v_ini::date)
   WHERE id = p_turno;
  -- La guardia del turno se corre a la misma franja, para que el turno movido siga adentro de su
  -- cronograma a cualquier hora en que corra la prueba. Se deshace con el resto del caso.
  UPDATE cronograma_de_guardias c
     SET fecha = v_ini::date, dias_semana = NULL, hora_inicio = v_ini::time, hora_fin = v_fin::time,
         dias_hasta_el_fin = (v_fin::date - v_ini::date)
   WHERE c.id IN (SELECT tg.guardia_id FROM turno_guardia_guardias tg WHERE tg.turno_guardia_id = p_turno);
  IF p_reemplazo_llego THEN
    UPDATE turnos_guardia SET estado = 'activa', checkin_at = now() - interval '20 minutes'
     WHERE id = p_turno;
  END IF;
  INSERT INTO incidentes_relevo (prestadora_id, turno_guardia_entrante_id, resuelto_at,
                                 resuelto_por_tipo, elegido_asistente_id, titular_asistente_id)
  VALUES (p_prestadora, p_turno, now(), 'coordinador', p_reemplazo, p_titular)
  RETURNING id INTO v_inc;
  IF p_aviso THEN
    INSERT INTO alertas_tempranas_turno_guardia (prestadora_id, turno_guardia_id, fuente)
    VALUES (p_prestadora, p_turno, 'aviso_demora_asistente');
  END IF;
  PERFORM set_config('session_replication_role', 'origin', true);
  RETURN v_inc;
END;
$f$;

-- Arma el turno del titular, todavía asignado a él y sin check-in, con el pedido de relevo abierto
-- y, si se pide, su aviso de demora. Devuelve el pedido.
CREATE FUNCTION pg_temp.armar_pedido(p_prestadora uuid, p_turno uuid, p_titular uuid,
                                     p_aviso boolean, p_desde interval, p_dura interval) RETURNS uuid
LANGUAGE plpgsql AS $f$
DECLARE
  v_zona text := interno.zona_horaria_de_la_prestadora(p_prestadora);
  v_ini timestamp := date_trunc('minute', now() AT TIME ZONE v_zona) - p_desde;
  v_fin timestamp := v_ini + p_dura;
  v_inc uuid;
BEGIN
  PERFORM set_config('session_replication_role', 'replica', true);
  UPDATE turnos_guardia
     SET asistente_id = p_titular, estado = 'programada', checkin_at = NULL, llegada_tarde = false,
         checkin_lat = NULL, checkin_lng = NULL, checkout_at = NULL, cerrada_at = NULL,
         cerrada_origen = NULL, cerrada_por = NULL, cerrada_motivo = NULL, cerrada_motivo_id = NULL,
         fecha = v_ini::date, hora_inicio = v_ini::time, hora_fin = v_fin::time,
         dias_hasta_el_fin = (v_fin::date - v_ini::date)
   WHERE id = p_turno;
  UPDATE cronograma_de_guardias c
     SET fecha = v_ini::date, dias_semana = NULL, hora_inicio = v_ini::time, hora_fin = v_fin::time,
         dias_hasta_el_fin = (v_fin::date - v_ini::date)
   WHERE c.id IN (SELECT tg.guardia_id FROM turno_guardia_guardias tg WHERE tg.turno_guardia_id = p_turno);
  INSERT INTO incidentes_relevo (prestadora_id, turno_guardia_entrante_id, titular_asistente_id)
  VALUES (p_prestadora, p_turno, p_titular)
  RETURNING id INTO v_inc;
  IF p_aviso THEN
    INSERT INTO alertas_tempranas_turno_guardia (prestadora_id, turno_guardia_id, fuente)
    VALUES (p_prestadora, p_turno, 'aviso_demora_asistente');
  END IF;
  PERFORM set_config('session_replication_role', 'origin', true);
  RETURN v_inc;
END;
$f$;

-- El Asistente marca su check-in con su propia sesión, como lo hace la aplicación. Contesta
-- cuántas filas cambió o el motivo del rechazo.
CREATE FUNCTION pg_temp.marca_llegada(p_persona uuid, p_turno uuid) RETURNS text
LANGUAGE plpgsql AS $f$
DECLARE v text; n int;
BEGIN
  PERFORM pg_temp.entrar(p_persona);
  BEGIN
    UPDATE turnos_guardia SET checkin_at = now(), estado = 'activa' WHERE id = p_turno;
    GET DIAGNOSTICS n = ROW_COUNT;
    v := n::text;
  EXCEPTION WHEN OTHERS THEN v := SQLERRM;
  END;
  RESET ROLE;
  RETURN v;
END;
$f$;

DO $prueba$
DECLARE
  v_a uuid := '4e84b0e7-1729-4d07-9e70-56fdbd54cd89';
  v_b uuid := gen_random_uuid();
  v_admin uuid;
  v_admin_b uuid := gen_random_uuid();
  v_turno uuid;
  v_tit uuid;      -- el Asistente titular
  v_tit_u uuid;    -- su cuenta
  v_ree uuid;      -- el Asistente reemplazo
  v_ree_u uuid;    -- su cuenta
  v_inc uuid;
  v_r text;
  v_fallas text[] := '{}';
  v_g turnos_guardia%ROWTYPE;
  v_i incidentes_relevo%ROWTYPE;
  v_n int;
BEGIN
  -- En la base enlazada, la Prestadora de prueba; en la local, la primera sembrada con dos
  -- Asistentes con cuenta.
  IF NOT EXISTS (SELECT 1 FROM prestadoras WHERE id = v_a) THEN
    SELECT a.prestadora_id INTO v_a FROM asistentes a JOIN usuarios u ON u.id = a.usuario_id
     GROUP BY a.prestadora_id HAVING count(*) >= 2 ORDER BY a.prestadora_id LIMIT 1;
  END IF;
  SELECT id INTO v_admin FROM usuarios
   WHERE prestadora_id = v_a AND rol = 'admin_prestadora' AND desactivada_en IS NULL LIMIT 1;
  SELECT g.id, a.id, a.usuario_id INTO v_turno, v_tit, v_tit_u
    FROM turnos_guardia g
    JOIN asistentes a ON a.id = g.asistente_id
    JOIN usuarios u ON u.id = a.usuario_id AND u.rol = 'asistente' AND u.desactivada_en IS NULL
   WHERE g.prestadora_id = v_a
     AND EXISTS (SELECT 1 FROM turno_guardia_pacientes tp WHERE tp.turno_guardia_id = g.id)
     AND NOT EXISTS (SELECT 1 FROM reportes r WHERE r.turno_guardia_id = g.id)
   ORDER BY g.id LIMIT 1;
  SELECT a.id, a.usuario_id INTO v_ree, v_ree_u
    FROM asistentes a
    JOIN usuarios u ON u.id = a.usuario_id AND u.rol = 'asistente' AND u.desactivada_en IS NULL
   WHERE a.prestadora_id = v_a AND a.id <> v_tit
   ORDER BY a.id LIMIT 1;
  IF v_admin IS NULL OR v_turno IS NULL OR v_ree IS NULL THEN
    RAISE EXCEPTION 'Faltan los datos de la Prestadora de prueba';
  END IF;
  -- La segunda Prestadora, inventada, con su Administrador.
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('role', 'trabajo_sin_persona', 'prestadora_id', v_b)::text, true);
  INSERT INTO prestadoras (id, razon_social, nombre_fantasia, moneda)
  VALUES (v_b, 'Prestadora inventada S.A.', 'Prestadora inventada', 'ARS');
  PERFORM set_config('request.jwt.claims', '', true);
  INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change,
    email_change_token_current, phone_change, phone_change_token, reauthentication_token)
  VALUES ('00000000-0000-0000-0000-000000000000', v_admin_b, 'authenticated', 'authenticated',
    v_admin_b::text || '@acceso.careonys.invalid', '', now(), now(), '', '', '', '', '', '', '', '');
  INSERT INTO usuarios (id, rol, nombre, prestadora_id, email)
  VALUES (v_admin_b, 'admin_prestadora', 'Admin inventado', v_b, v_admin_b::text || '@ejemplo.invalid');

  -- Avisó la demora y el reemplazo no llegó: el turno vuelve al titular.
  BEGIN
    v_inc := pg_temp.armar(v_a, v_turno, v_tit, v_ree, true, false, interval '1 hour', interval '6 hours');
    v_r := pg_temp.llega(v_ree_u, v_turno);
    IF v_r <> 'no_encontrado' THEN v_fallas := v_fallas || ('El reemplazo se marcó como titular: ' || v_r); END IF;
    v_r := pg_temp.llega(v_tit_u, v_turno);
    SELECT * INTO v_g FROM turnos_guardia WHERE id = v_turno;
    SELECT * INTO v_i FROM incidentes_relevo WHERE id = v_inc;
    IF v_r <> 'turno_devuelto' OR v_g.asistente_id <> v_tit OR v_g.estado <> 'activa'
       OR v_g.checkin_at IS NULL OR NOT v_g.llegada_tarde
       OR v_i.titular_decision IS DISTINCT FROM 'titular' OR v_i.reemplazo_cancelado_at IS NOT NULL THEN
      v_fallas := v_fallas || format('Avisó y el reemplazo no llegó: %s, asistente titular %s, estado %s, llegada tarde %s, decisión %s, compensado %s',
        v_r, v_g.asistente_id = v_tit, v_g.estado, v_g.llegada_tarde, v_i.titular_decision, v_i.reemplazo_cancelado_at IS NOT NULL);
    END IF;
    -- Un segundo aviso de llegada contesta lo mismo que el primero.
    v_r := pg_temp.llega(v_tit_u, v_turno);
    IF v_r <> 'turno_devuelto' THEN v_fallas := v_fallas || ('Avisó, segunda llegada: ' || v_r); END IF;
    RAISE EXCEPTION 'deshacer';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'deshacer' THEN v_fallas := v_fallas || ('Avisó y el reemplazo no llegó: ' || SQLERRM); END IF;
  END;

  -- Avisó la demora y el reemplazo ya llegó: el turno sigue con el reemplazo.
  BEGIN
    v_inc := pg_temp.armar(v_a, v_turno, v_tit, v_ree, true, true, interval '1 hour', interval '6 hours');
    v_r := pg_temp.llega(v_tit_u, v_turno);
    SELECT * INTO v_g FROM turnos_guardia WHERE id = v_turno;
    SELECT * INTO v_i FROM incidentes_relevo WHERE id = v_inc;
    IF v_r <> 'reemplazo_ya_llego' OR v_g.asistente_id <> v_ree
       OR v_i.titular_decision IS DISTINCT FROM 'reemplazo' OR v_i.reemplazo_cancelado_at IS NOT NULL THEN
      v_fallas := v_fallas || format('Avisó y el reemplazo ya llegó: %s, decisión %s', v_r, v_i.titular_decision);
    END IF;
    v_r := pg_temp.llega(v_tit_u, v_turno);
    IF v_r <> 'reemplazo_ya_llego' THEN v_fallas := v_fallas || ('Avisó y el reemplazo ya llegó, segunda llegada: ' || v_r); END IF;
    RAISE EXCEPTION 'deshacer';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'deshacer' THEN v_fallas := v_fallas || ('Avisó y el reemplazo ya llegó: ' || SQLERRM); END IF;
  END;

  -- No avisó: decide el Coordinador. Antes de la llegada no se decide; después, se queda el
  -- reemplazo, y una segunda decisión se rechaza.
  BEGIN
    v_inc := pg_temp.armar(v_a, v_turno, v_tit, v_ree, false, false, interval '1 hour', interval '6 hours');
    v_r := pg_temp.decide(v_admin, v_inc, 'titular');
    IF v_r <> 'relevo_ya_resuelto' THEN v_fallas := v_fallas || ('Decidió antes de que llegara el titular: ' || v_r); END IF;
    v_r := pg_temp.llega(v_tit_u, v_turno);
    SELECT * INTO v_g FROM turnos_guardia WHERE id = v_turno;
    SELECT * INTO v_i FROM incidentes_relevo WHERE id = v_inc;
    IF v_r <> 'decide_el_coordinador' OR v_g.asistente_id <> v_ree OR v_i.titular_llego_at IS NULL
       OR v_i.titular_decision IS NOT NULL THEN
      v_fallas := v_fallas || format('No avisó: %s, decisión %s', v_r, v_i.titular_decision);
    END IF;
    v_r := pg_temp.llega(v_tit_u, v_turno);
    IF v_r <> 'decide_el_coordinador' THEN v_fallas := v_fallas || ('Segunda llegada: ' || v_r); END IF;
    PERFORM pg_temp.entrar(v_admin);
    IF NOT EXISTS (SELECT 1 FROM incidentes_relevo WHERE id = v_inc AND titular_llego_at IS NOT NULL AND titular_decision IS NULL) THEN
      v_fallas := v_fallas || 'La alarma no suena mientras falta la decisión'::text;
    END IF;
    RESET ROLE;
    v_r := pg_temp.escribe_directo(v_admin, v_inc);
    IF NOT (v_r IN ('0', 'la_persona_cambia_solo_lo_suyo') OR v_r LIKE 'permission denied%') THEN
      v_fallas := v_fallas || ('Escribió la decisión directo: ' || v_r);
    END IF;
    v_r := pg_temp.decide(v_admin_b, v_inc, 'titular');
    IF v_r NOT IN ('no_encontrado', 'sin_permiso') THEN v_fallas := v_fallas || ('Otra Prestadora decidió: ' || v_r); END IF;
    v_r := pg_temp.decide(v_tit_u, v_inc, 'titular');
    IF v_r <> 'sin_permiso' THEN v_fallas := v_fallas || ('El titular decidió: ' || v_r); END IF;
    v_r := pg_temp.decide(v_admin, v_inc, 'reemplazo');
    SELECT * INTO v_g FROM turnos_guardia WHERE id = v_turno;
    SELECT * INTO v_i FROM incidentes_relevo WHERE id = v_inc;
    IF v_r <> 'reemplazo' OR v_g.asistente_id <> v_ree OR v_i.titular_decision IS DISTINCT FROM 'reemplazo'
       OR v_i.titular_decidido_por IS DISTINCT FROM v_admin THEN
      v_fallas := v_fallas || format('Se queda el reemplazo: %s, decisión %s', v_r, v_i.titular_decision);
    END IF;
    PERFORM pg_temp.entrar(v_admin);
    IF EXISTS (SELECT 1 FROM incidentes_relevo WHERE id = v_inc AND titular_llego_at IS NOT NULL AND titular_decision IS NULL) THEN
      v_fallas := v_fallas || 'La alarma sigue sonando después de la decisión'::text;
    END IF;
    RESET ROLE;
    v_r := pg_temp.decide(v_admin, v_inc, 'titular');
    IF v_r <> 'relevo_ya_resuelto' THEN v_fallas := v_fallas || ('Decidió dos veces: ' || v_r); END IF;
    RAISE EXCEPTION 'deshacer';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'deshacer' THEN v_fallas := v_fallas || ('No avisó, se queda el reemplazo: ' || SQLERRM); END IF;
  END;

  -- No avisó, el Coordinador elige al titular y el reemplazo no llegó: el turno vuelve al titular
  -- con la hora en que marcó su llegada.
  BEGIN
    v_inc := pg_temp.armar(v_a, v_turno, v_tit, v_ree, false, false, interval '1 hour', interval '6 hours');
    PERFORM pg_temp.llega(v_tit_u, v_turno);
    v_r := pg_temp.decide(v_admin, v_inc, 'titular');
    SELECT * INTO v_g FROM turnos_guardia WHERE id = v_turno;
    SELECT * INTO v_i FROM incidentes_relevo WHERE id = v_inc;
    IF v_r <> 'titular' OR v_g.asistente_id <> v_tit OR v_g.estado <> 'activa'
       OR v_g.checkin_at IS DISTINCT FROM v_i.titular_llego_at
       OR v_i.reemplazo_cancelado_at IS NULL OR v_i.titular_decidido_por IS DISTINCT FROM v_admin THEN
      v_fallas := v_fallas || format('Se queda el titular, el reemplazo no llegó: %s, estado %s', v_r, v_g.estado);
    END IF;
    RAISE EXCEPTION 'deshacer';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'deshacer' THEN v_fallas := v_fallas || ('Se queda el titular, el reemplazo no llegó: ' || SQLERRM); END IF;
  END;

  -- No avisó, el Coordinador elige al titular y el reemplazo ya trabajaba: el turno del reemplazo
  -- se cierra y el titular sigue en uno nuevo, con los mismos Pacientes.
  BEGIN
    v_inc := pg_temp.armar(v_a, v_turno, v_tit, v_ree, false, true, interval '1 hour', interval '6 hours');
    PERFORM pg_temp.llega(v_tit_u, v_turno);
    -- El titular llegó hace 15 minutos y el Coordinador decide ahora.
    PERFORM set_config('session_replication_role', 'replica', true);
    UPDATE incidentes_relevo SET titular_llego_at = now() - interval '15 minutes 20 seconds' WHERE id = v_inc;
    PERFORM set_config('session_replication_role', 'origin', true);
    v_r := pg_temp.decide(v_admin, v_inc, 'titular');
    SELECT * INTO v_g FROM turnos_guardia WHERE id = v_turno;
    SELECT * INTO v_i FROM incidentes_relevo WHERE id = v_inc;
    IF v_r <> 'titular' OR v_g.asistente_id <> v_ree OR v_g.checkout_at IS DISTINCT FROM now()
       OR v_g.checkin_at IS NULL OR v_g.cerrada_motivo_id IS DISTINCT FROM
          (SELECT id FROM motivos_cierre_turno_guardia WHERE prestadora_id = v_a AND clave = 'relevado_por_el_titular')
       OR v_i.reemplazo_cancelado_at IS NOT NULL THEN
      v_fallas := v_fallas || format('Se queda el titular, el reemplazo trabajaba: %s, salida %s', v_r, v_g.checkout_at);
    END IF;
    SELECT * INTO v_g FROM turnos_guardia WHERE turno_guardia_origen_id = v_turno;
    IF NOT FOUND OR v_g.asistente_id <> v_tit OR v_g.estado <> 'activa'
       OR v_g.checkin_at IS DISTINCT FROM v_i.titular_llego_at
       OR (v_g.fecha + v_g.hora_inicio) IS DISTINCT FROM
          date_trunc('minute', v_i.titular_llego_at AT TIME ZONE interno.zona_horaria_de_la_prestadora(v_a))
       OR NOT v_g.llegada_tarde THEN
      v_fallas := v_fallas || format('El titular no sigue en un turno nuevo desde su llegada: empieza %s, check-in %s',
        v_g.fecha + v_g.hora_inicio, v_g.checkin_at);
    ELSE
      SELECT count(*) INTO v_n FROM (
        SELECT paciente_id FROM turno_guardia_pacientes WHERE turno_guardia_id = v_turno
        EXCEPT SELECT paciente_id FROM turno_guardia_pacientes WHERE turno_guardia_id = v_g.id) x;
      IF v_n <> 0 THEN v_fallas := v_fallas || 'El turno nuevo no tiene los mismos Pacientes'::text; END IF;
    END IF;
    RAISE EXCEPTION 'deshacer';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'deshacer' THEN v_fallas := v_fallas || ('Se queda el titular, el reemplazo trabajaba: ' || SQLERRM); END IF;
  END;

  -- La hora de fin ya pasó: el reemplazo hizo el turno entero y no hay turno nuevo.
  BEGIN
    v_inc := pg_temp.armar(v_a, v_turno, v_tit, v_ree, false, true, interval '7 hours', interval '6 hours');
    PERFORM pg_temp.llega(v_tit_u, v_turno);
    v_r := pg_temp.decide(v_admin, v_inc, 'titular');
    SELECT count(*) INTO v_n FROM turnos_guardia WHERE turno_guardia_origen_id = v_turno;
    SELECT * INTO v_g FROM turnos_guardia WHERE id = v_turno;
    IF v_r <> 'turno_guardia_ya_terminado' OR v_n <> 0 OR v_g.checkout_at IS NOT NULL THEN
      v_fallas := v_fallas || format('Hora de fin pasada: %s, turnos nuevos %s', v_r, v_n);
    END IF;
    RAISE EXCEPTION 'deshacer';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'deshacer' THEN v_fallas := v_fallas || ('Hora de fin pasada: ' || SQLERRM); END IF;
  END;

  -- El titular con el pedido de relevo abierto marca su check-in: el pedido se cierra a su nombre
  -- en la misma operación, y la llegada tarde sale de la hora de entrada contra la de inicio.
  --   antes de la hora: a horario; en el minuto de inicio: a horario; diez minutos después, dentro
  --   del margen: tarde; una hora después, con aviso y fuera del margen: tarde.
  DECLARE
    v_caso record;
  BEGIN
    FOR v_caso IN SELECT * FROM (VALUES
        ('antes de la hora',            interval '-30 minutes', false, false),
        ('en el minuto de inicio',      interval '0 minutes',   false, false),
        ('dentro del margen',           interval '10 minutes',  false, true),
        ('con aviso, fuera del margen', interval '1 hour',      true,  true)) AS c(nombre, desde, aviso, tarde)
    LOOP
      BEGIN
        v_inc := pg_temp.armar_pedido(v_a, v_turno, v_tit, v_caso.aviso, v_caso.desde, interval '6 hours');
        v_r := pg_temp.marca_llegada(v_tit_u, v_turno);
        SELECT * INTO v_g FROM turnos_guardia WHERE id = v_turno;
        SELECT * INTO v_i FROM incidentes_relevo WHERE id = v_inc;
        IF v_r <> '1' OR v_g.llegada_tarde IS DISTINCT FROM v_caso.tarde
           OR v_i.resuelto_at IS NULL OR v_i.resuelto_por_tipo IS DISTINCT FROM 'titular'
           OR v_i.resuelto_por_id IS DISTINCT FROM v_tit THEN
          v_fallas := v_fallas || format('Llega el titular %s: %s, llegada tarde %s, pedido %s por %s',
            v_caso.nombre, v_r, v_g.llegada_tarde, v_i.resuelto_at IS NOT NULL, v_i.resuelto_por_tipo);
        END IF;
        RAISE EXCEPTION 'deshacer';
      EXCEPTION WHEN raise_exception THEN
        IF SQLERRM <> 'deshacer' THEN v_fallas := v_fallas || ('Llega el titular ' || v_caso.nombre || ': ' || SQLERRM); END IF;
      END;
    END LOOP;
  END;

  -- El reemplazo entra a un turno que ya empezó porque cubre la ausencia del titular: no llega tarde.
  BEGIN
    v_inc := pg_temp.armar(v_a, v_turno, v_tit, v_ree, false, false, interval '1 hour', interval '6 hours');
    v_r := pg_temp.marca_llegada(v_ree_u, v_turno);
    SELECT * INTO v_g FROM turnos_guardia WHERE id = v_turno;
    IF v_r <> '1' OR v_g.llegada_tarde THEN
      v_fallas := v_fallas || format('El reemplazo entra al turno reasignado: %s, llegada tarde %s', v_r, v_g.llegada_tarde);
    END IF;
    RAISE EXCEPTION 'deshacer';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'deshacer' THEN v_fallas := v_fallas || ('El reemplazo entra al turno reasignado: ' || SQLERRM); END IF;
  END;

  PERFORM set_config('prueba.fallas', array_to_string(v_fallas, ' | '), true);
END;
$prueba$;

SELECT current_setting('prueba.fallas', true) AS fallas;

ROLLBACK;
`;

// La consulta de la línea de comandos contra la base local no acepta varias órdenes juntas: ahí la
// prueba corre con psql adentro del contenedor de la base.
let fallas;
if (DESTINO === '--local') {
  let salida;
  try {
    salida = execFileSync('docker', ['exec', '-i', CONTENEDOR, 'psql', '-U', 'supabase_admin', '-d', 'postgres',
      '-At', '-q', '-v', 'ON_ERROR_STOP=1'], {
      input: SQL, encoding: 'utf8', timeout: 120_000, stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch (error) {
    console.error('La prueba no pudo correr:', error.stderr || error.message);
    process.exit(1);
  }
  fallas = salida.trim().split(/\r?\n/).pop() ?? '';
} else {
  const carpeta = mkdtempSync(join(tmpdir(), 'titular-'));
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
  fallas = encontrado[1];
}
if (fallas) {
  console.error('FALLA:', fallas);
  process.exit(1);
}
console.log('El titular que llega tarde: el turno es de quien llega primero si avisó, decide el Coordinador si no avisó, y cada decisión deja el turno como corresponde.');
