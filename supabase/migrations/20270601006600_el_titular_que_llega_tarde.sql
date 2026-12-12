-- El titular que llega tarde cuando el reemplazo ya está elegido.
--
-- Tres casos, tal como los fija el plan en «El Paciente nunca queda solo»:
--
-- 1. El titular no avisó la demora y aparece cuando el reemplazo ya está elegido, en camino o ya
--    trabajando: marca su llegada y decide el Coordinador quién se queda. La alarma vuelve a sonar.
-- 2. El titular avisó la demora y llega antes que el reemplazo: el turno es de quien llega primero.
--    Si el reemplazo ya había llegado, el turno es del reemplazo y no hay nada que decidir.
-- 3. Se queda el titular y el reemplazo todavía no había llegado: el reemplazo recibe la
--    cancelación y, si la empresa la encendió, una compensación en su resumen de pago.
--
-- Si se queda el titular y el reemplazo ya estaba trabajando, el reemplazo entrega la guardia al
-- titular: su turno de guardia se cierra en ese momento y el titular sigue en otro turno de la
-- misma guardia hasta la hora de fin. El turno del titular guarda de qué turno salió, para que al
-- Cliente se le cobre una sola guardia.

-- ---------------------------------------------------------------------------------------------
-- La alarma del relevo recuerda quién era el titular, cuándo llegó y qué se decidió.
-- ---------------------------------------------------------------------------------------------

ALTER TABLE public.incidentes_relevo
  ADD COLUMN titular_asistente_id   uuid REFERENCES public.asistentes(id),
  ADD COLUMN titular_llego_at       timestamptz,
  ADD COLUMN titular_llego_lat      double precision,
  ADD COLUMN titular_llego_lng      double precision,
  ADD COLUMN titular_decision       text,
  ADD COLUMN titular_decidido_at    timestamptz,
  ADD COLUMN titular_decidido_por   uuid REFERENCES public.usuarios(id),
  ADD COLUMN reemplazo_cancelado_at timestamptz,
  ADD CONSTRAINT incidentes_relevo_titular_decision_conocida
    CHECK (titular_decision IS NULL OR titular_decision IN ('titular', 'reemplazo')),
  ADD CONSTRAINT incidentes_relevo_decision_con_llegada
    CHECK (titular_decision IS NULL OR titular_decidido_at IS NOT NULL);

-- Las alarmas ya resueltas con un reemplazo: el titular es quien tenía el turno antes de la
-- primera reasignación.
UPDATE public.incidentes_relevo i
   SET titular_asistente_id = a.asistente_anterior_id
  FROM (
    SELECT DISTINCT ON (r.turno_guardia_id) r.turno_guardia_id, r.asistente_anterior_id
      FROM public.auditoria_reasignaciones_por_emergencia r
     ORDER BY r.turno_guardia_id, r.created_at
  ) a
 WHERE a.turno_guardia_id = i.turno_guardia_entrante_id
   AND i.titular_asistente_id IS NULL;

-- Las demás: el titular es quien tiene hoy el turno entrante.
UPDATE public.incidentes_relevo i
   SET titular_asistente_id = g.asistente_id
  FROM public.turnos_guardia g
 WHERE g.id = i.turno_guardia_entrante_id
   AND i.titular_asistente_id IS NULL;

CREATE INDEX incidentes_relevo_decision_pendiente
  ON public.incidentes_relevo (prestadora_id)
  WHERE titular_llego_at IS NOT NULL AND titular_decision IS NULL;

CREATE INDEX incidentes_relevo_reemplazo_cancelado
  ON public.incidentes_relevo (prestadora_id, elegido_asistente_id, reemplazo_cancelado_at)
  WHERE reemplazo_cancelado_at IS NOT NULL;

-- ---------------------------------------------------------------------------------------------
-- El turno que sigue el titular cuando el reemplazo ya estaba trabajando.
-- ---------------------------------------------------------------------------------------------

ALTER TABLE public.turnos_guardia
  ADD COLUMN turno_guardia_origen_id uuid REFERENCES public.turnos_guardia(id);

CREATE INDEX turnos_guardia_origen
  ON public.turnos_guardia (turno_guardia_origen_id)
  WHERE turno_guardia_origen_id IS NOT NULL;

-- ---------------------------------------------------------------------------------------------
-- La compensación al reemplazo cancelado: apagada hasta que la empresa la encienda.
-- ---------------------------------------------------------------------------------------------

ALTER TABLE public.configuracion_pago_asistentes
  ADD COLUMN compensar_reemplazo_cancelado_activa boolean NOT NULL DEFAULT false,
  ADD COLUMN compensar_reemplazo_cancelado_modo   text,
  ADD COLUMN compensar_reemplazo_cancelado_valor  numeric,
  ADD COLUMN compensar_reemplazo_cancelado_moneda text,
  ADD CONSTRAINT pago_compensar_reemplazo_cancelado_modo_conocido
    CHECK (compensar_reemplazo_cancelado_modo = ANY (ARRAY['suma_fija'::text, 'porcentaje'::text])),
  ADD CONSTRAINT pago_compensar_reemplazo_cancelado_encendida_completa
    CHECK ((NOT compensar_reemplazo_cancelado_activa)
           OR (compensar_reemplazo_cancelado_modo IS NOT NULL AND compensar_reemplazo_cancelado_valor IS NOT NULL)),
  ADD CONSTRAINT pago_compensar_reemplazo_cancelado_suma_fija_con_moneda
    CHECK ((compensar_reemplazo_cancelado_modo IS DISTINCT FROM 'suma_fija'::text)
           OR (compensar_reemplazo_cancelado_moneda IS NOT NULL)),
  ADD CONSTRAINT pago_compensar_reemplazo_cancelado_valor_razonable
    CHECK ((compensar_reemplazo_cancelado_valor >= (0)::numeric)
           AND ((compensar_reemplazo_cancelado_modo IS DISTINCT FROM 'porcentaje'::text)
                OR (compensar_reemplazo_cancelado_valor <= (100)::numeric)));

