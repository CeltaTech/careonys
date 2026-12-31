-- El Coordinador general. El Administrador lo nombra entre los coordinadores de la Prestadora;
-- mientras no nombre a nadie, es él. Ve y maneja lo de todos los coordinadores: asigna y cambia el
-- Coordinador de cada Servicio, y su autoridad sobre ellos sólo la supera la del Administrador.
-- La facturación, los precios, las cuentas y los permisos siguen como estaban.
BEGIN;

CREATE TABLE IF NOT EXISTS "public"."configuracion_coordinacion" (
    "prestadora_id" "uuid" NOT NULL,
    "coordinador_general_id" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."configuracion_coordinacion" OWNER TO "postgres";

COMMENT ON TABLE "public"."configuracion_coordinacion" IS 'Quién es el Coordinador general de cada Prestadora. Sin fila o vacío, es el Administrador.';

ALTER TABLE ONLY "public"."configuracion_coordinacion"
    ADD CONSTRAINT "configuracion_coordinacion_pkey" PRIMARY KEY ("prestadora_id");
ALTER TABLE ONLY "public"."configuracion_coordinacion"
    ADD CONSTRAINT "configuracion_coordinacion_prestadora_id_fkey" FOREIGN KEY ("prestadora_id") REFERENCES "public"."prestadoras"("id") ON DELETE CASCADE;
ALTER TABLE ONLY "public"."configuracion_coordinacion"
    ADD CONSTRAINT "configuracion_coordinacion_coordinador_general_id_fkey" FOREIGN KEY ("coordinador_general_id") REFERENCES "public"."usuarios"("id") ON DELETE SET NULL;
ALTER TABLE "public"."configuracion_coordinacion" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."configuracion_coordinacion" FROM PUBLIC, "anon", "authenticated", "trabajo_sin_persona";
GRANT ALL ON TABLE "public"."configuracion_coordinacion" TO "service_role";
GRANT SELECT,INSERT,UPDATE ON TABLE "public"."configuracion_coordinacion" TO "authenticated";
GRANT SELECT ON TABLE "public"."configuracion_coordinacion" TO "trabajo_sin_persona";

CREATE OR REPLACE FUNCTION interno.es_coordinador_general() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'interno'
    AS $$
  SELECT EXISTS (
    SELECT 1
      FROM configuracion_coordinacion c
      JOIN usuarios u ON u.id = c.coordinador_general_id
                     AND u.prestadora_id = c.prestadora_id
     WHERE c.prestadora_id = interno.prestadora_actual()
       AND c.coordinador_general_id = auth.uid()
       AND u.rol = 'coordinador'
       AND u.desactivada_en IS NULL
  );
$$;

ALTER FUNCTION interno.es_coordinador_general() OWNER TO "postgres";
COMMENT ON FUNCTION interno.es_coordinador_general() IS 'Si quien pide es el Coordinador general que nombró el Administrador. Alcanza todo lo que alcanzan los coordinadores de su Prestadora.';
REVOKE ALL ON FUNCTION interno.es_coordinador_general() FROM PUBLIC;
REVOKE ALL ON FUNCTION interno.es_coordinador_general() FROM "anon";
GRANT ALL ON FUNCTION interno.es_coordinador_general() TO "service_role";
GRANT ALL ON FUNCTION interno.es_coordinador_general() TO "authenticated";

CREATE OR REPLACE FUNCTION public.soy_coordinador_general() RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'public', 'interno'
    AS $$
  SELECT interno.es_coordinador_general();
$$;

ALTER FUNCTION public.soy_coordinador_general() OWNER TO "postgres";
REVOKE ALL ON FUNCTION public.soy_coordinador_general() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.soy_coordinador_general() FROM "anon";
GRANT ALL ON FUNCTION public.soy_coordinador_general() TO "service_role";
GRANT ALL ON FUNCTION public.soy_coordinador_general() TO "authenticated";

CREATE OR REPLACE FUNCTION interno.el_coordinador_general_coordina_en_la_prestadora() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'interno'
    AS $$
BEGIN
  IF NEW.coordinador_general_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM usuarios u
     WHERE u.id = NEW.coordinador_general_id
       AND u.prestadora_id = NEW.prestadora_id
       AND u.rol = 'coordinador'
       AND u.desactivada_en IS NULL
  ) THEN
    RAISE EXCEPTION 'el_asignado_no_coordina_en_la_prestadora';
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION interno.el_coordinador_general_coordina_en_la_prestadora() OWNER TO "postgres";
REVOKE ALL ON FUNCTION interno.el_coordinador_general_coordina_en_la_prestadora() FROM PUBLIC;
REVOKE ALL ON FUNCTION interno.el_coordinador_general_coordina_en_la_prestadora() FROM "anon";

CREATE POLICY "gestiona_configuracion_coordinacion_la_administracion" ON "public"."configuracion_coordinacion" TO "authenticated" USING ((("prestadora_id" = "interno"."prestadora_actual"()) AND ("interno"."es_superadmin"() OR "interno"."es_admin_prestadora"()))) WITH CHECK ((("prestadora_id" = "interno"."prestadora_actual"()) AND ("interno"."es_superadmin"() OR "interno"."es_admin_prestadora"())));
CREATE POLICY "lee_configuracion_coordinacion_el_panel" ON "public"."configuracion_coordinacion" FOR SELECT TO "authenticated" USING ((("prestadora_id" = "interno"."prestadora_actual"()) AND "interno"."es_personal_de_la_prestadora"()));
CREATE POLICY "trabajo_sin_persona_de_esta_prestadora" ON "public"."configuracion_coordinacion" FOR SELECT TO "trabajo_sin_persona" USING (("prestadora_id" = "interno"."prestadora_actual"()));
CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."configuracion_coordinacion" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));
CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."configuracion_coordinacion" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();
CREATE OR REPLACE TRIGGER "el_coordinador_general_coordina_en_la_prestadora" BEFORE INSERT OR UPDATE ON "public"."configuracion_coordinacion" FOR EACH ROW EXECUTE FUNCTION interno.el_coordinador_general_coordina_en_la_prestadora();

