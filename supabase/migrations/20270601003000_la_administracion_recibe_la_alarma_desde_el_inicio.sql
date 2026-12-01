-- =============================================================================================
-- La administración recibe la alarma desde el inicio
-- =============================================================================================
--
-- La administración de la Prestadora se entera de una alarma junto con la primera: el aviso le
-- sale en el mismo momento en que empieza la insistencia a quien coordina, una sola vez, por
-- correo y al teléfono. No tiene un minuto que se configure ni se puede apagar, así que la
-- configuración de la escalada no guarda ningún minuto para ese aviso.
--
-- El asunto de ese aviso no dice minutos, porque sale en el minuto cero. Por eso tampoco tiene una
-- forma en singular.
--
-- El aviso a todos los Coordinadores sigue saliendo en el minuto que configura la Prestadora.

ALTER TABLE public.configuracion_escalada_coordinador
  DROP COLUMN minutos_antes_administracion;

-- ---------------------------------------------------------------------------------------------
-- El asunto del aviso a la administración
-- ---------------------------------------------------------------------------------------------
-- La fila cambia sólo si todavía dice el texto de origen.

UPDATE public.mensajes_del_sistema
   SET i18n = '{"es-AR": "Sin resolver: aviso a la administración", "en": "Unresolved: notice to management", "pt-BR": "Sem resolver: aviso à administração"}'::jsonb
 WHERE clave = 'escalada_a_la_administracion.asunto'
   AND i18n = '{"es-AR": "Sin resolver hace {{minutos}} minutos: pasa a la administración", "en": "Unresolved for {{minutos}} minutes: passed to management", "pt-BR": "Sem resolver há {{minutos}} minutos: passa à administração"}'::jsonb;

DELETE FROM public.mensajes_del_sistema
 WHERE prestadora_id IS NULL AND clave = 'escalada_a_la_administracion.asunto_uno';

NOTIFY pgrst, 'reload schema';
