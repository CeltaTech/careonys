-- La postulación de quien no alcanza la edad mínima para trabajar se rechaza con su aviso, y la
-- administración carga la dirección de videollamada en Configuración, en Reclutamiento. La edad sale
-- de escalas_legales, que ya existe.

BEGIN;

INSERT INTO public.mensajes_del_sistema (clave, i18n, admite_texto_propio, activo) VALUES
  ('postulacion_publica.edad_minima_no_alcanzada', '{"es-AR": "La edad mínima para trabajar es de {{edad}} años. Revise la fecha de nacimiento.", "en": "The minimum working age is {{edad}} years. Check the date of birth.", "pt-BR": "A idade mínima para trabalhar é de {{edad}} anos. Revise a data de nascimento."}'::jsonb, true, true);

-- La fila de la Prestadora la escribe el trabajo de esa Prestadora, columna por columna. La política
-- que lo acota a su propia fila ya existe.
GRANT UPDATE (videollamada_base_url) ON TABLE public.prestadoras TO trabajo_sin_persona;

NOTIFY pgrst, 'reload schema';

COMMIT;
