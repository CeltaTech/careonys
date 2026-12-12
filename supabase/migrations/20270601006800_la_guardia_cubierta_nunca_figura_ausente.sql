-- La guardia que cubrió el Coordinador en persona no figura ausente.
--
-- Cuando el Asistente no llega y el Coordinador va él mismo a la casa, la guardia quedó cubierta.
-- El Coordinador lo registra desde el Panel con el motivo «lo cubrió el Coordinador» y la hora en
-- que se fue, por el mismo camino que cualquier otro cierre desde el Panel. El turno queda en un
-- estado propio, «cubierta por el Coordinador»: no figura ausente, se le cobra al Cliente como
-- prestado, y no se le paga al Asistente que faltó, que sigue anotado en el turno.
--
-- La hora de salida no puede ser anterior a la hora en que el turno empezaba, ni posterior al
-- momento en que se registra, ni posterior a la llegada del Asistente que tomó el turno siguiente
-- de los mismos Pacientes. Registrarlo resuelve en el mismo paso la alarma del relevo de ese turno.
--
-- Las funciones que reconocen los turnos ya terminados aprenden el estado nuevo.

ALTER TABLE public.turnos_guardia DROP CONSTRAINT turnos_guardia_estado_check;
ALTER TABLE public.turnos_guardia ADD CONSTRAINT turnos_guardia_estado_check
  CHECK (estado = ANY (ARRAY['programada', 'activa', 'completada', 'cancelada', 'ausente',
                             'pausada', 'suspendida', 'salida_sin_reporte',
                             'cubierta_por_el_coordinador']));

CREATE OR REPLACE FUNCTION interno.cerrar_el_turno_guardia(p_turno_guardia uuid, p_hora timestamp with time zone, p_reporte_atrasado boolean, p_motivo uuid, p_detalle text, p_cerrada_por uuid, p_lat double precision, p_lng double precision, p_motivo_del_sistema boolean)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public', 'interno'
AS $function$
DECLARE
  v_prestadora uuid := interno.prestadora_actual();
  v_persona boolean := current_user = 'authenticated';
  v_quien uuid;
  v_turno turnos_guardia%ROWTYPE;
  v_motivo motivos_cierre_turno_guardia%ROWTYPE;
  v_detalle text := NULLIF(btrim(COALESCE(p_detalle, '')), '');
  v_texto text;
  v_hora timestamp with time zone;
  v_atrasado boolean := COALESCE(p_reporte_atrasado, false);
  v_estado text;
  v_relevo timestamp with time zone;
  v_cubre boolean := false;
  v_entrada timestamp with time zone;
