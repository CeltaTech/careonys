-- Cuando el Coordinador elige a un Asistente que el sistema no sugirió, queda anotado en el hecho
-- de asignar: en la asignación del turno de guardia y en el registro de la reasignación por
-- emergencia. Así se ve en la historia del turno aunque se recargue la página.

ALTER TABLE public.asignaciones_de_turno_guardia
  ADD COLUMN fuera_de_la_sugerencia boolean NOT NULL DEFAULT false;

ALTER TABLE public.auditoria_reasignaciones_por_emergencia
  ADD COLUMN fuera_de_la_sugerencia boolean NOT NULL DEFAULT false;

-- Las tres funciones reciben la marca como dato opcional. Cambia la firma: se borra la anterior y
-- se vuelven a dar los mismos permisos que tenía.
DROP FUNCTION public.asignar_turno_guardia(uuid, uuid, text);
DROP FUNCTION public.reasignar_turno_guardia_por_emergencia(uuid, uuid, text, text);
DROP FUNCTION interno.reasignar_turno_guardia_sin_llegada(uuid, uuid, text, text, text[]);

CREATE OR REPLACE FUNCTION interno.reasignar_turno_guardia_sin_llegada(p_turno_guardia_id uuid, p_asistente_id uuid, p_motivo text, p_motivo_excepcion text, p_estados text[], p_fuera_de_la_sugerencia boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public', 'interno'
AS $function$
DECLARE
  v_prestadora    uuid;
  v_usuario       uuid;
  v_motivo        text := btrim(COALESCE(p_motivo, ''));
  v_turno_guardia record;
  v_tocadas       integer;
BEGIN
  -- La Prestadora y la persona salen de la sesión, nunca del pedido. Sin persona no hay a quién
  -- atribuirle el cambio, y no se hace.
  v_prestadora := interno.prestadora_actual();
  v_usuario := interno.usuario_de_la_sesion();
  IF v_prestadora IS NULL OR v_usuario IS NULL THEN
    RAISE EXCEPTION 'reasignacion_sin_sesion' USING ERRCODE = '42501';
  END IF;

  IF p_turno_guardia_id IS NULL OR p_asistente_id IS NULL OR v_motivo = ''
     OR p_estados IS NULL OR cardinality(p_estados) = 0 THEN
    RAISE EXCEPTION 'reasignacion_incompleta' USING ERRCODE = '23514';
  END IF;

  -- La lectura pasa por la protección por fila de quien pide.
  SELECT g.id, g.asistente_id, g.estado, g.checkin_at, g.fecha, g.hora_inicio, g.hora_fin,
         g.dias_hasta_el_fin, g.paciente_id, g.servicio_id
    INTO v_turno_guardia
    FROM public.turnos_guardia g
   WHERE g.id = p_turno_guardia_id
     AND g.prestadora_id = v_prestadora
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'reasignacion_sin_turno_guardia' USING ERRCODE = '42501';
  END IF;

  -- Con la llegada marcada, el turno ya es de quien llegó.
  IF NOT (v_turno_guardia.estado = ANY (p_estados)) OR v_turno_guardia.checkin_at IS NOT NULL
     OR v_turno_guardia.asistente_id IS NOT DISTINCT FROM p_asistente_id THEN
    RAISE EXCEPTION 'turno_guardia_empezado_no_cambia_de_asistente' USING ERRCODE = '23514';
  END IF;

  IF interno.asistente_ocupado_entre(
       p_asistente_id,
       p_turno_guardia_id,
       v_turno_guardia.fecha + v_turno_guardia.hora_inicio,
       interno.dia_en_que_termina_turno_guardia(v_turno_guardia.fecha, v_turno_guardia.hora_inicio, v_turno_guardia.hora_fin, v_turno_guardia.dias_hasta_el_fin) + v_turno_guardia.hora_fin
     ) THEN
    RAISE EXCEPTION 'asistente_en_otro_turno_guardia' USING ERRCODE = '23514';
  END IF;

  PERFORM interno.excepcion_por_documentos(
    v_prestadora,
    p_turno_guardia_id,
    p_asistente_id,
    interno.documentos_que_bloquean(
      p_asistente_id,
      interno.dia_en_que_termina_turno_guardia(v_turno_guardia.fecha, v_turno_guardia.hora_inicio, v_turno_guardia.hora_fin, v_turno_guardia.dias_hasta_el_fin),
      v_turno_guardia.paciente_id,
      v_turno_guardia.servicio_id
    ),
    p_motivo_excepcion
  );

  -- El registro de la reasignación exige esta marca, esté el turno ausente o programado.
  PERFORM set_config('careonys.reasignacion_por_emergencia', p_turno_guardia_id::text, true);

  INSERT INTO public.auditoria_reasignaciones_por_emergencia
    (prestadora_id, turno_guardia_id, usuario_id, asistente_anterior_id, asistente_nuevo_id, motivo, fuera_de_la_sugerencia)
  VALUES
    (v_prestadora, p_turno_guardia_id, v_usuario, v_turno_guardia.asistente_id, p_asistente_id, v_motivo, COALESCE(p_fuera_de_la_sugerencia, false));

  -- Quien la cubre entra ahora: el turno vuelve a esperar su llegada.
  UPDATE public.turnos_guardia
     SET asistente_id = p_asistente_id,
         estado = 'programada'
   WHERE id = p_turno_guardia_id
     AND prestadora_id = v_prestadora;
  GET DIAGNOSTICS v_tocadas = ROW_COUNT;

  PERFORM set_config('careonys.reasignacion_por_emergencia', '', true);

  IF v_tocadas = 0 THEN
    RAISE EXCEPTION 'reasignacion_sin_turno_guardia' USING ERRCODE = '42501';
  END IF;

  RETURN v_turno_guardia.asistente_id;
END;
$function$;

ALTER FUNCTION interno.reasignar_turno_guardia_sin_llegada(uuid, uuid, text, text, text[], boolean) OWNER TO postgres;
REVOKE ALL ON FUNCTION interno.reasignar_turno_guardia_sin_llegada(uuid, uuid, text, text, text[], boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION interno.reasignar_turno_guardia_sin_llegada(uuid, uuid, text, text, text[], boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.reasignar_turno_guardia_por_emergencia(p_turno_guardia_id uuid, p_asistente_id uuid, p_motivo text, p_motivo_excepcion text DEFAULT NULL::text, p_fuera_de_la_sugerencia boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'interno'
AS $function$
BEGIN
  PERFORM interno.reasignar_turno_guardia_sin_llegada(
    p_turno_guardia_id, p_asistente_id, p_motivo, p_motivo_excepcion, ARRAY['ausente']::text[], COALESCE(p_fuera_de_la_sugerencia, false)
  );
END;
$function$;

ALTER FUNCTION public.reasignar_turno_guardia_por_emergencia(uuid, uuid, text, text, boolean) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.reasignar_turno_guardia_por_emergencia(uuid, uuid, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reasignar_turno_guardia_por_emergencia(uuid, uuid, text, text, boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.asignar_turno_guardia(p_turno_guardia_id uuid, p_asistente_id uuid, p_motivo_excepcion text DEFAULT NULL::text, p_fuera_de_la_sugerencia boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'interno'
AS $function$
DECLARE
  v_prestadora uuid := interno.prestadora_actual();
  v_turno_guardia    public.turnos_guardia;
  v_pendiente  public.asignaciones_de_turno_guardia;
  v_anterior   uuid;
  v_nueva      uuid;
BEGIN
  IF v_prestadora IS NULL THEN
    RAISE EXCEPTION 'turno_guardia_no_encontrado';
  END IF;

  -- Primero la asignación pendiente y después el turno: es el mismo orden en que los toma
  -- `aceptar_asignacion`, así las dos nunca se esperan una a la otra.
  SELECT * INTO v_pendiente
    FROM asignaciones_de_turno_guardia
   WHERE turno_guardia_id = p_turno_guardia_id
     AND prestadora_id = v_prestadora
     AND estado = 'sin_responder'
   FOR UPDATE;

  SELECT * INTO v_turno_guardia
    FROM turnos_guardia
   WHERE id = p_turno_guardia_id
     AND prestadora_id = v_prestadora
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'turno_guardia_no_encontrado';
  END IF;

  IF v_turno_guardia.estado <> 'programada' THEN
    RAISE EXCEPTION 'turno_guardia_no_se_asigna' USING ERRCODE = '23514';
  END IF;

  -- Lo que ya está como se pide no se toca: ni se retira ni se vuelve a avisar.
  IF p_asistente_id IS NOT NULL AND v_pendiente.asistente_id = p_asistente_id THEN
    RETURN jsonb_build_object('sin_cambios', true);
  END IF;
  IF p_asistente_id IS NULL AND v_pendiente.id IS NULL AND v_turno_guardia.asistente_id IS NULL THEN
    RETURN jsonb_build_object('sin_cambios', true);
  END IF;

  v_anterior := COALESCE(v_turno_guardia.asistente_id, v_pendiente.asistente_anterior_id);

  -- Las mismas paredes que pone la base cuando el turno pasa a ser de alguien, puestas ahora,
  -- para que el Coordinador se entere al asignar y no el Asistente al aceptar.
  IF p_asistente_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM asistentes a WHERE a.id = p_asistente_id AND a.prestadora_id = v_prestadora) THEN
      RAISE EXCEPTION 'asistente_no_encontrado';
    END IF;

    -- El Coordinador asigna sólo a los Asistentes de su zona. Lo frenaría igual la política de
    -- la asignación, pero con un error que no dice qué pasó.
    IF EXISTS (SELECT 1 FROM usuarios u WHERE u.id = interno.usuario_de_la_sesion() AND u.rol = 'coordinador')
       AND NOT interno.coordinador_alcanza_asistente(p_asistente_id) THEN
      RAISE EXCEPTION 'asistente_no_encontrado';
    END IF;

    PERFORM interno.excepcion_por_documentos(
      v_prestadora,
      v_turno_guardia.id,
      p_asistente_id,
      interno.documentos_que_bloquean(
        p_asistente_id,
        interno.dia_en_que_termina_turno_guardia(v_turno_guardia.fecha, v_turno_guardia.hora_inicio, v_turno_guardia.hora_fin, v_turno_guardia.dias_hasta_el_fin),
        v_turno_guardia.paciente_id,
        v_turno_guardia.servicio_id
      ),
      p_motivo_excepcion
    );

    IF v_turno_guardia.canal_modalidad IS NOT NULL
       AND NOT interno.asistente_trabaja_en_modalidad(p_asistente_id, v_turno_guardia.canal_modalidad) THEN
      RAISE EXCEPTION 'modalidad_bloquea:%:', v_turno_guardia.canal_modalidad USING ERRCODE = '23514';
    END IF;
  END IF;

  IF v_pendiente.id IS NOT NULL THEN
    UPDATE asignaciones_de_turno_guardia SET estado = 'retirada' WHERE id = v_pendiente.id;
  END IF;

  IF v_turno_guardia.asistente_id IS NOT NULL THEN
    UPDATE turnos_guardia SET asistente_id = NULL WHERE id = v_turno_guardia.id;
  END IF;

  IF p_asistente_id IS NOT NULL THEN
    INSERT INTO asignaciones_de_turno_guardia (prestadora_id, turno_guardia_id, asistente_id, asistente_anterior_id, fuera_de_la_sugerencia)
    VALUES (v_prestadora, v_turno_guardia.id, p_asistente_id, v_anterior, COALESCE(p_fuera_de_la_sugerencia, false))
    RETURNING id INTO v_nueva;
  END IF;

  -- Alguien perdió el turno: la alarma se abre ya. Si había una abierta, sigue la misma.
  IF v_turno_guardia.asistente_id IS NOT NULL OR v_pendiente.id IS NOT NULL THEN
    INSERT INTO incidentes_turno_guardia_sin_cubrir (prestadora_id, turno_guardia_id)
    VALUES (v_prestadora, v_turno_guardia.id)
    ON CONFLICT (turno_guardia_id) WHERE resuelto_at IS NULL DO NOTHING;
  END IF;

  RETURN jsonb_build_object(
    'sin_cambios', false,
    'asignacion_id', v_nueva,
    'titular_retirado', v_turno_guardia.asistente_id,
    'pendiente_retirado', v_pendiente.asistente_id,
    'asistente_anterior_id', v_anterior
  );
END;
$function$;

ALTER FUNCTION public.asignar_turno_guardia(uuid, uuid, text, boolean) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.asignar_turno_guardia(uuid, uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.asignar_turno_guardia(uuid, uuid, text, boolean) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
