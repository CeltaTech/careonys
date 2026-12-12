-- El relevo se configura sin valores de fábrica.
--
-- Qué cambia:
--
-- 1. Cuatro tiempos dejan de tener un valor puesto por el sistema: los minutos antes de avisar al
--    Coordinador de respaldo, los minutos antes de la búsqueda automática, cada cuántos minutos se
--    repite el aviso de una emergencia y los minutos de anticipación con que el Asistente confirma
--    que va al turno. Cada Prestadora nueva los empieza vacíos y los decide ella. Las Prestadoras
--    que ya existen conservan lo que tienen guardado: esta migración no cambia ningún dato.
--
-- 2. Para confirmar el relevo ahora también tienen que estar cargados los minutos antes de avisar
--    al Coordinador de respaldo, los minutos de anticipación de la confirmación del Asistente y,
--    cuando la búsqueda automática está encendida y espera a que el Coordinador no actúe, los
--    minutos de esa espera. Los dos plazos del aviso al Cliente siguen admitiendo cero. Ningún
--    dato obligatorio puede quedar vacío.
--
-- 3. Sin el relevo confirmado no se le asigna ningún turno de guardia a nadie, por ningún camino:
--    ni al pedir la asignación ni al crear la asignación pendiente que el Asistente después acepta.
--    Hasta ahora el freno actuaba recién cuando el Asistente aceptaba.
--
-- Corre entera o no corre.

-- 1. Sin valores de fábrica. Tampoco pueden seguir siendo obligatorios: la siembra de cada
--    Prestadora nueva crea la fila sin ningún valor, y una columna obligatoria sin valor de
--    fábrica la haría fallar.
ALTER TABLE public.configuracion_escalada_coordinador
  ALTER COLUMN minutos_antes_backup DROP DEFAULT,
  ALTER COLUMN minutos_antes_backup DROP NOT NULL,
  ALTER COLUMN minutos_antes_fase_automatica DROP DEFAULT,
  ALTER COLUMN minutos_antes_fase_automatica DROP NOT NULL,
  ALTER COLUMN minutos_insistencia_emergencia DROP DEFAULT,
  ALTER COLUMN minutos_insistencia_emergencia DROP NOT NULL,
  ALTER COLUMN minutos_confirmacion_previa DROP DEFAULT,
  ALTER COLUMN minutos_confirmacion_previa DROP NOT NULL;

-- 2. Lo que hace falta para confirmar el relevo.
ALTER TABLE public.configuracion_escalada_coordinador
  DROP CONSTRAINT configuracion_relevo_confirmada_completa;

ALTER TABLE public.configuracion_escalada_coordinador
  ADD CONSTRAINT configuracion_relevo_confirmada_completa CHECK (
    relevo_confirmado_at IS NULL OR (
      coordinador_backup_id IS NOT NULL
      AND minutos_antes_backup IS NOT NULL
      AND convocatoria_modo IS NOT NULL
      AND orden_de_llamado IS NOT NULL
      AND (convocatoria_modo <> 'de_a_uno' OR convocatoria_minutos_por_persona IS NOT NULL)
      AND (NOT fase_automatica_activa OR convocatoria_arranque IS NOT NULL)
      AND (NOT fase_automatica_activa OR convocatoria_arranque IS DISTINCT FROM 'si_no_actua'
           OR minutos_antes_fase_automatica IS NOT NULL)
      AND minutos_confirmacion_previa IS NOT NULL
      AND minutos_aviso_cliente_no_vino IS NOT NULL
      AND minutos_aviso_cliente_se_fue IS NOT NULL
    )
  );

-- 3a. La asignación pendiente también exige el relevo confirmado. Es el mismo freno que ya tiene
--     el turno de guardia, así que cubre todo camino que cree una: la asignación de a uno, la de
--     una serie de turnos y la de los turnos que se repiten.
DROP TRIGGER IF EXISTS asignar_exige_el_relevo_configurado ON public.asignaciones_de_turno_guardia;
CREATE TRIGGER asignar_exige_el_relevo_configurado
  BEFORE INSERT OR UPDATE OF asistente_id ON public.asignaciones_de_turno_guardia
  FOR EACH ROW EXECUTE FUNCTION interno.asignar_exige_el_relevo_configurado();