BEGIN
  IF v_prestadora IS NULL THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;

  -- Quién cierra. Una persona con sesión cierra desde el Panel, siempre con motivo, y queda
  -- anotada ella. El backend, con el trabajo de la Prestadora, cierra lo que hizo el Asistente
  -- —sin motivo— o lo que autorizó alguien del Panel, en nombre de esa persona.
  IF v_persona THEN
    v_quien := interno.usuario_de_la_sesion();
    IF v_quien IS NULL
       OR NOT interno.es_personal_de_la_prestadora()
       OR NOT (interno.es_superadmin()
               OR interno.es_admin_prestadora()
               OR interno.coordinador_ve_el_turno_guardia(p_turno_guardia)) THEN
      RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
    END IF;
    IF p_motivo IS NULL THEN
      RAISE EXCEPTION 'falta_el_motivo' USING ERRCODE = 'P0001';
    END IF;
  ELSIF p_motivo IS NOT NULL THEN
    IF NOT interno.es_del_panel_de_la_prestadora(p_cerrada_por) THEN
      RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
    END IF;
    v_quien := p_cerrada_por;
  END IF;

  SELECT * INTO v_turno
    FROM turnos_guardia
   WHERE id = p_turno_guardia
     AND prestadora_id = v_prestadora
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'no_encontrado' USING ERRCODE = 'P0001';
  END IF;

  IF p_motivo IS NOT NULL THEN
    SELECT * INTO v_motivo
      FROM motivos_cierre_turno_guardia
     WHERE id = p_motivo
       AND prestadora_id = v_prestadora
       AND activo;
    IF NOT FOUND
       OR (v_motivo.lo_escribe_el_sistema AND NOT COALESCE(p_motivo_del_sistema, false)) THEN
      RAISE EXCEPTION 'motivo_de_salida_inexistente' USING ERRCODE = 'P0001';
    END IF;
    IF v_motivo.pide_detalle AND v_detalle IS NULL THEN
      RAISE EXCEPTION 'motivo_de_salida_pide_detalle' USING ERRCODE = 'P0001';
    END IF;
    v_texto := COALESCE(v_motivo.nombre, v_motivo.clave)
               || CASE WHEN v_detalle IS NULL THEN '' ELSE ' — ' || v_detalle END;

    -- El Coordinador fue en persona a cubrir un turno al que su Asistente no llegó. La guardia
    -- quedó cubierta: el turno no queda ausente, se cierra con la hora en que él se fue, y queda
    -- anotado quién lo cubrió. El Asistente que faltó sigue anotado en el turno, que no se le paga.
    v_cubre := v_motivo.clave = 'lo_cubrio_el_coordinador'
               AND v_turno.asistente_id IS NOT NULL
               AND v_turno.checkin_at IS NULL
               AND v_turno.checkout_at IS NULL
               AND v_turno.estado IN ('ausente', 'programada');
  END IF;

  IF NOT v_cubre AND (v_turno.estado IS DISTINCT FROM 'activa' OR v_turno.checkout_at IS NOT NULL) THEN
    RAISE EXCEPTION 'turno_guardia_ya_cerrado' USING ERRCODE = 'P0001';
  END IF;

  -- La entrada del turno: la llegada del Asistente o, en el turno que cubrió el Coordinador, la
  -- hora en que el turno empezaba.
  v_entrada := CASE WHEN v_cubre
                    THEN (v_turno.fecha + v_turno.hora_inicio)
                         AT TIME ZONE interno.zona_horaria_de_la_prestadora(v_prestadora)
                    ELSE v_turno.checkin_at END;

  -- La hora de salida: obligatoria, no en el futuro y no antes de la entrada. Un minuto de
  -- tolerancia en cada punta, porque el Panel la elige sin segundos.
  IF p_hora IS NULL THEN
    RAISE EXCEPTION 'hora_de_salida_obligatoria' USING ERRCODE = 'P0001';
  END IF;
  IF p_hora > now() + interval '1 minute' THEN
    RAISE EXCEPTION 'hora_de_salida_futura' USING ERRCODE = 'P0001';
  END IF;
  v_hora := LEAST(p_hora, now());
  IF v_entrada IS NOT NULL AND v_hora < v_entrada THEN
    IF v_hora >= date_trunc('minute', v_entrada) THEN
      v_hora := v_entrada;
    ELSE
      RAISE EXCEPTION 'hora_de_salida_anterior_a_la_llegada' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- Quien cierra desde el Panel, o autoriza la salida, tampoco puede poner una hora posterior a la
  -- llegada ya registrada del Asistente que tomó el turno siguiente del mismo Paciente.
  IF p_motivo IS NOT NULL THEN
    v_relevo := interno.llegada_del_turno_siguiente(p_turno_guardia);
    IF v_relevo IS NOT NULL AND v_hora > v_relevo THEN
      RAISE EXCEPTION 'hora_de_salida_posterior_al_relevo' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF v_cubre THEN
    v_estado := 'cubierta_por_el_coordinador';
  ELSE
    -- El Reporte pendiente lo decide el backend. Lo que la base no acepta es un cierre que diga
    -- que están todos cuando a algún Paciente todavía le queda el suyo.
    IF NOT v_atrasado AND interno.el_reporte_esta_atrasado(p_turno_guardia) THEN
      RAISE EXCEPTION 'reporte_no_coincide' USING ERRCODE = 'P0001';
    END IF;
    v_estado := CASE WHEN v_atrasado THEN 'salida_sin_reporte' ELSE 'completada' END;
  END IF;

  PERFORM set_config('careonys.cierre_por_la_funcion', 'si', true);

  UPDATE turnos_guardia SET
    checkout_at  = v_hora,
    checkout_lat = CASE WHEN v_persona OR v_cubre THEN NULL ELSE p_lat END,
    checkout_lng = CASE WHEN v_persona OR v_cubre THEN NULL ELSE p_lng END,
    estado       = v_estado,
    salio_sin_reporte = salio_sin_reporte OR (v_atrasado AND NOT v_cubre),
    factura_espera_el_reporte = CASE WHEN v_atrasado AND NOT v_cubre
                                     THEN NOT interno.factura_los_turnos_sin_reporte()
                                     ELSE factura_espera_el_reporte END,
    push_reporte_pendiente_enviado_at = CASE WHEN v_atrasado AND NOT v_cubre
                                             THEN now()
                                             ELSE push_reporte_pendiente_enviado_at END,
    cerrada_at        = CASE WHEN p_motivo IS NULL THEN cerrada_at ELSE now() END,
    cerrada_origen    = CASE WHEN p_motivo IS NULL THEN cerrada_origen ELSE 'panel' END,
    cerrada_por       = CASE WHEN p_motivo IS NULL THEN cerrada_por ELSE v_quien END,
    cerrada_motivo    = CASE WHEN p_motivo IS NULL THEN cerrada_motivo ELSE v_texto END,
    cerrada_motivo_id = CASE WHEN p_motivo IS NULL THEN cerrada_motivo_id ELSE p_motivo END
  WHERE id = p_turno_guardia
    AND prestadora_id = v_prestadora;

  PERFORM set_config('careonys.cierre_por_la_funcion', '', true);

  -- La alarma del relevo que pedía cubrir este turno queda resuelta por el Coordinador, en el
  -- mismo paso: no hay un segundo clic para cerrarla.
  IF v_cubre THEN
    UPDATE incidentes_relevo SET
      resuelto_at          = now(),
      resuelto_por_tipo    = 'coordinador',
      resuelto_por_id      = NULL,
      resuelto_por_usuario = v_quien
    WHERE prestadora_id = v_prestadora
      AND resuelto_at IS NULL
      AND (turno_guardia_entrante_id = p_turno_guardia OR turno_guardia_saliente_id = p_turno_guardia);
  END IF;

  RETURN v_estado;
