-- Las notificaciones de salud al Cliente llevan lo que detectó la revisión. Cuando no hay nada
-- que mostrar, salen sólo con el título: se borran las frases de reemplazo que remitían a la
-- aplicación (decisión del Desarrollador). El sistema ya no las usa.

BEGIN;

DELETE FROM public.mensajes_del_sistema
 WHERE clave IN ('alerta_ia_cliente.cuerpo_amarilla', 'alerta_ia_cliente.cuerpo_roja');

COMMIT;

NOTIFY pgrst, 'reload schema';
