-- La llegada tarde sale de la hora de entrada, y la llegada del titular cierra el pedido de relevo
-- en la misma operación que su check-in.
--
-- 1. La base anota la llegada tarde comparando la hora del check-in con la hora en que empezaba el
--    turno de guardia, en la zona horaria de la Prestadora. Se compara al minuto: quien entra
--    durante el minuto en que empieza el turno llega a horario. No hay margen: el margen de espera
--    de la Prestadora decide cuándo se busca un reemplazo, no si se llegó tarde.
--    Quien cubre la ausencia de otro no llega tarde por eso: entra a un turno que ya empezó.
-- 2. Cuando el titular marca su llegada sobre su propio turno con un pedido de relevo abierto, el
--    pedido se cierra a su nombre dentro del mismo check-in. Si no se puede cerrar, el check-in
--    tampoco queda hecho.
-- 3. El turno con el que sigue el titular, cuando el Coordinador lo eligió y el reemplazo ya estaba
--    trabajando, empieza a la hora en que el titular llegó.
-- 4. El reemplazo que se queda sin el turno se compensa sólo si el titular no había avisado la
--    demora. Un segundo aviso de llegada del titular contesta lo mismo que el primero.

-- ---------------------------------------------------------------------------------------------
-- Piezas compartidas
-- ---------------------------------------------------------------------------------------------

-- El titular avisó que se demoraba, por la aplicación o por teléfono.
CREATE OR REPLACE FUNCTION interno.el_titular_aviso_la_demora(p_prestadora uuid, p_turno uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'interno'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.alertas_tempranas_turno_guardia a
     WHERE a.prestadora_id = p_prestadora
       AND a.turno_guardia_id = p_turno
       AND a.fuente IN ('aviso_demora_asistente', 'aviso_telefonico')
  );
$function$;

