-- Restos de la búsqueda de reemplazos vieja, que ya no existe.
--
-- La búsqueda automática de quién cubre un turno de guardia la hace hoy la convocatoria de
-- reemplazos. La búsqueda anterior dejó dos cosas que ya no usa nadie:
--
--   1. Una columna en los pedidos de relevo donde anotaba cuándo había salido a buscar. Ningún
--      programa, función, vista ni política la lee ni la escribe, y no tiene ningún dato cargado.
--   2. Los textos de fábrica del mensaje que mandaba al salir a buscar. Ese mensaje ya no se arma
--      en ningún lado, y ninguna Prestadora escribió un texto propio para él.
--
-- Quedan como están las columnas de la configuración que sigue usando la convocatoria: el
-- interruptor que la enciende y los minutos que espera antes de arrancar.

BEGIN;

ALTER TABLE public.incidentes_relevo DROP COLUMN IF EXISTS fase_automatica_notificada_at;

DELETE FROM public.mensajes_del_sistema
 WHERE prestadora_id IS NULL
   AND clave LIKE 'incidente\_relevo\_fase\_automatica.%';

COMMIT;

NOTIFY pgrst, 'reload schema';
