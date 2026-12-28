-- El mensaje que recibe el Asistente cuando el turno por el que se le consultó ya no necesita
-- suplente dice sólo el hecho. Se cambia el texto de fábrica; el que una Prestadora haya escrito
-- por su cuenta no se toca.
UPDATE public.mensajes_del_sistema
SET i18n = '{"es-AR": "El turno de guardia por el que se le consultó ya no necesita suplente.", "en": "The guard shift you were asked about no longer needs a substitute.", "pt-BR": "O turno de plantão sobre o qual foi consultado já não precisa de substituto."}'::jsonb
WHERE clave = 'relevo_cerrado.cuerpo'
  AND prestadora_id IS NULL;

NOTIFY pgrst, 'reload schema';