-- 3b. Al pedir la asignación, el freno actúa antes de revisar nada más, con su propio motivo.
CREATE OR REPLACE FUNCTION public.asignar_turno_guardia(p_turno_guardia_id uuid, p_asistente_id uuid, p_motivo_excepcion text DEFAULT NULL::text, p_fuera_de_la_sugerencia boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'interno'
AS $function$
DECLARE
  v_prestadora uuid := interno.prestadora_actual();
  v_turno_guardia    public.turnos_guardia;
  v_pendiente  public.asignaciones_de_turno_guardia;
  v_anterior   uuid;
  v_nueva      uuid;
BEGIN
  IF v_prestadora IS NULL THEN
    RAISE EXCEPTION 'turno_guardia_no_encontrado';
  END IF;

  -- Primero la asignación pendiente y después el turno: es el mismo orden en que los toma
  -- `aceptar_asignacion`, así las dos nunca se esperan una a la otra.
  SELECT * INTO v_pendiente
    FROM asignaciones_de_turno_guardia
   WHERE turno_guardia_id = p_turno_guardia_id
     AND prestadora_id = v_prestadora
     AND estado = 'sin_responder'
   FOR UPDATE;

  SELECT * INTO v_turno_guardia
    FROM turnos_guardia
   WHERE id = p_turno_guardia_id
     AND prestadora_id = v_prestadora
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'turno_guardia_no_encontrado';
  END IF;

  IF v_turno_guardia.estado <> 'programada' THEN
    RAISE EXCEPTION 'turno_guardia_no_se_asigna' USING ERRCODE = '23514';
  END IF;

  -- Sin el relevo confirmado no se le asigna el turno a nadie. Quitarle el turno a quien lo tiene
  -- sí se puede: deja el turno vacante y no depende de cómo se busca el reemplazo.
  IF p_asistente_id IS NOT NULL AND NOT interno.relevo_configurado(v_prestadora) THEN
    RAISE EXCEPTION 'relevo_sin_configurar' USING ERRCODE = '42501';
  END IF;

  -- Lo que ya está como se pide no se toca: ni se retira ni se vuelve a avisar.
  IF p_asistente_id IS NOT NULL AND v_pendiente.asistente_id = p_asistente_id THEN
    RETURN jsonb_build_object('sin_cambios', true);
  END IF;
  IF p_asistente_id IS NULL AND v_pendiente.id IS NULL AND v_turno_guardia.asistente_id IS NULL THEN
    RETURN jsonb_build_object('sin_cambios', true);
  END IF;

  v_anterior := COALESCE(v_turno_guardia.asistente_id, v_pendiente.asistente_anterior_id);

  -- Las mismas paredes que pone la base cuando el turno pasa a ser de alguien, puestas ahora,
  -- para que el Coordinador se entere al asignar y no el Asistente al aceptar.
  IF p_asistente_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM asistentes a WHERE a.id = p_asistente_id AND a.prestadora_id = v_prestadora) THEN
      RAISE EXCEPTION 'asistente_no_encontrado';
    END IF;

    -- El Coordinador asigna sólo a los Asistentes de su zona. Lo frenaría igual la política de
    -- la asignación, pero con un error que no dice qué pasó.
    IF EXISTS (SELECT 1 FROM usuarios u WHERE u.id = interno.usuario_de_la_sesion() AND u.rol = 'coordinador')
       AND NOT interno.coordinador_alcanza_asistente(p_asistente_id) THEN
      RAISE EXCEPTION 'asistente_no_encontrado';
    END IF;

    PERFORM interno.excepcion_por_documentos(
      v_prestadora,
      v_turno_guardia.id,
      p_asistente_id,
      interno.documentos_que_bloquean(
        p_asistente_id,
        interno.dia_en_que_termina_turno_guardia(v_turno_guardia.fecha, v_turno_guardia.hora_inicio, v_turno_guardia.hora_fin, v_turno_guardia.dias_hasta_el_fin),
        v_turno_guardia.paciente_id,
        v_turno_guardia.servicio_id
      ),
      p_motivo_excepcion
    );

    IF v_turno_guardia.canal_modalidad IS NOT NULL
       AND NOT interno.asistente_trabaja_en_modalidad(p_asistente_id, v_turno_guardia.canal_modalidad) THEN
      RAISE EXCEPTION 'modalidad_bloquea:%:', v_turno_guardia.canal_modalidad USING ERRCODE = '23514';
    END IF;
  END IF;

  IF v_pendiente.id IS NOT NULL THEN
    UPDATE asignaciones_de_turno_guardia SET estado = 'retirada' WHERE id = v_pendiente.id;
  END IF;

  IF v_turno_guardia.asistente_id IS NOT NULL THEN
    UPDATE turnos_guardia SET asistente_id = NULL WHERE id = v_turno_guardia.id;
  END IF;

  IF p_asistente_id IS NOT NULL THEN
    INSERT INTO asignaciones_de_turno_guardia (prestadora_id, turno_guardia_id, asistente_id, asistente_anterior_id, fuera_de_la_sugerencia)
    VALUES (v_prestadora, v_turno_guardia.id, p_asistente_id, v_anterior, COALESCE(p_fuera_de_la_sugerencia, false))
    RETURNING id INTO v_nueva;
  END IF;

  -- Alguien perdió el turno: la alarma se abre ya. Si había una abierta, sigue la misma.
  IF v_turno_guardia.asistente_id IS NOT NULL OR v_pendiente.id IS NOT NULL THEN
    INSERT INTO incidentes_turno_guardia_sin_cubrir (prestadora_id, turno_guardia_id)
    VALUES (v_prestadora, v_turno_guardia.id)
    ON CONFLICT (turno_guardia_id) WHERE resuelto_at IS NULL DO NOTHING;
  END IF;

  RETURN jsonb_build_object(
    'sin_cambios', false,
    'asignacion_id', v_nueva,
    'titular_retirado', v_turno_guardia.asistente_id,
    'pendiente_retirado', v_pendiente.asistente_id,
    'asistente_anterior_id', v_anterior
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.asignar_turno_guardia(uuid, uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.asignar_turno_guardia(uuid, uuid, text, boolean) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
