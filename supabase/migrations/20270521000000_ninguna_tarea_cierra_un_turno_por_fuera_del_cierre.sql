-- Ningún camino de la aplicación cierra un turno de guardia por fuera de la función del cierre.
--
-- Hasta acá el control frenaba sólo a quien tiene una sesión de persona. Las tareas automáticas
-- del backend, que trabajan con la cuenta del trabajo sin persona, y cualquier función que corra
-- con los permisos de su dueño podían escribir el cierre directo en la tabla. Ahora lo frena para
-- todo lo que llega por la aplicación, sea cual sea la cuenta.
--
-- Quedan afuera sólo dos casos:
--   * la función del cierre, que enciende su bandera mientras escribe;
--   * el trabajo de mantenimiento que se conecta directo a la base con la cuenta dueña —las
--     migraciones y las correcciones a mano—, que no entra por la aplicación. Todo lo que la
--     aplicación pide llega con la sesión de la puerta de la API, y ésa nunca queda afuera, aunque
--     una función cambie la cuenta con la que corre.
--
-- La única tarea automática que escribía directo era la que completa el turno cuando llega un
-- Reporte Diario atrasado. Pasa a hacerlo una función propia, que comprueba en la base que ya no
-- falte el reporte de ningún Paciente antes de escribir.

CREATE OR REPLACE FUNCTION interno.el_cierre_pasa_por_la_funcion()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF COALESCE(current_setting('careonys.cierre_por_la_funcion', true), '') = 'si'
     OR (session_user <> 'authenticator' AND current_user IN ('postgres', 'supabase_admin')) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.checkout_at IS NOT NULL OR NEW.checkout_lat IS NOT NULL OR NEW.checkout_lng IS NOT NULL
       OR NEW.estado IN ('completada', 'salida_sin_reporte')
       OR NEW.cerrada_at IS NOT NULL OR NEW.cerrada_origen IS NOT NULL
       OR NEW.cerrada_por IS NOT NULL OR NEW.cerrada_motivo IS NOT NULL
       OR NEW.cerrada_motivo_id IS NOT NULL
       OR NEW.salio_sin_reporte OR NEW.factura_espera_el_reporte
       OR NEW.reporte_llego_at IS NOT NULL THEN
      RAISE EXCEPTION 'el_cierre_pasa_por_la_funcion' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF (NEW.checkout_at, NEW.checkout_lat, NEW.checkout_lng,
      NEW.cerrada_at, NEW.cerrada_origen, NEW.cerrada_por, NEW.cerrada_motivo, NEW.cerrada_motivo_id,
      NEW.salio_sin_reporte, NEW.factura_espera_el_reporte, NEW.reporte_llego_at)
     IS DISTINCT FROM
     (OLD.checkout_at, OLD.checkout_lat, OLD.checkout_lng,
      OLD.cerrada_at, OLD.cerrada_origen, OLD.cerrada_por, OLD.cerrada_motivo, OLD.cerrada_motivo_id,
      OLD.salio_sin_reporte, OLD.factura_espera_el_reporte, OLD.reporte_llego_at)
     OR (NEW.estado IN ('completada', 'salida_sin_reporte') AND NEW.estado IS DISTINCT FROM OLD.estado) THEN
    RAISE EXCEPTION 'el_cierre_pasa_por_la_funcion' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

-- Llegó el Reporte Diario atrasado: si ya no falta el de ningún Paciente, el turno de guardia
-- pasa de «Salida sin Reporte Diario» a completado, conserva la hora de salida y anota cuándo
-- llegó el reporte. Devuelve verdadero si lo completó.
--
-- Corre con los permisos de quien la llama, en la Prestadora que ese llamado tiene abierta. Sin
-- Prestadora no hace nada.
CREATE OR REPLACE FUNCTION public.completar_el_turno_guardia_con_el_reporte(p_turno_guardia uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO 'public', 'interno'
AS $function$
DECLARE
  v_prestadora uuid := interno.prestadora_actual();
  v_completado uuid;
BEGIN
  IF v_prestadora IS NULL OR p_turno_guardia IS NULL THEN
    RETURN false;
  END IF;

  IF interno.el_reporte_esta_atrasado(p_turno_guardia) THEN
    RETURN false;
  END IF;

  PERFORM set_config('careonys.cierre_por_la_funcion', 'si', true);
  UPDATE turnos_guardia
     SET estado = 'completada',
         reporte_llego_at = now()
   WHERE id = p_turno_guardia
     AND prestadora_id = v_prestadora
     AND estado = 'salida_sin_reporte'
  RETURNING id INTO v_completado;
  PERFORM set_config('careonys.cierre_por_la_funcion', '', true);

  RETURN v_completado IS NOT NULL;
END;
$function$;

ALTER FUNCTION public.completar_el_turno_guardia_con_el_reporte(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.completar_el_turno_guardia_con_el_reporte(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.completar_el_turno_guardia_con_el_reporte(uuid) TO trabajo_sin_persona;

NOTIFY pgrst, 'reload schema';
