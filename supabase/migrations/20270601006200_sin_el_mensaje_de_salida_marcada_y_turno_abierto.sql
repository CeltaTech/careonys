-- Se borran los textos «el Asistente marcó la salida y el turno sigue sin cerrar», de rutina y
-- grave (decisión del Desarrollador). Ese caso no puede pasar: la salida sólo se marca con la
-- función de cierre, que deja el turno de guardia cerrado en el mismo momento. Se borran el de
-- fábrica y, si alguna Prestadora escribió el suyo, también: el sistema ya no los usa.

BEGIN;

DELETE FROM public.mensajes_del_sistema
 WHERE clave IN ('turno_guardia_sin_cerrar.salida_marcada', 'turno_guardia_sin_cerrar_grave.salida_marcada');

COMMIT;

NOTIFY pgrst, 'reload schema';
