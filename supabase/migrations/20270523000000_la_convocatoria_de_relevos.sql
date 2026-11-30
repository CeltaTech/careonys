-- La convocatoria de relevos cuando el relevo no llega.
--
-- El trabajo sin persona arma la lista de candidatos de todo el Padrón y pregunta, de a uno o a
-- todos juntos, según configuró la Prestadora. Para ordenar esa lista lee cuántas veces atendió
-- cada Asistente a los Pacientes del Servicio y la configuración del cálculo de candidatos, siempre
-- de a una Prestadora por vez: la política resuelve la Prestadora con la función de la base, nunca
-- con un valor que llegue en el pedido.
--
-- Y los textos de los avisos, en los tres idiomas. El aviso al Asistente lleva sólo la fecha, el
-- horario y la zona del turno de guardia: nunca nada del Paciente.

BEGIN;

GRANT EXECUTE ON FUNCTION public.asistentes_que_atendieron_a_pacientes(uuid[]) TO trabajo_sin_persona;

GRANT SELECT ON public.configuracion_calculo_candidatos TO trabajo_sin_persona;

CREATE POLICY el_trabajo_lee_configuracion_calculo_candidatos ON public.configuracion_calculo_candidatos
  FOR SELECT TO trabajo_sin_persona
  USING ((prestadora_id = interno.prestadora_actual()));