CREATE OR REPLACE FUNCTION interno.completar_moneda_de_la_suplencia()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF NEW.penalizar_titular_modo = 'suma_fija' THEN
    IF NEW.penalizar_titular_moneda IS NULL THEN
      NEW.penalizar_titular_moneda := interno.moneda_de_prestadora(NEW.prestadora_id);
    END IF;
  ELSE
    NEW.penalizar_titular_moneda := NULL;
  END IF;

  IF NEW.compensar_suplente_modo = 'suma_fija' THEN
    IF NEW.compensar_suplente_moneda IS NULL THEN
      NEW.compensar_suplente_moneda := interno.moneda_de_prestadora(NEW.prestadora_id);
    END IF;
  ELSE
    NEW.compensar_suplente_moneda := NULL;
  END IF;

  IF NEW.compensar_reemplazo_cancelado_modo = 'suma_fija' THEN
    IF NEW.compensar_reemplazo_cancelado_moneda IS NULL THEN
      NEW.compensar_reemplazo_cancelado_moneda := interno.moneda_de_prestadora(NEW.prestadora_id);
    END IF;
  ELSE
    NEW.compensar_reemplazo_cancelado_moneda := NULL;
  END IF;

  RETURN NEW;
END;
$function$;

-- ---------------------------------------------------------------------------------------------
-- El motivo con el que se cierra el turno del reemplazo cuando se queda el titular. Lo escribe
-- el sistema: nadie lo elige a mano.
-- ---------------------------------------------------------------------------------------------

