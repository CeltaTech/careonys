-- En una emergencia, cualquier Coordinador puede actuar a los 15 minutos, salvo que la Prestadora
-- elija otro plazo. Las que tienen 45 lo recibieron al crearse la columna: ninguna lo eligió.

BEGIN;

ALTER TABLE public.configuracion_escalada_coordinador
  ALTER COLUMN minutos_cualquier_coordinador_en_emergencia SET DEFAULT 15;

UPDATE public.configuracion_escalada_coordinador
   SET minutos_cualquier_coordinador_en_emergencia = 15
 WHERE minutos_cualquier_coordinador_en_emergencia = 45;

NOTIFY pgrst, 'reload schema';

COMMIT;
