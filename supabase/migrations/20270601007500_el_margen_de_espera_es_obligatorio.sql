-- El margen de espera es parte obligatoria de la configuración del relevo.
--
-- El margen de espera es cuántos minutos se espera al Asistente titular que avisó que llega tarde
-- antes de buscarle reemplazo. No tiene valor de fábrica: lo fija cada empresa en sus niveles de
-- escalada. Mientras la empresa no tenga al menos un nivel con minutos cargados, el relevo no
-- cuenta como configurado, y la base no deja asignar turnos de guardia.
--
-- Se reemplaza la función que contesta si el relevo está configurado, con la misma firma y los
-- mismos permisos, para que además pida ese nivel.

CREATE OR REPLACE FUNCTION interno.relevo_configurado(p_prestadora uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE((
    SELECT relevo_confirmado_at IS NOT NULL
      FROM configuracion_escalada_coordinador
     WHERE prestadora_id = p_prestadora
  ), false)
  AND EXISTS (
    SELECT 1
      FROM configuracion_escalada_relevo
     WHERE prestadora_id = p_prestadora
       AND minutos_demora > 0
  );
$function$;

-- Los minutos de un nivel, si están, son un número entero de minutos dentro de un día.
ALTER TABLE configuracion_escalada_relevo
  DROP CONSTRAINT IF EXISTS minutos_demora_dentro_de_un_dia;
ALTER TABLE configuracion_escalada_relevo
  ADD CONSTRAINT minutos_demora_dentro_de_un_dia
  CHECK (minutos_demora IS NULL OR (minutos_demora BETWEEN 1 AND 1440));

NOTIFY pgrst, 'reload schema';
