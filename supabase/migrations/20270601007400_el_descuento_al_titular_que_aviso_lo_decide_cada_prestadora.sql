-- El descuento al titular que avisó su demora lo decide cada Prestadora.
--
-- Cuando el titular avisa que llega tarde y el turno de guardia termina en manos del reemplazo que
-- llegó primero, hay Prestadoras que le descuentan igual y otras que no, porque avisó. La opción
-- vale sólo con el descuento al titular encendido. De fábrica se descuenta, que es como funcionaba.
--
-- Si el titular avisó o no lo sabe una sola regla de la base, la misma con la que se decide quién
-- se queda con el turno. El pago la consulta por la función de abajo y no la copia.

ALTER TABLE public.configuracion_pago_asistentes
  ADD COLUMN penalizar_titular_que_aviso boolean NOT NULL DEFAULT true;

-- De una lista de turnos de guardia, los que tienen el aviso de demora de su titular. Sólo mira la
-- Prestadora de la sesión: sin Prestadora no devuelve nada.
CREATE FUNCTION public.turnos_cuyo_titular_aviso_la_demora(p_turnos uuid[])
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT t
    FROM unnest(p_turnos) AS t
   WHERE interno.prestadora_actual() IS NOT NULL
     AND interno.el_titular_aviso_la_demora(interno.prestadora_actual(), t);
$$;

REVOKE ALL ON FUNCTION public.turnos_cuyo_titular_aviso_la_demora(uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.turnos_cuyo_titular_aviso_la_demora(uuid[]) FROM anon;
GRANT EXECUTE ON FUNCTION public.turnos_cuyo_titular_aviso_la_demora(uuid[]) TO authenticated, trabajo_sin_persona;

NOTIFY pgrst, 'reload schema';