CREATE OR REPLACE FUNCTION "interno"."asistentes_que_trabajan_con_el_coordinador"() RETURNS "uuid"[]
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
DECLARE
  v_prestadora uuid := interno.prestadora_actual();
  v_servicios uuid[];
  v_tomadas uuid[];
  v_asistentes uuid[];
BEGIN
  IF v_prestadora IS NULL OR NOT interno.es_coordinador() THEN
    RETURN '{}';
  END IF;

  SELECT coalesce(array_agg(s.id), '{}') INTO v_servicios
    FROM servicios s
   WHERE s.prestadora_id = v_prestadora
     AND (s.coordinador_id = ANY (interno.coordinadores_que_represento()) OR interno.es_coordinador_general());

  v_tomadas := interno.turnos_guardia_a_la_vista_por_una_alarma(true);

  SELECT coalesce(array_agg(DISTINCT x.asistente_id), '{}') INTO v_asistentes
    FROM (
      SELECT g.asistente_id
        FROM turnos_guardia g
       WHERE g.prestadora_id = v_prestadora
         AND g.asistente_id IS NOT NULL
         AND (g.servicio_id = ANY (v_servicios)
              OR g.id = ANY (v_tomadas)
              OR (g.servicio_id IS NULL
                  AND interno.coordinador_alcanza_el_turno_guardia_de(NULL, g.paciente_id, g.id)))
      UNION
      SELECT sg.asistente_id
        FROM series_turnos_guardia sg
       WHERE sg.prestadora_id = v_prestadora
         AND sg.asistente_id IS NOT NULL
         AND (sg.servicio_id = ANY (v_servicios)
              OR (sg.servicio_id IS NULL
                  AND interno.coordinador_alcanza_la_serie_de(NULL, sg.paciente_id, sg.id)))
      UNION
      SELECT t.asistente_id
        FROM asignaciones_de_turno_guardia t
        JOIN turnos_guardia g ON g.id = t.turno_guardia_id AND g.prestadora_id = t.prestadora_id
       WHERE t.prestadora_id = v_prestadora
         AND (g.servicio_id = ANY (v_servicios)
              OR g.id = ANY (v_tomadas)
              OR (g.servicio_id IS NULL
                  AND interno.coordinador_alcanza_el_turno_guardia_de(NULL, g.paciente_id, g.id)))
    ) x;

  RETURN v_asistentes;
END;
$$;


