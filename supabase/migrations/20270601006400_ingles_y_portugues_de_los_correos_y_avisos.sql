-- Inglés y portugués de los correos y avisos que se corrigieron en castellano en la revisión de
-- textos: dicen lo mismo que el castellano. Sólo los de fábrica; si falta alguna clave, la
-- migración entera se deshace.

BEGIN;

CREATE TEMP TABLE traducciones (clave text PRIMARY KEY, en text NOT NULL, pt text NOT NULL) ON COMMIT DROP;

INSERT INTO traducciones (clave, en, pt) VALUES
  ('alerta_temprana_sin_resolver.asunto', 'Possible absence not handled', 'Possível ausência sem atender'),
  ('incidente_relevo_fase_automatica.asunto', 'Replacement search under way', 'Busca de substituto em andamento'),
  ('incidente_turno_guardia_sin_cubrir.asunto', 'Uncovered shift: starts soon', 'Turno sem cobertura: começa em breve'),
  ('incidente_turno_guardia_sin_cubrir.asunto_ya_empezo', 'Uncovered shift: already started', 'Turno sem cobertura: já começou'),
  ('turno_sin_cubrir.cuerpo', 'The shift for {{pacientes}} on {{fecha}}, from {{horaInicio}} to {{horaFin}}, is uncovered.', 'O turno de {{pacientes}} em {{fecha}}, das {{horaInicio}} às {{horaFin}}, está sem cobertura.'),
  ('comun.a_cargo', 'Assigned to {{asistente}}. It should have ended {{atraso}} ago.', 'A cargo de {{asistente}}. Devia ter terminado há {{atraso}}.'),
  ('origen_de_alerta.aviso_telefonico', 'phone notice', 'aviso por telefone'),
  ('origen_de_alerta.calculo_llegada_tardia', '{{nombre}} would arrive late to the shift for {{pacientes}} according to the estimated time', '{{nombre}} chegaria atrasado ao plantão de {{pacientes}} segundo o horário estimado'),
  ('turnos_guardia.error.relevo_sin_configurar', 'Replacements and substitutes not set up.', 'Substituições e suplências não configuradas.'),
  ('apoderado.quitar_aviso', 'Remove the authorization?', 'Remover a autorização?'),
  ('documento_para_firmar.enviar', 'Send by email', 'Enviar por e-mail'),
  ('documento_para_firmar.enviado', 'Sent', 'Enviado'),
  ('entrada_desde_equipo_nuevo.asunto', 'Sign-in from a new device', 'Acesso de um dispositivo novo'),
  ('entrada_desde_equipo_nuevo.texto', '{{nombre}}: if this was not you, change your password and sign out on every device.', '{{nombre}}: se não foi você, troque a senha e encerre a sessão em todos os dispositivos.'),
  ('clave_recuperada.asunto', 'Password change confirmation', 'Confirmação de alteração de senha'),
  ('clave_recuperada.texto', '{{nombre}}, the password on your account was changed. If you did not do this, report it right away.', '{{nombre}}, a senha da sua conta foi alterada. Se você não fez isso, avise imediatamente.'),
  ('recuperacion_clave.asunto', 'Recover your password', 'Recupere sua senha'),
  ('recuperacion_clave.cuerpo', 'A request came in to change your account password. Use the button to create a new one.', 'Recebemos um pedido para alterar a senha da sua conta. Use o botão para criar uma nova.'),
  ('recuperacion_clave.boton', 'Reset password', 'Redefinir senha'),
  ('recuperacion_clave.pie_de_aviso', 'The link can be used once and expires in {{horas}} hours. If you did not request the change, ignore this message.', 'O link é de uso único e vence em {{horas}} horas. Se você não pediu a alteração, ignore esta mensagem.'),
  ('email_cambiado.asunto', 'The email on your account was changed', 'O e-mail da sua conta foi alterado'),
  ('email_cambiado.texto', 'The email address linked to your account was updated. If you did not request this change, report it right away.', 'O e-mail associado à sua conta foi atualizado. Se você não pediu esta alteração, avise imediatamente.');

DO $$
DECLARE
  faltan text;
BEGIN
  SELECT string_agg(n.clave, ', ') INTO faltan
    FROM traducciones n
   WHERE NOT EXISTS (
     SELECT 1 FROM public.mensajes_del_sistema m WHERE m.clave = n.clave AND m.prestadora_id IS NULL);
  IF faltan IS NOT NULL THEN
    RAISE EXCEPTION 'No se encontraron estos mensajes de fábrica: %', faltan;
  END IF;
END $$;

UPDATE public.mensajes_del_sistema m
   SET i18n = jsonb_set(jsonb_set(m.i18n, '{en}', to_jsonb(n.en)), '{pt-BR}', to_jsonb(n.pt))
  FROM traducciones n
 WHERE m.clave = n.clave
   AND m.prestadora_id IS NULL;

COMMIT;

NOTIFY pgrst, 'reload schema';
