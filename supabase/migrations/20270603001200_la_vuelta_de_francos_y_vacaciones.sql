-- La vuelta de los francos y de las vacaciones.
--
-- Un franco termina solo: la persona vuelve al día siguiente, sin ningún mensaje. De unas
-- vacaciones, la persona confirma que vuelve desde su aplicación o desde el Panel; si no lo hace,
-- el sistema le pide a quien corresponde que la llame, unos días antes de que terminen.
BEGIN;

ALTER TABLE public.ausencias DROP CONSTRAINT ausencias_tipo_check;
ALTER TABLE public.ausencias ADD CONSTRAINT "ausencias_tipo_check" CHECK (("tipo" = ANY (ARRAY['enfermedad_inculpable'::"text", 'accidente_inculpable'::"text", 'vacaciones'::"text", 'franco'::"text", 'otra_licencia'::"text", 'ausencia_no_justificada'::"text", 'suspension_por_documentos'::"text"])));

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

  IF NEW.tipo = 'franco' AND (NEW.fecha_vuelta_real IS NULL OR v_cambio_el_fin) THEN
    NEW.fecha_vuelta_real := NEW.fecha_fin + 1;
  ELSIF NEW.tipo = 'vacaciones' AND v_cambio_el_fin
        AND NEW.fecha_vuelta_real > interno.hoy_de_la_prestadora(NEW.prestadora_id) THEN
    -- La vuelta estaba confirmada para otra fecha: se confirma de nuevo.
    NEW.fecha_vuelta_real := NULL;
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION interno.poner_la_vuelta_de_la_ausencia() OWNER TO "postgres";
COMMENT ON FUNCTION interno.poner_la_vuelta_de_la_ausencia() IS 'Un franco termina solo: la persona vuelve al día siguiente del último. Si se corren unas vacaciones con la vuelta ya confirmada, hay que confirmarla de nuevo.';
REVOKE ALL ON FUNCTION interno.poner_la_vuelta_de_la_ausencia() FROM PUBLIC;
REVOKE ALL ON FUNCTION interno.poner_la_vuelta_de_la_ausencia() FROM "anon";
GRANT ALL ON FUNCTION interno.poner_la_vuelta_de_la_ausencia() TO "service_role";
GRANT ALL ON FUNCTION interno.poner_la_vuelta_de_la_ausencia() TO "authenticated";
GRANT ALL ON FUNCTION interno.poner_la_vuelta_de_la_ausencia() TO trabajo_sin_persona;

CREATE OR REPLACE TRIGGER "poner_la_vuelta" BEFORE INSERT OR UPDATE OF "tipo", "fecha_fin", "fecha_vuelta_real" ON "public"."ausencias" FOR EACH ROW EXECUTE FUNCTION interno.poner_la_vuelta_de_la_ausencia();

CREATE OR REPLACE FUNCTION public.mi_vuelta_de_vacaciones() RETURNS TABLE(ausencia_id uuid, vuelve_el date)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'interno'
    AS $$
  SELECT a.id, greatest(a.fecha_fin + 1, interno.hoy_de_la_prestadora(a.prestadora_id))
    FROM ausencias a
   WHERE a.prestadora_id = interno.prestadora_actual()
     AND (a.usuario_id = auth.uid() OR a.asistente_id = interno.asistente_de_la_sesion())
     AND a.tipo = 'vacaciones'
     AND a.fecha_vuelta_real IS NULL
     AND a.fecha_inicio <= interno.hoy_de_la_prestadora(a.prestadora_id)
   ORDER BY a.fecha_inicio
   LIMIT 1;
$$;

