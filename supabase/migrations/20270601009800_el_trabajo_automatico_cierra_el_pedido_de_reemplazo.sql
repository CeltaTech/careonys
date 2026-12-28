-- El trabajo automático puede cerrar un pedido de reemplazo: queda anotada la persona que mandó
-- cerrarlo, o nadie si se cerró solo porque el turno ya terminó.
BEGIN;

CREATE OR REPLACE FUNCTION "interno"."el_relevo_se_resuelve_como_paso"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public', 'interno'
    AS $$
DECLARE
  v_asistente_del_turno_guardia uuid;
  v_llego boolean;
BEGIN
  -- Ya resuelto: queda como quedó.
  IF OLD.resuelto_at IS NOT NULL THEN
    NEW.resuelto_at := OLD.resuelto_at;
    NEW.resuelto_por_tipo := OLD.resuelto_por_tipo;
    NEW.resuelto_por_id := OLD.resuelto_por_id;
    NEW.resuelto_por_usuario := OLD.resuelto_por_usuario;
    RETURN NEW;
  END IF;

  IF NEW.resuelto_at IS NULL THEN
    NEW.resuelto_por_tipo := NULL;
    NEW.resuelto_por_id := NULL;
    NEW.resuelto_por_usuario := NULL;
    RETURN NEW;
  END IF;

  -- La cuenta del trabajo automático no es una persona: queda quien mandó cerrarlo, o nadie.
  IF NOT interno.es_el_trabajo_sin_persona() THEN
    NEW.resuelto_por_usuario := interno.usuario_de_la_sesion();
  END IF;

  IF NEW.resuelto_por_id IS NOT NULL THEN
    SELECT g.asistente_id, g.checkin_at IS NOT NULL INTO v_asistente_del_turno_guardia, v_llego
      FROM turnos_guardia g
     WHERE g.id = NEW.turno_guardia_entrante_id
       AND g.prestadora_id = NEW.prestadora_id;
    IF v_asistente_del_turno_guardia IS DISTINCT FROM NEW.resuelto_por_id THEN
      RAISE EXCEPTION 'relevo_con_otro_asistente' USING ERRCODE = '23514';
    END IF;

    -- Es el titular sólo si el turno sigue siendo suyo y ya marcó la llegada.
    IF NEW.resuelto_por_tipo = 'titular' THEN
      IF NOT coalesce(v_llego, false)
         OR NEW.resuelto_por_id IS DISTINCT FROM COALESCE(NEW.titular_asistente_id, NEW.resuelto_por_id) THEN
        RAISE EXCEPTION 'relevo_con_otro_asistente' USING ERRCODE = '23514';
      END IF;
      RETURN NEW;
    END IF;

    NEW.resuelto_por_tipo := coalesce(
      (SELECT pe.tipo
         FROM personal_emergencia pe
        WHERE pe.asistente_id = NEW.resuelto_por_id
          AND pe.prestadora_id = NEW.prestadora_id
          AND pe.activo
        ORDER BY (pe.tipo = 'franquero') DESC
        LIMIT 1),
      'suplente');
  END IF;

  RETURN NEW;
END;
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;
