-- Al asignar un turno de guardia, un turno fijo o la cobertura de una ausencia se anotan las
-- advertencias que estaban a la vista. La anotación va en el mismo paso que la asignación: si la
-- asignación no sale, no queda nada anotado. El registro sigue sin poder corregirse ni borrarse.

BEGIN;

-- El registro apunta a una sola cosa, igual que la asignación.
ALTER TABLE public.auditoria_asignaciones_con_aviso
  ALTER COLUMN turno_guardia_id DROP NOT NULL,
  ADD COLUMN serie_id uuid,
  ADD COLUMN ausencia_id uuid,
  ADD CONSTRAINT auditoria_asignaciones_con_aviso_serie_tenant_fk
    FOREIGN KEY (serie_id, prestadora_id) REFERENCES public.series_turnos_guardia(id, prestadora_id),
  ADD CONSTRAINT auditoria_asignaciones_con_aviso_ausencia_id_fkey
    FOREIGN KEY (ausencia_id) REFERENCES public.ausencias(id),
  ADD CONSTRAINT auditoria_asignaciones_con_aviso_apunta_a_una_sola_cosa
    CHECK (num_nonnulls(turno_guardia_id, serie_id, ausencia_id) = 1);

COMMENT ON TABLE public.auditoria_asignaciones_con_aviso IS 'Quien asigno un turno de guardia, un turno fijo o la cobertura de una ausencia teniendo advertencias delante, y cuales eran. Se escribe en el mismo paso que la asignacion: si la asignacion no sale, no queda nada anotado.';

CREATE OR REPLACE FUNCTION "interno"."anotar_advertencias_de_la_asignacion"("p_prestadora_id" "uuid", "p_turno_guardia_id" "uuid", "p_serie_id" "uuid", "p_asistente_id" "uuid", "p_avisos" "jsonb") RETURNS "void"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public', 'interno'
    AS $$
BEGIN
  -- Sin advertencias a la vista no hay nada que anotar.
  IF p_avisos IS NULL OR p_avisos = '[]'::jsonb THEN
    RETURN;
  END IF;

  INSERT INTO public.auditoria_asignaciones_con_aviso
    (prestadora_id, usuario_id, turno_guardia_id, serie_id, asistente_id, avisos)
  VALUES
    (p_prestadora_id, interno.usuario_de_la_sesion(), p_turno_guardia_id, p_serie_id, p_asistente_id, p_avisos);
END;
$$;

