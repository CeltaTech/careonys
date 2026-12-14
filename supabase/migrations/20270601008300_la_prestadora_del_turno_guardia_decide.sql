-- El freno a las guardias nuevas de la prestación directa mira la Prestadora del propio turno
-- de guardia o de la serie, no la de la sesión. Así también vale para lo que se carga sin
-- sesión, como los datos de prueba, que antes quedaban frenados por no encontrar Prestadora.
-- Quien escribe no puede elegir otra Prestadora: la política de la tabla sólo le deja
-- escribir en la suya.

BEGIN;

DROP FUNCTION IF EXISTS interno.la_prestacion_directa_esta_activa();

CREATE OR REPLACE FUNCTION interno.la_prestacion_directa_esta_activa(p_prestadora uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT interno.estado_de_la_prestacion_directa(p_prestadora) = 'activa';
$function$;

REVOKE ALL ON FUNCTION interno.la_prestacion_directa_esta_activa(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION interno.la_prestacion_directa_esta_activa(uuid) TO authenticated, service_role, trabajo_sin_persona;

CREATE OR REPLACE FUNCTION interno.sin_prestacion_directa_no_hay_turnos_guardia()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF NEW.canal_modalidad = 'directa'
     AND NOT interno.la_prestacion_directa_esta_activa(NEW.prestadora_id) THEN
    RAISE EXCEPTION 'funcion_no_contratada' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;

COMMIT;

NOTIFY pgrst, 'reload schema';