CREATE OR REPLACE FUNCTION "interno"."coordina_al_paciente"("p_paciente" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
  SELECT p_paciente IS NOT NULL
     AND auth.uid() IS NOT NULL
     AND EXISTS (
       SELECT 1
         FROM pacientes p
         JOIN servicios s ON s.prestadora_id = p.prestadora_id
                         AND s.cliente_id = p.cliente_id
        WHERE p.id = p_paciente
          AND p.prestadora_id = interno.prestadora_actual()
          AND s.estado = 'vigente'
          AND (s.coordinador_id = ANY (interno.coordinadores_que_represento()) OR interno.es_coordinador_general())
     );
$$;


CREATE OR REPLACE FUNCTION "interno"."coordina_el_servicio"("p_servicio" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
  SELECT p_servicio IS NOT NULL
     AND auth.uid() IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM servicios s
        WHERE s.id = p_servicio
          AND s.prestadora_id = interno.prestadora_actual()
          AND (s.coordinador_id = ANY (interno.coordinadores_que_represento()) OR interno.es_coordinador_general())
     );
$$;


CREATE OR REPLACE FUNCTION "interno"."coordina_un_servicio_del_cliente"("p_cliente" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
  SELECT p_cliente IS NOT NULL
     AND auth.uid() IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM servicios s
        WHERE s.prestadora_id = interno.prestadora_actual()
          AND s.cliente_id = p_cliente
          AND (s.coordinador_id = ANY (interno.coordinadores_que_represento()) OR interno.es_coordinador_general())
     );
$$;


CREATE OR REPLACE FUNCTION "public"."servicios_que_coordino"() RETURNS "uuid"[]
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'interno'
    AS $$
  SELECT coalesce(array_agg(s.id), '{}'::uuid[])
    FROM servicios s
   WHERE s.prestadora_id = interno.prestadora_actual()
     AND (s.coordinador_id = ANY (interno.coordinadores_que_represento()) OR interno.es_coordinador_general());
$$;


CREATE OR REPLACE FUNCTION "interno"."coordinador_alcanza_asistente"("p_asistente_id" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
  SELECT interno.coordinador_alcanza_asistente_de(auth.uid(), p_asistente_id)
      OR (interno.es_coordinador_general()
          AND EXISTS (SELECT 1 FROM asistentes a
                       WHERE a.id = p_asistente_id
                         AND a.prestadora_id = interno.prestadora_actual()));
$$;


CREATE OR REPLACE FUNCTION "interno"."el_coordinador_del_servicio_lo_asigna_la_administracion"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.coordinador_id IS NOT DISTINCT FROM OLD.coordinador_id THEN
    NEW.coordinador_asignado_por := OLD.coordinador_asignado_por;
    NEW.coordinador_asignado_en := OLD.coordinador_asignado_en;
    RETURN NEW;
  END IF;

  IF NEW.coordinador_id IS NULL THEN
    IF TG_OP = 'UPDATE' THEN
      RAISE EXCEPTION 'el_servicio_no_se_queda_sin_coordinador';
    END IF;
    NEW.coordinador_asignado_por := NULL;
    NEW.coordinador_asignado_en := NULL;
    RETURN NEW;
  END IF;

  -- Una persona con sesión sólo asigna si administra la Prestadora o es su Coordinador general. Lo que corre sin persona —el
  -- trabajo de la Prestadora, la carga de datos inventados— no pasa por esta pregunta.
  IF COALESCE(auth.jwt() ->> 'role', '') = 'authenticated'
     AND NOT (interno.es_admin_prestadora() OR interno.es_superadmin() OR interno.es_coordinador_general()) THEN
    RAISE EXCEPTION 'el_coordinador_lo_asigna_la_administracion';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM usuarios u
     WHERE u.id = NEW.coordinador_id
       AND u.prestadora_id = NEW.prestadora_id
       AND u.rol = 'coordinador'
       AND u.desactivada_en IS NULL
  ) THEN
    RAISE EXCEPTION 'el_asignado_no_coordina_en_la_prestadora';
  END IF;

  NEW.coordinador_asignado_por := CASE WHEN auth.uid() IS NULL THEN NEW.coordinador_asignado_por
                                       ELSE auth.uid() END;
  NEW.coordinador_asignado_en := now();
  RETURN NEW;
END;
$$;


CREATE OR REPLACE FUNCTION "public"."coordinadores_sugeridos_para_el_servicio"("p_servicio" "uuid") RETURNS TABLE("coordinador_id" "uuid", "nombre" "text", "servicios_vigentes" integer, "cubre_el_lugar" boolean)
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
  WITH sesion AS (
    SELECT s.prestadora_id, interno.hoy_de_la_prestadora(s.prestadora_id) AS hoy
      FROM public.servicios s
     WHERE s.id = p_servicio
       AND s.prestadora_id = interno.prestadora_actual()
       AND (interno.es_admin_prestadora() OR interno.es_superadmin() OR interno.es_coordinador_general())
  ),
  pacientes AS (
    SELECT x.paciente_id
      FROM sesion k
     CROSS JOIN LATERAL interno.pacientes_del_servicio_en(p_servicio, k.hoy) AS x(paciente_id)
  ),
  lugares_del_servicio AS (
    SELECT DISTINCT l.id
      FROM sesion k
     CROSS JOIN LATERAL public.domicilios_de_pacientes_en(ARRAY(SELECT x.paciente_id FROM pacientes x), k.hoy) d
      JOIN public.lugares l ON l.id = d.lugar_id AND l.prestadora_id = k.prestadora_id
  ),
  candidatos AS (
    SELECT u.id AS coordinador_id,
           u.nombre,
           (SELECT count(*)::integer
              FROM public.servicios s
             WHERE s.coordinador_id = u.id
               AND s.prestadora_id = k.prestadora_id
               AND s.estado = 'vigente'
               AND (s.vigente_hasta IS NULL OR s.vigente_hasta >= k.hoy)) AS servicios_vigentes,
           CASE
             WHEN NOT EXISTS (SELECT 1 FROM lugares_del_servicio) THEN NULL
             WHEN NOT EXISTS (SELECT 1 FROM public.usuario_lugares ul
                               WHERE ul.usuario_id = u.id AND ul.prestadora_id = k.prestadora_id) THEN NULL
             ELSE EXISTS (
               SELECT 1
                 FROM lugares_del_servicio ls
                 JOIN public.usuario_lugares ul
                   ON ul.usuario_id = u.id AND ul.prestadora_id = k.prestadora_id
                WHERE interno.el_lugar_esta_cubierto(k.prestadora_id, ls.id, ul.lugar_id))
           END AS cubre_el_lugar
      FROM sesion k
      JOIN public.usuarios u ON u.prestadora_id = k.prestadora_id
     WHERE u.rol = 'coordinador'
       AND u.desactivada_en IS NULL
  )
  SELECT c.coordinador_id, c.nombre, c.servicios_vigentes, c.cubre_el_lugar
    FROM candidatos c
   ORDER BY (c.cubre_el_lugar IS TRUE) DESC, c.servicios_vigentes, c.nombre, c.coordinador_id;
$$;


CREATE OR REPLACE FUNCTION "public"."tiene_permiso_de"("p_usuario" "uuid", "p_accion" "text") RETURNS boolean
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_rol           TEXT;
  v_prestadora_id UUID;
  v_cfg           permisos_prestadora;
  v_solo_admin    BOOLEAN;
BEGIN
  SELECT rol, prestadora_id INTO v_rol, v_prestadora_id FROM usuarios WHERE id = p_usuario;

  IF v_rol IN ('admin_prestadora', 'superadmin') THEN
    RETURN TRUE;
  END IF;
  IF v_rol IS DISTINCT FROM 'coordinador' THEN
    RETURN FALSE;
  END IF;

  SELECT * INTO v_cfg FROM permisos_prestadora
    WHERE prestadora_id = v_prestadora_id AND accion = p_accion;

  -- El Coordinador general maneja los Servicios de todos los coordinadores. Sólo se lo quita el
  -- Administrador, nombrándolo en la excepción.
  IF p_accion IN ('gestionar_servicios', 'modificar_asistentes_del_servicio')
     AND EXISTS (SELECT 1 FROM configuracion_coordinacion c
                  WHERE c.prestadora_id = v_prestadora_id AND c.coordinador_general_id = p_usuario)
     AND NOT (p_usuario = ANY (coalesce(v_cfg.excepciones_denegar, '{}'))) THEN
    RETURN TRUE;
  END IF;

  -- La Prestadora no configuró nada para esta acción: manda el valor por defecto del
  -- catálogo. Si la acción ni siquiera está en el catálogo, la respuesta es que no: un
  -- nombre mal escrito no puede terminar abriendo un permiso.
  IF NOT FOUND THEN
    SELECT default_solo_admin INTO v_solo_admin
      FROM catalogo_acciones_permisos WHERE accion = p_accion;
    RETURN NOT COALESCE(v_solo_admin, TRUE);
  END IF;

  IF p_usuario = ANY(v_cfg.excepciones_denegar)  THEN RETURN FALSE; END IF;
  IF p_usuario = ANY(v_cfg.excepciones_permitir) THEN RETURN TRUE;  END IF;
  RETURN v_cfg.alcance = 'admin_y_coordinador';
END;
$$;


CREATE OR REPLACE FUNCTION "public"."vetar_decision"("p_decision" "uuid", "p_motivo" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $_$
DECLARE
  v_prest        uuid := interno.prestadora_actual();
  v_usuario      uuid := interno.usuario_de_la_sesion();
  v_decision     decisiones_de_coordinacion;
  v_hoy          date;
  v_nuevos       uuid[];
  v_foto         jsonb;
  v_fila         record;
  v_cambio       record;
  v_merge        jsonb;
  v_ultima       text;
  v_ultimo_antes jsonb;
  v_actual       jsonb;
  v_cond         text;
  v_sets         text;
  v_cols         text;
  v_cols_r       text;
  v_turno        record;
  v_asig         record;
  v_constancia   record;
  v_t            record;
  k              text;
  v_saltear      boolean;
  v_retirados    jsonb := '[]'::jsonb;
  v_devueltas    jsonb := '[]'::jsonb;
  v_retiradas    jsonb := '[]'::jsonb;
  v_deshechos    integer := 0;
  v_salteados    integer := 0;
  v_quedan       boolean;
BEGIN
  IF v_prest IS NULL OR v_usuario IS NULL OR NOT (interno.es_admin_prestadora() OR interno.es_coordinador_general()) THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;
  IF p_motivo IS NULL OR btrim(p_motivo) = '' THEN
    RAISE EXCEPTION 'dato_invalido' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_decision
    FROM decisiones_de_coordinacion d
   WHERE d.id = p_decision AND d.prestadora_id = v_prest
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'decision_inexistente' USING ERRCODE = 'P0002';
  END IF;
  -- Las del Coordinador general las veta sólo la administración.
  IF NOT interno.es_admin_prestadora() AND v_decision.decidida_por = v_usuario THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;
  IF v_decision.vetada_at IS NOT NULL THEN
    RAISE EXCEPTION 'decision_ya_vetada' USING ERRCODE = 'P0001';
  END IF;

  PERFORM set_config('careonys.vetando', 'si', true);
  v_hoy := interno.hoy_de_la_prestadora(v_prest);

  -- Quiénes recibieron algo en esta decisión: si después aceptaron, el turno quedó a su nombre, y
  -- eso es consecuencia de la decisión, no un cambio posterior.
  SELECT coalesce(array_agg(DISTINCT (c.despues ->> 'asistente_id')::uuid), ARRAY[]::uuid[])
    INTO v_nuevos
    FROM cambios_de_la_decision c
   WHERE c.decision_id = p_decision
     AND c.tabla = 'asignaciones_de_turno_guardia'
     AND c.operacion = 'alta';

  -- Cómo están hoy los turnos de guardia que vienen, para saber al final a quién avisarle.
  SELECT coalesce(jsonb_object_agg(t.id::text, jsonb_build_object(
           'asistente_id', t.asistente_id, 'estado', t.estado, 'fecha', t.fecha,
           'hora_inicio', t.hora_inicio, 'hora_fin', t.hora_fin)), '{}'::jsonb)
    INTO v_foto
    FROM turnos_guardia t
   WHERE t.prestadora_id = v_prest
     AND t.fecha >= v_hoy
     AND t.checkin_at IS NULL
     AND (v_decision.servicio_id IS NULL OR t.servicio_id = v_decision.servicio_id);

  -- Primera vuelta: que nada de lo que tocó la decisión haya cambiado después.
  FOR v_fila IN
    SELECT c.tabla, c.fila_id FROM cambios_de_la_decision c
     WHERE c.decision_id = p_decision
     GROUP BY c.tabla, c.fila_id
  LOOP
    v_merge := NULL;
    v_ultima := NULL;
    v_ultimo_antes := NULL;
    FOR v_cambio IN
      SELECT c.operacion, c.antes, c.despues FROM cambios_de_la_decision c
       WHERE c.decision_id = p_decision AND c.tabla = v_fila.tabla AND c.fila_id = v_fila.fila_id
       ORDER BY c.orden
    LOOP
      v_ultima := v_cambio.operacion;
      IF v_cambio.operacion = 'baja' THEN
        v_merge := NULL;
        v_ultimo_antes := v_cambio.antes;
      ELSE
        v_merge := coalesce(v_merge, '{}'::jsonb) || v_cambio.despues;
      END IF;
    END LOOP;

    v_cond := interno.condicion_de_la_fila(v_fila.tabla);
    EXECUTE format('SELECT to_jsonb(t) FROM public.%I t WHERE ' || v_cond, v_fila.tabla)
      INTO v_actual USING v_fila.fila_id;

    IF interno.la_fila_ya_paso(v_fila.tabla, coalesce(v_actual, v_ultimo_antes), v_hoy) THEN
      CONTINUE;
    END IF;

    IF v_ultima = 'baja' THEN
      IF v_actual IS NOT NULL THEN
        RAISE EXCEPTION 'decision_cambiada_despues' USING ERRCODE = 'P0001';
      END IF;
      CONTINUE;
    END IF;

    IF v_actual IS NULL THEN
      RAISE EXCEPTION 'decision_cambiada_despues' USING ERRCODE = 'P0001';
    END IF;

    FOR k IN SELECT jsonb_object_keys(v_merge) LOOP
      v_saltear := k = 'id'
        OR (v_fila.tabla = 'asignaciones_de_turno_guardia' AND k IN ('estado', 'respondida_at', 'retirada_at', 'retirada_por'))
        OR (v_fila.tabla IN ('turnos_guardia', 'series_turnos_guardia') AND k = 'asistente_id'
            AND (v_actual ->> 'asistente_id')::uuid = ANY (v_nuevos));
      IF NOT v_saltear AND (v_actual -> k) IS DISTINCT FROM (v_merge -> k) THEN
        RAISE EXCEPTION 'decision_cambiada_despues' USING ERRCODE = 'P0001';
      END IF;
    END LOOP;
  END LOOP;

  -- Segunda vuelta: deshacer, del último cambio al primero.
  FOR v_cambio IN
    SELECT c.* FROM cambios_de_la_decision c
     WHERE c.decision_id = p_decision
     ORDER BY c.orden DESC
  LOOP
    v_cond := interno.condicion_de_la_fila(v_cambio.tabla);
    EXECUTE format('SELECT to_jsonb(t) FROM public.%I t WHERE ' || v_cond, v_cambio.tabla)
      INTO v_actual USING v_cambio.fila_id;

    IF interno.la_fila_ya_paso(v_cambio.tabla, coalesce(v_actual, v_cambio.antes, v_cambio.despues), v_hoy) THEN
      v_salteados := v_salteados + 1;
      CONTINUE;
    END IF;

    BEGIN
      IF v_cambio.operacion = 'cambio' THEN
        IF v_actual IS NULL THEN
          v_salteados := v_salteados + 1;
          CONTINUE;
        END IF;
        SELECT string_agg(format('%I = r.%I', x, x), ', ') INTO v_sets
          FROM jsonb_object_keys(v_cambio.antes) x WHERE x <> 'id';
        IF v_sets IS NOT NULL THEN
          EXECUTE format('UPDATE public.%I AS t SET %s FROM jsonb_populate_record(NULL::public.%I, $2) AS r WHERE ' || v_cond,
                         v_cambio.tabla, v_sets, v_cambio.tabla)
            USING v_cambio.fila_id, v_cambio.antes;
          v_deshechos := v_deshechos + 1;
        END IF;
        IF v_cambio.tabla = 'asignaciones_de_turno_guardia' AND (v_cambio.antes ->> 'estado') = 'sin_responder' THEN
          v_devueltas := v_devueltas || jsonb_build_array(jsonb_build_object(
            'asignacion_id', v_actual ->> 'id', 'asistente_id', v_actual ->> 'asistente_id',
            'turno_guardia_id', v_actual ->> 'turno_guardia_id', 'serie_id', v_actual ->> 'serie_id',
            'ausencia_id', v_actual ->> 'ausencia_id'));
        END IF;

      ELSIF v_cambio.operacion = 'baja' THEN
        SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY a.attnum),
               string_agg('r.' || quote_ident(a.attname), ', ' ORDER BY a.attnum)
          INTO v_cols, v_cols_r
          FROM pg_attribute a
         WHERE a.attrelid = ('public.' || quote_ident(v_cambio.tabla))::regclass
           AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = ''
           AND v_cambio.antes ? a.attname;
        EXECUTE format('INSERT INTO public.%I (%s) OVERRIDING SYSTEM VALUE SELECT %s FROM jsonb_populate_record(NULL::public.%I, $1) AS r',
                       v_cambio.tabla, v_cols, v_cols_r, v_cambio.tabla)
          USING v_cambio.antes;
        v_deshechos := v_deshechos + 1;

      ELSIF v_actual IS NULL THEN
        -- Un alta que ya no está: no queda nada que deshacer.
        v_salteados := v_salteados + 1;

      ELSIF v_cambio.tabla = 'turnos_guardia' THEN
        UPDATE turnos_guardia t
           SET estado = 'cancelada', cancelacion_origen = 'prestadora', cancelacion_alcance = 'turno_guardia', interrupcion_id = NULL
         WHERE t.id = (v_actual ->> 'id')::uuid AND t.checkin_at IS NULL AND t.estado IN ('programada', 'pausada', 'suspendida');
        v_deshechos := v_deshechos + 1;

      ELSIF v_cambio.tabla = 'series_turnos_guardia' THEN
        IF (v_actual ->> 'vigente_desde')::date >= v_hoy THEN
          UPDATE series_turnos_guardia s
             SET estado = 'cancelada', cancelacion_origen = 'prestadora', cancelado_at = now()
           WHERE s.id = (v_actual ->> 'id')::uuid AND s.estado <> 'cancelada';
        ELSE
          UPDATE series_turnos_guardia s
             SET vigente_hasta = LEAST(coalesce(s.vigente_hasta, v_hoy - 1), v_hoy - 1)
           WHERE s.id = (v_actual ->> 'id')::uuid;
        END IF;
        UPDATE turnos_guardia t
           SET estado = 'cancelada', cancelacion_origen = 'prestadora', cancelacion_alcance = 'turno_guardia_recurrente', interrupcion_id = NULL
         WHERE t.serie_id = (v_actual ->> 'id')::uuid AND t.prestadora_id = v_prest AND t.fecha >= v_hoy
           AND t.checkin_at IS NULL AND t.estado IN ('programada', 'pausada', 'suspendida');
        FOR v_asig IN
          UPDATE asignaciones_de_turno_guardia a
             SET estado = 'retirada', retirada_at = now(), retirada_por = v_usuario
           WHERE a.serie_id = (v_actual ->> 'id')::uuid AND a.estado = 'sin_responder'
          RETURNING a.id, a.asistente_id, a.turno_guardia_id, a.serie_id, a.ausencia_id
        LOOP
          v_retiradas := v_retiradas || jsonb_build_array(to_jsonb(v_asig));
        END LOOP;
        v_deshechos := v_deshechos + 1;

      ELSIF v_cambio.tabla = 'asignaciones_de_turno_guardia' THEN
        IF (v_actual ->> 'estado') = 'sin_responder' THEN
          UPDATE asignaciones_de_turno_guardia a
             SET estado = 'retirada', retirada_at = now(), retirada_por = v_usuario
           WHERE a.id = (v_actual ->> 'id')::uuid;
          v_retiradas := v_retiradas || jsonb_build_array(jsonb_build_object(
            'id', v_actual ->> 'id', 'asistente_id', v_actual ->> 'asistente_id',
            'turno_guardia_id', v_actual ->> 'turno_guardia_id', 'serie_id', v_actual ->> 'serie_id',
            'ausencia_id', v_actual ->> 'ausencia_id'));
        ELSIF (v_actual ->> 'estado') = 'aceptada' THEN
          -- La asignación aceptada queda como constancia de que la aceptó. Lo que vuelve es el
          -- turno de guardia, a quien lo tenía antes.
          IF (v_actual ->> 'turno_guardia_id') IS NOT NULL THEN
            UPDATE turnos_guardia t
               SET asistente_id = (v_actual ->> 'asistente_anterior_id')::uuid
             WHERE t.id = (v_actual ->> 'turno_guardia_id')::uuid
               AND t.asistente_id = (v_actual ->> 'asistente_id')::uuid
               AND t.fecha >= v_hoy AND t.checkin_at IS NULL
               AND t.estado IN ('programada', 'pausada', 'suspendida');
          ELSIF (v_actual ->> 'serie_id') IS NOT NULL THEN
            UPDATE series_turnos_guardia s
               SET asistente_id = (v_actual ->> 'asistente_anterior_id')::uuid
             WHERE s.id = (v_actual ->> 'serie_id')::uuid
               AND s.asistente_id = (v_actual ->> 'asistente_id')::uuid;
            UPDATE turnos_guardia t
               SET asistente_id = (v_actual ->> 'asistente_anterior_id')::uuid
             WHERE t.serie_id = (v_actual ->> 'serie_id')::uuid
               AND t.prestadora_id = v_prest
               AND t.asistente_id = (v_actual ->> 'asistente_id')::uuid
               AND t.fecha >= v_hoy AND t.checkin_at IS NULL
               AND t.estado IN ('programada', 'pausada', 'suspendida');
          END IF;
        END IF;
        v_deshechos := v_deshechos + 1;

      ELSIF v_cambio.tabla = 'turnos_guardia_cobertura' THEN
        UPDATE turnos_guardia t
           SET asistente_id = (v_actual ->> 'asistente_titular_id')::uuid
         WHERE t.id = (v_actual ->> 'turno_guardia_original_id')::uuid
           AND t.asistente_id = (v_actual ->> 'asistente_sustituto_id')::uuid
           AND t.checkin_at IS NULL AND t.estado IN ('programada', 'pausada', 'suspendida');
        DELETE FROM turnos_guardia_cobertura c WHERE c.id = (v_actual ->> 'id')::uuid;
        v_deshechos := v_deshechos + 1;

      ELSIF v_cambio.tabla = 'coberturas_de_ausencia' THEN
        FOR v_constancia IN
          SELECT c.id, c.turno_guardia_original_id, c.asistente_titular_id, c.asistente_sustituto_id
            FROM turnos_guardia_cobertura c
           WHERE c.cobertura_de_ausencia_id = (v_actual ->> 'id')::uuid
        LOOP
          IF NOT interno.el_turno_ya_paso(v_constancia.turno_guardia_original_id, v_hoy) THEN
            UPDATE turnos_guardia t
               SET asistente_id = v_constancia.asistente_titular_id
             WHERE t.id = v_constancia.turno_guardia_original_id
               AND t.asistente_id = v_constancia.asistente_sustituto_id
               AND t.estado IN ('programada', 'pausada', 'suspendida');
            DELETE FROM turnos_guardia_cobertura c WHERE c.id = v_constancia.id;
          END IF;
        END LOOP;

        SELECT EXISTS (SELECT 1 FROM turnos_guardia_cobertura c WHERE c.cobertura_de_ausencia_id = (v_actual ->> 'id')::uuid)
          INTO v_quedan;
        IF v_quedan THEN
          -- Ya cubrió días que pasaron: esos quedan, y la cobertura deja de extenderse.
          UPDATE coberturas_de_ausencia c SET objetada_at = now()
           WHERE c.id = (v_actual ->> 'id')::uuid AND c.objetada_at IS NULL;
        ELSE
          DELETE FROM coberturas_de_ausencia c WHERE c.id = (v_actual ->> 'id')::uuid;
        END IF;

        FOR v_asig IN
          UPDATE asignaciones_de_turno_guardia a
             SET estado = 'retirada', retirada_at = now(), retirada_por = v_usuario
           WHERE a.ausencia_id = (v_actual ->> 'ausencia_id')::uuid
             AND a.asistente_id = (v_actual ->> 'asistente_sustituto_id')::uuid
             AND a.estado = 'sin_responder'
             AND NOT EXISTS (
               SELECT 1 FROM coberturas_de_ausencia o
                WHERE o.ausencia_id = a.ausencia_id
                  AND o.asistente_sustituto_id = a.asistente_id
                  AND o.objetada_at IS NULL
                  AND o.id <> (v_actual ->> 'id')::uuid)
          RETURNING a.id, a.asistente_id, a.turno_guardia_id, a.serie_id, a.ausencia_id
        LOOP
          v_retiradas := v_retiradas || jsonb_build_array(to_jsonb(v_asig));
        END LOOP;
        v_deshechos := v_deshechos + 1;

      ELSIF v_cambio.tabla IN ('turno_guardia_pacientes', 'series_turnos_guardia_pacientes') THEN
        -- Si el turno de guardia o el turno fijo también nació en esta decisión, se lo cancela
        -- entero y su lista de Pacientes queda como constancia.
        IF EXISTS (
          SELECT 1 FROM cambios_de_la_decision o
           WHERE o.decision_id = p_decision AND o.operacion = 'alta'
             AND o.tabla = CASE v_cambio.tabla WHEN 'turno_guardia_pacientes' THEN 'turnos_guardia' ELSE 'series_turnos_guardia' END
             AND o.fila_id = split_part(v_cambio.fila_id, '/', 1)) THEN
          v_salteados := v_salteados + 1;
        ELSE
          EXECUTE format('DELETE FROM public.%I AS t WHERE ' || v_cond, v_cambio.tabla) USING v_cambio.fila_id;
          v_deshechos := v_deshechos + 1;
        END IF;

      ELSIF v_cambio.tabla IN ('equipo_servicio', 'tareas_del_servicio') THEN
        EXECUTE format('DELETE FROM public.%I AS t WHERE ' || v_cond, v_cambio.tabla) USING v_cambio.fila_id;
        v_deshechos := v_deshechos + 1;

      ELSIF v_cambio.tabla = 'interrupciones_de_cobertura' THEN
        UPDATE interrupciones_de_cobertura i
           SET levantada_desde = GREATEST(i.desde, v_hoy), levantada_at = now(), levantada_por = v_usuario
         WHERE i.id = (v_actual ->> 'id')::uuid AND i.levantada_at IS NULL;
        v_deshechos := v_deshechos + 1;

      ELSIF v_cambio.tabla = 'prestaciones' THEN
        IF (v_actual ->> 'vigente_desde')::date >= v_hoy THEN
          UPDATE prestaciones p SET estado = 'de_baja', vigente_hasta = p.vigente_desde
           WHERE p.id = (v_actual ->> 'id')::bigint AND p.estado = 'vigente';
        ELSE
          UPDATE prestaciones p SET vigente_hasta = LEAST(coalesce(p.vigente_hasta, v_hoy - 1), v_hoy - 1)
           WHERE p.id = (v_actual ->> 'id')::bigint AND p.estado = 'vigente';
        END IF;
        v_deshechos := v_deshechos + 1;

      ELSE
        -- Un Servicio dado de alta no se deshace con un veto: se da de baja.
        v_salteados := v_salteados + 1;
      END IF;
    EXCEPTION
      WHEN unique_violation OR foreign_key_violation THEN
        RAISE EXCEPTION 'decision_cambiada_despues' USING ERRCODE = 'P0001';
    END;
  END LOOP;

  IF v_decision.servicio_id IS NOT NULL THEN
    PERFORM interno.marcar_turnos_interrumpidos(v_decision.servicio_id, v_hoy);
  END IF;

  -- Lo que cambió en los turnos de guardia que vienen: a quién se le retiró uno, a quién se le
  -- devolvió, y cuál quedó sin nadie.
  FOR v_t IN
    SELECT t.id, t.asistente_id, t.estado, f.value AS antes
      FROM jsonb_each(v_foto) f
      JOIN turnos_guardia t ON t.id = f.key::uuid
  LOOP
    IF (v_t.antes ->> 'asistente_id') IS NOT NULL
       AND (v_t.asistente_id IS DISTINCT FROM (v_t.antes ->> 'asistente_id')::uuid
            OR (v_t.estado = 'cancelada' AND (v_t.antes ->> 'estado') <> 'cancelada')) THEN
      v_retirados := v_retirados || jsonb_build_array(jsonb_build_object(
        'turno_guardia_id', v_t.id, 'asistente_id', v_t.antes ->> 'asistente_id',
        'fecha', v_t.antes ->> 'fecha', 'hora_inicio', v_t.antes ->> 'hora_inicio',
        'hora_fin', v_t.antes ->> 'hora_fin'));
    END IF;

    IF v_t.asistente_id IS NOT NULL AND v_t.asistente_id IS DISTINCT FROM (v_t.antes ->> 'asistente_id')::uuid THEN
      UPDATE turnos_guardia t SET push_asignacion_enviado_at = NULL WHERE t.id = v_t.id;
    END IF;

    IF v_t.estado = 'cancelada' AND (v_t.antes ->> 'estado') <> 'cancelada' THEN
      FOR v_asig IN
        UPDATE asignaciones_de_turno_guardia a
           SET estado = 'retirada', retirada_at = now(), retirada_por = v_usuario
         WHERE a.turno_guardia_id = v_t.id AND a.estado = 'sin_responder'
        RETURNING a.id, a.asistente_id, a.turno_guardia_id, a.serie_id, a.ausencia_id
      LOOP
        v_retiradas := v_retiradas || jsonb_build_array(to_jsonb(v_asig));
      END LOOP;
    END IF;

    IF v_t.estado = 'programada' AND v_t.asistente_id IS NULL AND (v_t.antes ->> 'asistente_id') IS NOT NULL THEN
      INSERT INTO incidentes_turno_guardia_sin_cubrir (prestadora_id, turno_guardia_id)
      VALUES (v_prest, v_t.id)
      ON CONFLICT (turno_guardia_id) WHERE resuelto_at IS NULL DO NOTHING;
    END IF;
  END LOOP;

  PERFORM interno.anotar_turnos_sin_cubrir();

  UPDATE decisiones_de_coordinacion d
     SET vetada_at = now(), vetada_por = v_usuario, motivo_del_veto = btrim(p_motivo)
   WHERE d.id = p_decision;

  INSERT INTO registro_actividad (prestadora_id, usuario_id, accion, tabla_afectada, registro_id, campos_cambiados, detalle)
  VALUES (v_prest, v_usuario, 'veto_de_decision_de_coordinacion', 'decisiones_de_coordinacion', p_decision,
          ARRAY['vetada_at', 'motivo_del_veto'],
          jsonb_build_object('servicio_id', v_decision.servicio_id, 'renglones', v_deshechos));

  RETURN jsonb_build_object(
    'servicio_id', v_decision.servicio_id,
    'decidida_por', v_decision.decidida_por,
    'decidida_at', v_decision.decidida_at,
    'clase', v_decision.clase,
    'turnos_retirados', v_retirados,
    'asignaciones_devueltas', v_devueltas,
    'asignaciones_retiradas', v_retiradas,
    'deshechos', v_deshechos,
    'salteados', v_salteados);
END;
$_$;


CREATE OR REPLACE FUNCTION "public"."desactivar_la_cuenta"("p_usuario" "uuid", "p_motivo" "text") RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
DECLARE
  v_prestadora uuid;
  v_motivo text := btrim(coalesce(p_motivo, ''), E' \t\r\n');
BEGIN
  IF auth.jwt() ->> 'role' IS DISTINCT FROM 'trabajo_sin_persona' THEN RETURN false; END IF;
  v_prestadora := interno.prestadora_actual();
  IF v_prestadora IS NULL OR p_usuario IS NULL OR v_motivo = '' THEN RETURN false; END IF;

  -- Turnos sin terminar: se reasignan o se cierran antes, y la cuenta queda como estaba.
  IF EXISTS (SELECT 1 FROM interno.turnos_guardia_que_traban_la_desactivacion(p_usuario, v_prestadora)) THEN
    RAISE EXCEPTION 'desactivacion_con_turnos_guardia_por_delante';
  END IF;

  UPDATE usuarios
     SET desactivada_en = now(),
         motivo_de_la_desactivacion = v_motivo
   WHERE id = p_usuario
     AND prestadora_id = v_prestadora
     AND rol IN ('coordinador', 'asistente', 'cliente')
     AND desactivada_en IS NULL;
  IF NOT FOUND THEN RETURN false; END IF;

  -- La cuenta de ingreso queda bloqueada: no entra con la clave, no renueva la sesión y no canjea
  -- ningún enlace. El bloqueo no lo levanta un cambio de clave.
  UPDATE auth.users
     SET banned_until = now() + interval '100 years',
         updated_at = now()
   WHERE id = p_usuario;

  -- Las sesiones abiertas se cierran ahora y no cuando venzan.
  DELETE FROM auth.refresh_tokens WHERE user_id = p_usuario::text;
  DELETE FROM auth.sessions WHERE user_id = p_usuario;

  -- Lo que tenía pendiente para entrar o cambiar la clave deja de servir.
  UPDATE tokens_activacion_cuenta SET usado_en = now()
   WHERE usuario_id = p_usuario AND usado_en IS NULL;
  UPDATE tokens_recuperacion_clave SET usado_en = now()
   WHERE usuario_id = p_usuario AND usado_en IS NULL;
  UPDATE cambios_de_clave_habilitados SET anulado_en = now()
   WHERE usuario_id = p_usuario AND usado_en IS NULL AND anulado_en IS NULL;
  UPDATE codigos_al_telefono SET anulado_en = now()
   WHERE usuario_id = p_usuario AND verificado_en IS NULL AND anulado_en IS NULL;
  UPDATE equipos_conocidos SET revocado_en = now()
   WHERE usuario_id = p_usuario AND revocado_en IS NULL;

  -- La responsabilidad del reclutamiento queda libre, como quedaba al borrar la cuenta.
  UPDATE configuracion_reclutamiento SET responsable_id = NULL
   WHERE responsable_id = p_usuario AND prestadora_id = v_prestadora;
  UPDATE configuracion_coordinacion SET coordinador_general_id = NULL
   WHERE coordinador_general_id = p_usuario AND prestadora_id = v_prestadora;

  RETURN true;
END;
$$;


DROP POLICY "coordinador_gestiona_sus_servicios" ON "public"."servicios";
CREATE POLICY "coordinador_gestiona_sus_servicios" ON "public"."servicios" TO "authenticated" USING ((("prestadora_id" = "interno"."prestadora_actual"()) AND "interno"."es_coordinador"() AND (("coordinador_id" = ANY ("interno"."coordinadores_que_represento"())) OR "interno"."es_coordinador_general"()))) WITH CHECK ((("prestadora_id" = "interno"."prestadora_actual"()) AND "interno"."es_coordinador"() AND (("coordinador_id" = ANY ("interno"."coordinadores_que_represento"())) OR "interno"."es_coordinador_general"())));

DROP POLICY "coordinador_atiende_emergencias_por_whatsapp" ON "public"."emergencias_por_whatsapp";
CREATE POLICY "coordinador_atiende_emergencias_por_whatsapp" ON "public"."emergencias_por_whatsapp" FOR UPDATE TO "authenticated" USING ((("prestadora_id" = "interno"."prestadora_actual"()) AND "interno"."es_coordinador"() AND ("atendida_at" IS NULL) AND ((("coordinador_id" = ANY (( SELECT "interno"."coordinadores_que_represento"() AS "coordinadores_que_represento")::"uuid"[])) OR "interno"."es_coordinador_general"() OR (("coordinador_id" IS NULL) AND (EXISTS ( SELECT 1
   FROM "public"."conversaciones_whatsapp" "c"
  WHERE ("c"."id" = "emergencias_por_whatsapp"."conversacion_id"))))) OR ("id" = ANY (( SELECT "interno"."alarmas_a_la_vista_del_coordinador"('emergencia_por_whatsapp'::"text") AS "alarmas_a_la_vista_del_coordinador")::"uuid"[]))))) WITH CHECK ((("prestadora_id" = "interno"."prestadora_actual"()) AND "interno"."es_coordinador"() AND ("atendida_at" IS NOT NULL) AND ("atendida_por" = "auth"."uid"())));

DROP POLICY "coordinador_lee_emergencias_por_whatsapp" ON "public"."emergencias_por_whatsapp";
CREATE POLICY "coordinador_lee_emergencias_por_whatsapp" ON "public"."emergencias_por_whatsapp" FOR SELECT TO "authenticated" USING ((("prestadora_id" = "interno"."prestadora_actual"()) AND "interno"."es_coordinador"() AND (("coordinador_id" = ANY (( SELECT "interno"."coordinadores_que_represento"() AS "coordinadores_que_represento")::"uuid"[])) OR "interno"."es_coordinador_general"() OR (("coordinador_id" IS NULL) AND (EXISTS ( SELECT 1
   FROM "public"."conversaciones_whatsapp" "c"
  WHERE ("c"."id" = "emergencias_por_whatsapp"."conversacion_id")))))));

DROP POLICY "panel_lee_las_decisiones_de_coordinacion" ON "public"."decisiones_de_coordinacion";
CREATE POLICY "panel_lee_las_decisiones_de_coordinacion" ON "public"."decisiones_de_coordinacion" FOR SELECT TO "authenticated" USING ((("prestadora_id" = "interno"."prestadora_actual"()) AND ("interno"."es_admin_prestadora"() OR "interno"."es_coordinador_general"() OR ("decidida_por" = "interno"."usuario_de_la_sesion"()))));

DROP POLICY "panel_lee_los_cambios_de_la_decision" ON "public"."cambios_de_la_decision";
CREATE POLICY "panel_lee_los_cambios_de_la_decision" ON "public"."cambios_de_la_decision" FOR SELECT TO "authenticated" USING ((("prestadora_id" = "interno"."prestadora_actual"()) AND ("interno"."es_admin_prestadora"() OR "interno"."es_coordinador_general"())));

-- Para repartir los Servicios necesita ver a quiénes puede asignárselos.
CREATE POLICY "el_coordinador_general_ve_a_los_coordinadores" ON "public"."usuarios" FOR SELECT TO "authenticated" USING ((("rol" = 'coordinador'::"text") AND ("prestadora_id" = "interno"."prestadora_actual"()) AND ("desactivada_en" IS NULL) AND "interno"."es_coordinador_general"()));

NOTIFY pgrst, 'reload schema';

COMMIT;