ALTER FUNCTION public.mi_vuelta_de_vacaciones() OWNER TO "postgres";
COMMENT ON FUNCTION public.mi_vuelta_de_vacaciones() IS 'Las vacaciones en curso de quien pide que todavía no tienen la vuelta confirmada, y el día en que vuelve a trabajar.';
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
     AND a.tipo = 'vacaciones'
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'no_encontrado' USING ERRCODE = 'P0001';
  END IF;

  v_hoy := interno.hoy_de_la_prestadora(v_ausencia.prestadora_id);
  -- Confirmar dos veces no es un error. Antes de empezar las vacaciones no hay vuelta.
  IF v_ausencia.fecha_vuelta_real IS NOT NULL THEN
    RETURN v_ausencia.fecha_vuelta_real;
  END IF;
  IF v_ausencia.fecha_inicio > v_hoy THEN
    RAISE EXCEPTION 'no_encontrado' USING ERRCODE = 'P0001';
  END IF;

  v_vuelta := greatest(v_ausencia.fecha_fin + 1, v_hoy);
  -- Si confirma con la fecha pasada, las vacaciones terminaron ayer: los días del medio los cubrió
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
COMMENT ON FUNCTION public.confirmar_mi_vuelta(uuid) IS 'La persona que está de vacaciones confirma que vuelve. Sólo sobre las suyas.';
REVOKE ALL ON FUNCTION public.confirmar_mi_vuelta(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.confirmar_mi_vuelta(uuid) FROM "anon";
GRANT ALL ON FUNCTION public.confirmar_mi_vuelta(uuid) TO "service_role";
GRANT ALL ON FUNCTION public.confirmar_mi_vuelta(uuid) TO "authenticated";

INSERT INTO public.mensajes_del_sistema (clave, i18n, admite_texto_propio, activo) VALUES
  ('vuelta_de_vacaciones_sin_confirmar.asunto', '{"es-AR": "Vuelta de vacaciones sin confirmar: {{nombre}}", "en": "Return from vacation not confirmed: {{nombre}}", "pt-BR": "Retorno de férias sem confirmar: {{nombre}}"}'::jsonb, true, true),
  ('vuelta_de_vacaciones_sin_confirmar.cuerpo', '{"es-AR": "Las vacaciones de {{nombre}} terminan el {{fecha}} y no confirmó la vuelta. Llame para confirmarla.", "en": "{{nombre}}’s vacation ends on {{fecha}} and the return is not confirmed. Call to confirm it.", "pt-BR": "As férias de {{nombre}} terminam em {{fecha}} e o retorno não foi confirmado. Ligue para confirmá-lo."}'::jsonb, true, true),
  ('vuelta_de_vacaciones_sin_confirmar.cuerpo_vencida', '{"es-AR": "Las vacaciones de {{nombre}} terminaron el {{fecha}} y no confirmó la vuelta. Llame para confirmarla.", "en": "{{nombre}}’s vacation ended on {{fecha}} and the return is not confirmed. Call to confirm it.", "pt-BR": "As férias de {{nombre}} terminaram em {{fecha}} e o retorno não foi confirmado. Ligue para confirmá-lo."}'::jsonb, true, true),
  ('vuelta_de_vacaciones_de_coordinador_sin_confirmar.asunto', '{"es-AR": "Vuelta de vacaciones sin confirmar: {{nombre}}", "en": "Return from vacation not confirmed: {{nombre}}", "pt-BR": "Retorno de férias sem confirmar: {{nombre}}"}'::jsonb, true, true),
  ('vuelta_de_vacaciones_de_coordinador_sin_confirmar.cuerpo', '{"es-AR": "Las vacaciones de {{nombre}} terminan el {{fecha}} y no confirmó la vuelta. Llame para confirmarla.", "en": "{{nombre}}’s vacation ends on {{fecha}} and the return is not confirmed. Call to confirm it.", "pt-BR": "As férias de {{nombre}} terminam em {{fecha}} e o retorno não foi confirmado. Ligue para confirmá-lo."}'::jsonb, true, true),
  ('vuelta_de_vacaciones_de_coordinador_sin_confirmar.cuerpo_vencida', '{"es-AR": "Las vacaciones de {{nombre}} terminaron el {{fecha}} y no confirmó la vuelta. Llame para confirmarla.", "en": "{{nombre}}’s vacation ended on {{fecha}} and the return is not confirmed. Call to confirm it.", "pt-BR": "As férias de {{nombre}} terminaram em {{fecha}} e o retorno não foi confirmado. Ligue para confirmá-lo."}'::jsonb, true, true);

NOTIFY pgrst, 'reload schema';

COMMIT;
