-- Los borrados de historias clínicas se vuelven a aplicar solos.
--
-- Un respaldo se hace antes de un borrado y no se edita después. Si se vuelve a poner en la base,
-- trae de vuelta la historia clínica que la administración ya había borrado. El registro de los
-- borrados no viaja en los respaldos, así que sigue sabiendo qué se borró y hasta cuándo.
--
-- Hasta ahora, después de restaurar, una persona tenía que correr a mano
-- interno.reaplicar_borrados_de_historia_clinica para cada Prestadora. Ahora lo corre un trabajo
-- automático del backend, cada hora y de a una Prestadora por vez, con la cuenta del trabajo de esa
-- sola Prestadora. Si no volvió nada, no borra nada y no anota nada. Si volvió algo, lo borra otra
-- vez y lo anota en el registro de actividad, con cuántos renglones.
--
-- Además, la reaplicación toma el mismo candado por Paciente que el borrado desde el Panel: las dos
-- no se cruzan sobre la misma historia.

-- La acción que anota el trabajo. La hace el sistema, sin persona.
INSERT INTO public.catalogo_acciones_registradas (accion, grupo, orden, la_hace_el_sistema)
SELECT 'borrado_de_historia_clinica_reaplicado', 'borrado_de_datos',
       (SELECT max(orden) FROM public.catalogo_acciones_registradas) + 1, true
 WHERE NOT EXISTS (SELECT 1 FROM public.catalogo_acciones_registradas
                    WHERE accion = 'borrado_de_historia_clinica_reaplicado');

CREATE OR REPLACE FUNCTION interno.reaplicar_borrados_de_historia_clinica(p_prestadora uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
DECLARE
  b         record;
  v_cuantos integer := 0;
BEGIN
  FOR b IN
    SELECT d.paciente_id, max(d.hasta) AS hasta
      FROM interno.borrados_de_historia_clinica d
     WHERE d.prestadora_id = p_prestadora
     GROUP BY d.paciente_id
     ORDER BY d.paciente_id
  LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended('historia_clinica:' || b.paciente_id::text, 0));
    v_cuantos := v_cuantos + interno.vaciar_historia_clinica(p_prestadora, b.paciente_id, b.hasta);
  END LOOP;
  RETURN v_cuantos;
END;
$$;

REVOKE ALL ON FUNCTION interno.reaplicar_borrados_de_historia_clinica(uuid) FROM PUBLIC, anon, authenticated;

-- La que llama el trabajo automático. Sólo la cuenta del trabajo, y sólo en su Prestadora.
CREATE OR REPLACE FUNCTION public.reaplicar_borrados_de_historia_clinica()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
DECLARE
  v_prest   uuid := interno.prestadora_actual();
  v_cuantos integer;
BEGIN
  IF v_prest IS NULL OR COALESCE(auth.jwt() ->> 'role', '') <> 'trabajo_sin_persona' THEN
    RAISE EXCEPTION 'sin_permiso_para_reaplicar_los_borrados' USING ERRCODE = '42501';
  END IF;

  v_cuantos := interno.reaplicar_borrados_de_historia_clinica(v_prest);

  IF v_cuantos > 0 THEN
    INSERT INTO registro_actividad (prestadora_id, usuario_id, accion, tabla_afectada, registro_id, detalle)
    VALUES (v_prest, NULL, 'borrado_de_historia_clinica_reaplicado', 'pacientes', NULL,
            jsonb_build_object('renglones', v_cuantos));
  END IF;
  RETURN v_cuantos;
END;
$$;

REVOKE ALL ON FUNCTION public.reaplicar_borrados_de_historia_clinica() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reaplicar_borrados_de_historia_clinica() TO trabajo_sin_persona;

NOTIFY pgrst, 'reload schema';
