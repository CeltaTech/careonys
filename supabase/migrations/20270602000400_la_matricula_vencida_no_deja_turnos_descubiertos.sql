-- La matrícula vencida no deja un turno de guardia descubierto.
--
-- 1. La matrícula lleva fecha de vencimiento.
-- 2. Al vencer corre el plazo en días que cada Prestadora fija para ese documento.
-- 3. Terminado el plazo, el Asistente conserva sus turnos hasta que otro acepte reemplazarlo. Recién
--    ahí queda suspendido.
-- 4. La suspensión termina cuando la Prestadora aprueba el documento renovado o da más plazo.
--
-- La suspensión se guarda como una ausencia sin fecha prevista de fin, para usar la misma forma de
-- elegir quién reemplaza y de devolver los turnos.

BEGIN;

ALTER TABLE public.ausencias ALTER COLUMN fecha_fin DROP NOT NULL;
ALTER TABLE public.ausencias DROP CONSTRAINT ausencias_tipo_check;
ALTER TABLE public.ausencias ADD CONSTRAINT ausencias_tipo_check CHECK (tipo = ANY (ARRAY['enfermedad_inculpable'::text, 'accidente_inculpable'::text, 'otra_licencia'::text, 'ausencia_no_justificada'::text, 'suspension_por_documentos'::text]));
ALTER TABLE public.ausencias ADD CONSTRAINT ausencias_sin_fin_solo_la_suspension CHECK (fecha_fin IS NOT NULL OR tipo = 'suspension_por_documentos');

UPDATE public.tipos_documento_asistente
   SET vencimiento = 'fecha_del_documento'
 WHERE vencimiento = 'no_vence' AND impide_trabajar AND nombre ILIKE 'Matrícula de %';

CREATE OR REPLACE FUNCTION "interno"."sigue_con_sus_turnos_guardia"("p_turno_guardia_id" "uuid", "p_serie_id" "uuid", "p_asistente_id" "uuid", "p_es_nuevo" boolean) RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
  -- Dos casos: el día nuevo de un turno fijo que ya era suyo, y el turno que vuelve de quien lo
  -- reemplazaba. En los dos, sólo mientras dura su suspensión.
  SELECT EXISTS (
    SELECT 1 FROM ausencias a
     WHERE a.asistente_id = p_asistente_id
       AND a.prestadora_id = interno.prestadora_actual()
       AND a.tipo = 'suspension_por_documentos'
       AND a.fecha_vuelta_real IS NULL
       AND CASE WHEN p_es_nuevo
             THEN EXISTS (SELECT 1 FROM series_turnos_guardia s
                           WHERE s.id = p_serie_id
                             AND s.prestadora_id = a.prestadora_id
                             AND s.asistente_id = p_asistente_id
                             AND s.created_at <= a.created_at)
             ELSE EXISTS (SELECT 1 FROM turnos_guardia_cobertura c
                           WHERE c.turno_guardia_original_id = p_turno_guardia_id
                             AND c.prestadora_id = a.prestadora_id
                             AND c.asistente_titular_id = p_asistente_id
                             AND c.ausencia_id = a.id)
           END);
$$;