REVOKE ALL ON FUNCTION "interno"."anotar_advertencias_de_la_asignacion"("p_prestadora_id" "uuid", "p_turno_guardia_id" "uuid", "p_serie_id" "uuid", "p_asistente_id" "uuid", "p_avisos" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "interno"."anotar_advertencias_de_la_asignacion"("p_prestadora_id" "uuid", "p_turno_guardia_id" "uuid", "p_serie_id" "uuid", "p_asistente_id" "uuid", "p_avisos" "jsonb") TO "service_role";
GRANT ALL ON FUNCTION "interno"."anotar_advertencias_de_la_asignacion"("p_prestadora_id" "uuid", "p_turno_guardia_id" "uuid", "p_serie_id" "uuid", "p_asistente_id" "uuid", "p_avisos" "jsonb") TO "authenticated";

-- Las tres funciones reciben un dato más, con valor por defecto: quien no lo manda sigue igual.
DROP FUNCTION "public"."asignar_turno_guardia"("p_turno_guardia_id" "uuid", "p_asistente_id" "uuid", "p_motivo_excepcion" "text", "p_fuera_de_la_sugerencia" boolean);
DROP FUNCTION "public"."asignar_serie"("p_serie_id" "uuid", "p_asistente_id" "uuid");
DROP FUNCTION "public"."reasignar_turno_guardia_por_emergencia"("p_turno_guardia_id" "uuid", "p_asistente_id" "uuid", "p_motivo" "text", "p_motivo_excepcion" "text", "p_fuera_de_la_sugerencia" boolean);

CREATE OR REPLACE FUNCTION "public"."asignar_turno_guardia"("p_turno_guardia_id" "uuid", "p_asistente_id" "uuid", "p_motivo_excepcion" "text" DEFAULT NULL::"text", "p_fuera_de_la_sugerencia" boolean DEFAULT false, "p_avisos" "jsonb" DEFAULT NULL::"jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public', 'interno'
    AS $$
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

  -- Sin el relevo confirmado no se le asigna el turno a nadie. Quitarle el turno a quien lo tiene
  -- sí se puede: deja el turno vacante y no depende de cómo se busca el reemplazo.
  IF p_asistente_id IS NOT NULL AND NOT interno.relevo_configurado(v_prestadora) THEN
    RAISE EXCEPTION 'relevo_sin_configurar' USING ERRCODE = '42501';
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

    PERFORM interno.anotar_advertencias_de_la_asignacion(v_prestadora, v_turno_guardia.id, NULL, p_asistente_id, p_avisos);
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
$$;

CREATE OR REPLACE FUNCTION "public"."asignar_serie"("p_serie_id" "uuid", "p_asistente_id" "uuid", "p_avisos" "jsonb" DEFAULT NULL::"jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public', 'interno'
    AS $$
DECLARE
  v_prestadora uuid := interno.prestadora_actual();
  v_serie      public.series_turnos_guardia;
  v_pendiente  public.asignaciones_de_turno_guardia;
  v_anterior   uuid;
  v_nueva      uuid;
  v_bloquean   text[];
BEGIN
  IF v_prestadora IS NULL THEN
    RAISE EXCEPTION 'serie_no_encontrada';
  END IF;

  SELECT * INTO v_pendiente
    FROM asignaciones_de_turno_guardia
   WHERE serie_id = p_serie_id
     AND prestadora_id = v_prestadora
     AND estado = 'sin_responder'
   FOR UPDATE;

  SELECT * INTO v_serie
    FROM series_turnos_guardia
   WHERE id = p_serie_id
     AND prestadora_id = v_prestadora
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'serie_no_encontrada';
  END IF;

  IF v_serie.estado <> 'activa' THEN
    RAISE EXCEPTION 'serie_no_se_asigna' USING ERRCODE = '23514';
  END IF;

  IF p_asistente_id IS NOT NULL AND v_pendiente.asistente_id = p_asistente_id THEN
    RETURN jsonb_build_object('sin_cambios', true);
  END IF;
  IF p_asistente_id IS NOT NULL AND v_pendiente.id IS NULL AND v_serie.asistente_id = p_asistente_id THEN
    RETURN jsonb_build_object('sin_cambios', true);
  END IF;
  IF p_asistente_id IS NULL AND v_pendiente.id IS NULL AND v_serie.asistente_id IS NULL THEN
    RETURN jsonb_build_object('sin_cambios', true);
  END IF;

  v_anterior := COALESCE(v_serie.asistente_id, v_pendiente.asistente_anterior_id);

  IF p_asistente_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM asistentes a WHERE a.id = p_asistente_id AND a.prestadora_id = v_prestadora) THEN
      RAISE EXCEPTION 'asistente_no_encontrado';
    END IF;

    IF EXISTS (SELECT 1 FROM usuarios u WHERE u.id = interno.usuario_de_la_sesion() AND u.rol = 'coordinador')
       AND NOT interno.coordinador_alcanza_asistente(p_asistente_id) THEN
      RAISE EXCEPTION 'asistente_no_encontrado';
    END IF;

    v_bloquean := interno.documentos_que_bloquean(
      p_asistente_id, GREATEST(v_serie.vigente_desde, interno.hoy_de_la_prestadora(v_prestadora)), v_serie.paciente_id, v_serie.servicio_id);
    IF cardinality(v_bloquean) > 0 THEN
      RAISE EXCEPTION 'documentos_bloquean:%:', array_to_string(v_bloquean, ', ') USING ERRCODE = '23514';
    END IF;

    IF v_serie.canal_modalidad IS NOT NULL
       AND NOT interno.asistente_trabaja_en_modalidad(p_asistente_id, v_serie.canal_modalidad) THEN
      RAISE EXCEPTION 'modalidad_bloquea:%:', v_serie.canal_modalidad USING ERRCODE = '23514';
    END IF;
  END IF;

  IF v_pendiente.id IS NOT NULL THEN
    UPDATE asignaciones_de_turno_guardia SET estado = 'retirada' WHERE id = v_pendiente.id;
  END IF;

  IF v_serie.asistente_id IS NOT NULL THEN
    UPDATE series_turnos_guardia SET asistente_id = NULL WHERE id = v_serie.id;
  END IF;

  IF p_asistente_id IS NOT NULL THEN
    INSERT INTO asignaciones_de_turno_guardia (prestadora_id, serie_id, asistente_id, asistente_anterior_id)
    VALUES (v_prestadora, v_serie.id, p_asistente_id, v_anterior)
    RETURNING id INTO v_nueva;

    PERFORM interno.anotar_advertencias_de_la_asignacion(v_prestadora, NULL, v_serie.id, p_asistente_id, p_avisos);
  END IF;

  RETURN jsonb_build_object(
    'sin_cambios', false,
    'asignacion_id', v_nueva,
    'titular_retirado', v_serie.asistente_id,
    'pendiente_retirado', v_pendiente.asistente_id,
    'asistente_anterior_id', v_anterior
  );
END;
$$;

CREATE OR REPLACE FUNCTION "public"."reasignar_turno_guardia_por_emergencia"("p_turno_guardia_id" "uuid", "p_asistente_id" "uuid", "p_motivo" "text", "p_motivo_excepcion" "text" DEFAULT NULL::"text", "p_fuera_de_la_sugerencia" boolean DEFAULT false, "p_avisos" "jsonb" DEFAULT NULL::"jsonb") RETURNS "void"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public', 'interno'
    AS $$
BEGIN
  PERFORM interno.reasignar_turno_guardia_sin_llegada(
    p_turno_guardia_id, p_asistente_id, p_motivo, p_motivo_excepcion, ARRAY['ausente']::text[], COALESCE(p_fuera_de_la_sugerencia, false)
  );

  PERFORM interno.anotar_advertencias_de_la_asignacion(interno.prestadora_actual(), p_turno_guardia_id, NULL, p_asistente_id, p_avisos);
END;
$$;

REVOKE ALL ON FUNCTION "public"."asignar_turno_guardia"("p_turno_guardia_id" "uuid", "p_asistente_id" "uuid", "p_motivo_excepcion" "text", "p_fuera_de_la_sugerencia" boolean, "p_avisos" "jsonb") FROM PUBLIC, "anon";
GRANT ALL ON FUNCTION "public"."asignar_turno_guardia"("p_turno_guardia_id" "uuid", "p_asistente_id" "uuid", "p_motivo_excepcion" "text", "p_fuera_de_la_sugerencia" boolean, "p_avisos" "jsonb") TO "service_role";
GRANT ALL ON FUNCTION "public"."asignar_turno_guardia"("p_turno_guardia_id" "uuid", "p_asistente_id" "uuid", "p_motivo_excepcion" "text", "p_fuera_de_la_sugerencia" boolean, "p_avisos" "jsonb") TO "authenticated";
REVOKE ALL ON FUNCTION "public"."asignar_serie"("p_serie_id" "uuid", "p_asistente_id" "uuid", "p_avisos" "jsonb") FROM PUBLIC, "anon";
GRANT ALL ON FUNCTION "public"."asignar_serie"("p_serie_id" "uuid", "p_asistente_id" "uuid", "p_avisos" "jsonb") TO "service_role";
GRANT ALL ON FUNCTION "public"."asignar_serie"("p_serie_id" "uuid", "p_asistente_id" "uuid", "p_avisos" "jsonb") TO "authenticated";
REVOKE ALL ON FUNCTION "public"."reasignar_turno_guardia_por_emergencia"("p_turno_guardia_id" "uuid", "p_asistente_id" "uuid", "p_motivo" "text", "p_motivo_excepcion" "text", "p_fuera_de_la_sugerencia" boolean, "p_avisos" "jsonb") FROM PUBLIC, "anon";
GRANT ALL ON FUNCTION "public"."reasignar_turno_guardia_por_emergencia"("p_turno_guardia_id" "uuid", "p_asistente_id" "uuid", "p_motivo" "text", "p_motivo_excepcion" "text", "p_fuera_de_la_sugerencia" boolean, "p_avisos" "jsonb") TO "service_role";
GRANT ALL ON FUNCTION "public"."reasignar_turno_guardia_por_emergencia"("p_turno_guardia_id" "uuid", "p_asistente_id" "uuid", "p_motivo" "text", "p_motivo_excepcion" "text", "p_fuera_de_la_sugerencia" boolean, "p_avisos" "jsonb") TO "authenticated";

NOTIFY pgrst, 'reload schema';

COMMIT;
