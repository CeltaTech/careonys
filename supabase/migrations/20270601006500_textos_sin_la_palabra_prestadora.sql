-- La palabra «Prestadora» no aparece en ninguna pantalla ni mensaje que lea una persona. Cuando
-- el contexto pide nombrar a la empresa, se usa su nombre. Estos dos textos de fábrica la
-- nombraban sin necesidad: el aviso telefónico lo registra la coordinación, y el aviso de
-- vencimiento de un derecho dice que llegó la solicitud. Si falta alguna clave, la migración
-- entera se deshace.

BEGIN;

CREATE TEMP TABLE textos_nuevos (clave text, idioma text, texto text NOT NULL, PRIMARY KEY (clave, idioma)) ON COMMIT DROP;

INSERT INTO textos_nuevos (clave, idioma, texto) VALUES
  ('origen_de_alerta.aviso_telefonico', 'es-AR', 'aviso telefónico registrado por la coordinación'),
  ('origen_de_alerta.aviso_telefonico', 'en', 'phone call logged by coordination'),
  ('origen_de_alerta.aviso_telefonico', 'pt-BR', 'aviso por telefone registrado pela coordenação'),
  ('derechos_de_la_persona.aviso_de_vencimiento.texto', 'es-AR',
   'El {{recibida}} llegó una solicitud de {{derecho}}. El plazo para responderla vence el {{fecha}}. Respóndala desde el Panel antes de esa fecha.');

DO $$
DECLARE
  faltan text;
BEGIN
  SELECT string_agg(DISTINCT n.clave, ', ') INTO faltan
    FROM textos_nuevos n
   WHERE NOT EXISTS (
     SELECT 1 FROM public.mensajes_del_sistema m WHERE m.clave = n.clave AND m.prestadora_id IS NULL);
  IF faltan IS NOT NULL THEN
    RAISE EXCEPTION 'No se encontraron estos mensajes de fábrica: %', faltan;
  END IF;
END $$;

UPDATE public.mensajes_del_sistema m
   SET i18n = jsonb_set(m.i18n, ARRAY[n.idioma], to_jsonb(n.texto))
  FROM textos_nuevos n
 WHERE m.clave = n.clave
   AND m.prestadora_id IS NULL;

COMMIT;

NOTIFY pgrst, 'reload schema';
