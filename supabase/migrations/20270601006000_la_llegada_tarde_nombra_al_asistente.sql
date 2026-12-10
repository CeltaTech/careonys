-- La alerta de llegada tarde calculada por el sistema nombra al Asistente y a los Pacientes
-- (decisión del Desarrollador, planilla de revisión de textos). El backend ya le pasa los dos datos.
-- Cambia sólo el castellano del texto de fábrica; si no se encuentra, la migración se deshace.

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.mensajes_del_sistema
     WHERE clave = 'origen_de_alerta.calculo_llegada_tardia' AND prestadora_id IS NULL) THEN
    RAISE EXCEPTION 'No se encontró el mensaje de fábrica origen_de_alerta.calculo_llegada_tardia';
  END IF;
END $$;

UPDATE public.mensajes_del_sistema
   SET i18n = jsonb_set(i18n, '{es-AR}',
         to_jsonb('{{nombre}} llegaría tarde a la guardia de {{pacientes}} según la hora estimada'::text))
 WHERE clave = 'origen_de_alerta.calculo_llegada_tardia'
   AND prestadora_id IS NULL;

COMMIT;

NOTIFY pgrst, 'reload schema';