END;
$function$;

CREATE OR REPLACE FUNCTION interno.llegada_del_turno_siguiente(p_turno_guardia uuid)
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'interno'
AS $function$
  WITH este AS (
    SELECT g.id, g.prestadora_id, g.checkin_at, g.fecha, g.hora_inicio
      FROM turnos_guardia g
     WHERE g.id = p_turno_guardia
       AND g.prestadora_id = interno.prestadora_actual()
  ),
  sus_pacientes AS (
    SELECT tp.paciente_id
      FROM turno_guardia_pacientes tp
      JOIN este ON tp.turno_guardia_id = este.id AND tp.prestadora_id = este.prestadora_id
    UNION
    SELECT g.paciente_id
      FROM turnos_guardia g
      JOIN este ON g.id = este.id
     WHERE g.paciente_id IS NOT NULL
  ),
  otros AS (
    SELECT tp.turno_guardia_id AS id
      FROM turno_guardia_pacientes tp
      JOIN este ON tp.prestadora_id = este.prestadora_id
     WHERE tp.paciente_id IN (SELECT paciente_id FROM sus_pacientes)
    UNION
    SELECT g.id
      FROM turnos_guardia g
      JOIN este ON g.prestadora_id = este.prestadora_id
     WHERE g.paciente_id IN (SELECT paciente_id FROM sus_pacientes)
  )
  SELECT min(g.checkin_at)
    FROM turnos_guardia g
    JOIN este ON g.prestadora_id = este.prestadora_id
   WHERE g.id IN (SELECT id FROM otros)
     AND g.id <> este.id
     AND g.checkin_at IS NOT NULL
     AND g.checkin_at > COALESCE(
           este.checkin_at,
           (este.fecha + este.hora_inicio) AT TIME ZONE interno.zona_horaria_de_la_prestadora(este.prestadora_id));
$function$;