INSERT INTO public.mensajes_del_sistema (clave, i18n, admite_texto_propio, activo) VALUES
  ('consulta_de_relevo.titulo', '{"es-AR": "Turno de guardia para cubrir", "en": "Guard shift to cover", "pt-BR": "Turno de plantão para cobrir"}'::jsonb, true, true),
  ('consulta_de_relevo.cuerpo', '{"es-AR": "Hay un turno de guardia sin cubrir el {{fecha}}, de {{horaInicio}} a {{horaFin}}, en {{zona}}. ¿Puede tomarlo? Responda desde la aplicación.", "en": "There is an uncovered guard shift on {{fecha}}, from {{horaInicio}} to {{horaFin}}, in {{zona}}. Can you take it? Reply from the app.", "pt-BR": "Há um turno de plantão sem cobertura em {{fecha}}, das {{horaInicio}} às {{horaFin}}, em {{zona}}. Pode assumi-lo? Responda pelo aplicativo."}'::jsonb, true, true),
  ('consulta_de_relevo.cuerpo_sin_zona', '{"es-AR": "Hay un turno de guardia sin cubrir el {{fecha}}, de {{horaInicio}} a {{horaFin}}. ¿Puede tomarlo? Responda desde la aplicación.", "en": "There is an uncovered guard shift on {{fecha}}, from {{horaInicio}} to {{horaFin}}. Can you take it? Reply from the app.", "pt-BR": "Há um turno de plantão sem cobertura em {{fecha}}, das {{horaInicio}} às {{horaFin}}. Pode assumi-lo? Responda pelo aplicativo."}'::jsonb, true, true),
  ('relevo_cerrado.titulo', '{"es-AR": "Turno de guardia cubierto", "en": "Guard shift covered", "pt-BR": "Turno de plantão coberto"}'::jsonb, true, true),
  ('relevo_cerrado.cuerpo', '{"es-AR": "El turno de guardia por el que se le consultó ya no necesita relevo. Gracias por su respuesta.", "en": "The guard shift you were asked about no longer needs relief. Thank you for your response.", "pt-BR": "O turno de plantão sobre o qual foi consultado já não precisa de rendição. Obrigado pela resposta."}'::jsonb, true, true),
  ('titular_no_vaya.titulo', '{"es-AR": "No se presente al turno de guardia", "en": "Do not go to the guard shift", "pt-BR": "Não compareça ao turno de plantão"}'::jsonb, true, true),
  ('titular_no_vaya.cuerpo', '{"es-AR": "El turno de guardia del {{fecha}}, de {{horaInicio}} a {{horaFin}}, ya lo cubre otra persona. No se presente.", "en": "The guard shift on {{fecha}}, from {{horaInicio}} to {{horaFin}}, is now covered by someone else. Do not go.", "pt-BR": "O turno de plantão de {{fecha}}, das {{horaInicio}} às {{horaFin}}, já está coberto por outra pessoa. Não compareça."}'::jsonb, true, true),
  ('relevo_elegido.titulo', '{"es-AR": "Turno de guardia asignado", "en": "Guard shift assigned", "pt-BR": "Turno de plantão atribuído"}'::jsonb, true, true),
  ('relevo_elegido.cuerpo', '{"es-AR": "Usted cubre el turno de guardia del {{fecha}}, de {{horaInicio}} a {{horaFin}}. Revise los datos en la aplicación.", "en": "You are covering the guard shift on {{fecha}}, from {{horaInicio}} to {{horaFin}}. Check the details in the app.", "pt-BR": "Você cobre o turno de plantão de {{fecha}}, das {{horaInicio}} às {{horaFin}}. Confira os dados no aplicativo."}'::jsonb, true, true),
  ('relevo_elegido.motivo', '{"es-AR": "Relevo elegido en la convocatoria", "en": "Relief chosen in the call-out", "pt-BR": "Rendição escolhida na convocação"}'::jsonb, false, true),
  ('relevo_disponible.asunto', '{"es-AR": "Un relevo puede cubrir el turno de guardia", "en": "A relief can cover the guard shift", "pt-BR": "Uma rendição pode cobrir o turno de plantão"}'::jsonb, true, true),
  ('relevo_disponible.texto', '{"es-AR": "{{nombre}} puede cubrir el turno de guardia del {{fecha}}, de {{horaInicio}} a {{horaFin}}, y llega en {{minutos}} minutos. Elija el relevo o descarte la respuesta desde el Panel.", "en": "{{nombre}} can cover the guard shift on {{fecha}}, from {{horaInicio}} to {{horaFin}}, and arrives in {{minutos}} minutes. Choose the relief or discard the answer from the Panel.", "pt-BR": "{{nombre}} pode cobrir o turno de plantão de {{fecha}}, das {{horaInicio}} às {{horaFin}}, e chega em {{minutos}} minutos. Escolha a rendição ou descarte a resposta pelo Painel."}'::jsonb, true, true),
  ('relevo_disponible.texto_sin_minutos', '{"es-AR": "{{nombre}} puede cubrir el turno de guardia del {{fecha}}, de {{horaInicio}} a {{horaFin}}. Elija el relevo o descarte la respuesta desde el Panel.", "en": "{{nombre}} can cover the guard shift on {{fecha}}, from {{horaInicio}} to {{horaFin}}. Choose the relief or discard the answer from the Panel.", "pt-BR": "{{nombre}} pode cobrir o turno de plantão de {{fecha}}, das {{horaInicio}} às {{horaFin}}. Escolha a rendição ou descarte a resposta pelo Painel."}'::jsonb, true, true),
  ('relevo_sin_nadie.asunto', '{"es-AR": "Nadie aceptó cubrir el turno de guardia", "en": "Nobody accepted the guard shift", "pt-BR": "Ninguém aceitou cobrir o turno de plantão"}'::jsonb, true, true),
  ('relevo_sin_nadie.texto', '{"es-AR": "La convocatoria del turno de guardia del {{fecha}}, de {{horaInicio}} a {{horaFin}}, llegó al final de la lista y nadie aceptó. Convoque a otras personas desde el Panel.", "en": "The call-out for the guard shift on {{fecha}}, from {{horaInicio}} to {{horaFin}}, reached the end of the list and nobody accepted. Call out other people from the Panel.", "pt-BR": "A convocação do turno de plantão de {{fecha}}, das {{horaInicio}} às {{horaFin}}, chegou ao fim da lista e ninguém aceitou. Convoque outras pessoas pelo Painel."}'::jsonb, true, true);

COMMIT;

NOTIFY pgrst, 'reload schema';
