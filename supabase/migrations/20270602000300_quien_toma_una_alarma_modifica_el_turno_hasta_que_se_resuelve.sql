-- Un turno de guardia asignado lo modifican el Administrador, el Coordinador del Servicio, su
-- suplente mientras dura la suplencia, y quien haya tomado una emergencia o una urgencia de ese
-- turno, únicamente hasta que se resuelve.
--
-- Hasta acá, quien tomaba una alarma podía modificar el turno mientras durara la toma, aunque la
-- alarma ya estuviera resuelta. Ver el turno sigue como estaba: dura lo que dura la toma, porque
-- después de resolver todavía sale el mensaje a los Asistentes.

BEGIN;

-- Cuáles de estas alarmas siguen sin resolver. Es el único lugar que lo decide.
CREATE OR REPLACE FUNCTION interno.alarmas_sin_resolver(p_tipo text, p_referencias uuid[]) RETURNS uuid[]
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'interno'
    AS $$
DECLARE
  v_abiertas uuid[];
BEGIN
  IF p_tipo = 'alerta_temprana_turno_guardia' THEN
    SELECT array_agg(x.id) INTO v_abiertas FROM alertas_tempranas_turno_guardia x
     WHERE x.id = ANY (p_referencias) AND x.resuelto_at IS NULL;
  ELSIF p_tipo = 'incidente_relevo' THEN
    SELECT array_agg(x.id) INTO v_abiertas FROM incidentes_relevo x
     WHERE x.id = ANY (p_referencias)
       AND (x.resuelto_at IS NULL
            OR (x.titular_llego_at IS NOT NULL AND x.titular_decision IS NULL));
  ELSIF p_tipo = 'incidente_turno_guardia_sin_cubrir' THEN
    SELECT array_agg(x.id) INTO v_abiertas FROM incidentes_turno_guardia_sin_cubrir x
     WHERE x.id = ANY (p_referencias) AND x.resuelto_at IS NULL;
  ELSIF p_tipo = 'emergencia_turno_guardia' THEN
    SELECT array_agg(x.id) INTO v_abiertas FROM emergencias_turno_guardia x
     WHERE x.id = ANY (p_referencias) AND x.atendida_at IS NULL;
  ELSIF p_tipo = 'turno_guardia_sin_cerrar' THEN
    SELECT array_agg(x.id) INTO v_abiertas FROM turnos_guardia x
     WHERE x.id = ANY (p_referencias) AND x.estado = 'activa';
  ELSIF p_tipo = 'egreso_sin_relevo' THEN
    SELECT array_agg(x.id) INTO v_abiertas FROM egresos_sin_relevo x
     WHERE x.id = ANY (p_referencias) AND x.atendido_at IS NULL;
  END IF;
  RETURN coalesce(v_abiertas, '{}');
END;
$$;

CREATE OR REPLACE FUNCTION interno.alarmas_a_la_vista_del_coordinador(p_tipo text) RETURNS uuid[]
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'interno'
    AS $$
DECLARE
  v_prestadora uuid := interno.prestadora_actual();
  v_llegaron uuid[];
BEGIN
  IF v_prestadora IS NULL OR NOT interno.es_coordinador() THEN
    RETURN '{}';
  END IF;

  SELECT coalesce(array_agg(e.referencia_id), '{}') INTO v_llegaron
    FROM escalones_de_alarma_avisados e
   WHERE e.prestadora_id = v_prestadora
     AND e.tipo = p_tipo
     AND e.escalon = 'todos_los_coordinadores';

  RETURN interno.alarmas_sin_resolver(p_tipo, v_llegaron) || interno.alarmas_que_tengo_tomadas(p_tipo);
END;
$$;

-- Los turnos que puede modificar quien inició sesión por haber tomado una alarma sin resolver.
CREATE OR REPLACE FUNCTION interno.turnos_guardia_que_modifico_por_una_alarma() RETURNS uuid[]
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'interno'
    AS $$
DECLARE
  v_tipo text;
  v_turnos_guardia uuid[] := '{}';
  v_referencias uuid[];
BEGIN
  IF NOT interno.es_coordinador() THEN
    RETURN '{}';
  END IF;
  FOREACH v_tipo IN ARRAY ARRAY['alerta_temprana_turno_guardia', 'incidente_relevo', 'turno_guardia_sin_cerrar',
                                'incidente_turno_guardia_sin_cubrir', 'emergencia_turno_guardia', 'egreso_sin_relevo'] LOOP
    v_referencias := interno.alarmas_sin_resolver(v_tipo, interno.alarmas_que_tengo_tomadas(v_tipo));
    IF cardinality(v_referencias) > 0 THEN
      v_turnos_guardia := v_turnos_guardia || ARRAY(SELECT interno.turnos_guardia_de_las_alarmas(v_tipo, v_referencias));
    END IF;
  END LOOP;
  RETURN v_turnos_guardia;
END;
$$;

REVOKE ALL ON FUNCTION interno.alarmas_sin_resolver(text, uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION interno.turnos_guardia_que_modifico_por_una_alarma() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION interno.turnos_guardia_que_modifico_por_una_alarma() TO authenticated;

ALTER POLICY coordinador_resuelve_el_turno_guardia_de_una_alarma_que_tomo ON public.turnos_guardia
  USING (prestadora_id = interno.prestadora_actual()
         AND id = ANY ((SELECT interno.turnos_guardia_que_modifico_por_una_alarma())::uuid[]))
  WITH CHECK (prestadora_id = interno.prestadora_actual());

NOTIFY pgrst, 'reload schema';

COMMIT;