CREATE OR REPLACE FUNCTION interno.el_cierre_pasa_por_la_funcion()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF COALESCE(current_setting('careonys.cierre_por_la_funcion', true), '') = 'si'
     OR (session_user <> 'authenticator' AND current_user IN ('postgres', 'supabase_admin')) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.checkout_at IS NOT NULL OR NEW.checkout_lat IS NOT NULL OR NEW.checkout_lng IS NOT NULL
       OR NEW.estado IN ('completada', 'salida_sin_reporte', 'cubierta_por_el_coordinador')
       OR NEW.cerrada_at IS NOT NULL OR NEW.cerrada_origen IS NOT NULL
       OR NEW.cerrada_por IS NOT NULL OR NEW.cerrada_motivo IS NOT NULL
       OR NEW.cerrada_motivo_id IS NOT NULL
       OR NEW.salio_sin_reporte OR NEW.factura_espera_el_reporte
       OR NEW.reporte_llego_at IS NOT NULL THEN
      RAISE EXCEPTION 'el_cierre_pasa_por_la_funcion' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF (NEW.checkout_at, NEW.checkout_lat, NEW.checkout_lng,
      NEW.cerrada_at, NEW.cerrada_origen, NEW.cerrada_por, NEW.cerrada_motivo, NEW.cerrada_motivo_id,
      NEW.salio_sin_reporte, NEW.factura_espera_el_reporte, NEW.reporte_llego_at)
     IS DISTINCT FROM
     (OLD.checkout_at, OLD.checkout_lat, OLD.checkout_lng,
      OLD.cerrada_at, OLD.cerrada_origen, OLD.cerrada_por, OLD.cerrada_motivo, OLD.cerrada_motivo_id,
      OLD.salio_sin_reporte, OLD.factura_espera_el_reporte, OLD.reporte_llego_at)
     OR (NEW.estado IN ('completada', 'salida_sin_reporte', 'cubierta_por_el_coordinador') AND NEW.estado IS DISTINCT FROM OLD.estado) THEN
    RAISE EXCEPTION 'el_cierre_pasa_por_la_funcion' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION interno.el_turno_ya_paso(p_turno uuid, p_hoy date)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'interno'
AS $function$
  SELECT coalesce((SELECT t.fecha < p_hoy OR t.checkin_at IS NOT NULL OR t.estado IN ('activa', 'completada', 'ausente', 'cubierta_por_el_coordinador')
                     FROM turnos_guardia t WHERE t.id = p_turno), false)
$function$;

CREATE OR REPLACE FUNCTION interno.la_fila_ya_paso(p_tabla text, p_fila jsonb, p_hoy date)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'interno'
AS $function$
  SELECT CASE
    WHEN p_fila IS NULL THEN false
    WHEN p_tabla = 'turnos_guardia' THEN
      (p_fila ->> 'fecha')::date < p_hoy OR (p_fila ->> 'checkin_at') IS NOT NULL
      OR (p_fila ->> 'estado') IN ('activa', 'completada', 'ausente', 'cubierta_por_el_coordinador')
    WHEN p_tabla = 'asignaciones_de_turno_guardia' AND (p_fila ->> 'turno_guardia_id') IS NOT NULL THEN
      interno.el_turno_ya_paso((p_fila ->> 'turno_guardia_id')::uuid, p_hoy)
    WHEN p_tabla = 'turnos_guardia_cobertura' THEN
      interno.el_turno_ya_paso((p_fila ->> 'turno_guardia_original_id')::uuid, p_hoy)
    WHEN p_tabla = 'turno_guardia_pacientes' THEN
      interno.el_turno_ya_paso((p_fila ->> 'turno_guardia_id')::uuid, p_hoy)
    ELSE false
  END
$function$;

