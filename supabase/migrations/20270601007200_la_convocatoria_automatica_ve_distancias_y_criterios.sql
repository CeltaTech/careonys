-- La convocatoria automática del relevo ordena la lista igual que el Coordinador.
--
-- Las dos sacan la lista de la misma función del backend, que le pide a la base cuán lejos vive
-- cada Asistente del Paciente y cómo encaja con los criterios del Servicio. Hasta acá la base sólo
-- se lo contestaba a una persona con sesión, y la convocatoria automática, que corre sin persona,
-- ordenaba sin cercanía y sin criterios.
--
-- Ahora la cuenta del trabajo sin persona también recibe esas dos respuestas, y sólo para los
-- Servicios de su propia Prestadora: la Prestadora sale del pase que arma la base, nunca de lo que
-- viene en el pedido. Puede leer, nada más: las funciones que cambian la cobertura siguen pidiendo
-- una persona que la gestione.

BEGIN;

-- Si quien llama es la cuenta del trabajo sin persona. Lee el pase con los permisos de la base,
-- porque esa cuenta no puede leerlo por sí misma.
CREATE OR REPLACE FUNCTION interno.es_el_trabajo_sin_persona()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'interno'
AS $function$
  SELECT coalesce(auth.jwt() ->> 'role', '') = 'trabajo_sin_persona'
$function$;

REVOKE ALL ON FUNCTION interno.es_el_trabajo_sin_persona() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION interno.es_el_trabajo_sin_persona() TO authenticated, trabajo_sin_persona;

-- Quién puede ver las candidatas de un Servicio: quien gestiona su cobertura, o el trabajo sin
-- persona de la misma Prestadora del Servicio.
CREATE OR REPLACE FUNCTION interno.puede_ver_las_candidatas(p_servicio uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'interno'
AS $function$
  SELECT interno.puede_gestionar_la_cobertura(p_servicio)
      OR (interno.es_el_trabajo_sin_persona()
          AND EXISTS (SELECT 1 FROM servicios s
                       WHERE s.id = p_servicio
                         AND s.prestadora_id = interno.prestadora_actual()))
$function$;

REVOKE ALL ON FUNCTION interno.puede_ver_las_candidatas(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION interno.puede_ver_las_candidatas(uuid) TO authenticated, trabajo_sin_persona;

-- Los criterios de las candidatas: el mismo cálculo, con la condición de arriba.
CREATE OR REPLACE FUNCTION public.criterios_de_candidatas(p_servicio uuid, p_asistentes uuid[], p_turno_guardia uuid DEFAULT NULL::uuid, p_meses_de_antecedentes integer DEFAULT NULL::integer)
 RETURNS TABLE(asistente_id uuid, acepta_lugar boolean, tarea_prohibida boolean, tareas_no_incluidas integer, falta_especialidad integer, promedio_estrellas numeric, cantidad_calificaciones integer, faltas_sin_aviso integer, llegadas_tarde integer, encaja_valor boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$
;

REVOKE ALL ON FUNCTION public.criterios_de_candidatas(uuid, uuid[], uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.criterios_de_candidatas(uuid, uuid[], uuid, integer) TO authenticated, trabajo_sin_persona;

-- Las distancias: la función de adentro ya se limita a la Prestadora del pase; la de afuera ahora
-- también contesta al trabajo sin persona.
CREATE OR REPLACE FUNCTION public.distancias_de_asistentes_a_pacientes(p_asistentes uuid[], p_pacientes uuid[], p_fecha date)
 RETURNS TABLE(asistente_id uuid, metros integer)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'interno'
AS $function$
  SELECT x.asistente_id, x.metros
    FROM interno.distancias_de_asistentes_a_pacientes(
           ARRAY(SELECT a.id FROM public.asistentes a
                  WHERE a.id = ANY (p_asistentes)
                    AND a.prestadora_id = interno.prestadora_actual()),
           ARRAY(SELECT d.paciente_id FROM public.domicilios_de_pacientes_en(p_pacientes, p_fecha) d),
           p_fecha
         ) x
   WHERE interno.es_personal_de_la_prestadora()
      OR interno.es_el_trabajo_sin_persona();
$function$;

GRANT EXECUTE ON FUNCTION public.distancias_de_asistentes_a_pacientes(uuid[], uuid[], date) TO trabajo_sin_persona;
GRANT EXECUTE ON FUNCTION interno.distancias_de_asistentes_a_pacientes(uuid[], uuid[], date) TO trabajo_sin_persona;

NOTIFY pgrst, 'reload schema';

COMMIT;