INSERT INTO public.motivos_cierre_turno_guardia (prestadora_id, clave, pide_detalle, lo_escribe_el_sistema, orden)
SELECT p.id, 'relevado_por_el_titular', false, true, 60
  FROM public.prestadoras p
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.sembrar_configuracion_prestadora(p_prestadora_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tabla TEXT;
BEGIN
  IF NOT interno.le_corresponde(p_prestadora_id) THEN
    RAISE EXCEPTION 'sembrar_configuracion_prestadora: esa Prestadora no es la de quien llama';
  END IF;

  -- La fila de los datos de contacto, que ya no lleva el nombre: el de la Prestadora vive en
  -- `prestadoras.nombre_fantasia`, y uno solo.
  INSERT INTO configuracion_prestadora (prestadora_id)
  VALUES (p_prestadora_id)
  ON CONFLICT (prestadora_id) DO NOTHING;

  FOR v_tabla IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_constraint pk ON pk.conrelid = c.oid AND pk.contype = 'p'
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = pk.conkey[1]
    WHERE n.nspname = 'public'
      AND c.relkind = 'r'
      AND c.relname LIKE 'configuracion\_%'
      AND c.relname <> 'configuracion_prestadora'
      AND array_length(pk.conkey, 1) = 1
      AND a.attname = 'prestadora_id'
    ORDER BY c.relname
  LOOP
    BEGIN
      EXECUTE format(
        'INSERT INTO public.%I (prestadora_id) VALUES ($1) ON CONFLICT DO NOTHING',
        v_tabla
      ) USING p_prestadora_id;
    EXCEPTION WHEN not_null_violation THEN
      RAISE EXCEPTION
        'No se puede sembrar la configuración de la Prestadora: la tabla % tiene una columna obligatoria sin valor de arranque. Póngale un DEFAULT a esa columna, o sáquele la forma de una fila por Prestadora.',
        v_tabla;
    END;
  END LOOP;

  -- Los motivos de cierre con los que arranca. De acá en adelante la lista es de ella: los
  -- puede sacar, apagar, y agregar los suyos.
  INSERT INTO motivos_cierre_servicio (prestadora_id, clave, pide_detalle, orden)
  VALUES
    (p_prestadora_id, 'fin_demanda',           false, 10),
    (p_prestadora_id, 'fallecimiento',         false, 20),
    (p_prestadora_id, 'internacion',           false, 30),
    (p_prestadora_id, 'corte_de_pago',         false, 50),
    (p_prestadora_id, 'mudanza_fuera_de_zona', false, 60),
    (p_prestadora_id, 'otro',                  true,  99)
  ON CONFLICT DO NOTHING;

  -- Y las causas de sustitución, con el mismo criterio.
  INSERT INTO motivos_sustitucion_turno_guardia (prestadora_id, clave, pide_detalle, orden)
  VALUES
    (p_prestadora_id, 'emergencia', false, 10),
    (p_prestadora_id, 'otro',       true,  99)
  ON CONFLICT DO NOTHING;

  -- Y los motivos de los viáticos al cubrir un turno de guardia, con el mismo criterio.
  INSERT INTO motivos_viatico_turno_guardia (prestadora_id, clave, orden)
  VALUES
    (p_prestadora_id, 'traslado', 10),
    (p_prestadora_id, 'comida',   20)
  ON CONFLICT DO NOTHING;

  -- Y cómo puede terminar un turno que quedó sin nadie. Los dos primeros los escribe el motor
  -- cuando la base ya lo dice; los demás los elige quien coordina.
  INSERT INTO finales_turno_guardia_sin_cubrir
    (prestadora_id, clave, es_defecto_grave, pide_detalle, lo_escribe_el_sistema, orden)
  VALUES
    (p_prestadora_id, 'llego_un_relevo',               false, false, true,  10),
    (p_prestadora_id, 'ya_no_hacia_falta',             false, false, true,  20),
    (p_prestadora_id, 'lo_cubrio_la_coordinadora',     false, false, false, 30),
    (p_prestadora_id, 'se_extendio_el_turno_guardia',          false, false, false, 40),
    (p_prestadora_id, 'quedo_solo_con_consentimiento', true,  false, false, 50),
    (p_prestadora_id, 'no_fue_nadie',                  true,  false, false, 60),
    (p_prestadora_id, 'se_resolvio_de_otra_manera',    false, true,  false, 99)
  ON CONFLICT DO NOTHING;

  -- Y por qué se cierra un turno de guardia desde el Panel. El del Paciente solo y el del
  -- reemplazo relevado por el titular los escribe la base; los demás los elige quien cierra.
  INSERT INTO motivos_cierre_turno_guardia
    (prestadora_id, clave, pide_detalle, lo_escribe_el_sistema, orden)
  VALUES
    (p_prestadora_id, 'fallo_el_telefono_del_asistente',  false, false, 10),
    (p_prestadora_id, 'fallo_la_ubicacion_del_asistente', false, false, 20),
    (p_prestadora_id, 'lo_cubrio_el_coordinador',         false, false, 30),
    (p_prestadora_id, 'se_olvido_de_marcar_la_salida',    false, false, 40),
    (p_prestadora_id, 'paciente_solo_con_permiso',        false, true,  50),
    (p_prestadora_id, 'relevado_por_el_titular',          false, true,  60),
    (p_prestadora_id, 'otro',                             true,  false, 99)
  ON CONFLICT DO NOTHING;

  -- Y los motivos con los que se resuelve una postulación o una Guardia. La lista la arma
  -- `sembrar_motivos_resolucion`, que sigue siendo el punto único: acá se la llama, no se la copia.
  PERFORM sembrar_motivos_resolucion(p_prestadora_id);
END;
$function$;

-- ---------------------------------------------------------------------------------------------
-- Elegir el relevo anota quién era el titular.
-- ---------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.elegir_el_relevo(p_incidente uuid, p_asistente uuid DEFAULT NULL::uuid, p_mantener_titular boolean DEFAULT false, p_motivo text DEFAULT NULL::text, p_motivo_excepcion text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public', 'interno'
AS $function$
DECLARE
  v_prestadora uuid;
  v_usuario    uuid;
  v_incidente  record;
  v_titular    uuid;
  v_rol        text;
BEGIN
  -- Falla cerrado: sin Prestadora o sin persona en la sesión, no se elige nada.
  v_prestadora := interno.prestadora_actual();
  v_usuario := interno.usuario_de_la_sesion();
  IF v_prestadora IS NULL OR v_usuario IS NULL THEN
    RAISE EXCEPTION 'reasignacion_sin_sesion' USING ERRCODE = '42501';
  END IF;

  IF p_incidente IS NULL OR (NOT COALESCE(p_mantener_titular, false) AND p_asistente IS NULL) THEN
    RAISE EXCEPTION 'reasignacion_incompleta' USING ERRCODE = '23514';
  END IF;

  -- La alarma, bloqueada mientras se elige: dos elecciones a la vez no pueden pasar las dos.
  SELECT i.id, i.turno_guardia_entrante_id, i.resuelto_at
    INTO v_incidente
    FROM public.incidentes_relevo i
   WHERE i.id = p_incidente
     AND i.prestadora_id = v_prestadora
     FOR UPDATE;

  IF NOT FOUND OR v_incidente.turno_guardia_entrante_id IS NULL THEN
    RAISE EXCEPTION 'reasignacion_sin_turno_guardia' USING ERRCODE = '42501';
  END IF;

  IF v_incidente.resuelto_at IS NOT NULL THEN
    RAISE EXCEPTION 'relevo_ya_resuelto' USING ERRCODE = '23514';
  END IF;

  SELECT g.asistente_id INTO v_titular
    FROM public.turnos_guardia g
   WHERE g.id = v_incidente.turno_guardia_entrante_id
     AND g.prestadora_id = v_prestadora;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'reasignacion_sin_turno_guardia' USING ERRCODE = '42501';
  END IF;

  IF COALESCE(p_mantener_titular, false) THEN
    UPDATE public.incidentes_relevo
       SET resuelto_at = now(),
           resuelto_por_tipo = 'coordinador',
           resuelto_por_id = NULL,
           elegido_asistente_id = v_titular,
           titular_asistente_id = COALESCE(titular_asistente_id, v_titular)
     WHERE id = v_incidente.id
       AND prestadora_id = v_prestadora
       AND resuelto_at IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'relevo_ya_resuelto' USING ERRCODE = '23514';
    END IF;
    RETURN v_titular;
  END IF;

  -- El elegido tiene que haber dicho que sí en esta alarma, y su respuesta seguir en pie.
  SELECT c.rol INTO v_rol
    FROM public.consultas_de_relevo c
   WHERE c.incidente_id = v_incidente.id
     AND c.prestadora_id = v_prestadora
     AND c.asistente_id = p_asistente
     AND c.respuesta = 'disponible'
     AND c.descartada_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'relevo_sin_respuesta_disponible' USING ERRCODE = '23514';
  END IF;

  PERFORM interno.reasignar_turno_guardia_sin_llegada(
    v_incidente.turno_guardia_entrante_id, p_asistente, p_motivo, p_motivo_excepcion,
    ARRAY['programada', 'ausente']::text[]
  );

  UPDATE public.incidentes_relevo
     SET resuelto_at = now(),
         resuelto_por_tipo = v_rol,
         resuelto_por_id = p_asistente,
         elegido_asistente_id = p_asistente,
         titular_asistente_id = COALESCE(titular_asistente_id, v_titular)
   WHERE id = v_incidente.id
     AND prestadora_id = v_prestadora
     AND resuelto_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'relevo_ya_resuelto' USING ERRCODE = '23514';
  END IF;

  RETURN v_titular;
END;
$function$;

-- ---------------------------------------------------------------------------------------------
-- La base deja que el turno vuelva al titular sólo por las dos funciones de abajo, con la marca.
-- ---------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION interno.turno_guardia_empezado_no_cambia_de_asistente()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'interno'
AS $function$
BEGIN
  IF NEW.asistente_id IS NOT DISTINCT FROM OLD.asistente_id
     AND NEW.fecha IS NOT DISTINCT FROM OLD.fecha
     AND NEW.hora_inicio IS NOT DISTINCT FROM OLD.hora_inicio
     AND NEW.hora_fin IS NOT DISTINCT FROM OLD.hora_fin THEN
    RETURN NEW;
  END IF;

  -- Todavía no empezó.
  IF COALESCE(OLD.checkin_at, NEW.checkin_at) IS NULL
     AND OLD.estado IN ('programada', 'pausada', 'suspendida', 'cancelada') THEN
    RETURN NEW;
  END IF;

  -- La emergencia: la guardia ausente que está cubriendo la función, y sólo su Asistente.
  IF current_setting('careonys.reasignacion_por_emergencia', true) = OLD.id::text
     AND OLD.estado = 'ausente'
     AND OLD.checkin_at IS NULL
     AND NEW.checkin_at IS NULL
     AND NEW.asistente_id IS NOT NULL
     AND NEW.fecha IS NOT DISTINCT FROM OLD.fecha
     AND NEW.hora_inicio IS NOT DISTINCT FROM OLD.hora_inicio
     AND NEW.hora_fin IS NOT DISTINCT FROM OLD.hora_fin THEN
    RETURN NEW;
  END IF;

  -- El titular que vuelve: el reemplazo elegido todavía no llegó, y el turno empieza con la
  -- llegada del titular, en el mismo horario.
  IF current_setting('careonys.vuelve_el_titular', true) = OLD.id::text
     AND OLD.estado = 'programada'
     AND OLD.checkin_at IS NULL
     AND NEW.checkin_at IS NOT NULL
     AND NEW.asistente_id IS NOT NULL
     AND NEW.fecha IS NOT DISTINCT FROM OLD.fecha
     AND NEW.hora_inicio IS NOT DISTINCT FROM OLD.hora_inicio
     AND NEW.hora_fin IS NOT DISTINCT FROM OLD.hora_fin THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'turno_guardia_empezado_no_cambia_de_asistente' USING ERRCODE = '23514';
END;
$function$;

CREATE OR REPLACE FUNCTION interno.la_llegada_tarde_la_anota_la_base()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'interno'
AS $function$
DECLARE
  v_vuelve text := COALESCE(current_setting('careonys.vuelve_el_titular', true), '');
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- El turno con el que sigue el titular cuando el reemplazo ya estaba trabajando.
    NEW.llegada_tarde := NEW.turno_guardia_origen_id IS NOT NULL
                         AND v_vuelve = NEW.turno_guardia_origen_id::text;
    RETURN NEW;
  END IF;

  NEW.llegada_tarde := OLD.llegada_tarde
    OR (OLD.estado = 'ausente' AND OLD.checkin_at IS NULL AND NEW.checkin_at IS NOT NULL)
    OR (v_vuelve = OLD.id::text AND OLD.checkin_at IS NULL AND NEW.checkin_at IS NOT NULL);
  RETURN NEW;
END;
$function$;

-- ---------------------------------------------------------------------------------------------
-- Una sola pieza devuelve el turno al titular. La usan las dos funciones públicas.
-- ---------------------------------------------------------------------------------------------

-- El reemplazo todavía no llegó: el turno vuelve al titular, empezado a la hora en que llegó.
-- Se borra lo que era del viaje del reemplazo. Devuelve el reemplazo que pierde el turno.
CREATE OR REPLACE FUNCTION interno.devolver_el_turno_al_titular(p_incidente uuid, p_llego_at timestamptz, p_lat double precision, p_lng double precision, p_decision_por uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'interno'
AS $function$
DECLARE
  v_inc public.incidentes_relevo%ROWTYPE;
  v_tocadas integer;
BEGIN
  SELECT * INTO v_inc FROM public.incidentes_relevo WHERE id = p_incidente;

  PERFORM set_config('careonys.vuelve_el_titular', v_inc.turno_guardia_entrante_id::text, true);

  UPDATE public.turnos_guardia
     SET asistente_id = v_inc.titular_asistente_id,
         estado = 'activa',
         checkin_at = p_llego_at,
         checkin_lat = p_lat,
         checkin_lng = p_lng,
         salida_checkin_at = NULL,
         salida_lat = NULL,
         salida_lng = NULL,
         medio_transporte = NULL,
         ubicacion_actual_lat = NULL,
         ubicacion_actual_lng = NULL,
         ubicacion_actual_at = NULL
   WHERE id = v_inc.turno_guardia_entrante_id
     AND prestadora_id = v_inc.prestadora_id
     AND estado = 'programada'
     AND checkin_at IS NULL;
  GET DIAGNOSTICS v_tocadas = ROW_COUNT;

  PERFORM set_config('careonys.vuelve_el_titular', '', true);

  IF v_tocadas = 0 THEN
    RAISE EXCEPTION 'turno_guardia_empezado_no_cambia_de_asistente' USING ERRCODE = '23514';
  END IF;

  UPDATE public.incidentes_relevo
     SET titular_decision = 'titular',
         titular_decidido_at = now(),
         titular_decidido_por = p_decision_por,
         reemplazo_cancelado_at = now()
   WHERE id = p_incidente;
END;
$function$;

REVOKE ALL ON FUNCTION interno.devolver_el_turno_al_titular(uuid, timestamptz, double precision, double precision, uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- El titular marca su llegada sobre un turno que ya se le dio a un reemplazo.
-- ---------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.el_titular_llega_al_turno_reasignado(p_turno uuid, p_lat double precision DEFAULT NULL, p_lng double precision DEFAULT NULL)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'interno'
AS $function$
DECLARE
  v_prestadora uuid := interno.prestadora_actual();
  v_yo uuid := interno.asistente_de_la_sesion();
  v_inc public.incidentes_relevo%ROWTYPE;
  v_turno public.turnos_guardia%ROWTYPE;
  v_aviso boolean;
BEGIN
  IF v_prestadora IS NULL OR v_yo IS NULL OR p_turno IS NULL THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;

  -- La alarma en la que este Asistente era el titular y otro fue elegido. Bloqueada, para que la
  -- llegada y la decisión del Coordinador no se crucen.
  SELECT * INTO v_inc
    FROM public.incidentes_relevo i
   WHERE i.prestadora_id = v_prestadora
     AND i.turno_guardia_entrante_id = p_turno
     AND i.titular_asistente_id = v_yo
     AND i.elegido_asistente_id IS DISTINCT FROM v_yo
     AND i.elegido_asistente_id IS NOT NULL
     AND i.titular_decision IS NULL
   ORDER BY i.iniciado_at DESC
   LIMIT 1
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'no_encontrado' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_turno
    FROM public.turnos_guardia
   WHERE id = p_turno
     AND prestadora_id = v_prestadora
   FOR UPDATE;
  IF NOT FOUND OR v_turno.checkout_at IS NOT NULL
     OR v_turno.estado NOT IN ('programada', 'activa') THEN
    RAISE EXCEPTION 'no_encontrado' USING ERRCODE = 'P0001';
  END IF;

  -- Ya marcó su llegada: se contesta lo mismo que la primera vez.
  IF v_inc.titular_llego_at IS NOT NULL THEN
    RETURN 'decide_el_coordinador';
  END IF;

  v_aviso := EXISTS (
    SELECT 1 FROM public.alertas_tempranas_turno_guardia a
     WHERE a.prestadora_id = v_prestadora
       AND a.turno_guardia_id = p_turno
       AND a.fuente IN ('aviso_demora_asistente', 'aviso_telefonico')
  );

  UPDATE public.incidentes_relevo
     SET titular_llego_at = now(),
         titular_llego_lat = p_lat,
         titular_llego_lng = p_lng
   WHERE id = v_inc.id;

  IF v_aviso THEN
    -- Avisó la demora: el turno es de quien llega primero.
    IF v_turno.checkin_at IS NULL THEN
      PERFORM interno.devolver_el_turno_al_titular(v_inc.id, now(), p_lat, p_lng, NULL);
      RETURN 'turno_devuelto';
    END IF;
    UPDATE public.incidentes_relevo
       SET titular_decision = 'reemplazo',
           titular_decidido_at = now()
     WHERE id = v_inc.id;
    RETURN 'reemplazo_ya_llego';
  END IF;

  -- No avisó: decide el Coordinador. La alarma vuelve a sonar.
  RETURN 'decide_el_coordinador';
END;
$function$;

REVOKE ALL ON FUNCTION public.el_titular_llega_al_turno_reasignado(uuid, double precision, double precision) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.el_titular_llega_al_turno_reasignado(uuid, double precision, double precision) TO authenticated;

-- ---------------------------------------------------------------------------------------------
-- El Coordinador decide quién se queda.
-- ---------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.decidir_quien_se_queda(p_incidente uuid, p_se_queda text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'interno'
AS $function$
DECLARE
  v_prestadora uuid := interno.prestadora_actual();
  v_usuario uuid := interno.usuario_de_la_sesion();
  v_inc public.incidentes_relevo%ROWTYPE;
  v_turno public.turnos_guardia%ROWTYPE;
  v_motivo uuid;
  v_zona text;
  v_ahora timestamp;
  v_fin date;
  v_nuevo uuid;
BEGIN
  IF v_prestadora IS NULL OR v_usuario IS NULL OR NOT interno.es_personal_de_la_prestadora() THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;
  IF p_incidente IS NULL OR p_se_queda IS NULL OR p_se_queda NOT IN ('titular', 'reemplazo') THEN
    RAISE EXCEPTION 'falta_un_dato' USING ERRCODE = '23502';
  END IF;

  SELECT * INTO v_inc
    FROM public.incidentes_relevo
   WHERE id = p_incidente
     AND prestadora_id = v_prestadora
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'no_encontrado' USING ERRCODE = 'P0001';
  END IF;

  -- La función se saltea la protección por fila: el permiso se controla acá, igual que la política.
  IF NOT (interno.es_superadmin()
          OR interno.es_admin_prestadora()
          OR interno.coordinador_ve_el_turno_guardia(v_inc.turno_guardia_entrante_id)
          OR v_inc.id = ANY (interno.alarmas_a_la_vista_del_coordinador('incidente_relevo'))) THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;

  IF v_inc.titular_llego_at IS NULL OR v_inc.titular_decision IS NOT NULL THEN
    RAISE EXCEPTION 'relevo_ya_resuelto' USING ERRCODE = '23514';
  END IF;

  IF interno.quien_tiene_la_alarma(v_prestadora, 'incidente_relevo', v_inc.id) IS DISTINCT FROM NULL
     AND interno.quien_tiene_la_alarma(v_prestadora, 'incidente_relevo', v_inc.id) <> v_usuario THEN
    RAISE EXCEPTION 'alarma_tomada_por_otra_persona' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_turno
    FROM public.turnos_guardia
   WHERE id = v_inc.turno_guardia_entrante_id
     AND prestadora_id = v_prestadora
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'no_encontrado' USING ERRCODE = 'P0001';
  END IF;

  IF p_se_queda = 'reemplazo' THEN
    UPDATE public.incidentes_relevo
       SET titular_decision = 'reemplazo',
           titular_decidido_at = now(),
           titular_decidido_por = v_usuario
     WHERE id = v_inc.id;
    RETURN jsonb_build_object('se_queda', 'reemplazo', 'turno_guardia_id', v_turno.id);
  END IF;

  -- Se queda el titular y el reemplazo todavía no llegó: el turno vuelve a él, empezado a la hora
  -- en que marcó su llegada.
  IF v_turno.checkin_at IS NULL THEN
    PERFORM interno.devolver_el_turno_al_titular(
      v_inc.id, v_inc.titular_llego_at, v_inc.titular_llego_lat, v_inc.titular_llego_lng, v_usuario);
    RETURN jsonb_build_object('se_queda', 'titular', 'reemplazo_cancelado', true, 'turno_guardia_id', v_turno.id);
  END IF;

  -- El reemplazo ya estaba trabajando: su turno se cierra ahora y el titular sigue en uno nuevo,
  -- desde ahora y hasta la hora de fin.
  IF v_turno.estado <> 'activa' OR v_turno.checkout_at IS NOT NULL THEN
    RAISE EXCEPTION 'turno_guardia_ya_cerrado' USING ERRCODE = 'P0001';
  END IF;

  SELECT m.id INTO v_motivo
    FROM public.motivos_cierre_turno_guardia m
   WHERE m.prestadora_id = v_prestadora
     AND m.clave = 'relevado_por_el_titular';
  IF v_motivo IS NULL THEN
    RAISE EXCEPTION 'motivo_de_salida_inexistente' USING ERRCODE = 'P0001';
  END IF;

  PERFORM interno.cerrar_el_turno_guardia(
    v_turno.id, now(), interno.el_reporte_esta_atrasado(v_turno.id), v_motivo, NULL,
    v_usuario, NULL, NULL, true);

  v_zona := interno.zona_horaria_de_la_prestadora(v_prestadora);
  v_ahora := date_trunc('minute', now() AT TIME ZONE v_zona);
  v_fin := interno.dia_en_que_termina_turno_guardia(v_turno.fecha, v_turno.hora_inicio, v_turno.hora_fin, v_turno.dias_hasta_el_fin);

  -- Si la hora de fin ya pasó, el reemplazo hizo el turno entero: no queda nada para el titular.
  IF v_ahora >= (v_fin + v_turno.hora_fin) THEN
    RAISE EXCEPTION 'turno_guardia_ya_terminado' USING ERRCODE = '23514';
  END IF;

  PERFORM set_config('careonys.vuelve_el_titular', v_turno.id::text, true);

  INSERT INTO public.turnos_guardia (
    prestadora_id, asistente_id, paciente_id, servicio_id, coordinador_id,
    fecha, hora_inicio, hora_fin, dias_hasta_el_fin, modalidad, canal_modalidad,
    estado, checkin_at, checkin_lat, checkin_lng, turno_guardia_origen_id
  ) VALUES (
    v_prestadora, v_inc.titular_asistente_id, v_turno.paciente_id, v_turno.servicio_id, v_turno.coordinador_id,
    v_ahora::date, v_ahora::time, v_turno.hora_fin, GREATEST(v_fin - v_ahora::date, 0)::smallint,
    v_turno.modalidad, v_turno.canal_modalidad,
    'activa', now(), v_inc.titular_llego_lat, v_inc.titular_llego_lng, v_turno.id
  )
  RETURNING id INTO v_nuevo;

  PERFORM set_config('careonys.vuelve_el_titular', '', true);

  -- Los demás Pacientes del turno siguen con el titular.
  INSERT INTO public.turno_guardia_pacientes (turno_guardia_id, paciente_id, prestadora_id)
  SELECT v_nuevo, tp.paciente_id, tp.prestadora_id
    FROM public.turno_guardia_pacientes tp
   WHERE tp.turno_guardia_id = v_turno.id
     AND tp.prestadora_id = v_prestadora
  ON CONFLICT (turno_guardia_id, paciente_id) DO NOTHING;

  UPDATE public.incidentes_relevo
     SET titular_decision = 'titular',
         titular_decidido_at = now(),
         titular_decidido_por = v_usuario
   WHERE id = v_inc.id;

  RETURN jsonb_build_object('se_queda', 'titular', 'reemplazo_cancelado', false,
                            'turno_guardia_id', v_turno.id, 'turno_guardia_nuevo_id', v_nuevo);
END;
$function$;

REVOKE ALL ON FUNCTION public.decidir_quien_se_queda(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decidir_quien_se_queda(uuid, text) TO authenticated;

-- ---------------------------------------------------------------------------------------------
-- La alarma suena mientras falta la decisión del Coordinador.
-- ---------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION interno.alarmas_a_la_vista_del_coordinador(p_tipo text)
 RETURNS uuid[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'interno'
AS $function$
DECLARE
  v_prestadora uuid := interno.prestadora_actual();
  v_llegaron uuid[];
  v_abiertas uuid[];
BEGIN
  IF v_prestadora IS NULL OR NOT interno.es_coordinador() THEN
    RETURN '{}';
  END IF;

  SELECT coalesce(array_agg(e.referencia_id), '{}') INTO v_llegaron
    FROM escalones_de_alarma_avisados e
   WHERE e.prestadora_id = v_prestadora
     AND e.tipo = p_tipo
     AND e.escalon = 'todos_los_coordinadores';

  IF p_tipo = 'alerta_temprana_turno_guardia' THEN
    SELECT coalesce(array_agg(x.id), '{}') INTO v_abiertas FROM alertas_tempranas_turno_guardia x
     WHERE x.id = ANY (v_llegaron) AND x.resuelto_at IS NULL;
  ELSIF p_tipo = 'incidente_relevo' THEN
    SELECT coalesce(array_agg(x.id), '{}') INTO v_abiertas FROM incidentes_relevo x
     WHERE x.id = ANY (v_llegaron)
       AND (x.resuelto_at IS NULL
            OR (x.titular_llego_at IS NOT NULL AND x.titular_decision IS NULL));
  ELSIF p_tipo = 'incidente_turno_guardia_sin_cubrir' THEN
    SELECT coalesce(array_agg(x.id), '{}') INTO v_abiertas FROM incidentes_turno_guardia_sin_cubrir x
     WHERE x.id = ANY (v_llegaron) AND x.resuelto_at IS NULL;
  ELSIF p_tipo = 'emergencia_turno_guardia' THEN
    SELECT coalesce(array_agg(x.id), '{}') INTO v_abiertas FROM emergencias_turno_guardia x
     WHERE x.id = ANY (v_llegaron) AND x.atendida_at IS NULL;
  ELSIF p_tipo = 'turno_guardia_sin_cerrar' THEN
    SELECT coalesce(array_agg(x.id), '{}') INTO v_abiertas FROM turnos_guardia x
     WHERE x.id = ANY (v_llegaron) AND x.estado = 'activa';
  ELSE
    v_abiertas := '{}';
  END IF;

  RETURN v_abiertas || interno.alarmas_que_tengo_tomadas(p_tipo);
END;
$function$;

CREATE OR REPLACE FUNCTION interno.la_alarma_la_resuelve_quien_la_tomo()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'interno'
AS $function$
DECLARE
  v_tipo text;
  v_resuelve boolean;
  v_actor uuid := interno.usuario_de_la_sesion();
  v_quien uuid;
  v_asistente uuid;
BEGIN
  IF TG_TABLE_NAME = 'alertas_tempranas_turno_guardia' THEN
    v_tipo := 'alerta_temprana_turno_guardia';
    v_resuelve := OLD.resuelto_at IS NULL AND NEW.resuelto_at IS NOT NULL;
  ELSIF TG_TABLE_NAME = 'incidentes_relevo' THEN
    v_tipo := 'incidente_relevo';
    v_resuelve := (OLD.resuelto_at IS NULL AND NEW.resuelto_at IS NOT NULL)
                  OR (OLD.titular_decision IS NULL AND NEW.titular_decision IS NOT NULL);
  ELSIF TG_TABLE_NAME = 'incidentes_turno_guardia_sin_cubrir' THEN
    v_tipo := 'incidente_turno_guardia_sin_cubrir';
    v_resuelve := OLD.resuelto_at IS NULL AND NEW.resuelto_at IS NOT NULL;
  ELSIF TG_TABLE_NAME = 'emergencias_turno_guardia' THEN
    v_tipo := 'emergencia_turno_guardia';
    v_resuelve := OLD.atendida_at IS NULL AND NEW.atendida_at IS NOT NULL;
    v_actor := coalesce(v_actor, NEW.atendida_por);
  ELSIF TG_TABLE_NAME = 'turnos_guardia' THEN
    v_tipo := 'turno_guardia_sin_cerrar';
    v_resuelve := OLD.estado = 'activa' AND NEW.estado IS DISTINCT FROM 'activa';
  END IF;

  IF NOT coalesce(v_resuelve, false) OR v_actor IS NULL OR NOT interno.es_usuario_del_panel(v_actor) THEN
    RETURN NEW;
  END IF;

  v_quien := interno.quien_tiene_la_alarma(NEW.prestadora_id, v_tipo, NEW.id);
  IF v_quien IS NOT NULL AND v_quien <> v_actor THEN
    RAISE EXCEPTION 'alarma_tomada_por_otra_persona' USING ERRCODE = '42501';
  END IF;

  -- Fuera de su zona, el Coordinador atiende la emergencia sólo si la tomó. Con sesión lo exige
  -- también la política; acá queda para lo que entra sin persona, que la política no mira.
  IF TG_TABLE_NAME = 'emergencias_turno_guardia' AND v_quien IS NULL AND interno.es_coordinador_de(v_actor) THEN
    SELECT g.asistente_id INTO v_asistente FROM turnos_guardia g WHERE g.id = NEW.turno_guardia_id;
    IF NOT interno.coordinador_alcanza_asistente_de(v_actor, v_asistente) THEN
      RAISE EXCEPTION 'alarma_fuera_de_la_zona' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

-- La llegada y la decisión las escriben sólo las funciones de arriba: quien coordina no las toca
-- a mano desde el Panel.
CREATE OR REPLACE FUNCTION interno.la_decision_del_titular_pasa_por_la_funcion()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF current_user = 'authenticated'
     AND (NEW.titular_asistente_id, NEW.titular_llego_at, NEW.titular_llego_lat, NEW.titular_llego_lng,
          NEW.titular_decision, NEW.titular_decidido_at, NEW.titular_decidido_por, NEW.reemplazo_cancelado_at)
         IS DISTINCT FROM
         (OLD.titular_asistente_id, OLD.titular_llego_at, OLD.titular_llego_lat, OLD.titular_llego_lng,
          OLD.titular_decision, OLD.titular_decidido_at, OLD.titular_decidido_por, OLD.reemplazo_cancelado_at)
     AND NOT (OLD.titular_asistente_id IS NULL AND NEW.titular_asistente_id IS NOT NULL
              AND (NEW.titular_llego_at, NEW.titular_llego_lat, NEW.titular_llego_lng,
                   NEW.titular_decision, NEW.titular_decidido_at, NEW.titular_decidido_por, NEW.reemplazo_cancelado_at)
                  IS NOT DISTINCT FROM
                  (OLD.titular_llego_at, OLD.titular_llego_lat, OLD.titular_llego_lng,
                   OLD.titular_decision, OLD.titular_decidido_at, OLD.titular_decidido_por, OLD.reemplazo_cancelado_at)) THEN
    RAISE EXCEPTION 'la_persona_cambia_solo_lo_suyo' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER la_decision_del_titular_pasa_por_la_funcion
  BEFORE UPDATE ON public.incidentes_relevo
  FOR EACH ROW EXECUTE FUNCTION interno.la_decision_del_titular_pasa_por_la_funcion();

-- Toda alarma nueva nace sabiendo quién es el titular.
CREATE OR REPLACE FUNCTION interno.el_relevo_recuerda_al_titular()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.titular_asistente_id IS NULL AND NEW.turno_guardia_entrante_id IS NOT NULL THEN
    SELECT g.asistente_id INTO NEW.titular_asistente_id
      FROM turnos_guardia g
     WHERE g.id = NEW.turno_guardia_entrante_id
       AND g.prestadora_id = NEW.prestadora_id;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER el_relevo_recuerda_al_titular
  BEFORE INSERT ON public.incidentes_relevo
  FOR EACH ROW EXECUTE FUNCTION interno.el_relevo_recuerda_al_titular();

-- Los textos -----------------------------------------------------------------------------------

INSERT INTO public.mensajes_del_sistema (clave, i18n, admite_texto_propio, activo) VALUES
  ('liquidacion.compensacion_por_reemplazo_cancelado',
   '{"es-AR": "Compensación por cancelación del turno de guardia del {{fecha}}", "en": "Compensation for the cancelled guard shift of {{fecha}}", "pt-BR": "Compensação pelo cancelamento do turno de plantão de {{fecha}}"}'::jsonb,
   true, true),
  ('reemplazo_cancelado.titulo',
   '{"es-AR": "Turno de guardia cancelado", "en": "Guard shift cancelled", "pt-BR": "Turno de plantão cancelado"}'::jsonb, true, true),
  ('reemplazo_cancelado.cuerpo',
   '{"es-AR": "Se canceló su turno de guardia del {{fecha}}, de {{horaInicio}} a {{horaFin}}. No se presente.", "en": "Your guard shift on {{fecha}}, from {{horaInicio}} to {{horaFin}}, was cancelled. Do not go.", "pt-BR": "Seu turno de plantão de {{fecha}}, das {{horaInicio}} às {{horaFin}}, foi cancelado. Não compareça."}'::jsonb,
   true, true),
  ('reemplazo_relevado.titulo',
   '{"es-AR": "Turno de guardia terminado", "en": "Guard shift ended", "pt-BR": "Turno de plantão encerrado"}'::jsonb, true, true),
  ('reemplazo_relevado.cuerpo',
   '{"es-AR": "Su turno de guardia del {{fecha}} terminó. Lo continúa el Asistente que lo tenía asignado.", "en": "Your guard shift on {{fecha}} ended. The care worker originally assigned to it continues the shift.", "pt-BR": "Seu turno de plantão de {{fecha}} foi encerrado. O Assistente que estava designado continua o turno."}'::jsonb,
   true, true),
  ('titular_llego_con_reemplazo.asunto',
   '{"es-AR": "Decida quién se queda en el turno de guardia", "en": "Decide who stays on the guard shift", "pt-BR": "Decida quem fica no turno de plantão"}'::jsonb, true, true),
  ('titular_llego_con_reemplazo.texto',
   '{"es-AR": "Llegó el Asistente que tenía asignado el turno de guardia, y el reemplazo también está asignado. Elija en el Panel quién se queda.", "en": "The care worker originally assigned to the guard shift arrived, and the replacement is also assigned. Choose in the Panel who stays.", "pt-BR": "Chegou o Assistente que estava designado para o turno de plantão, e o substituto também está designado. Escolha no Painel quem fica."}'::jsonb,
   true, true)
ON CONFLICT DO NOTHING;

NOTIFY pgrst, 'reload schema';
