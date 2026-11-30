-- La configuración de la Prestadora la tocan sólo el Administrador y quien él delegue. Estas dos
-- frases las ve también el Coordinador, que no entra a Configuración: en vez de mandarlo ahí, le
-- dicen que le avise a la administración. Se corrige sólo el texto de fábrica; el texto propio
-- que haya escrito una Prestadora no se toca.

UPDATE public.mensajes_del_sistema
   SET i18n = '{"es-AR": "No se puede registrar esta alerta porque está apagada en la configuración. Avísele a la administración.", "en": "This alert cannot be recorded because it is turned off in the settings. Let the administration know.", "pt-BR": "Não é possível registrar este alerta porque ele está desativado na configuração. Avise a administração."}'::jsonb
 WHERE clave = 'alertas_tempranas.error.alerta_apagada' AND prestadora_id IS NULL;

UPDATE public.mensajes_del_sistema
   SET i18n = '{"es-AR": "La administración todavía no confirmó la configuración del relevo, y hasta entonces no se pueden asignar turnos de guardia. Avísele a la administración.", "en": "The administration has not confirmed the replacement settings yet, and until then guard shifts cannot be assigned. Let the administration know.", "pt-BR": "A administração ainda não confirmou a configuração da substituição e, até lá, não é possível atribuir turnos de plantão. Avise a administração."}'::jsonb
 WHERE clave = 'turnos_guardia.error.relevo_sin_configurar' AND prestadora_id IS NULL;

NOTIFY pgrst, 'reload schema';
