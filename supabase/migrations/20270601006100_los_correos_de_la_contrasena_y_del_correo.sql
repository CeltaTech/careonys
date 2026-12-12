-- Correos de recuperar la contraseña y de cambio de correo, con el texto que escribió el
-- Desarrollador (planilla de revisión de textos, pestaña «Correos y avisos»). Cambia sólo el
-- castellano de los textos de fábrica; si falta alguna clave, la migración entera se deshace.

BEGIN;

CREATE TEMP TABLE textos_nuevos (clave text PRIMARY KEY, texto text NOT NULL) ON COMMIT DROP;

INSERT INTO textos_nuevos (clave, texto) VALUES
  ('recuperacion_clave.asunto', 'Recupere su contraseña'),
  ('recuperacion_clave.cuerpo', 'Recibimos una solicitud para cambiar la contraseña de su cuenta. Haga click en el botón para crear una nueva.'),
  ('recuperacion_clave.boton', 'Restablecer contraseña'),
  ('recuperacion_clave.pie_de_aviso', 'El enlace es de un solo uso y vence en {{horas}} horas. Si Ud. no solicitó el cambio, ignore este mensaje.'),
  ('email_cambiado.asunto', 'Se cambió el correo de su cuenta'),
  ('email_cambiado.texto', 'El correo electrónico asociado a su cuenta fue actualizado. Si usted no solicitó este cambio, avise de inmediato.');

DO $$
DECLARE
  faltan text;
BEGIN
  SELECT string_agg(n.clave, ', ') INTO faltan
    FROM textos_nuevos n
   WHERE NOT EXISTS (
     SELECT 1 FROM public.mensajes_del_sistema m WHERE m.clave = n.clave AND m.prestadora_id IS NULL);
  IF faltan IS NOT NULL THEN
    RAISE EXCEPTION 'No se encontraron estos mensajes de fábrica: %', faltan;
  END IF;
END $$;

UPDATE public.mensajes_del_sistema m
   SET i18n = jsonb_set(m.i18n, '{es-AR}', to_jsonb(n.texto))
  FROM textos_nuevos n
 WHERE m.clave = n.clave
   AND m.prestadora_id IS NULL;

COMMIT;

NOTIFY pgrst, 'reload schema';
