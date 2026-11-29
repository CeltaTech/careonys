-- Quien acepta que el Paciente quede solo se elige de Contactos.
--
-- Hasta acá el permiso guardaba el nombre de esa persona tal como se lo tecleaba. Un nombre
-- tecleado crea una persona que no existe: no se cruza con la de Contactos, y quien firmó no
-- puede ver lo que firmó. Ahora el permiso guarda cuál persona de Contactos es, de la misma
-- Prestadora, física y con documento, como el familiar que se queda.
--
-- La tabla no tiene ninguna fila en producción, así que la columna del nombre tecleado se quita
-- sin pasar nada a la nueva.

BEGIN;

ALTER TABLE public.consentimientos_paciente_solo
  DROP CONSTRAINT IF EXISTS consentimientos_paciente_solo_con_nombre;

ALTER TABLE public.consentimientos_paciente_solo
  DROP COLUMN quien_consintio;

ALTER TABLE public.consentimientos_paciente_solo
  ADD COLUMN persona_id uuid NOT NULL;

ALTER TABLE public.consentimientos_paciente_solo
  ADD CONSTRAINT consentimientos_paciente_solo_persona_de_la_misma_prestadora
  FOREIGN KEY (persona_id, prestadora_id) REFERENCES public.personas (id, prestadora_id);

CREATE INDEX consentimientos_paciente_solo_por_persona
  ON public.consentimientos_paciente_solo USING btree (persona_id);

COMMENT ON COLUMN public.consentimientos_paciente_solo.persona_id IS
  'La persona de Contactos que aceptó que el Paciente quedara solo. Es siempre una persona física con documento, de la misma Prestadora.';

-- Quien acepta es una persona física: una obra social no habla por teléfono con el Coordinador.
CREATE FUNCTION interno.quien_consiente_es_una_persona_fisica()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path TO ''
AS $$
DECLARE
  v_clase text;
BEGIN
  SELECT pe.clase INTO v_clase
    FROM public.personas pe
   WHERE pe.id = NEW.persona_id;

  -- Falla cerrado: sin la persona a la vista, o con una que no es física, no se guarda.
  IF v_clase IS DISTINCT FROM 'fisica' THEN
    RAISE EXCEPTION 'quien_consiente_es_una_persona' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION interno.quien_consiente_es_una_persona_fisica() OWNER TO postgres;
REVOKE ALL ON FUNCTION interno.quien_consiente_es_una_persona_fisica() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER quien_consiente_es_una_persona_fisica
  BEFORE INSERT OR UPDATE OF persona_id ON public.consentimientos_paciente_solo
  FOR EACH ROW EXECUTE FUNCTION interno.quien_consiente_es_una_persona_fisica();

CREATE TRIGGER la_persona_del_rol_tiene_documento_consentimiento_paciente_solo
  BEFORE INSERT OR UPDATE OF persona_id ON public.consentimientos_paciente_solo
  FOR EACH ROW EXECUTE FUNCTION interno.la_persona_del_rol_tiene_documento('persona_id');

-- La función cambia de firma: recibe la persona en lugar del nombre.
DROP FUNCTION public.permitir_que_el_paciente_quede_solo(uuid, uuid, text, text, timestamp with time zone, timestamp with time zone, text, boolean);

CREATE FUNCTION public.permitir_que_el_paciente_quede_solo(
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
  IF v_prestadora IS NULL OR v_yo IS NULL
     OR NOT interno.es_personal_de_la_prestadora()
     OR NOT (interno.es_superadmin()
             OR interno.es_admin_prestadora()
             OR interno.coordina_el_servicio_del_turno_guardia(p_turno_guardia)) THEN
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

COMMENT ON FUNCTION public.permitir_que_el_paciente_quede_solo(uuid, uuid, uuid, text, timestamp with time zone, timestamp with time zone, text, boolean) IS 'Guarda el permiso del Cliente para que el Paciente quede solo, con la persona de Contactos que lo aceptó, y cierra en la misma operación el turno de guardia del Asistente que se fue. Sólo el Administrador o el Coordinador de ese Servicio.';

COMMIT;

NOTIFY pgrst, 'reload schema';
