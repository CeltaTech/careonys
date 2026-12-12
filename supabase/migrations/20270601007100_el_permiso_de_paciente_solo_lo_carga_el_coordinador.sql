-- El permiso para que el Paciente quede solo lo carga sólo el Coordinador.
--
-- La regla: cada vez que el Paciente queda solo hace falta el permiso explícito del Coordinador,
-- y ese permiso cierra el turno. Lo carga sólo el Coordinador, en el registro de consentimientos,
-- con fecha de vencimiento. Hasta acá lo cargaban también la administración y el superadmin.
--
-- Quién puede cargarlo se decide en un solo lugar, que usan la función que lo carga y la política
-- de la tabla: una cuenta con rol de Coordinador que coordina el Servicio de ese turno de guardia
-- (él, o quien lo cubre en su ausencia). Ni la administración ni el superadmin, entre con permiso
-- de acceso o sin él, porque ninguno de los dos es Coordinador.
--
-- Leerlo no cambia: la administración, el superadmin y el Coordinador lo siguen viendo como hasta
-- ahora.

BEGIN;

-- El único lugar donde se decide quién carga el permiso. Corre con los permisos de quien consulta:
-- sólo llama a funciones que ya existen y no lee ninguna tabla por su cuenta. La política la llama,
-- así que `authenticated` conserva el permiso de ejecutarla.
CREATE FUNCTION interno.carga_el_permiso_de_paciente_solo(p_turno_guardia uuid)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY INVOKER
  SET search_path TO ''
AS $$
  SELECT p_turno_guardia IS NOT NULL
     AND interno.usuario_de_la_sesion() IS NOT NULL
     AND interno.prestadora_actual() IS NOT NULL
     AND interno.es_coordinador()
     AND interno.coordina_el_servicio_del_turno_guardia(p_turno_guardia);
$$;

ALTER FUNCTION interno.carga_el_permiso_de_paciente_solo(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION interno.carga_el_permiso_de_paciente_solo(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION interno.carga_el_permiso_de_paciente_solo(uuid) TO authenticated, service_role;

COMMENT ON FUNCTION interno.carga_el_permiso_de_paciente_solo(uuid) IS
  'Si quien inició sesión puede cargar el permiso para que el Paciente quede solo en ese turno de guardia: sólo una cuenta con rol de Coordinador que coordina su Servicio. La usan la política de alta de la tabla y la función que carga el permiso.';

-- La política de alta: además de pasar por la función, quien carga tiene que ser Coordinador, y la
-- fila queda a su nombre.
DROP POLICY quien_coordina_carga_consentimientos_paciente_solo ON public.consentimientos_paciente_solo;

CREATE POLICY el_coordinador_carga_consentimientos_paciente_solo
  ON public.consentimientos_paciente_solo
  FOR INSERT
  TO authenticated
  WITH CHECK (
    prestadora_id = interno.prestadora_actual()
    AND COALESCE(current_setting('careonys.cierre_por_la_funcion', true), '') = 'si'
    AND registrado_por = interno.usuario_de_la_sesion()
    AND interno.carga_el_permiso_de_paciente_solo(turno_guardia_id)
  );

-- La función que carga el permiso y cierra el turno: misma firma, mismo trabajo; cambia sólo quién
-- puede llamarla.
CREATE OR REPLACE FUNCTION public.permitir_que_el_paciente_quede_solo(
  p_turno_guardia uuid,
  p_paciente uuid,
  p_persona uuid,
  p_medio text,
  p_desde timestamp with time zone,
  p_hasta timestamp with time zone,
  p_nota text,
  p_reporte_atrasado boolean
)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path TO 'public', 'interno'
AS $$
DECLARE
  v_prestadora uuid := interno.prestadora_actual();
  v_yo uuid := interno.usuario_de_la_sesion();
  v_motivo uuid;
  v_checkin timestamp with time zone;
  v_id uuid;
BEGIN
  -- Falla cerrado: sin Prestadora, sin sesión o sin ser el Coordinador de ese Servicio, no se carga.
  IF v_prestadora IS NULL OR v_yo IS NULL
     OR NOT COALESCE(interno.carga_el_permiso_de_paciente_solo(p_turno_guardia), false) THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;

  SELECT m.id INTO v_motivo
    FROM motivos_cierre_turno_guardia m
   WHERE m.prestadora_id = v_prestadora
     AND m.clave = 'paciente_solo_con_permiso'
     AND m.activo;
  IF v_motivo IS NULL THEN
    RAISE EXCEPTION 'motivo_de_salida_inexistente' USING ERRCODE = 'P0001';
  END IF;

  SELECT g.checkin_at INTO v_checkin
    FROM turnos_guardia g
   WHERE g.id = p_turno_guardia
     AND g.prestadora_id = v_prestadora;

  PERFORM set_config('careonys.cierre_por_la_funcion', 'si', true);
  INSERT INTO consentimientos_paciente_solo
    (prestadora_id, turno_guardia_id, paciente_id, persona_id, medio, desde_at, hasta_at, registrado_por, nota)
  VALUES
    (v_prestadora, p_turno_guardia, p_paciente, p_persona, p_medio, p_desde, p_hasta, v_yo,
     NULLIF(btrim(COALESCE(p_nota, '')), ''))
  RETURNING id INTO v_id;

  -- El turno de guardia se cierra a la hora desde la que el Paciente quedó solo, que no puede
  -- ser antes de la llegada del Asistente ni después de este momento.
  PERFORM interno.cerrar_el_turno_guardia(
    p_turno_guardia,
    GREATEST(COALESCE(v_checkin, '-infinity'::timestamptz), LEAST(p_desde, now())),
    p_reporte_atrasado, v_motivo, NULL, NULL, NULL, NULL, true
  );

  RETURN v_id;
END;
$$;

ALTER FUNCTION public.permitir_que_el_paciente_quede_solo(uuid, uuid, uuid, text, timestamp with time zone, timestamp with time zone, text, boolean) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.permitir_que_el_paciente_quede_solo(uuid, uuid, uuid, text, timestamp with time zone, timestamp with time zone, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.permitir_que_el_paciente_quede_solo(uuid, uuid, uuid, text, timestamp with time zone, timestamp with time zone, text, boolean) TO authenticated, service_role;

COMMENT ON FUNCTION public.permitir_que_el_paciente_quede_solo(uuid, uuid, uuid, text, timestamp with time zone, timestamp with time zone, text, boolean) IS 'Guarda el permiso para que el Paciente quede solo, con la persona de Contactos que lo aceptó y su vencimiento, y cierra en la misma operación el turno de guardia del Asistente que se fue. Sólo el Coordinador de ese Servicio.';

COMMIT;

NOTIFY pgrst, 'reload schema';
