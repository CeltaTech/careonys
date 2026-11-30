-- Elegir el relevo en un solo paso.
--
-- QUÉ RESUELVE. Cuando el Coordinador elige a quién queda el turno de guardia, pasan tres cosas
-- que van juntas: el turno cambia de Asistente, el cambio queda registrado con su motivo, y la
-- alarma se cierra con quién la resolvió. Hechas por separado, una falla en el medio dejaba el
-- turno con el relevo y la alarma abierta, o al revés. Ahora las hace una sola función, que corre
-- entera o no corre.
--
-- EL TITULAR QUE SE DEMORA. El turno puede estar marcado ausente o seguir programado: mientras el
-- titular no marcó la llegada, el turno todavía puede ir al relevo. Con la llegada marcada, nunca.
--
-- LA REASIGNACIÓN ES UNA SOLA. La reasignación por emergencia y esta elección hacen el mismo cambio
-- con el mismo registro. El trabajo pasa a una función interna que las dos usan; la reasignación
-- por emergencia sigue aceptando sólo el turno ausente, como hasta ahora.
--
-- PERMISOS. Las tres corren con los permisos de quien llama, así que la protección por fila de
-- cada tabla sigue decidiendo qué alcanza. La Prestadora sale de la sesión, nunca del pedido.

CREATE OR REPLACE FUNCTION interno.reasignar_turno_guardia_sin_llegada(
  p_turno_guardia_id uuid,
  p_asistente_id uuid,
  p_motivo text,
  p_motivo_excepcion text,
  p_estados text[]
)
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
    (prestadora_id, turno_guardia_id, usuario_id, asistente_anterior_id, asistente_nuevo_id, motivo)
  VALUES
    (v_prestadora, p_turno_guardia_id, v_usuario, v_turno_guardia.asistente_id, p_asistente_id, v_motivo);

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

ALTER FUNCTION interno.reasignar_turno_guardia_sin_llegada(uuid, uuid, text, text, text[]) OWNER TO postgres;
REVOKE ALL ON FUNCTION interno.reasignar_turno_guardia_sin_llegada(uuid, uuid, text, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION interno.reasignar_turno_guardia_sin_llegada(uuid, uuid, text, text, text[]) TO authenticated, service_role;

-- La reasignación por emergencia, igual que antes: sólo sobre el turno ausente. Reemplazar la
-- función conserva sus permisos.
CREATE OR REPLACE FUNCTION public.reasignar_turno_guardia_por_emergencia(p_turno_guardia_id uuid, p_asistente_id uuid, p_motivo text, p_motivo_excepcion text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'interno'
AS $function$
BEGIN
  PERFORM interno.reasignar_turno_guardia_sin_llegada(
    p_turno_guardia_id, p_asistente_id, p_motivo, p_motivo_excepcion, ARRAY['ausente']::text[]
  );
END;
$function$;

-- Elegir quién se queda con el turno de guardia de una alarma de relevo, y cerrarla.
--   * p_mantener_titular: el turno sigue con el titular y la alarma se cierra.
--   * si no, p_asistente es el relevo elegido, que tiene que haber dicho que sí en esta alarma sin
--     que su respuesta se descartara.
-- Devuelve el Asistente que tenía el turno antes de elegir.
CREATE OR REPLACE FUNCTION public.elegir_el_relevo(
  p_incidente uuid,
  p_asistente uuid DEFAULT NULL,
  p_mantener_titular boolean DEFAULT false,
  p_motivo text DEFAULT NULL,
  p_motivo_excepcion text DEFAULT NULL
)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public', 'interno'
AS $function$
DECLARE
  v_prestadora uuid;
  v_usuario    uuid;
  v_incidente  record;
  v_titular    uuid;
  v_rol        text;
BEGIN
  -- Falla cerrado: sin Prestadora o sin persona en la sesión, no se elige nada.
  v_prestadora := interno.prestadora_actual();
  v_usuario := interno.usuario_de_la_sesion();
  IF v_prestadora IS NULL OR v_usuario IS NULL THEN
    RAISE EXCEPTION 'reasignacion_sin_sesion' USING ERRCODE = '42501';
  END IF;

  IF p_incidente IS NULL OR (NOT COALESCE(p_mantener_titular, false) AND p_asistente IS NULL) THEN
    RAISE EXCEPTION 'reasignacion_incompleta' USING ERRCODE = '23514';
  END IF;

  -- La alarma, bloqueada mientras se elige: dos elecciones a la vez no pueden pasar las dos.
  SELECT i.id, i.turno_guardia_entrante_id, i.resuelto_at
    INTO v_incidente
    FROM public.incidentes_relevo i
   WHERE i.id = p_incidente
     AND i.prestadora_id = v_prestadora
     FOR UPDATE;

  IF NOT FOUND OR v_incidente.turno_guardia_entrante_id IS NULL THEN
    RAISE EXCEPTION 'reasignacion_sin_turno_guardia' USING ERRCODE = '42501';
  END IF;

  IF v_incidente.resuelto_at IS NOT NULL THEN
    RAISE EXCEPTION 'relevo_ya_resuelto' USING ERRCODE = '23514';
  END IF;

  SELECT g.asistente_id INTO v_titular
    FROM public.turnos_guardia g
   WHERE g.id = v_incidente.turno_guardia_entrante_id
     AND g.prestadora_id = v_prestadora;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'reasignacion_sin_turno_guardia' USING ERRCODE = '42501';
  END IF;

  IF COALESCE(p_mantener_titular, false) THEN
    UPDATE public.incidentes_relevo
       SET resuelto_at = now(),
           resuelto_por_tipo = 'coordinador',
           resuelto_por_id = NULL,
           elegido_asistente_id = v_titular
     WHERE id = v_incidente.id
       AND prestadora_id = v_prestadora
       AND resuelto_at IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'relevo_ya_resuelto' USING ERRCODE = '23514';
    END IF;
    RETURN v_titular;
  END IF;

  -- El elegido tiene que haber dicho que sí en esta alarma, y su respuesta seguir en pie.
  SELECT c.rol INTO v_rol
    FROM public.consultas_de_relevo c
   WHERE c.incidente_id = v_incidente.id
     AND c.prestadora_id = v_prestadora
     AND c.asistente_id = p_asistente
     AND c.respuesta = 'disponible'
     AND c.descartada_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'relevo_sin_respuesta_disponible' USING ERRCODE = '23514';
  END IF;

  PERFORM interno.reasignar_turno_guardia_sin_llegada(
    v_incidente.turno_guardia_entrante_id, p_asistente, p_motivo, p_motivo_excepcion,
    ARRAY['programada', 'ausente']::text[]
  );

  UPDATE public.incidentes_relevo
     SET resuelto_at = now(),
         resuelto_por_tipo = v_rol,
         resuelto_por_id = p_asistente,
         elegido_asistente_id = p_asistente
   WHERE id = v_incidente.id
     AND prestadora_id = v_prestadora
     AND resuelto_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'relevo_ya_resuelto' USING ERRCODE = '23514';
  END IF;

  RETURN v_titular;
END;
$function$;

ALTER FUNCTION public.elegir_el_relevo(uuid, uuid, boolean, text, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.elegir_el_relevo(uuid, uuid, boolean, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.elegir_el_relevo(uuid, uuid, boolean, text, text) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
