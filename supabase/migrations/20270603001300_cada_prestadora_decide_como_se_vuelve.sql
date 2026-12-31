-- Cada Prestadora decide cómo se vuelve de un franco y de unas vacaciones.
--
-- Por cada clase, o la persona confirma que vuelve, o la ausencia termina sola. De fábrica se
-- confirman las vacaciones y los francos terminan solos. Los plazos y la repetición de los mensajes
-- están en la misma configuración.
BEGIN;

CREATE OR REPLACE FUNCTION interno.la_regla_pide_confirmar_la_vuelta(p_regla jsonb, p_tipo text) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public', 'interno'
    AS $$
  -- De fábrica se confirman las vacaciones y los francos no. Las demás ausencias no pasan por acá.
  SELECT p_tipo IN ('vacaciones', 'franco') AND CASE p_regla->>('confirmar_la_vuelta_de_' || p_tipo)
    WHEN 'true' THEN true WHEN 'false' THEN false ELSE p_tipo = 'vacaciones' END;
$$;

ALTER FUNCTION interno.la_regla_pide_confirmar_la_vuelta(jsonb, text) OWNER TO "postgres";
COMMENT ON FUNCTION interno.la_regla_pide_confirmar_la_vuelta(jsonb, text) IS 'Si una configuración de ausencias pide que la persona confirme la vuelta de esa clase de ausencia. Sin configurar valen los valores de fábrica, que son los mismos de avisoDeAusencia.js.';
REVOKE ALL ON FUNCTION interno.la_regla_pide_confirmar_la_vuelta(jsonb, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION interno.la_regla_pide_confirmar_la_vuelta(jsonb, text) FROM "anon";
GRANT ALL ON FUNCTION interno.la_regla_pide_confirmar_la_vuelta(jsonb, text) TO "service_role";
GRANT ALL ON FUNCTION interno.la_regla_pide_confirmar_la_vuelta(jsonb, text) TO "authenticated";
GRANT ALL ON FUNCTION interno.la_regla_pide_confirmar_la_vuelta(jsonb, text) TO trabajo_sin_persona;

CREATE OR REPLACE FUNCTION interno.se_confirma_la_vuelta(p_prestadora uuid, p_tipo text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'interno'
    AS $$
  SELECT interno.la_regla_pide_confirmar_la_vuelta(
    (SELECT c.regla FROM configuracion_ausencias c WHERE c.prestadora_id = p_prestadora), p_tipo);
$$;

ALTER FUNCTION interno.se_confirma_la_vuelta(uuid, text) OWNER TO "postgres";
COMMENT ON FUNCTION interno.se_confirma_la_vuelta(uuid, text) IS 'Si en esa Prestadora la persona confirma la vuelta de esa clase de ausencia, o si termina sola.';
REVOKE ALL ON FUNCTION interno.se_confirma_la_vuelta(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION interno.se_confirma_la_vuelta(uuid, text) FROM "anon";
GRANT ALL ON FUNCTION interno.se_confirma_la_vuelta(uuid, text) TO "service_role";
GRANT ALL ON FUNCTION interno.se_confirma_la_vuelta(uuid, text) TO "authenticated";
GRANT ALL ON FUNCTION interno.se_confirma_la_vuelta(uuid, text) TO trabajo_sin_persona;


CREATE OR REPLACE FUNCTION interno.poner_la_vuelta_de_la_ausencia() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'interno'
    AS $$
DECLARE
  v_cambio_el_fin boolean := false;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    v_cambio_el_fin := NEW.fecha_fin IS DISTINCT FROM OLD.fecha_fin
                   AND NEW.fecha_vuelta_real IS NOT DISTINCT FROM OLD.fecha_vuelta_real;
  END IF;

  IF NEW.tipo NOT IN ('vacaciones', 'franco') THEN
    RETURN NEW;
  END IF;

  IF NOT interno.se_confirma_la_vuelta(NEW.prestadora_id, NEW.tipo) THEN
    IF NEW.fecha_vuelta_real IS NULL OR v_cambio_el_fin THEN
      NEW.fecha_vuelta_real := NEW.fecha_fin + 1;
    END IF;
  ELSIF v_cambio_el_fin
        AND NEW.fecha_vuelta_real > interno.hoy_de_la_prestadora(NEW.prestadora_id) THEN
    -- La vuelta estaba confirmada para otra fecha: se confirma de nuevo.
    NEW.fecha_vuelta_real := NULL;
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION interno.poner_la_vuelta_de_la_ausencia() OWNER TO "postgres";
COMMENT ON FUNCTION interno.poner_la_vuelta_de_la_ausencia() IS 'Si la Prestadora no pide confirmar la vuelta de los francos o de las vacaciones, la persona vuelve al día siguiente del último. Si la pide y se corren las fechas con la vuelta ya confirmada, hay que confirmarla de nuevo.';
REVOKE ALL ON FUNCTION interno.poner_la_vuelta_de_la_ausencia() FROM PUBLIC;
REVOKE ALL ON FUNCTION interno.poner_la_vuelta_de_la_ausencia() FROM "anon";
GRANT ALL ON FUNCTION interno.poner_la_vuelta_de_la_ausencia() TO "service_role";
GRANT ALL ON FUNCTION interno.poner_la_vuelta_de_la_ausencia() TO "authenticated";
GRANT ALL ON FUNCTION interno.poner_la_vuelta_de_la_ausencia() TO trabajo_sin_persona;

DROP FUNCTION public.mi_vuelta_de_vacaciones();
CREATE FUNCTION public.mi_vuelta_de_vacaciones() RETURNS TABLE(ausencia_id uuid, vuelve_el date, tipo text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'interno'
    AS $$
  SELECT a.id, greatest(a.fecha_fin + 1, interno.hoy_de_la_prestadora(a.prestadora_id)), a.tipo
    FROM ausencias a
   WHERE a.prestadora_id = interno.prestadora_actual()
     AND (a.usuario_id = auth.uid() OR a.asistente_id = interno.asistente_de_la_sesion())
     AND a.tipo IN ('vacaciones', 'franco')
     AND a.fecha_vuelta_real IS NULL
     AND a.fecha_inicio <= interno.hoy_de_la_prestadora(a.prestadora_id)
   ORDER BY a.fecha_inicio
   LIMIT 1;
$$;

ALTER FUNCTION public.mi_vuelta_de_vacaciones() OWNER TO "postgres";
COMMENT ON FUNCTION public.mi_vuelta_de_vacaciones() IS 'Las vacaciones o el franco en curso de quien pide que todavía no tienen la vuelta confirmada, y el día en que vuelve a trabajar.';
REVOKE ALL ON FUNCTION public.mi_vuelta_de_vacaciones() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mi_vuelta_de_vacaciones() FROM "anon";
GRANT ALL ON FUNCTION public.mi_vuelta_de_vacaciones() TO "service_role";
GRANT ALL ON FUNCTION public.mi_vuelta_de_vacaciones() TO "authenticated";

CREATE OR REPLACE FUNCTION public.confirmar_mi_vuelta(p_ausencia uuid) RETURNS date
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'interno'
    AS $$
DECLARE
  v_ausencia ausencias%ROWTYPE;
  v_hoy date;
  v_vuelta date;
BEGIN
  SELECT a.* INTO v_ausencia
    FROM ausencias a
   WHERE a.id = p_ausencia
     AND a.prestadora_id = interno.prestadora_actual()
     AND (a.usuario_id = auth.uid() OR a.asistente_id = interno.asistente_de_la_sesion())
     AND a.tipo IN ('vacaciones', 'franco')
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'no_encontrado' USING ERRCODE = 'P0001';
  END IF;

  v_hoy := interno.hoy_de_la_prestadora(v_ausencia.prestadora_id);
  -- Confirmar dos veces no es un error. Antes de empezar la ausencia no hay vuelta.
  IF v_ausencia.fecha_vuelta_real IS NOT NULL THEN
    RETURN v_ausencia.fecha_vuelta_real;
  END IF;
  IF v_ausencia.fecha_inicio > v_hoy THEN
    RAISE EXCEPTION 'no_encontrado' USING ERRCODE = 'P0001';
  END IF;

  v_vuelta := greatest(v_ausencia.fecha_fin + 1, v_hoy);
  -- Si confirma con la fecha pasada, la ausencia terminó ayer: los días del medio los cubrió
  -- otra persona. La lista de turnos afectados se vuelve a averiguar al abrirla.
  UPDATE ausencias a
     SET fecha_vuelta_real = v_vuelta,
         turnos_guardia_afectados = CASE WHEN v_vuelta - 1 = a.fecha_fin THEN a.turnos_guardia_afectados END,
         dias_computados = v_vuelta - a.fecha_inicio,
         fecha_fin = v_vuelta - 1
   WHERE a.id = v_ausencia.id AND a.prestadora_id = v_ausencia.prestadora_id;
  RETURN v_vuelta;
END;
$$;

ALTER FUNCTION public.confirmar_mi_vuelta(uuid) OWNER TO "postgres";
COMMENT ON FUNCTION public.confirmar_mi_vuelta(uuid) IS 'La persona que está de vacaciones o de franco confirma que vuelve. Sólo sobre las suyas.';
REVOKE ALL ON FUNCTION public.confirmar_mi_vuelta(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.confirmar_mi_vuelta(uuid) FROM "anon";
GRANT ALL ON FUNCTION public.confirmar_mi_vuelta(uuid) TO "service_role";
GRANT ALL ON FUNCTION public.confirmar_mi_vuelta(uuid) TO "authenticated";

CREATE OR REPLACE FUNCTION interno.aplicar_como_termina_la_ausencia() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'interno'
    AS $$
DECLARE
  v_tipo text;
  v_antes boolean;
  v_ahora boolean;
  v_hoy date := interno.hoy_de_la_prestadora(NEW.prestadora_id);
BEGIN
  FOREACH v_tipo IN ARRAY ARRAY['vacaciones', 'franco'] LOOP
    v_antes := interno.la_regla_pide_confirmar_la_vuelta(CASE WHEN TG_OP = 'UPDATE' THEN OLD.regla END, v_tipo);
    v_ahora := interno.la_regla_pide_confirmar_la_vuelta(NEW.regla, v_tipo);
    IF v_antes AND NOT v_ahora THEN
      -- Las que ya pasaron su fecha sin vuelta quedan como están: no se sabe si la persona volvió.
      UPDATE ausencias a SET fecha_vuelta_real = a.fecha_fin + 1
       WHERE a.prestadora_id = NEW.prestadora_id AND a.tipo = v_tipo
         AND a.fecha_vuelta_real IS NULL AND a.fecha_fin >= v_hoy;
    ELSIF v_ahora AND NOT v_antes THEN
      -- Las que no empezaron no las pudo confirmar nadie: la vuelta la había puesto la base.
      UPDATE ausencias a SET fecha_vuelta_real = NULL
       WHERE a.prestadora_id = NEW.prestadora_id AND a.tipo = v_tipo
         AND a.fecha_vuelta_real IS NOT NULL AND a.fecha_inicio > v_hoy;
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$;

ALTER FUNCTION interno.aplicar_como_termina_la_ausencia() OWNER TO "postgres";
COMMENT ON FUNCTION interno.aplicar_como_termina_la_ausencia() IS 'Cuando la Prestadora cambia si se confirma la vuelta de los francos o de las vacaciones, el cambio alcanza a las ausencias ya cargadas.';
REVOKE ALL ON FUNCTION interno.aplicar_como_termina_la_ausencia() FROM PUBLIC;
REVOKE ALL ON FUNCTION interno.aplicar_como_termina_la_ausencia() FROM "anon";
GRANT ALL ON FUNCTION interno.aplicar_como_termina_la_ausencia() TO "service_role";
GRANT ALL ON FUNCTION interno.aplicar_como_termina_la_ausencia() TO "authenticated";

CREATE OR REPLACE TRIGGER "aplicar_como_termina" AFTER INSERT OR UPDATE OF "regla" ON "public"."configuracion_ausencias" FOR EACH ROW EXECUTE FUNCTION interno.aplicar_como_termina_la_ausencia();

INSERT INTO public.mensajes_del_sistema (clave, i18n, admite_texto_propio, activo) VALUES
  ('vuelta_de_vacaciones_sin_confirmar.asunto_franco', '{"es-AR": "Vuelta de franco sin confirmar: {{nombre}}", "en": "Return from day off not confirmed: {{nombre}}", "pt-BR": "Retorno de folga sem confirmar: {{nombre}}"}'::jsonb, true, true),
  ('vuelta_de_vacaciones_sin_confirmar.cuerpo_franco', '{"es-AR": "El franco de {{nombre}} termina el {{fecha}} y no confirmó la vuelta. Llame para confirmarla.", "en": "{{nombre}}’s day off ends on {{fecha}} and the return is not confirmed. Call to confirm it.", "pt-BR": "A folga de {{nombre}} termina em {{fecha}} e o retorno não foi confirmado. Ligue para confirmá-lo."}'::jsonb, true, true),
  ('vuelta_de_vacaciones_sin_confirmar.cuerpo_franco_vencida', '{"es-AR": "El franco de {{nombre}} terminó el {{fecha}} y no confirmó la vuelta. Llame para confirmarla.", "en": "{{nombre}}’s day off ended on {{fecha}} and the return is not confirmed. Call to confirm it.", "pt-BR": "A folga de {{nombre}} terminou em {{fecha}} e o retorno não foi confirmado. Ligue para confirmá-lo."}'::jsonb, true, true),
  ('vuelta_de_vacaciones_de_coordinador_sin_confirmar.asunto_franco', '{"es-AR": "Vuelta de franco sin confirmar: {{nombre}}", "en": "Return from day off not confirmed: {{nombre}}", "pt-BR": "Retorno de folga sem confirmar: {{nombre}}"}'::jsonb, true, true),
  ('vuelta_de_vacaciones_de_coordinador_sin_confirmar.cuerpo_franco', '{"es-AR": "El franco de {{nombre}} termina el {{fecha}} y no confirmó la vuelta. Llame para confirmarla.", "en": "{{nombre}}’s day off ends on {{fecha}} and the return is not confirmed. Call to confirm it.", "pt-BR": "A folga de {{nombre}} termina em {{fecha}} e o retorno não foi confirmado. Ligue para confirmá-lo."}'::jsonb, true, true),
  ('vuelta_de_vacaciones_de_coordinador_sin_confirmar.cuerpo_franco_vencida', '{"es-AR": "El franco de {{nombre}} terminó el {{fecha}} y no confirmó la vuelta. Llame para confirmarla.", "en": "{{nombre}}’s day off ended on {{fecha}} and the return is not confirmed. Call to confirm it.", "pt-BR": "A folga de {{nombre}} terminou em {{fecha}} e o retorno não foi confirmado. Ligue para confirmá-lo."}'::jsonb, true, true);

NOTIFY pgrst, 'reload schema';

COMMIT;
