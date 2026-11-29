-- El control que exige que quien acepta que el Paciente quede solo sea una persona física tiene que
-- poder ver a esa persona aunque quien carga el permiso no la vea en Contactos.
--
-- Un Coordinador sólo ve en Contactos a las personas de sus Servicios. Con el control corriendo con
-- los permisos de quien carga, la persona elegida quedaba fuera de su vista, el control no la
-- encontraba y rechazaba el permiso aunque la persona fuera física.
--
-- El control ahora corre con los permisos de su dueño, igual que el que exige el documento. No abre
-- nada: sólo lee la clase de la persona ya elegida, y la clave foránea de la tabla ya exige que esa
-- persona sea de la misma Prestadora que el permiso.

CREATE OR REPLACE FUNCTION interno.quien_consiente_es_una_persona_fisica()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
AS $$
DECLARE
  v_clase text;
BEGIN
  SELECT pe.clase INTO v_clase
    FROM public.personas pe
   WHERE pe.id = NEW.persona_id
     AND pe.prestadora_id = NEW.prestadora_id;

  -- Falla cerrado: sin la persona, o con una que no es física, no se guarda.
  IF v_clase IS DISTINCT FROM 'fisica' THEN
    RAISE EXCEPTION 'quien_consiente_es_una_persona' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION interno.quien_consiente_es_una_persona_fisica() OWNER TO postgres;
REVOKE ALL ON FUNCTION interno.quien_consiente_es_una_persona_fisica() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
