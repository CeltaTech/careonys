-- El Asistente que cubre un turno de guardia en lugar de su titular es el suplente, no el relevo.
-- El relevo es quien llega a hacer el turno siguiente y recibe la guardia de quien sale. Cinco
-- avisos de la convocatoria y un mensaje de error llamaban «relevo» al suplente.
-- Se corrigen los textos de fábrica; los textos propios de cada Prestadora no se tocan.

UPDATE public.mensajes_del_sistema
   SET i18n = '{"es-AR": "El turno de guardia por el que se le consultó ya no necesita suplente. Gracias por su respuesta.", "en": "The guard shift you were asked about no longer needs a substitute. Thank you for your response.", "pt-BR": "O turno de plantão sobre o qual foi consultado já não precisa de substituto. Obrigado pela resposta."}'::jsonb
 WHERE clave = 'relevo_cerrado.cuerpo' AND prestadora_id IS NULL;

UPDATE public.mensajes_del_sistema
   SET i18n = '{"es-AR": "Un suplente puede cubrir el turno de guardia", "en": "A substitute can cover the guard shift", "pt-BR": "Um substituto pode cobrir o turno de plantão"}'::jsonb
 WHERE clave = 'relevo_disponible.asunto' AND prestadora_id IS NULL;

UPDATE public.mensajes_del_sistema
   SET i18n = '{"es-AR": "{{nombre}} puede cubrir el turno de guardia del {{fecha}}, de {{horaInicio}} a {{horaFin}}, y llega en {{minutos}} minutos. Elija al suplente o descarte la respuesta desde el Panel.", "en": "{{nombre}} can cover the guard shift on {{fecha}}, from {{horaInicio}} to {{horaFin}}, and arrives in {{minutos}} minutes. Choose the substitute or discard the answer from the Panel.", "pt-BR": "{{nombre}} pode cobrir o turno de plantão de {{fecha}}, das {{horaInicio}} às {{horaFin}}, e chega em {{minutos}} minutos. Escolha o substituto ou descarte a resposta pelo Painel."}'::jsonb
 WHERE clave = 'relevo_disponible.texto' AND prestadora_id IS NULL;

UPDATE public.mensajes_del_sistema
   SET i18n = '{"es-AR": "{{nombre}} puede cubrir el turno de guardia del {{fecha}}, de {{horaInicio}} a {{horaFin}}. Elija al suplente o descarte la respuesta desde el Panel.", "en": "{{nombre}} can cover the guard shift on {{fecha}}, from {{horaInicio}} to {{horaFin}}. Choose the substitute or discard the answer from the Panel.", "pt-BR": "{{nombre}} pode cobrir o turno de plantão de {{fecha}}, das {{horaInicio}} às {{horaFin}}. Escolha o substituto ou descarte a resposta pelo Painel."}'::jsonb
 WHERE clave = 'relevo_disponible.texto_sin_minutos' AND prestadora_id IS NULL;

UPDATE public.mensajes_del_sistema
   SET i18n = '{"es-AR": "Suplente elegido en la convocatoria", "en": "Substitute chosen in the call-out", "pt-BR": "Substituto escolhido na convocação"}'::jsonb
 WHERE clave = 'relevo_elegido.motivo' AND prestadora_id IS NULL;

UPDATE public.mensajes_del_sistema
   SET i18n = '{"es-AR": "La administración todavía no confirmó la configuración de las suplencias, y hasta entonces no se pueden asignar turnos de guardia. Avísele a la administración.", "en": "The administration has not confirmed the substitute settings yet, and until then guard shifts cannot be assigned. Let the administration know.", "pt-BR": "A administração ainda não confirmou a configuração da substituição e, até lá, não é possível atribuir turnos de plantão. Avise a administração."}'::jsonb
 WHERE clave = 'turnos_guardia.error.relevo_sin_configurar' AND prestadora_id IS NULL;

NOTIFY pgrst, 'reload schema';