ALTER FUNCTION "interno"."sigue_con_sus_turnos_guardia"("p_turno_guardia_id" "uuid", "p_serie_id" "uuid", "p_asistente_id" "uuid", "p_es_nuevo" boolean) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "interno"."sigue_con_sus_turnos_guardia"("p_turno_guardia_id" "uuid", "p_serie_id" "uuid", "p_asistente_id" "uuid", "p_es_nuevo" boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION "interno"."sigue_con_sus_turnos_guardia"("p_turno_guardia_id" "uuid", "p_serie_id" "uuid", "p_asistente_id" "uuid", "p_es_nuevo" boolean) FROM "anon";
GRANT ALL ON FUNCTION "interno"."sigue_con_sus_turnos_guardia"("p_turno_guardia_id" "uuid", "p_serie_id" "uuid", "p_asistente_id" "uuid", "p_es_nuevo" boolean) TO "authenticated";
GRANT ALL ON FUNCTION "interno"."sigue_con_sus_turnos_guardia"("p_turno_guardia_id" "uuid", "p_serie_id" "uuid", "p_asistente_id" "uuid", "p_es_nuevo" boolean) TO "service_role";
GRANT ALL ON FUNCTION "interno"."sigue_con_sus_turnos_guardia"("p_turno_guardia_id" "uuid", "p_serie_id" "uuid", "p_asistente_id" "uuid", "p_es_nuevo" boolean) TO "trabajo_sin_persona";

CREATE OR REPLACE FUNCTION "interno"."documentos_con_el_plazo_terminado"("p_asistente_id" "uuid", "p_dia" "date") RETURNS "text"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
  -- Los documentos que impiden trabajar, que estuvieron aprobados, vencieron y ya no tienen plazo
  -- para presentarse. El que nunca se aprobó no entra. Nulo si no hay ninguno.
  SELECT string_agg(t.nombre, ', ' ORDER BY t.nombre)
    FROM asistentes a
    JOIN tipos_documento_por_tipo_asistente r ON r.tipo_asistente_id = a.tipo_asistente_id
    JOIN tipos_documento_asistente t
      ON t.id = r.tipo_documento_id AND t.prestadora_id = a.prestadora_id
   WHERE a.id = p_asistente_id
     AND a.prestadora_id = interno.prestadora_actual()
     AND t.activo
     AND t.impide_trabajar
     AND interno.gracia_hasta(a.id, t.id, p_dia) < p_dia;
$$;

ALTER FUNCTION "interno"."documentos_con_el_plazo_terminado"("p_asistente_id" "uuid", "p_dia" "date") OWNER TO "postgres";
REVOKE ALL ON FUNCTION "interno"."documentos_con_el_plazo_terminado"("p_asistente_id" "uuid", "p_dia" "date") FROM PUBLIC;
REVOKE ALL ON FUNCTION "interno"."documentos_con_el_plazo_terminado"("p_asistente_id" "uuid", "p_dia" "date") FROM "anon", "authenticated";
GRANT ALL ON FUNCTION "interno"."documentos_con_el_plazo_terminado"("p_asistente_id" "uuid", "p_dia" "date") TO "service_role";
GRANT ALL ON FUNCTION "interno"."documentos_con_el_plazo_terminado"("p_asistente_id" "uuid", "p_dia" "date") TO "trabajo_sin_persona";

CREATE OR REPLACE FUNCTION "public"."revisar_suspensiones_por_documentos"() RETURNS TABLE("ausencia_id" "uuid", "asistente_id" "uuid", "nombre" "text", "documentos" "text")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
#variable_conflict use_column
DECLARE
  v_prestadora uuid;
  v_hoy        date;
  v_terminadas uuid[];
BEGIN
  IF auth.jwt() ->> 'role' IS DISTINCT FROM 'trabajo_sin_persona' THEN RETURN; END IF;
  v_prestadora := interno.prestadora_actual();
  IF v_prestadora IS NULL THEN RETURN; END IF;
  v_hoy := interno.hoy_de_la_prestadora(v_prestadora);

  -- La Prestadora aprobó el documento renovado o dio más plazo: la suspensión termina. Los turnos
  -- que hacía el reemplazo vuelven con la misma tarea que los devuelve al terminar una ausencia.
  SELECT array_agg(a.id) INTO v_terminadas
    FROM ausencias a
   WHERE a.prestadora_id = v_prestadora
     AND a.tipo = 'suspension_por_documentos'
     AND a.fecha_vuelta_real IS NULL
     AND interno.documentos_con_el_plazo_terminado(a.asistente_id, v_hoy) IS NULL;

  UPDATE asignaciones_de_turno_guardia g SET estado = 'retirada'
   WHERE g.ausencia_id = ANY (v_terminadas) AND g.prestadora_id = v_prestadora AND g.estado = 'sin_responder';

  UPDATE ausencias a
     SET fecha_vuelta_real = GREATEST(v_hoy, a.fecha_inicio + 1),
         fecha_fin = GREATEST(v_hoy, a.fecha_inicio + 1) - 1
   WHERE a.id = ANY (v_terminadas) AND a.prestadora_id = v_prestadora
     AND EXISTS (SELECT 1 FROM coberturas_de_ausencia c WHERE c.ausencia_id = a.id);

  -- Sin ningún reemplazo elegido no llegó a haber suspensión.
  DELETE FROM ausencias a
   WHERE a.id = ANY (v_terminadas) AND a.prestadora_id = v_prestadora
     AND NOT EXISTS (SELECT 1 FROM coberturas_de_ausencia c WHERE c.ausencia_id = a.id);

  -- Terminó el plazo y el Asistente todavía tiene turnos: hay que elegir quién lo reemplaza.
  RETURN QUERY
  WITH pendientes AS (
    SELECT x.id, x.nombre, interno.documentos_con_el_plazo_terminado(x.id, v_hoy) AS documentos
      FROM asistentes x
     WHERE x.prestadora_id = v_prestadora
       AND x.estado = 'activo'
       AND NOT EXISTS (SELECT 1 FROM ausencias a
                        WHERE a.asistente_id = x.id
                          AND a.prestadora_id = v_prestadora
                          AND a.tipo = 'suspension_por_documentos'
                          AND a.fecha_vuelta_real IS NULL)
       AND (EXISTS (SELECT 1 FROM turnos_guardia g
                     WHERE g.asistente_id = x.id AND g.prestadora_id = v_prestadora
                       AND g.estado = 'programada' AND g.fecha >= v_hoy)
         OR EXISTS (SELECT 1 FROM series_turnos_guardia s
                     WHERE s.asistente_id = x.id AND s.prestadora_id = v_prestadora
                       AND s.estado = 'activa'
                       AND (s.vigente_hasta IS NULL OR s.vigente_hasta >= v_hoy)))
  ), abiertas AS (
    INSERT INTO ausencias (prestadora_id, asistente_id, tipo, fecha_inicio, fecha_fin)
    SELECT v_prestadora, p.id, 'suspension_por_documentos', v_hoy, NULL
      FROM pendientes p
     WHERE p.documentos IS NOT NULL
    RETURNING id, asistente_id
  )
  SELECT b.id, b.asistente_id, p.nombre::text, p.documentos
    FROM abiertas b JOIN pendientes p ON p.id = b.asistente_id;
END;
$$;

ALTER FUNCTION "public"."revisar_suspensiones_por_documentos"() OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."revisar_suspensiones_por_documentos"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."revisar_suspensiones_por_documentos"() FROM "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."revisar_suspensiones_por_documentos"() TO "service_role";
GRANT ALL ON FUNCTION "public"."revisar_suspensiones_por_documentos"() TO "trabajo_sin_persona";

CREATE OR REPLACE FUNCTION "public"."turnos_guardia_asignados_sin_responder"() RETURNS TABLE("asignacion_id" "uuid", "asignado_at" timestamp with time zone, "tipo" "text", "turno_guardia_id" "uuid", "serie_id" "uuid", "ausencia_id" "uuid", "fecha" "date", "hora_inicio" time without time zone, "hora_fin" time without time zone, "dias_hasta_el_fin" smallint, "modalidad" "text", "dias_semana" "text"[], "desde" "date", "hasta" "date", "cantidad" integer, "barrios" "text"[], "niveles_de_complejidad" "text"[], "distancia_m" integer, "tareas" "jsonb")
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
  WITH yo AS (
    SELECT a.id, d.lat, d.lng, a.tipo_asistente_id
      FROM asistentes a
      LEFT JOIN domicilio_asistente d ON d.asistente_id = a.id AND d.prestadora_id = a.prestadora_id
     WHERE a.id = interno.asistente_de_la_sesion()
       AND a.prestadora_id = interno.prestadora_actual()
  ),
  mias AS (
    SELECT a.*
      FROM asignaciones_de_turno_guardia a
     WHERE a.prestadora_id = interno.prestadora_actual()
       AND a.asistente_id = interno.asistente_de_la_sesion()
       AND a.estado = 'sin_responder'
  ),
  -- Un turno suelto.
  turnos_guardia_sueltos AS (
    SELECT a.id, a.asignado_at, 'turno_guardia'::text AS tipo, g.id AS turno_guardia_id, NULL::uuid AS serie_id,
           NULL::uuid AS ausencia_id, g.fecha, g.hora_inicio, g.hora_fin, g.dias_hasta_el_fin,
           g.modalidad, NULL::text[] AS dias_semana, g.fecha AS desde, g.fecha AS hasta,
           1 AS cantidad, quienes.ids, g.fecha AS dia_del_domicilio, g.prestadora_id,
           ARRAY[g.servicio_id] AS servicios
      FROM mias a
      JOIN turnos_guardia g
        ON g.id = a.turno_guardia_id
       AND g.prestadora_id = a.prestadora_id
     CROSS JOIN LATERAL (
       SELECT CASE WHEN count(gp.paciente_id) > 0
                   THEN array_agg(gp.paciente_id)
                   ELSE array_remove(ARRAY[g.paciente_id], NULL)
              END AS ids
         FROM turno_guardia_pacientes gp
        WHERE gp.turno_guardia_id = g.id
          AND gp.prestadora_id = g.prestadora_id
     ) quienes
     WHERE g.estado = 'programada'
       AND g.asistente_id IS NULL
  ),
  -- Un turno fijo entero.
  fijos AS (
    SELECT a.id, a.asignado_at, 'serie'::text, NULL::uuid, s.id, NULL::uuid,
           NULL::date, s.hora_inicio, s.hora_fin, s.dias_hasta_el_fin, s.modalidad, s.dias_semana,
           GREATEST(s.vigente_desde, interno.hoy_de_la_prestadora(s.prestadora_id)), s.vigente_hasta, NULL::integer,
           array_remove(ARRAY[s.paciente_id], NULL)
             || ARRAY(SELECT sp.paciente_id FROM series_turnos_guardia_pacientes sp
                       WHERE sp.serie_id = s.id AND sp.prestadora_id = s.prestadora_id),
           GREATEST(s.vigente_desde, interno.hoy_de_la_prestadora(s.prestadora_id)), s.prestadora_id,
           ARRAY[s.servicio_id]
      FROM mias a
      JOIN series_turnos_guardia s
        ON s.id = a.serie_id
       AND s.prestadora_id = a.prestadora_id
     WHERE s.estado = 'activa'
       AND s.asistente_id IS NULL
  ),
  -- El reemplazo de un ausente: hasta dónde llega lo decide la misma cuenta que
  -- `hastaDondeCubrir` del backend.
  ausencias_mias AS (
    SELECT a.id, a.asignado_at, a.prestadora_id, au.id AS ausencia_id, au.asistente_id AS titular_id,
           GREATEST(au.fecha_inicio, interno.hoy_de_la_prestadora(a.prestadora_id)) AS desde,
           CASE WHEN au.fecha_vuelta_real IS NULL AND au.fecha_fin < interno.hoy_de_la_prestadora(a.prestadora_id)
                THEN interno.hoy_de_la_prestadora(a.prestadora_id) + 2
                ELSE au.fecha_fin
           END AS hasta
      FROM mias a
      JOIN ausencias au
        ON au.id = a.ausencia_id
       AND au.prestadora_id = a.prestadora_id
  ),
  turnos_guardia_del_ausente AS (
    SELECT am.id AS asignacion_id, g.id AS turno_guardia_id, g.fecha, g.paciente_id, g.prestadora_id,
           g.servicio_id
      FROM ausencias_mias am
      JOIN turnos_guardia g
        ON g.prestadora_id = am.prestadora_id
       AND g.asistente_id = am.titular_id
       AND g.estado = 'programada'
       AND g.fecha >= am.desde
       AND (am.hasta IS NULL OR g.fecha <= am.hasta)
     WHERE EXISTS (
       SELECT 1 FROM coberturas_de_ausencia c
        WHERE c.ausencia_id = am.ausencia_id
          AND c.prestadora_id = am.prestadora_id
          AND c.asistente_sustituto_id = interno.asistente_de_la_sesion()
          AND c.aceptada_at IS NULL
          AND c.objetada_at IS NULL
          AND c.serie_id IS NOT DISTINCT FROM g.serie_id
     )
  ),
  reemplazos AS (
    SELECT am.id, am.asignado_at, 'ausencia'::text, NULL::uuid, NULL::uuid, am.ausencia_id,
           NULL::date, NULL::time, NULL::time, NULL::smallint, NULL::text, NULL::text[],
           am.desde, am.hasta,
           (SELECT count(*)::integer FROM turnos_guardia_del_ausente t WHERE t.asignacion_id = am.id),
           ARRAY(
             SELECT DISTINCT p.id
               FROM turnos_guardia_del_ausente t
               CROSS JOIN LATERAL (
                 SELECT gp.paciente_id AS id FROM turno_guardia_pacientes gp
                  WHERE gp.turno_guardia_id = t.turno_guardia_id AND gp.prestadora_id = t.prestadora_id
                 UNION
                 SELECT t.paciente_id WHERE t.paciente_id IS NOT NULL
               ) p
              WHERE t.asignacion_id = am.id
           ),
           am.desde, am.prestadora_id,
           ARRAY(SELECT DISTINCT t.servicio_id FROM turnos_guardia_del_ausente t WHERE t.asignacion_id = am.id)
      FROM ausencias_mias am
  ),
  todo AS (
    SELECT * FROM turnos_guardia_sueltos
    UNION ALL SELECT * FROM fijos
    UNION ALL SELECT * FROM reemplazos
  )
  SELECT x.id,
         x.asignado_at,
         x.tipo,
         x.turno_guardia_id,
         x.serie_id,
         x.ausencia_id,
         x.fecha,
         x.hora_inicio,
         x.hora_fin,
         x.dias_hasta_el_fin,
         x.modalidad,
         x.dias_semana,
         x.desde,
         x.hasta,
         x.cantidad,
         (SELECT array_agg(DISTINCT d.lugar ORDER BY d.lugar)
            FROM public.domicilios_de_pacientes_en(x.ids, x.dia_del_domicilio) d
           WHERE d.lugar IS NOT NULL),
         (SELECT array_agg(DISTINCT i.nivel_complejidad ORDER BY i.nivel_complejidad)
            FROM public.informacion_de_salud_del_paciente i
           WHERE i.paciente_id = ANY (x.ids)
             AND i.prestadora_id = x.prestadora_id
             AND i.nivel_complejidad IS NOT NULL),
         -- Distancia en línea recta sobre la Tierra (fórmula del semiverseno), en metros.
         (SELECT round(min(
                   2 * 6371000 * asin(sqrt(
                     power(sin(radians(d.lat - yo.lat) / 2), 2)
                     + cos(radians(yo.lat)) * cos(radians(d.lat))
                       * power(sin(radians(d.lng - yo.lng) / 2), 2)
                   ))
                 ))::integer
            FROM public.domicilios_de_pacientes_en(x.ids, x.dia_del_domicilio) d
            CROSS JOIN yo
           WHERE d.lat IS NOT NULL AND d.lng IS NOT NULL
             AND yo.lat IS NOT NULL AND yo.lng IS NOT NULL),
         COALESCE((
           SELECT jsonb_agg(jsonb_build_object(
                    'id', ta.id, 'prestadora_id', ta.prestadora_id, 'clave', ta.clave,
                    'texto', ta.texto, 'descripcion', ta.descripcion)
                  ORDER BY ta.orden, ta.id)
             FROM (
               SELECT DISTINCT tt.id, tt.prestadora_id, tt.clave, tt.texto, tt.descripcion, tt.orden
                 FROM tareas_del_servicio ts
                 JOIN tareas_tipo_asistente tt ON tt.id = ts.tarea_id
                 CROSS JOIN yo
                WHERE ts.prestadora_id = x.prestadora_id
                  AND ts.servicio_id = ANY (x.servicios)
                  AND ts.tipo_asistente_id = yo.tipo_asistente_id
             ) ta
         ), '[]'::jsonb)
    FROM todo x
   ORDER BY x.asignado_at DESC
   LIMIT 50
$$;

CREATE OR REPLACE FUNCTION "public"."ausencias_que_tapan"("p_desde" "date", "p_hasta" "date", "p_hoy" "date" DEFAULT "interno"."hoy_de_la_sesion"()) RETURNS TABLE("asistente_id" "uuid", "fecha_inicio" "date", "fecha_fin" "date")
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
  WITH efectivas AS (
    SELECT a.asistente_id, a.fecha_inicio,
           CASE WHEN a.fecha_vuelta_real IS NULL AND a.fecha_fin < p_hoy THEN NULL
                ELSE a.fecha_fin END AS fecha_fin
    FROM public.ausencias a
    JOIN public.asistentes s ON s.id = a.asistente_id
    WHERE
      -- El aislamiento, primero y adentro: la licencia y la persona, las dos de esta Prestadora.
      a.prestadora_id = prestadora_actual()
      -- El suspendido por documentos sigue con los turnos que nadie tomó en su lugar.
      AND a.tipo <> 'suspension_por_documentos'
      AND s.prestadora_id = prestadora_actual()
      -- Quién tiene derecho a preguntar: los tres roles de Panel y nadie más.
      AND (
        es_superadmin()
        OR es_admin_prestadora()
        OR EXISTS (SELECT 1 FROM public.usuarios u WHERE u.id = auth.uid() AND u.rol = 'coordinador')
      )
  )
  SELECT e.asistente_id, e.fecha_inicio, e.fecha_fin
  FROM efectivas e
  WHERE e.fecha_inicio <= p_hasta
    AND (e.fecha_fin IS NULL OR e.fecha_fin >= p_desde);
$$;

CREATE OR REPLACE FUNCTION "public"."criterios_de_candidatas"("p_servicio" "uuid", "p_asistentes" "uuid"[], "p_turno_guardia" "uuid" DEFAULT NULL::"uuid", "p_meses_de_antecedentes" integer DEFAULT NULL::integer) RETURNS TABLE("asistente_id" "uuid", "acepta_lugar" boolean, "tarea_prohibida" boolean, "tareas_no_incluidas" integer, "falta_especialidad" integer, "promedio_estrellas" numeric, "cantidad_calificaciones" integer, "faltas_sin_aviso" integer, "llegadas_tarde" integer, "encaja_valor" boolean)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  WITH sesion AS (
    SELECT s.prestadora_id,
           interno.hoy_de_la_prestadora(s.prestadora_id) AS hoy,
           interno.zona_horaria_de_la_prestadora(s.prestadora_id) AS zona,
           least(greatest(coalesce(p_meses_de_antecedentes, 6), 1), 24) AS meses
      FROM public.servicios s
     WHERE s.id = p_servicio
       AND interno.puede_ver_las_candidatas(p_servicio)
  ),
  turno AS (
    SELECT g.id, g.paciente_id, g.fecha, g.fecha + g.dias_hasta_el_fin AS fin
      FROM public.turnos_guardia g
      JOIN sesion k ON k.prestadora_id = g.prestadora_id
     WHERE g.id = p_turno_guardia
       AND g.servicio_id = p_servicio
  ),
  momento AS (
    SELECT k.prestadora_id, k.hoy, k.zona, k.meses,
           coalesce(t.fecha, k.hoy) AS desde,
           CASE WHEN p_turno_guardia IS NULL THEN NULL ELSE t.fin END AS hasta
      FROM sesion k
      LEFT JOIN turno t ON true
     WHERE p_turno_guardia IS NULL OR t.id IS NOT NULL
  ),
  pacientes AS (
    SELECT t.paciente_id FROM turno t
    UNION
    SELECT interno.pacientes_del_turno_guardia(t.id) FROM turno t
    UNION
    SELECT y.paciente_id
      FROM momento m
     CROSS JOIN LATERAL interno.pacientes_del_servicio_en(p_servicio, m.hoy) AS y(paciente_id)
     WHERE p_turno_guardia IS NULL
  ),
  lugares AS (
    SELECT DISTINCT d.paciente_id, d.lugar_id
      FROM momento m
     CROSS JOIN LATERAL public.domicilios_de_pacientes_en(
             ARRAY(SELECT p.paciente_id FROM pacientes p WHERE p.paciente_id IS NOT NULL), m.desde) d
      JOIN public.lugares l ON l.id = d.lugar_id AND l.prestadora_id = m.prestadora_id
  ),
  candidatas AS (
    SELECT a.id, a.tipo_asistente_id AS tipo, a.prestadora_id
      FROM momento m
      JOIN public.asistentes a ON a.prestadora_id = m.prestadora_id
     WHERE a.id = ANY (coalesce(p_asistentes, '{}'::uuid[]))
  )
  SELECT c.id,
         CASE
           WHEN NOT EXISTS (SELECT 1 FROM lugares) THEN NULL
           WHEN NOT EXISTS (SELECT 1 FROM public.asistente_lugares al
                             WHERE al.asistente_id = c.id AND al.prestadora_id = c.prestadora_id) THEN NULL
           ELSE NOT EXISTS (
             SELECT 1
               FROM (SELECT DISTINCT l.paciente_id FROM lugares l) p
              WHERE NOT EXISTS (
                SELECT 1
                  FROM lugares l
                  JOIN public.asistente_lugares al
                    ON al.asistente_id = c.id AND al.prestadora_id = c.prestadora_id
                 WHERE l.paciente_id = p.paciente_id
                   AND interno.el_lugar_esta_cubierto(c.prestadora_id, l.lugar_id, al.lugar_id)))
         END,
         interno.hay_algo_prohibido_para(
           c.prestadora_id, c.tipo, p_servicio,
           ARRAY(SELECT p.paciente_id FROM pacientes p WHERE p.paciente_id IS NOT NULL), m.desde, m.hasta),
         CASE WHEN c.tipo IS NULL THEN NULL ELSE (
           SELECT count(*)::integer
             FROM interno.tareas_que_le_tocan(p_servicio, c.tipo) AS t(tarea_id)
             JOIN public.tareas_tipo_asistente tt ON tt.id = t.tarea_id
            WHERE NOT (tt.tipo_asistente_id = c.tipo AND tt.clase = 'habilitada')
              AND t.tarea_id NOT IN (SELECT interno.tareas_prohibidas_al_tipo(c.prestadora_id, c.tipo)))
         END,
         (SELECT count(*)::integer
            FROM interno.tareas_que_le_tocan(p_servicio, c.tipo) AS t(tarea_id)
            JOIN public.especialidad_que_pide_la_tarea e
              ON e.tarea_id = t.tarea_id AND e.prestadora_id = c.prestadora_id
           WHERE NOT EXISTS (SELECT 1 FROM public.especialidades_asistente ea
                              WHERE ea.asistente_id = c.id
                                AND ea.prestadora_id = c.prestadora_id
                                AND ea.especialidad_id = e.especialidad_id)),
         cal.promedio,
         cal.cantidad,
         ant.faltas,
         ant.tarde,
         CASE
           WHEN ac.valor IS NULL OR lg.moneda IS NULL OR lg.moneda <> ac.moneda::text THEN NULL
           ELSE ac.valor >= (CASE ac.unidad_medicion
                               WHEN 'hora' THEN lg.valor_hora
                               WHEN 'turno_guardia' THEN lg.valor_turno_guardia
                               WHEN 'semana' THEN lg.valor_semana
                               WHEN 'mes' THEN lg.valor_mes
                             END)
         END
    FROM candidatas c
   CROSS JOIN momento m
    LEFT JOIN LATERAL (
      SELECT round(avg(ca.estrellas)::numeric, 2) AS promedio, count(*)::integer AS cantidad
        FROM public.calificaciones_asistente ca
       WHERE ca.asistente_id = c.id
         AND ca.prestadora_id = c.prestadora_id
         AND ca.created_at >= ((m.hoy - make_interval(months => m.meses))::timestamp AT TIME ZONE m.zona)
    ) cal ON true
    LEFT JOIN LATERAL (
      SELECT count(*) FILTER (
               WHERE g.estado IN ('ausente', 'cubierta_por_el_coordinador')
                 AND g.checkin_at IS NULL
                 AND NOT EXISTS (
                   SELECT 1 FROM public.ausencias au
                    WHERE au.asistente_id = c.id
                      AND au.prestadora_id = c.prestadora_id
                      AND au.tipo <> 'suspension_por_documentos'
                      AND g.fecha BETWEEN au.fecha_inicio AND au.fecha_fin
                      AND au.avisada_en <= ((g.fecha + g.hora_inicio) AT TIME ZONE m.zona)))::integer AS faltas,
             count(*) FILTER (WHERE g.llegada_tarde)::integer AS tarde
        FROM public.turnos_guardia g
       WHERE g.asistente_id = c.id
         AND g.prestadora_id = c.prestadora_id
         AND g.fecha > (m.hoy - make_interval(months => m.meses))::date
         AND g.fecha <= m.hoy
    ) ant ON true
    LEFT JOIN LATERAL (
      SELECT v.valor, v.unidad_medicion, v.moneda
        FROM public.valores_acordados_del_servicio v
       WHERE v.servicio_id = p_servicio
         AND v.asistente_id = c.id
         AND v.prestadora_id = c.prestadora_id
         AND v.rige_desde <= m.desde
       ORDER BY v.rige_desde DESC
       LIMIT 1
    ) ac ON true
    LEFT JOIN LATERAL public.valor_del_legajo_en(c.id, m.desde) lg ON true
   ORDER BY c.id;
$$;

CREATE OR REPLACE FUNCTION "interno"."anotar_cambio_de_fecha_de_ausencia"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public', 'interno'
    AS $$
BEGIN
  -- Sin fecha prevista no hay ninguna fecha que haya cambiado: es el cierre de una suspensión.
  IF OLD.fecha_fin IS NOT NULL AND NEW.fecha_fin IS DISTINCT FROM OLD.fecha_fin THEN
    INSERT INTO public.ausencias_cambios_de_fecha (prestadora_id, ausencia_id, fecha_anterior, fecha_nueva)
    VALUES (NEW.prestadora_id, NEW.id, OLD.fecha_fin, NEW.fecha_fin);
    NEW.pregunta_vuelta_at := NULL;
    NEW.pregunta_vuelta_veces := 0;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION "interno"."exigir_documentos_en_turno_guardia"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public', 'interno'
    AS $$
DECLARE
  v_bloquean text[];
BEGIN
  IF NEW.asistente_id IS NULL
     OR (TG_OP = 'UPDATE' AND NEW.asistente_id IS NOT DISTINCT FROM OLD.asistente_id) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND interno.hay_excepcion_por_documentos(NEW.id, NEW.asistente_id) THEN
    RETURN NEW;
  END IF;

  -- El Asistente con un documento vencido conserva sus turnos hasta que haya quien lo reemplace.
  IF interno.sigue_con_sus_turnos_guardia(NEW.id, NEW.serie_id, NEW.asistente_id, TG_OP = 'INSERT') THEN
    RETURN NEW;
  END IF;

  v_bloquean := interno.documentos_que_bloquean(
    NEW.asistente_id,
    interno.dia_en_que_termina_turno_guardia(NEW.fecha, NEW.hora_inicio, NEW.hora_fin, NEW.dias_hasta_el_fin),
    NEW.paciente_id,
    NEW.servicio_id
  );

  IF cardinality(v_bloquean) > 0 THEN
    RAISE EXCEPTION 'documentos_bloquean:%:', array_to_string(v_bloquean, ', ')
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

INSERT INTO public.mensajes_del_sistema (prestadora_id, clave, i18n) VALUES
  (NULL, 'documento_vencido_con_turnos.asunto', '{"es-AR": "Elija quién reemplaza a {{nombre}}", "en": "Choose who replaces {{nombre}}", "pt-BR": "Escolha quem substitui {{nombre}}"}'),
  (NULL, 'documento_vencido_con_turnos.cuerpo', '{"es-AR": "Terminó el plazo para renovar este documento de {{nombre}}: {{documentos}}. Conserva sus turnos de guardia hasta que haya un reemplazo.", "en": "The deadline for {{nombre}} to renew this document has passed: {{documentos}}. The current guard shifts stay assigned until another care worker accepts the replacement.", "pt-BR": "Terminou o prazo para renovar este documento de {{nombre}}: {{documentos}}. Os turnos de plantão continuam atribuídos até que outro Assistente aceite a substituição."}');

NOTIFY pgrst, 'reload schema';

COMMIT;
