-- Textos de los avisos y correos que no cumplían las reglas de redacción del glosario:
-- «alerta temprana» se dice «alerta de posible ausencia»; «convocatoria», «búsqueda de reemplazo»;
-- para un dato que falta se nombra el dato («Falta el apellido.»); un botón se nombra con «elija»
-- y su texto; «solicitar» se dice «pedir».

UPDATE public.mensajes_del_sistema AS m
   SET i18n = m.i18n || v.textos
  FROM (VALUES
    ('alerta_temprana_respaldo.demora', jsonb_build_object(
      'es-AR', 'La alerta de posible ausencia sigue sin resolver hace {{minutos}} minutos.',
      'en',    'The possible absence alert has been unresolved for {{minutos}} minutes.',
      'pt-BR', 'O alerta de possível ausência continua sem resolver há {{minutos}} minutos.')),
    ('alerta_temprana_respaldo.demora_uno', jsonb_build_object(
      'es-AR', 'La alerta de posible ausencia sigue sin resolver hace {{minutos}} minuto.',
      'en',    'The possible absence alert has been unresolved for {{minutos}} minute.',
      'pt-BR', 'O alerta de possível ausência continua sem resolver há {{minutos}} minuto.')),
    ('apoderado.falta.nombre', jsonb_build_object(
      'es-AR', 'Falta el nombre.', 'en', 'The first name is missing.', 'pt-BR', 'Falta o nome.')),
    ('apoderado.falta.apellido', jsonb_build_object(
      'es-AR', 'Falta el apellido.', 'en', 'The last name is missing.', 'pt-BR', 'Falta o sobrenome.')),
    ('apoderado.falta.cuil', jsonb_build_object(
      'es-AR', 'Falta el CUIL.', 'en', 'The CUIL is missing.', 'pt-BR', 'Falta o CUIL.')),
    ('apoderado.falta.motivo', jsonb_build_object(
      'es-AR', 'Falta el motivo.', 'en', 'The reason is missing.', 'pt-BR', 'Falta o motivo.')),
    ('recuperacion_clave.cuerpo', jsonb_build_object(
      'es-AR', 'Llegó un pedido para cambiar la contraseña de su cuenta. Para crear una nueva, elija Restablecer contraseña.',
      'en',    'A request came in to change your account password. To create a new one, choose Reset password.',
      'pt-BR', 'Chegou um pedido para alterar a senha da sua conta. Para criar uma nova, escolha Redefinir senha.')),
    ('recuperacion_clave.pie_de_aviso', jsonb_build_object(
      'es-AR', 'El enlace es de un solo uso y vence en {{horas}} horas. Si usted no pidió el cambio, ignore este mensaje.',
      'en',    'The link can be used once and expires in {{horas}} hours. If you did not ask for the change, ignore this message.',
      'pt-BR', 'O link é de uso único e vence em {{horas}} horas. Se você não pediu a alteração, ignore esta mensagem.')),
    ('relevo_sin_nadie.texto', jsonb_build_object(
      'es-AR', 'La búsqueda de reemplazo del turno de guardia del {{fecha}}, de {{horaInicio}} a {{horaFin}}, llegó al final de la lista y nadie aceptó. Busque a otras personas desde el Panel.',
      'en',    'The replacement search for the guard shift on {{fecha}}, from {{horaInicio}} to {{horaFin}}, reached the end of the list and nobody accepted. Look for other people from the Panel.',
      'pt-BR', 'A busca de substituição do turno de plantão de {{fecha}}, das {{horaInicio}} às {{horaFin}}, chegou ao fim da lista e ninguém aceitou. Procure outras pessoas pelo Painel.')),
    ('relevo_elegido.motivo', jsonb_build_object(
      'es-AR', 'Reemplazo elegido en la búsqueda de reemplazo',
      'en',    'Replacement chosen in the replacement search',
      'pt-BR', 'Substituição escolhida na busca de substituição'))
  ) AS v(clave, textos)
 WHERE m.clave = v.clave;

NOTIFY pgrst, 'reload schema';