REVOKE ALL ON FUNCTION interno.el_titular_aviso_la_demora(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- El Asistente entra a cubrir la ausencia de otro: se le reasignó el turno por una emergencia o
-- fue el elegido de un pedido de relevo en el que el titular era otro.
CREATE OR REPLACE FUNCTION interno.cubre_la_ausencia_de_otro(p_prestadora uuid, p_turno uuid, p_asistente uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'interno'
AS $function$
  SELECT EXISTS (
           SELECT 1 FROM public.auditoria_reasignaciones_por_emergencia r
            WHERE r.prestadora_id = p_prestadora
              AND r.turno_guardia_id = p_turno
              AND r.asistente_nuevo_id = p_asistente)
      OR EXISTS (
           SELECT 1 FROM public.incidentes_relevo i
            WHERE i.prestadora_id = p_prestadora
              AND i.turno_guardia_entrante_id = p_turno
              AND i.elegido_asistente_id = p_asistente
              AND i.titular_asistente_id IS DISTINCT FROM p_asistente);
$function$;

-- La usa el disparador de la llegada tarde, que corre con el rol de quien escribe. `interno` no es
-- una dirección web, así que el permiso no la deja al alcance de nadie desde afuera.
REVOKE ALL ON FUNCTION interno.cubre_la_ausencia_de_otro(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION interno.cubre_la_ausencia_de_otro(uuid, uuid, uuid) TO authenticated, trabajo_sin_persona;

-- ---------------------------------------------------------------------------------------------
-- 1. La llegada tarde
-- ---------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION interno.la_llegada_tarde_la_anota_la_base()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'interno'
AS $function$
DECLARE
  v_vuelve text := COALESCE(current_setting('careonys.vuelve_el_titular', true), '');
  v_zona text;
  v_inicio timestamp;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.llegada_tarde := false;
    -- El turno con el que sigue el titular cuando el reemplazo ya estaba trabajando: llegó tarde
    -- si llegó después de la hora en que empezaba el turno que tenía asignado.
    IF NEW.turno_guardia_origen_id IS NOT NULL AND v_vuelve = NEW.turno_guardia_origen_id::text
       AND NEW.checkin_at IS NOT NULL THEN
      SELECT o.fecha + o.hora_inicio INTO v_inicio
        FROM public.turnos_guardia o
       WHERE o.id = NEW.turno_guardia_origen_id
         AND o.prestadora_id = NEW.prestadora_id;
      v_zona := interno.zona_horaria_de_la_prestadora(NEW.prestadora_id);
      NEW.llegada_tarde := v_inicio IS NOT NULL
                           AND date_trunc('minute', NEW.checkin_at AT TIME ZONE v_zona) > v_inicio;
    END IF;
    RETURN NEW;
  END IF;

  NEW.llegada_tarde := OLD.llegada_tarde;

  IF OLD.checkin_at IS NULL AND NEW.checkin_at IS NOT NULL AND NOT OLD.llegada_tarde
     AND NOT interno.cubre_la_ausencia_de_otro(NEW.prestadora_id, NEW.id, NEW.asistente_id) THEN
    v_zona := interno.zona_horaria_de_la_prestadora(NEW.prestadora_id);
    NEW.llegada_tarde := date_trunc('minute', NEW.checkin_at AT TIME ZONE v_zona) > (OLD.fecha + OLD.hora_inicio);
  END IF;

  RETURN NEW;
END;
$function$;

-- ---------------------------------------------------------------------------------------------
-- 2. La llegada del titular cierra el pedido de relevo
-- ---------------------------------------------------------------------------------------------

-- Cierra a nombre del titular los pedidos de relevo abiertos sobre su turno. La llama el
-- disparador del check-in, que corre con el rol de quien escribe; pasa por esta función porque
-- quien marca la llegada no escribe los pedidos de relevo.
CREATE OR REPLACE FUNCTION interno.la_llegada_del_titular_cierra_el_pedido(p_prestadora uuid, p_turno uuid, p_asistente uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'interno'
AS $function$
BEGIN
  UPDATE public.incidentes_relevo i
     SET resuelto_at = now(),
         resuelto_por_tipo = 'titular',
         resuelto_por_id = p_asistente
   WHERE i.prestadora_id = p_prestadora
     AND i.turno_guardia_entrante_id = p_turno
     AND i.resuelto_at IS NULL
     AND COALESCE(i.titular_asistente_id, p_asistente) = p_asistente;
END;
$function$;

REVOKE ALL ON FUNCTION interno.la_llegada_del_titular_cierra_el_pedido(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION interno.la_llegada_del_titular_cierra_el_pedido(uuid, uuid, uuid) TO authenticated, trabajo_sin_persona;

CREATE OR REPLACE FUNCTION interno.al_llegar_el_titular_cerrar_el_pedido()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'interno'
AS $function$
BEGIN
  -- Cuando el turno vuelve al titular por la función de la llegada, la alarma ya estaba resuelta.
  IF COALESCE(current_setting('careonys.vuelve_el_titular', true), '') = NEW.id::text THEN
    RETURN NULL;
  END IF;
  PERFORM interno.la_llegada_del_titular_cierra_el_pedido(NEW.prestadora_id, NEW.id, NEW.asistente_id);
  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION interno.al_llegar_el_titular_cerrar_el_pedido() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS al_llegar_el_titular_cerrar_el_pedido ON public.turnos_guardia;
CREATE TRIGGER al_llegar_el_titular_cerrar_el_pedido
  AFTER UPDATE OF checkin_at ON public.turnos_guardia
  FOR EACH ROW
  WHEN (OLD.checkin_at IS NULL AND NEW.checkin_at IS NOT NULL AND NEW.asistente_id IS NOT NULL)
  EXECUTE FUNCTION interno.al_llegar_el_titular_cerrar_el_pedido();

-- El pedido se cierra a nombre del titular cuando el titular es quien tiene el turno y ya marcó la
-- llegada, haya llegado tarde o no.
CREATE OR REPLACE FUNCTION interno.el_relevo_se_resuelve_como_paso()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'interno'
AS $function$
DECLARE
  v_asistente_del_turno_guardia uuid;
  v_llego boolean;
BEGIN
  -- Ya resuelto: queda como quedó.
  IF OLD.resuelto_at IS NOT NULL THEN
    NEW.resuelto_at := OLD.resuelto_at;
    NEW.resuelto_por_tipo := OLD.resuelto_por_tipo;
    NEW.resuelto_por_id := OLD.resuelto_por_id;
    NEW.resuelto_por_usuario := OLD.resuelto_por_usuario;
    RETURN NEW;
  END IF;

  IF NEW.resuelto_at IS NULL THEN
    NEW.resuelto_por_tipo := NULL;
    NEW.resuelto_por_id := NULL;
    NEW.resuelto_por_usuario := NULL;
    RETURN NEW;
  END IF;

  NEW.resuelto_por_usuario := interno.usuario_de_la_sesion();

  IF NEW.resuelto_por_id IS NOT NULL THEN
    SELECT g.asistente_id, g.checkin_at IS NOT NULL INTO v_asistente_del_turno_guardia, v_llego
      FROM turnos_guardia g
     WHERE g.id = NEW.turno_guardia_entrante_id
       AND g.prestadora_id = NEW.prestadora_id;
    IF v_asistente_del_turno_guardia IS DISTINCT FROM NEW.resuelto_por_id THEN
      RAISE EXCEPTION 'relevo_con_otro_asistente' USING ERRCODE = '23514';
    END IF;

    -- Es el titular sólo si el turno sigue siendo suyo y ya marcó la llegada.
    IF NEW.resuelto_por_tipo = 'titular' THEN
      IF NOT coalesce(v_llego, false)
         OR NEW.resuelto_por_id IS DISTINCT FROM COALESCE(NEW.titular_asistente_id, NEW.resuelto_por_id) THEN
        RAISE EXCEPTION 'relevo_con_otro_asistente' USING ERRCODE = '23514';
      END IF;
      RETURN NEW;
    END IF;

    NEW.resuelto_por_tipo := coalesce(
      (SELECT pe.tipo
         FROM personal_emergencia pe
        WHERE pe.asistente_id = NEW.resuelto_por_id
          AND pe.prestadora_id = NEW.prestadora_id
          AND pe.activo
        ORDER BY (pe.tipo = 'franquero') DESC
        LIMIT 1),
      'suplente');
  END IF;

  RETURN NEW;
END;
$function$;

-- ---------------------------------------------------------------------------------------------
-- 4. La compensación del reemplazo, sólo si el titular no avisó
-- ---------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION interno.devolver_el_turno_al_titular(p_incidente uuid, p_llego_at timestamptz, p_lat double precision, p_lng double precision, p_decision_por uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'interno'
AS $function$
DECLARE
  v_inc public.incidentes_relevo%ROWTYPE;
  v_tocadas integer;
  v_aviso boolean;
BEGIN
  SELECT * INTO v_inc FROM public.incidentes_relevo WHERE id = p_incidente;

  v_aviso := interno.el_titular_aviso_la_demora(v_inc.prestadora_id, v_inc.turno_guardia_entrante_id);

  PERFORM set_config('careonys.vuelve_el_titular', v_inc.turno_guardia_entrante_id::text, true);

  UPDATE public.turnos_guardia
     SET asistente_id = v_inc.titular_asistente_id,
         estado = 'activa',
         checkin_at = p_llego_at,
         checkin_lat = p_lat,
         checkin_lng = p_lng,
         salida_checkin_at = NULL,
         salida_lat = NULL,
         salida_lng = NULL,
         medio_transporte = NULL,
         ubicacion_actual_lat = NULL,
         ubicacion_actual_lng = NULL,
         ubicacion_actual_at = NULL
   WHERE id = v_inc.turno_guardia_entrante_id
     AND prestadora_id = v_inc.prestadora_id
     AND estado = 'programada'
     AND checkin_at IS NULL;
  GET DIAGNOSTICS v_tocadas = ROW_COUNT;

  PERFORM set_config('careonys.vuelve_el_titular', '', true);

  IF v_tocadas = 0 THEN
    RAISE EXCEPTION 'turno_guardia_empezado_no_cambia_de_asistente' USING ERRCODE = '23514';
  END IF;

  -- Con aviso de demora, el reemplazo sabía que el titular podía llegar primero: no se lo compensa.
  UPDATE public.incidentes_relevo
     SET titular_decision = 'titular',
         titular_decidido_at = now(),
         titular_decidido_por = p_decision_por,
         reemplazo_cancelado_at = CASE WHEN v_aviso THEN NULL ELSE now() END
   WHERE id = p_incidente;
END;
$function$;

REVOKE ALL ON FUNCTION interno.devolver_el_turno_al_titular(uuid, timestamptz, double precision, double precision, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.el_titular_llega_al_turno_reasignado(p_turno uuid, p_lat double precision DEFAULT NULL, p_lng double precision DEFAULT NULL)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'interno'
AS $function$
DECLARE
  v_prestadora uuid := interno.prestadora_actual();
  v_yo uuid := interno.asistente_de_la_sesion();
  v_inc public.incidentes_relevo%ROWTYPE;
  v_turno public.turnos_guardia%ROWTYPE;
BEGIN
  IF v_prestadora IS NULL OR v_yo IS NULL OR p_turno IS NULL THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;

  -- El pedido ya resuelto con otro elegido, en el que este Asistente era el titular. Bloqueado,
  -- para que la llegada y la decisión del Coordinador no se crucen.
  SELECT * INTO v_inc
    FROM public.incidentes_relevo i
   WHERE i.prestadora_id = v_prestadora
     AND i.turno_guardia_entrante_id = p_turno
     AND i.titular_asistente_id = v_yo
     AND i.resuelto_at IS NOT NULL
     AND i.elegido_asistente_id IS NOT NULL
     AND i.elegido_asistente_id IS DISTINCT FROM v_yo
   ORDER BY i.iniciado_at DESC
   LIMIT 1
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'no_encontrado' USING ERRCODE = 'P0001';
  END IF;

  -- Ya marcó su llegada: se contesta lo mismo que la primera vez. Sólo la decisión que tomó la base
  -- sola fue la respuesta de entonces; la del Coordinador vino después.
  IF v_inc.titular_llego_at IS NOT NULL THEN
    IF v_inc.titular_decidido_por IS NULL AND v_inc.titular_decision = 'titular' THEN
      RETURN 'turno_devuelto';
    END IF;
    IF v_inc.titular_decidido_por IS NULL AND v_inc.titular_decision = 'reemplazo' THEN
      RETURN 'reemplazo_ya_llego';
    END IF;
    RETURN 'decide_el_coordinador';
  END IF;

  IF v_inc.titular_decision IS NOT NULL THEN
    RAISE EXCEPTION 'no_encontrado' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_turno
    FROM public.turnos_guardia
   WHERE id = p_turno
     AND prestadora_id = v_prestadora
   FOR UPDATE;
  IF NOT FOUND OR v_turno.checkout_at IS NOT NULL
     OR v_turno.estado NOT IN ('programada', 'activa')
     OR v_turno.asistente_id IS DISTINCT FROM v_inc.elegido_asistente_id THEN
    RAISE EXCEPTION 'no_encontrado' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.incidentes_relevo
     SET titular_llego_at = now(),
         titular_llego_lat = p_lat,
         titular_llego_lng = p_lng
   WHERE id = v_inc.id;

  IF interno.el_titular_aviso_la_demora(v_prestadora, p_turno) THEN
    -- Avisó la demora: el turno es de quien llega primero.
    IF v_turno.checkin_at IS NULL THEN
      PERFORM interno.devolver_el_turno_al_titular(v_inc.id, now(), p_lat, p_lng, NULL);
      RETURN 'turno_devuelto';
    END IF;
    UPDATE public.incidentes_relevo
       SET titular_decision = 'reemplazo',
           titular_decidido_at = now()
     WHERE id = v_inc.id;
    RETURN 'reemplazo_ya_llego';
  END IF;

  -- No avisó: decide el Coordinador. La alarma vuelve a sonar.
  RETURN 'decide_el_coordinador';
END;
$function$;

REVOKE ALL ON FUNCTION public.el_titular_llega_al_turno_reasignado(uuid, double precision, double precision) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.el_titular_llega_al_turno_reasignado(uuid, double precision, double precision) TO authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. El Coordinador elige al titular con el reemplazo ya trabajando
-- ---------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.decidir_quien_se_queda(p_incidente uuid, p_se_queda text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'interno'
AS $function$
DECLARE
  v_prestadora uuid := interno.prestadora_actual();
  v_usuario uuid := interno.usuario_de_la_sesion();
  v_inc public.incidentes_relevo%ROWTYPE;
  v_turno public.turnos_guardia%ROWTYPE;
  v_motivo uuid;
  v_zona text;
  v_desde timestamp;
  v_fin date;
  v_nuevo uuid;
BEGIN
  IF v_prestadora IS NULL OR v_usuario IS NULL OR NOT interno.es_personal_de_la_prestadora() THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;
  IF p_incidente IS NULL OR p_se_queda IS NULL OR p_se_queda NOT IN ('titular', 'reemplazo') THEN
    RAISE EXCEPTION 'falta_un_dato' USING ERRCODE = '23502';
  END IF;

  SELECT * INTO v_inc
    FROM public.incidentes_relevo
   WHERE id = p_incidente
     AND prestadora_id = v_prestadora
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'no_encontrado' USING ERRCODE = 'P0001';
  END IF;

  -- La función se saltea la protección por fila: el permiso se controla acá, igual que la política.
  IF NOT (interno.es_superadmin()
          OR interno.es_admin_prestadora()
          OR interno.coordinador_ve_el_turno_guardia(v_inc.turno_guardia_entrante_id)
          OR v_inc.id = ANY (interno.alarmas_a_la_vista_del_coordinador('incidente_relevo'))) THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;

  IF v_inc.titular_llego_at IS NULL OR v_inc.titular_decision IS NOT NULL THEN
    RAISE EXCEPTION 'relevo_ya_resuelto' USING ERRCODE = '23514';
  END IF;

  IF interno.quien_tiene_la_alarma(v_prestadora, 'incidente_relevo', v_inc.id) IS DISTINCT FROM NULL
     AND interno.quien_tiene_la_alarma(v_prestadora, 'incidente_relevo', v_inc.id) <> v_usuario THEN
    RAISE EXCEPTION 'alarma_tomada_por_otra_persona' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_turno
    FROM public.turnos_guardia
   WHERE id = v_inc.turno_guardia_entrante_id
     AND prestadora_id = v_prestadora
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'no_encontrado' USING ERRCODE = 'P0001';
  END IF;

  IF p_se_queda = 'reemplazo' THEN
    UPDATE public.incidentes_relevo
       SET titular_decision = 'reemplazo',
           titular_decidido_at = now(),
           titular_decidido_por = v_usuario
     WHERE id = v_inc.id;
    RETURN jsonb_build_object('se_queda', 'reemplazo', 'turno_guardia_id', v_turno.id);
  END IF;

  -- Se queda el titular y el reemplazo todavía no llegó: el turno vuelve a él, empezado a la hora
  -- en que marcó su llegada.
  IF v_turno.checkin_at IS NULL THEN
    PERFORM interno.devolver_el_turno_al_titular(
      v_inc.id, v_inc.titular_llego_at, v_inc.titular_llego_lat, v_inc.titular_llego_lng, v_usuario);
    RETURN jsonb_build_object('se_queda', 'titular', 'reemplazo_cancelado', true, 'turno_guardia_id', v_turno.id);
  END IF;

  -- El reemplazo ya estaba trabajando: su turno se cierra ahora, y el titular sigue en uno nuevo
  -- desde la hora en que llegó hasta la hora de fin.
  IF v_turno.estado <> 'activa' OR v_turno.checkout_at IS NOT NULL THEN
    RAISE EXCEPTION 'turno_guardia_ya_cerrado' USING ERRCODE = 'P0001';
  END IF;

  SELECT m.id INTO v_motivo
    FROM public.motivos_cierre_turno_guardia m
   WHERE m.prestadora_id = v_prestadora
     AND m.clave = 'relevado_por_el_titular';
  IF v_motivo IS NULL THEN
    RAISE EXCEPTION 'motivo_de_salida_inexistente' USING ERRCODE = 'P0001';
  END IF;

  v_zona := interno.zona_horaria_de_la_prestadora(v_prestadora);
  v_fin := interno.dia_en_que_termina_turno_guardia(v_turno.fecha, v_turno.hora_inicio, v_turno.hora_fin, v_turno.dias_hasta_el_fin);
  -- Nunca antes de la hora en que empezaba el turno.
  v_desde := GREATEST(date_trunc('minute', v_inc.titular_llego_at AT TIME ZONE v_zona),
                      v_turno.fecha + v_turno.hora_inicio);

  -- Si la hora de fin ya pasó cuando llegó el titular, no queda nada para él.
  IF v_desde >= (v_fin + v_turno.hora_fin) THEN
    RAISE EXCEPTION 'turno_guardia_ya_terminado' USING ERRCODE = '23514';
  END IF;

  PERFORM interno.cerrar_el_turno_guardia(
    v_turno.id, now(), interno.el_reporte_esta_atrasado(v_turno.id), v_motivo, NULL,
    v_usuario, NULL, NULL, true);

  PERFORM set_config('careonys.vuelve_el_titular', v_turno.id::text, true);

  INSERT INTO public.turnos_guardia (
    prestadora_id, asistente_id, paciente_id, servicio_id, coordinador_id,
    fecha, hora_inicio, hora_fin, dias_hasta_el_fin, modalidad, canal_modalidad,
    estado, checkin_at, checkin_lat, checkin_lng, turno_guardia_origen_id
  ) VALUES (
    v_prestadora, v_inc.titular_asistente_id, v_turno.paciente_id, v_turno.servicio_id, v_turno.coordinador_id,
    v_desde::date, v_desde::time, v_turno.hora_fin, GREATEST(v_fin - v_desde::date, 0)::smallint,
    v_turno.modalidad, v_turno.canal_modalidad,
    'activa', v_inc.titular_llego_at, v_inc.titular_llego_lat, v_inc.titular_llego_lng, v_turno.id
  )
  RETURNING id INTO v_nuevo;

  PERFORM set_config('careonys.vuelve_el_titular', '', true);

  -- Los demás Pacientes del turno siguen con el titular.
  INSERT INTO public.turno_guardia_pacientes (turno_guardia_id, paciente_id, prestadora_id)
  SELECT v_nuevo, tp.paciente_id, tp.prestadora_id
    FROM public.turno_guardia_pacientes tp
   WHERE tp.turno_guardia_id = v_turno.id
     AND tp.prestadora_id = v_prestadora
  ON CONFLICT (turno_guardia_id, paciente_id) DO NOTHING;

  UPDATE public.incidentes_relevo
     SET titular_decision = 'titular',
         titular_decidido_at = now(),
         titular_decidido_por = v_usuario
   WHERE id = v_inc.id;

  RETURN jsonb_build_object('se_queda', 'titular', 'reemplazo_cancelado', false,
                            'turno_guardia_id', v_turno.id, 'turno_guardia_nuevo_id', v_nuevo);
END;
$function$;

REVOKE ALL ON FUNCTION public.decidir_quien_se_queda(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decidir_quien_se_queda(uuid, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
