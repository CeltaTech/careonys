-- El Asistente confirma que va al turno de guardia.
--
-- Antes de cada turno de guardia, el Asistente confirma desde el teléfono que va a ir. La
-- Prestadora fija con cuántos minutos de anticipación tiene que estar hecha esa confirmación. Si
-- el plazo llega sin confirmación, el Coordinador recibe una alerta temprana, la misma que ya
-- recibe por las demoras. El aviso que le pide al Asistente que confirme sale una sola vez, cuando
-- falta el doble de ese plazo para el inicio.

-- La configuración de la Prestadora: cuántos minutos antes tiene que estar la confirmación, y el
-- interruptor de la alerta, igual que los demás interruptores de alertas tempranas. La escribe
-- sólo la administración: las políticas de la tabla ya lo exigen.
ALTER TABLE public.configuracion_escalada_coordinador
  ADD COLUMN minutos_confirmacion_previa integer NOT NULL DEFAULT 120
    CONSTRAINT configuracion_escalada_coordinador_minutos_confirmacion_previa_check
    CHECK (minutos_confirmacion_previa BETWEEN 15 AND 1440),
  ADD COLUMN alerta_sin_confirmacion_activa boolean NOT NULL DEFAULT true;

-- El turno de guardia guarda cuándo confirmó el Asistente y cuándo salió el aviso que se lo pidió.
ALTER TABLE public.turnos_guardia
  ADD COLUMN asistencia_confirmada_at timestamptz,
  ADD COLUMN push_confirmacion_enviado_at timestamptz;

GRANT SELECT (asistencia_confirmada_at, push_confirmacion_enviado_at),
      UPDATE (asistencia_confirmada_at, push_confirmacion_enviado_at)
   ON public.turnos_guardia TO authenticated, trabajo_sin_persona;

-- La confirmación es de la persona asignada. Si el turno de guardia pasa a otro Asistente, la
-- confirmación y el aviso vuelven a cero, para que el nuevo reciba su aviso y confirme él.
-- No es SECURITY DEFINER: sólo corrige la fila que se está guardando, con el rol de quien la guarda.
CREATE OR REPLACE FUNCTION interno.el_cambio_de_asistente_borra_la_confirmacion()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'interno'
AS $function$
BEGIN
  IF NEW.asistente_id IS DISTINCT FROM OLD.asistente_id THEN
    NEW.asistencia_confirmada_at := NULL;
    NEW.push_confirmacion_enviado_at := NULL;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION interno.el_cambio_de_asistente_borra_la_confirmacion() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER el_cambio_de_asistente_borra_la_confirmacion
  BEFORE UPDATE OF asistente_id ON public.turnos_guardia
  FOR EACH ROW EXECUTE FUNCTION interno.el_cambio_de_asistente_borra_la_confirmacion();

-- Lo que el Asistente puede marcar en su turno de guardia suma la confirmación: se marca una vez,
-- no se desmarca, sólo mientras el turno de guardia está programado, y la hora es la de la base.
CREATE OR REPLACE FUNCTION interno.el_asistente_marca_solo_su_turno_guardia()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'interno'
AS $function$
DECLARE
  v_suyas constant text[] := ARRAY[
    'salida_checkin_at', 'salida_lat', 'salida_lng', 'medio_transporte',
    'checkin_at', 'checkin_lat', 'checkin_lng',
    'estado',
    'ubicacion_actual_lat', 'ubicacion_actual_lng', 'ubicacion_actual_at',
    'push_llegada_enviado_at', 'push_reporte_enviado_at',
    'asistencia_confirmada_at'
  ];
