-- Los turnos sin cubrir de todos los Servicios que la sesión puede ver, en un período.
--
-- La grilla de turnos de guardia del Panel muestra, día por día, las partes de cada guardia del
-- cronograma que todavía no tienen turno de guardia, para crearlo desde ahí con un clic. Pedirlos
-- Servicio por Servicio obligaría a la grilla a saber de antemano cuáles coordina la persona.
--
-- Alcance: la administración de la Prestadora ve todos sus Servicios; un Coordinador, sólo los que
-- coordina. Sin permiso sobre ningún Servicio, no devuelve filas.
CREATE OR REPLACE FUNCTION public.turnos_sin_cubrir_del_periodo(p_desde date, p_hasta date)
RETURNS TABLE(servicio_id uuid, prestacion_id bigint, guardia_id uuid, paciente_id uuid, fecha date,
              hora_inicio time without time zone, hora_fin time without time zone, dias_hasta_el_fin smallint)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $function$
#variable_conflict use_column
DECLARE
  v_prest uuid := interno.prestadora_actual();
  v_todos boolean;
BEGIN
  IF v_prest IS NULL THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;
  IF p_desde IS NULL OR p_hasta IS NULL OR p_hasta < p_desde THEN
    RAISE EXCEPTION 'periodo_invalido' USING ERRCODE = '22023';
  END IF;
  IF p_hasta - p_desde > 400 THEN
    RAISE EXCEPTION 'periodo_demasiado_largo' USING ERRCODE = '22023';
  END IF;

  v_todos := interno.es_superadmin() OR interno.es_admin_prestadora();

  RETURN QUERY
  SELECT s.id, u.prestacion_id, u.guardia_id, u.paciente_id,
         u.inicio::date, u.inicio::time, u.fin::time,
         (u.fin::date - u.inicio::date)::smallint
    FROM servicios s
   CROSS JOIN LATERAL interno.turnos_sin_cubrir(v_prest, s.id, p_desde, p_hasta) u
   WHERE s.prestadora_id = v_prest
     AND (v_todos OR interno.coordina_el_servicio(s.id))
   ORDER BY u.inicio, s.id, u.paciente_id, u.guardia_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.turnos_sin_cubrir_del_periodo(date, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.turnos_sin_cubrir_del_periodo(date, date) FROM anon;
GRANT EXECUTE ON FUNCTION public.turnos_sin_cubrir_del_periodo(date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.turnos_sin_cubrir_del_periodo(date, date) TO service_role;

NOTIFY pgrst, 'reload schema';
