-- Con la prestación directa apagada no se carga ninguna guardia nueva de esa modalidad.
--
-- El Panel da de alta las guardias directo contra la base, sin pasar por el backend. Por eso
-- el freno vive acá, en la base: ninguna serie ni ningún turno de guardia de la prestación
-- directa nace, ni pasa a ser de la prestación directa, en una Prestadora que la tiene apagada.
-- Lo que ya existía no se toca: lo programado se cancela al apagarla, y lo prestado queda.

BEGIN;

-- Si la prestación directa de la Prestadora de la sesión está activa. La consultan los
-- disparadores, que corren con los permisos de quien escribe; por eso no recibe ninguna
-- Prestadora y contesta sólo por la de la sesión.
CREATE OR REPLACE FUNCTION interno.la_prestacion_directa_esta_activa()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT interno.estado_de_la_prestacion_directa(interno.prestadora_actual()) = 'activa';
$function$;

REVOKE ALL ON FUNCTION interno.la_prestacion_directa_esta_activa() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION interno.la_prestacion_directa_esta_activa() TO authenticated, service_role, trabajo_sin_persona;

CREATE OR REPLACE FUNCTION interno.sin_prestacion_directa_no_hay_turnos_guardia()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF NEW.canal_modalidad = 'directa' AND NOT interno.la_prestacion_directa_esta_activa() THEN
    RAISE EXCEPTION 'funcion_no_contratada' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION interno.sin_prestacion_directa_no_hay_turnos_guardia() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION interno.sin_prestacion_directa_no_hay_turnos_guardia() TO authenticated, service_role, trabajo_sin_persona;

DROP TRIGGER IF EXISTS sin_prestacion_directa_no_hay_turnos_guardia ON public.series_turnos_guardia;
CREATE TRIGGER sin_prestacion_directa_no_hay_turnos_guardia
  BEFORE INSERT OR UPDATE OF canal_modalidad ON public.series_turnos_guardia
  FOR EACH ROW EXECUTE FUNCTION interno.sin_prestacion_directa_no_hay_turnos_guardia();

DROP TRIGGER IF EXISTS sin_prestacion_directa_no_hay_turnos_guardia ON public.turnos_guardia;
CREATE TRIGGER sin_prestacion_directa_no_hay_turnos_guardia
  BEFORE INSERT OR UPDATE OF canal_modalidad ON public.turnos_guardia
  FOR EACH ROW EXECUTE FUNCTION interno.sin_prestacion_directa_no_hay_turnos_guardia();

COMMIT;

NOTIFY pgrst, 'reload schema';