BEGIN
  IF current_user <> 'authenticated' THEN
    RETURN NEW;
  END IF;
  IF interno.es_personal_de_la_prestadora() THEN
    RETURN NEW;
  END IF;

  IF (to_jsonb(NEW) - v_suyas) IS DISTINCT FROM (to_jsonb(OLD) - v_suyas) THEN
    RAISE EXCEPTION 'la_persona_cambia_solo_lo_suyo' USING ERRCODE = '42501';
  END IF;

  -- La salida hacia la casa y la llegada: se marcan una vez, con todo lo suyo, y no se reescriben.
  IF (NEW.salida_checkin_at, NEW.salida_lat, NEW.salida_lng, NEW.medio_transporte)
       IS DISTINCT FROM (OLD.salida_checkin_at, OLD.salida_lat, OLD.salida_lng, OLD.medio_transporte)
     AND (OLD.salida_checkin_at IS NOT NULL OR NEW.salida_checkin_at IS NULL) THEN
    RAISE EXCEPTION 'la_persona_cambia_solo_lo_suyo' USING ERRCODE = '42501';
  END IF;
  IF (NEW.checkin_at, NEW.checkin_lat, NEW.checkin_lng)
       IS DISTINCT FROM (OLD.checkin_at, OLD.checkin_lat, OLD.checkin_lng)
     AND (OLD.checkin_at IS NOT NULL OR NEW.checkin_at IS NULL OR NEW.estado IS DISTINCT FROM 'activa') THEN
    RAISE EXCEPTION 'la_persona_cambia_solo_lo_suyo' USING ERRCODE = '42501';
  END IF;

  -- La confirmación de que va: una vez, sin desmarcarla, y con el turno de guardia todavía programado.
  IF NEW.asistencia_confirmada_at IS DISTINCT FROM OLD.asistencia_confirmada_at
     AND (OLD.asistencia_confirmada_at IS NOT NULL OR NEW.asistencia_confirmada_at IS NULL
          OR OLD.estado IS DISTINCT FROM 'programada') THEN
    RAISE EXCEPTION 'la_persona_cambia_solo_lo_suyo' USING ERRCODE = '42501';
  END IF;

  -- El estado: a empezada al llegar, desde una guardia que todavía no empezó y no se canceló.
  -- Ningún otro cambio es del Asistente.
  IF NEW.estado IS DISTINCT FROM OLD.estado
     AND NOT (NEW.estado = 'activa' AND OLD.estado IN ('programada', 'ausente', 'pausada')
              AND OLD.checkin_at IS NULL AND NEW.checkin_at IS NOT NULL) THEN
    RAISE EXCEPTION 'la_persona_cambia_solo_lo_suyo' USING ERRCODE = '42501';
  END IF;

  -- Los avisos ya mandados no se desmarcan: desmarcarlos los volvería a mandar.
  IF (OLD.push_llegada_enviado_at IS NOT NULL AND NEW.push_llegada_enviado_at IS DISTINCT FROM OLD.push_llegada_enviado_at)
     OR (OLD.push_reporte_enviado_at IS NOT NULL AND NEW.push_reporte_enviado_at IS DISTINCT FROM OLD.push_reporte_enviado_at) THEN
    RAISE EXCEPTION 'la_persona_cambia_solo_lo_suyo' USING ERRCODE = '42501';
  END IF;

  -- La hora de cada marca es la de la base, no la que mande el teléfono.
  IF NEW.salida_checkin_at IS DISTINCT FROM OLD.salida_checkin_at THEN NEW.salida_checkin_at := now(); END IF;
  IF NEW.checkin_at IS DISTINCT FROM OLD.checkin_at THEN NEW.checkin_at := now(); END IF;
  IF NEW.ubicacion_actual_at IS NOT NULL AND NEW.ubicacion_actual_at IS DISTINCT FROM OLD.ubicacion_actual_at THEN
    NEW.ubicacion_actual_at := now();
  END IF;
  IF NEW.push_llegada_enviado_at IS DISTINCT FROM OLD.push_llegada_enviado_at THEN NEW.push_llegada_enviado_at := now(); END IF;
  IF NEW.push_reporte_enviado_at IS DISTINCT FROM OLD.push_reporte_enviado_at THEN NEW.push_reporte_enviado_at := now(); END IF;
  IF NEW.asistencia_confirmada_at IS DISTINCT FROM OLD.asistencia_confirmada_at THEN NEW.asistencia_confirmada_at := now(); END IF;

  RETURN NEW;
END;
$function$;

-- El interruptor de la alerta nueva lo mira la base al anotarla, igual que los demás.
CREATE OR REPLACE FUNCTION interno.alerta_temprana_encendida(p_prestadora uuid, p_fuente text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE((
    SELECT CASE p_fuente
             WHEN 'aviso_telefonico' THEN c.alerta_aviso_telefonico_activa
             WHEN 'aviso_demora_asistente' THEN c.alerta_aviso_demora_activa
             WHEN 'calculo_llegada_tardia' THEN c.alerta_llegada_tardia_activa
             WHEN 'sin_aviso_ni_salida' THEN c.alerta_sin_aviso_ni_salida_activa
             WHEN 'sin_confirmacion_previa' THEN c.alerta_sin_confirmacion_activa
             ELSE true
           END
      FROM configuracion_escalada_coordinador c
     WHERE c.prestadora_id = p_prestadora
  ), true);
$function$;

-- Las políticas llaman a esta función, así que conserva el permiso de quien inició sesión.
REVOKE ALL ON FUNCTION interno.alerta_temprana_encendida(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION interno.alerta_temprana_encendida(uuid, text) TO authenticated, trabajo_sin_persona, service_role;

-- Los textos: de dónde salió la alerta, y el aviso al teléfono del Asistente.
INSERT INTO public.mensajes_del_sistema (clave, i18n, admite_texto_propio, activo) VALUES
  ('origen_de_alerta.sin_confirmacion_previa', '{"es-AR": "el Asistente no confirmó a tiempo que va al turno de guardia", "en": "the care worker did not confirm in time that they will attend the guard shift", "pt-BR": "o Assistente não confirmou a tempo que vai ao turno de plantão"}'::jsonb, true, true),
  ('confirmacion_previa.titulo', '{"es-AR": "Confirme el turno de guardia", "en": "Confirm the guard shift", "pt-BR": "Confirme o turno de plantão"}'::jsonb, true, true),
  ('confirmacion_previa.cuerpo', '{"es-AR": "El turno de guardia del {{fecha}} empieza a las {{horaInicio}}. Confirme en la aplicación que va a ir.", "en": "The guard shift on {{fecha}} starts at {{horaInicio}}. Confirm in the app that you will attend.", "pt-BR": "O turno de plantão do dia {{fecha}} começa às {{horaInicio}}. Confirme no aplicativo que vai comparecer."}'::jsonb, true, true);

NOTIFY pgrst, 'reload schema';