CREATE OR REPLACE FUNCTION public.cancelar_cobertura_desde(p_alcance text, p_prestacion bigint, p_serie uuid, p_desde date, p_motivo uuid, p_detalle text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'interno'
AS $function$
DECLARE
  v_prest    uuid := interno.prestadora_actual();
  v_hoy      date;
  v_servicio uuid;
  v_paciente uuid;
  v_inicio   date;
  v_detalle  text;
  v_series   uuid[];
  v_turnos   uuid[];
  v_id       uuid;
BEGIN
  IF v_prest IS NULL THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;
  IF p_desde IS NULL THEN
    RAISE EXCEPTION 'falta_un_dato' USING ERRCODE = '23502';
  END IF;
  v_hoy := interno.hoy_de_la_prestadora(v_prest);

  IF p_alcance = 'turno_guardia_recurrente' THEN
    SELECT s.servicio_id, s.vigente_desde INTO v_servicio, v_inicio FROM series_turnos_guardia s
     WHERE s.id = p_serie AND s.prestadora_id = v_prest AND s.estado = 'activa';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'turno_guardia_recurrente_inexistente' USING ERRCODE = 'P0001';
    END IF;
    v_series := ARRAY[p_serie];
    v_turnos := ARRAY(SELECT t.id FROM turnos_guardia t
                       WHERE t.serie_id = p_serie AND t.prestadora_id = v_prest AND t.fecha >= p_desde);
  ELSIF p_alcance = 'prestacion' THEN
    SELECT p.servicio_id, p.paciente_id, p.vigente_desde INTO v_servicio, v_paciente, v_inicio
      FROM prestaciones p
     WHERE p.id = p_prestacion AND p.prestadora_id = v_prest AND p.estado = 'vigente';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'prestacion_inexistente' USING ERRCODE = 'P0001';
    END IF;
    -- Los recurrentes del Servicio que atienden a ese Paciente, y los turnos de guardia de las
    -- guardias de esa Prestación.
    v_series := ARRAY(SELECT s.id FROM series_turnos_guardia s
                       WHERE s.servicio_id = v_servicio AND s.prestadora_id = v_prest AND s.estado = 'activa'
                         AND (s.paciente_id = v_paciente
                              OR EXISTS (SELECT 1 FROM series_turnos_guardia_pacientes sp
                                          WHERE sp.serie_id = s.id AND sp.paciente_id = v_paciente)));
    v_turnos := ARRAY(SELECT DISTINCT tg.turno_guardia_id
                        FROM turno_guardia_guardias tg
                        JOIN cronograma_de_guardias c ON c.id = tg.guardia_id
                        JOIN turnos_guardia t ON t.id = tg.turno_guardia_id
                       WHERE c.prestacion_id = p_prestacion AND t.prestadora_id = v_prest
                         AND t.fecha >= p_desde);
    IF EXISTS (SELECT 1 FROM series_turnos_guardia_pacientes sp
                JOIN series_turnos_guardia s ON s.id = sp.serie_id
               WHERE sp.serie_id = ANY (v_series) AND sp.paciente_id <> v_paciente)
       OR EXISTS (SELECT 1 FROM series_turnos_guardia s
                   WHERE s.id = ANY (v_series) AND s.paciente_id <> v_paciente)
       OR EXISTS (SELECT 1 FROM turno_guardia_pacientes tp
                   WHERE tp.turno_guardia_id = ANY (v_turnos) AND tp.paciente_id <> v_paciente) THEN
      RAISE EXCEPTION 'el_turno_guardia_recurrente_atiende_a_otro_paciente' USING ERRCODE = 'P0001';
    END IF;
  ELSE
    RAISE EXCEPTION 'dato_invalido' USING ERRCODE = 'P0001';
  END IF;

  IF NOT interno.puede_gestionar_la_cobertura(v_servicio) THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;
  IF p_desde < v_hoy THEN
    RAISE EXCEPTION 'la_fecha_ya_paso' USING ERRCODE = 'P0001';
  END IF;
  v_detalle := interno.validar_motivo_de_la_interrupcion(v_prest, 'cancelacion', p_motivo, p_detalle);

  -- Lo asignado no se cancela solo: se le quita primero el Asistente. Un turno de guardia con
  -- la salida hecha, aunque espere el Reporte Diario, ya no está asignado.
  IF EXISTS (SELECT 1 FROM turnos_guardia t
              WHERE t.id = ANY (v_turnos) AND t.asistente_id IS NOT NULL
                AND t.estado NOT IN ('cancelada', 'completada', 'ausente', 'salida_sin_reporte', 'cubierta_por_el_coordinador'))
     OR EXISTS (SELECT 1 FROM series_turnos_guardia s
                 WHERE s.id = ANY (v_series) AND s.asistente_id IS NOT NULL
                   AND (s.vigente_hasta IS NULL OR s.vigente_hasta >= p_desde)) THEN
    RAISE EXCEPTION 'quedan_turnos_guardia_asignados' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO interrupciones_de_cobertura
    (prestadora_id, tipo, alcance, servicio_id, prestacion_id, serie_id, desde, motivo_id, detalle)
  VALUES
    (v_prest, 'cancelacion', p_alcance, v_servicio,
     CASE WHEN p_alcance = 'prestacion' THEN p_prestacion END,
     CASE WHEN p_alcance = 'turno_guardia_recurrente' THEN p_serie END,
     p_desde, p_motivo, v_detalle)
  RETURNING id INTO v_id;

  UPDATE turnos_guardia t
     SET estado = 'cancelada', cancelacion_origen = 'prestadora', cancelacion_alcance = p_alcance,
         interrupcion_id = NULL
   WHERE t.id = ANY (v_turnos) AND t.checkin_at IS NULL
     AND t.estado IN ('programada', 'pausada', 'suspendida');

  -- El recurrente rige hasta el día anterior; si no le queda ningún día, se cancela.
  UPDATE series_turnos_guardia s
     SET estado = 'cancelada', cancelacion_origen = 'prestadora', cancelado_at = now()
   WHERE s.id = ANY (v_series) AND p_desde <= s.vigente_desde;
  UPDATE series_turnos_guardia s
     SET vigente_hasta = least(COALESCE(s.vigente_hasta, p_desde - 1), p_desde - 1)
   WHERE s.id = ANY (v_series) AND s.estado = 'activa';

  IF p_alcance = 'prestacion' THEN
    IF p_desde <= v_inicio THEN
      UPDATE prestaciones SET estado = 'de_baja', vigente_hasta = vigente_desde WHERE id = p_prestacion;
    ELSE
      UPDATE prestaciones SET vigente_hasta = least(COALESCE(vigente_hasta, p_desde - 1), p_desde - 1)
       WHERE id = p_prestacion;
    END IF;
  END IF;

  PERFORM interno.anotar_turnos_sin_cubrir();
  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION interno.asistente_ocupado_entre(p_asistente uuid, p_turno_guardia_excluido uuid, p_desde timestamp without time zone, p_hasta timestamp without time zone)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'interno'
AS $function$
  SELECT EXISTS (
    SELECT 1
      FROM turnos_guardia g
     WHERE g.prestadora_id = interno.prestadora_actual()
       AND g.asistente_id = p_asistente
       AND g.id <> p_turno_guardia_excluido
       AND g.estado NOT IN ('cancelada', 'ausente', 'cubierta_por_el_coordinador')
       AND (g.fecha + g.hora_inicio) < p_hasta
       AND (interno.dia_en_que_termina_turno_guardia(g.fecha, g.hora_inicio, g.hora_fin, g.dias_hasta_el_fin) + g.hora_fin) > p_desde
  );
$function$;


CREATE OR REPLACE FUNCTION public.asistentes_que_atendieron_a_pacientes(p_pacientes uuid[])
 RETURNS TABLE(asistente_id uuid, cantidad integer, ultima_fecha date)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  SELECT g.asistente_id, count(*)::integer, max(g.fecha)
    FROM public.turnos_guardia g
   WHERE g.asistente_id IS NOT NULL
     AND g.estado NOT IN ('cancelada', 'ausente', 'cubierta_por_el_coordinador')
     AND (g.paciente_id = ANY (p_pacientes)
          OR EXISTS (SELECT 1
                       FROM public.turno_guardia_pacientes gp
                      WHERE gp.turno_guardia_id = g.id
                        AND gp.prestadora_id = g.prestadora_id
                        AND gp.paciente_id = ANY (p_pacientes)))
     AND (g.fecha + g.hora_inicio) AT TIME ZONE interno.zona_horaria_de_la_prestadora(g.prestadora_id) <= now()
   GROUP BY g.asistente_id;
$function$;


NOTIFY pgrst, 'reload schema';
