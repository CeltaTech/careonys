-- Dos avisos del formulario de postulación no cumplían las reglas de redacción:
-- el de demasiados envíos hablaba en primera persona («Recibimos»), y el del dato
-- obligatorio decía «este campo es obligatorio» en inglés y en portugués.
-- Se corrigen los textos de fábrica; los textos propios de cada Prestadora no se tocan.

UPDATE public.mensajes_del_sistema
   SET i18n = '{"es-AR": "Llegaron demasiados envíos desde esta conexión. Intente nuevamente más tarde.", "en": "Too many submissions arrived from this connection. Try again later.", "pt-BR": "Chegaram envios demais desta conexão. Tente novamente mais tarde."}'::jsonb
 WHERE clave = 'postulacion_publica.demasiados_pedidos' AND prestadora_id IS NULL;

UPDATE public.mensajes_del_sistema
   SET i18n = '{"es-AR": "Complete este dato.", "en": "Enter this information.", "pt-BR": "Preencha este dado."}'::jsonb
 WHERE clave = 'postulacion_publica.falta_un_dato_obligatorio' AND prestadora_id IS NULL;

NOTIFY pgrst, 'reload schema';
