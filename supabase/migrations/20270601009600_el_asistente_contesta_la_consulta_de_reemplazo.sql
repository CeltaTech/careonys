-- El Asistente puede contestar la consulta de reemplazo, el trabajo automático puede cerrar el caso
-- de un turno ya cubierto, cerrar un turno por cobertura del Coordinador resuelve sólo el pedido de
-- ese turno, y la lista de candidatos usa la misma regla que la asignación.
BEGIN;

CREATE OR REPLACE FUNCTION "interno"."pedido_de_reemplazo_abierto"("p_incidente" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
  SELECT EXISTS (
    SELECT 1 FROM incidentes_relevo i
     WHERE i.id = p_incidente
       AND i.prestadora_id = interno.prestadora_actual()
       AND i.resuelto_at IS NULL
  );
$$;

ALTER FUNCTION "interno"."pedido_de_reemplazo_abierto"("p_incidente" "uuid") OWNER TO "postgres";

COMMENT ON FUNCTION "interno"."pedido_de_reemplazo_abierto"("p_incidente" "uuid") IS 'Si un pedido de reemplazo de la Prestadora de la sesión sigue sin resolverse. Lo usa la política con la que el Asistente contesta su consulta, porque no tiene lectura de los pedidos.';

REVOKE ALL ON FUNCTION "interno"."pedido_de_reemplazo_abierto"("p_incidente" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "interno"."pedido_de_reemplazo_abierto"("p_incidente" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "interno"."pedido_de_reemplazo_abierto"("p_incidente" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "interno"."pedido_de_reemplazo_abierto"("p_incidente" "uuid") TO "trabajo_sin_persona";

DROP POLICY "asistente_contesta_su_consulta_de_relevo" ON "public"."consultas_de_relevo";
CREATE POLICY "asistente_contesta_su_consulta_de_relevo" ON "public"."consultas_de_relevo" FOR UPDATE TO "authenticated" USING ((("prestadora_id" = "interno"."prestadora_actual"()) AND ("asistente_id" = "interno"."asistente_de_la_sesion"()) AND ("respuesta" IS NULL) AND ("descartada_at" IS NULL) AND "interno"."pedido_de_reemplazo_abierto"("incidente_id"))) WITH CHECK ((("prestadora_id" = "interno"."prestadora_actual"()) AND ("asistente_id" = "interno"."asistente_de_la_sesion"())));

GRANT SELECT ON TABLE "public"."finales_turno_guardia_sin_cubrir" TO "trabajo_sin_persona";
CREATE POLICY "trabajo_sin_persona_de_esta_prestadora" ON "public"."finales_turno_guardia_sin_cubrir" FOR SELECT TO "trabajo_sin_persona" USING (("prestadora_id" = "interno"."prestadora_actual"()));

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

  -- La salida que marca el propio Asistente, sin motivo, queda comprobada siempre: con el código QR
  -- leído en la casa o con el código del Asistente que llega a relevarlo.
  -- El cierre que hace una persona del Panel, o el que lleva un
  -- motivo, no pasa por acá.
  IF NOT v_persona
     AND p_motivo IS NULL
     AND NOT EXISTS (
       SELECT 1
         FROM turno_guardia_comprobaciones c
        WHERE c.turno_guardia_id = p_turno_guardia
          AND c.prestadora_id = v_prestadora
          AND c.momento = 'checkout'
          AND c.estado = 'comprobada'
     ) THEN
    RAISE EXCEPTION 'salida_sin_comprobar' USING ERRCODE = 'P0001';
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
      AND turno_guardia_entrante_id = p_turno_guardia;
  END IF;

  RETURN v_estado;
END;
$function$;

CREATE OR REPLACE FUNCTION "interno"."llegada_del_turno_siguiente"("p_turno_guardia" "uuid") RETURNS timestamp with time zone
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
  WITH este AS (
    SELECT g.id, g.prestadora_id, g.checkin_at, g.fecha, g.hora_inicio,
           interno.dia_en_que_termina_turno_guardia(g.fecha, g.hora_inicio, g.hora_fin, g.dias_hasta_el_fin) + g.hora_fin AS termina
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
     AND (g.fecha + g.hora_inicio) >= este.termina
     AND g.checkin_at IS NOT NULL
     AND g.checkin_at > COALESCE(
           este.checkin_at,
           (este.fecha + este.hora_inicio) AT TIME ZONE interno.zona_horaria_de_la_prestadora(este.prestadora_id));
$$;

CREATE OR REPLACE FUNCTION "public"."asistentes_que_alcanza_la_sesion"("p_asistentes" "uuid"[]) RETURNS SETOF "uuid"
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'interno'
    AS $$
  SELECT a.id
    FROM asistentes a
   WHERE a.id = ANY (p_asistentes)
     AND a.prestadora_id = interno.prestadora_actual()
     AND public.alcanza_al_asistente_la_sesion(a.id);
$$;

ALTER FUNCTION "public"."asistentes_que_alcanza_la_sesion"("p_asistentes" "uuid"[]) OWNER TO "postgres";

COMMENT ON FUNCTION "public"."asistentes_que_alcanza_la_sesion"("p_asistentes" "uuid"[]) IS 'De una lista de Asistentes, los que quien inició sesión puede asignar por Lugar. Misma regla que aplica la asignación.';

REVOKE ALL ON FUNCTION "public"."asistentes_que_alcanza_la_sesion"("p_asistentes" "uuid"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."asistentes_que_alcanza_la_sesion"("p_asistentes" "uuid"[]) TO "service_role";
GRANT ALL ON FUNCTION "public"."asistentes_que_alcanza_la_sesion"("p_asistentes" "uuid"[]) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."asistentes_que_alcanza_la_sesion"("p_asistentes" "uuid"[]) FROM "anon";

CREATE OR REPLACE FUNCTION "public"."documentos_que_bloquean_a_los_asistentes"("p_asistentes" "uuid"[], "p_dia" "date", "p_paciente" "uuid" DEFAULT NULL::"uuid", "p_servicio" "uuid" DEFAULT NULL::"uuid") RETURNS TABLE("asistente_id" "uuid", "documentos" "text"[])
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'interno'
    AS $$
  SELECT a.id, d.documentos
    FROM asistentes a
   CROSS JOIN LATERAL (SELECT interno.documentos_que_bloquean(a.id, p_dia, p_paciente, p_servicio) AS documentos) d
   WHERE a.id = ANY (p_asistentes)
     AND a.prestadora_id = interno.prestadora_actual()
     AND cardinality(d.documentos) > 0;
$$;

ALTER FUNCTION "public"."documentos_que_bloquean_a_los_asistentes"("p_asistentes" "uuid"[], "p_dia" "date", "p_paciente" "uuid", "p_servicio" "uuid") OWNER TO "postgres";

COMMENT ON FUNCTION "public"."documentos_que_bloquean_a_los_asistentes"("p_asistentes" "uuid"[], "p_dia" "date", "p_paciente" "uuid", "p_servicio" "uuid") IS 'De una lista de Asistentes, los que tienen documentos que impiden trabajar en un día, con el nombre de cada documento. Misma regla que aplica la asignación.';

REVOKE ALL ON FUNCTION "public"."documentos_que_bloquean_a_los_asistentes"("p_asistentes" "uuid"[], "p_dia" "date", "p_paciente" "uuid", "p_servicio" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."documentos_que_bloquean_a_los_asistentes"("p_asistentes" "uuid"[], "p_dia" "date", "p_paciente" "uuid", "p_servicio" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "public"."documentos_que_bloquean_a_los_asistentes"("p_asistentes" "uuid"[], "p_dia" "date", "p_paciente" "uuid", "p_servicio" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."documentos_que_bloquean_a_los_asistentes"("p_asistentes" "uuid"[], "p_dia" "date", "p_paciente" "uuid", "p_servicio" "uuid") TO "trabajo_sin_persona";

REVOKE ALL ON FUNCTION "public"."documentos_que_bloquean_a_los_asistentes"("p_asistentes" "uuid"[], "p_dia" "date", "p_paciente" "uuid", "p_servicio" "uuid") FROM "anon";

COMMIT;

NOTIFY pgrst, 'reload schema';
