-- La emergencia que llega por WhatsApp es una alarma: suena en el Panel, se toma, se repite hasta que
-- alguien la atiende y le llega al Coordinador que corresponde y a la administración.
-- Además, en la búsqueda de reemplazo por una ausencia imprevista los mensajes dicen «reemplazo», y
-- los errores que ya dicen qué hacer no agregan «e intente nuevamente».

BEGIN;

-- 1. Las emergencias por WhatsApp.
CREATE TABLE IF NOT EXISTS "public"."emergencias_por_whatsapp" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "prestadora_id" "uuid" NOT NULL,
    "conversacion_id" "uuid" NOT NULL,
    "coordinador_id" "uuid",
    "reportado_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "atendida_at" timestamp with time zone,
    "atendida_por" "uuid",
    "ultima_notificacion_at" timestamp with time zone,
    "veces_notificado" integer DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "emergencias_por_whatsapp_atendida_completa" CHECK ((("atendida_at" IS NULL) = ("atendida_por" IS NULL)))
);


ALTER TABLE "public"."emergencias_por_whatsapp" OWNER TO "postgres";


COMMENT ON TABLE "public"."emergencias_por_whatsapp" IS 'Los mensajes de emergencia que llegaron por WhatsApp. Una abierta por conversación. No guarda el texto ni el teléfono: están en la conversación.';



COMMENT ON COLUMN "public"."emergencias_por_whatsapp"."coordinador_id" IS 'El Coordinador de los Servicios del Cliente que escribió. Vacío si no se lo reconoce o si hay más de uno: entonces la ven todos los Coordinadores.';

ALTER TABLE ONLY "public"."emergencias_por_whatsapp"
    ADD CONSTRAINT "emergencias_por_whatsapp_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."emergencias_por_whatsapp"
    ADD CONSTRAINT "emergencias_por_whatsapp_atendida_por_fkey" FOREIGN KEY ("atendida_por") REFERENCES "public"."usuarios"("id");
ALTER TABLE ONLY "public"."emergencias_por_whatsapp"
    ADD CONSTRAINT "emergencias_por_whatsapp_conversacion_id_fkey" FOREIGN KEY ("conversacion_id") REFERENCES "public"."conversaciones_whatsapp"("id") ON DELETE CASCADE;
ALTER TABLE ONLY "public"."emergencias_por_whatsapp"
    ADD CONSTRAINT "emergencias_por_whatsapp_coordinador_id_fkey" FOREIGN KEY ("coordinador_id") REFERENCES "public"."usuarios"("id");
ALTER TABLE ONLY "public"."emergencias_por_whatsapp"
    ADD CONSTRAINT "emergencias_por_whatsapp_prestadora_id_fkey" FOREIGN KEY ("prestadora_id") REFERENCES "public"."prestadoras"("id") ON DELETE CASCADE;

CREATE UNIQUE INDEX "emergencias_por_whatsapp_una_abierta" ON "public"."emergencias_por_whatsapp" USING "btree" ("conversacion_id") WHERE ("atendida_at" IS NULL);
CREATE INDEX "emergencias_por_whatsapp_sin_atender" ON "public"."emergencias_por_whatsapp" USING "btree" ("prestadora_id") WHERE ("atendida_at" IS NULL);

ALTER TABLE "public"."emergencias_por_whatsapp" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."emergencias_por_whatsapp" FROM PUBLIC, "anon", "authenticated", "trabajo_sin_persona";
GRANT ALL ON TABLE "public"."emergencias_por_whatsapp" TO "service_role";
GRANT SELECT ON TABLE "public"."emergencias_por_whatsapp" TO "authenticated";
GRANT SELECT,INSERT ON TABLE "public"."emergencias_por_whatsapp" TO "trabajo_sin_persona";
GRANT UPDATE("atendida_at") ON TABLE "public"."emergencias_por_whatsapp" TO "authenticated";
GRANT UPDATE("atendida_por") ON TABLE "public"."emergencias_por_whatsapp" TO "authenticated";
GRANT UPDATE("ultima_notificacion_at") ON TABLE "public"."emergencias_por_whatsapp" TO "trabajo_sin_persona";
GRANT UPDATE("veces_notificado") ON TABLE "public"."emergencias_por_whatsapp" TO "trabajo_sin_persona";

CREATE POLICY "administracion_atiende_emergencias_por_whatsapp" ON "public"."emergencias_por_whatsapp" FOR UPDATE TO "authenticated" USING ((("prestadora_id" = "interno"."prestadora_actual"()) AND "interno"."es_la_administracion_de_la_prestadora"("prestadora_id") AND ("atendida_at" IS NULL))) WITH CHECK ((("prestadora_id" = "interno"."prestadora_actual"()) AND "interno"."es_la_administracion_de_la_prestadora"("prestadora_id") AND ("atendida_at" IS NOT NULL) AND ("atendida_por" = "auth"."uid"())));

CREATE POLICY "administracion_lee_emergencias_por_whatsapp" ON "public"."emergencias_por_whatsapp" FOR SELECT TO "authenticated" USING ((("prestadora_id" = "interno"."prestadora_actual"()) AND "interno"."es_la_administracion_de_la_prestadora"("prestadora_id")));

CREATE POLICY "coordinador_atiende_emergencias_por_whatsapp" ON "public"."emergencias_por_whatsapp" FOR UPDATE TO "authenticated" USING ((("prestadora_id" = "interno"."prestadora_actual"()) AND "interno"."es_coordinador"() AND ("atendida_at" IS NULL) AND ((("coordinador_id" = ANY (( SELECT "interno"."coordinadores_que_represento"() AS "coordinadores_que_represento")::"uuid"[])) OR (("coordinador_id" IS NULL) AND (EXISTS ( SELECT 1
   FROM "public"."conversaciones_whatsapp" "c"
  WHERE ("c"."id" = "emergencias_por_whatsapp"."conversacion_id"))))) OR ("id" = ANY (( SELECT "interno"."alarmas_a_la_vista_del_coordinador"('emergencia_por_whatsapp'::"text") AS "alarmas_a_la_vista_del_coordinador")::"uuid"[]))))) WITH CHECK ((("prestadora_id" = "interno"."prestadora_actual"()) AND "interno"."es_coordinador"() AND ("atendida_at" IS NOT NULL) AND ("atendida_por" = "auth"."uid"())));

CREATE POLICY "coordinador_lee_emergencias_por_whatsapp" ON "public"."emergencias_por_whatsapp" FOR SELECT TO "authenticated" USING ((("prestadora_id" = "interno"."prestadora_actual"()) AND "interno"."es_coordinador"() AND (("coordinador_id" = ANY (( SELECT "interno"."coordinadores_que_represento"() AS "coordinadores_que_represento")::"uuid"[])) OR (("coordinador_id" IS NULL) AND (EXISTS ( SELECT 1
   FROM "public"."conversaciones_whatsapp" "c"
  WHERE ("c"."id" = "emergencias_por_whatsapp"."conversacion_id")))))));

CREATE POLICY "coordinador_ve_la_alarma_que_llego_a_todos" ON "public"."emergencias_por_whatsapp" FOR SELECT TO "authenticated" USING ((("prestadora_id" = "interno"."prestadora_actual"()) AND ("id" = ANY (( SELECT "interno"."alarmas_a_la_vista_del_coordinador"('emergencia_por_whatsapp'::"text") AS "alarmas_a_la_vista_del_coordinador")::"uuid"[]))));

CREATE POLICY "trabajo_sin_persona_de_esta_prestadora" ON "public"."emergencias_por_whatsapp" TO "trabajo_sin_persona" USING (("prestadora_id" = "interno"."prestadora_actual"())) WITH CHECK (("prestadora_id" = "interno"."prestadora_actual"()));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."emergencias_por_whatsapp" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE OR REPLACE TRIGGER "la_alarma_la_resuelve_quien_la_tomo" BEFORE UPDATE ON "public"."emergencias_por_whatsapp" FOR EACH ROW EXECUTE FUNCTION "interno"."la_alarma_la_resuelve_quien_la_tomo"();
CREATE OR REPLACE TRIGGER "trg_auditoria_acceso" AFTER INSERT OR DELETE OR UPDATE ON "public"."emergencias_por_whatsapp" FOR EACH ROW EXECUTE FUNCTION "public"."fn_auditoria_de_acceso_mutacion"();
CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."emergencias_por_whatsapp" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();

-- 2. La alarma nueva se puede tomar y sube de escalón, como las demás.
ALTER TABLE public.alarmas_tomadas
  DROP CONSTRAINT alarmas_tomadas_tipo_conocido,
  ADD CONSTRAINT alarmas_tomadas_tipo_conocido CHECK (tipo IN (
    'alerta_temprana_turno_guardia', 'incidente_relevo', 'turno_guardia_sin_cerrar',
    'incidente_turno_guardia_sin_cubrir', 'emergencia_turno_guardia', 'alarma_de_presencia', 'egreso_sin_relevo',
    'emergencia_por_whatsapp'));

ALTER TABLE public.escalones_de_alarma_avisados
  DROP CONSTRAINT escalones_de_alarma_avisados_tipo_conocido,
  ADD CONSTRAINT escalones_de_alarma_avisados_tipo_conocido CHECK (tipo IN (
    'alerta_temprana_turno_guardia', 'incidente_relevo', 'turno_guardia_sin_cerrar',
    'incidente_turno_guardia_sin_cubrir', 'emergencia_turno_guardia', 'egreso_sin_relevo',
    'emergencia_por_whatsapp'));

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
  ELSIF p_tipo = 'emergencia_por_whatsapp' THEN
    SELECT array_agg(x.id) INTO v_abiertas FROM emergencias_por_whatsapp x
     WHERE x.id = ANY (p_referencias) AND x.atendida_at IS NULL;
  END IF;
  RETURN coalesce(v_abiertas, '{}');
END;
$$;

CREATE OR REPLACE FUNCTION "interno"."la_alarma_esta_a_la_vista"("p_tipo" "text", "p_referencia" "uuid") RETURNS boolean
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public', 'interno'
    AS $_$
DECLARE
  v_tabla text := CASE p_tipo
    WHEN 'alerta_temprana_turno_guardia' THEN 'alertas_tempranas_turno_guardia'
    WHEN 'incidente_relevo' THEN 'incidentes_relevo'
    WHEN 'incidente_turno_guardia_sin_cubrir' THEN 'incidentes_turno_guardia_sin_cubrir'
    WHEN 'emergencia_turno_guardia' THEN 'emergencias_turno_guardia'
    WHEN 'turno_guardia_sin_cerrar' THEN 'turnos_guardia'
    WHEN 'egreso_sin_relevo' THEN 'egresos_sin_relevo'
    WHEN 'emergencia_por_whatsapp' THEN 'emergencias_por_whatsapp'
  END;
  v_antes text := coalesce(current_setting('careonys.lectura_de_salud', true), '');
  v_la_ve boolean;
BEGIN
  IF v_tabla IS NULL OR p_referencia IS NULL THEN
    RETURN false;
  END IF;
  IF v_tabla = 'emergencias_turno_guardia' THEN
    PERFORM set_config('careonys.lectura_de_salud', 'anotada', true);
  END IF;
  EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I WHERE id = $1)', v_tabla) INTO v_la_ve USING p_referencia;
  IF v_tabla = 'emergencias_turno_guardia' THEN
    PERFORM set_config('careonys.lectura_de_salud', v_antes, true);
  END IF;
  RETURN coalesce(v_la_ve, false);
END;
$_$;

CREATE OR REPLACE FUNCTION "interno"."la_alarma_la_resuelve_quien_la_tomo"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public', 'interno'
    AS $$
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
  ELSIF TG_TABLE_NAME = 'egresos_sin_relevo' THEN
    v_tipo := 'egreso_sin_relevo';
    v_resuelve := OLD.atendido_at IS NULL AND NEW.atendido_at IS NOT NULL;
    v_actor := coalesce(v_actor, NEW.atendido_por);
  ELSIF TG_TABLE_NAME = 'emergencias_por_whatsapp' THEN
    v_tipo := 'emergencia_por_whatsapp';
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
$$;

-- 3. Los mensajes al Coordinador y a la administración. Sin el contenido del mensaje que llegó, ni el
--    nombre ni el teléfono de quien escribió.
INSERT INTO public.mensajes_del_sistema (clave, i18n, admite_texto_propio, activo) VALUES
  ('emergencia_por_whatsapp.asunto', '{"es-AR": "Emergencia por WhatsApp", "en": "Emergency on WhatsApp", "pt-BR": "Emergência pelo WhatsApp"}'::jsonb, true, true),
  ('emergencia_por_whatsapp.texto', '{"es-AR": "Llegó un mensaje de emergencia por WhatsApp. Léalo en el Panel, en Comunicación.", "en": "An emergency message arrived on WhatsApp. Read it in the Panel, under Communication.", "pt-BR": "Chegou uma mensagem de emergência pelo WhatsApp. Leia-a no Painel, em Comunicação."}'::jsonb, true, true),
  ('emergencia_por_whatsapp.texto_con_telefono', '{"es-AR": "Llegó un mensaje de emergencia por WhatsApp. Léalo en el Panel, en Comunicación. Teléfono de emergencias médicas: {{telefono}}.", "en": "An emergency message arrived on WhatsApp. Read it in the Panel, under Communication. Medical emergency number: {{telefono}}.", "pt-BR": "Chegou uma mensagem de emergência pelo WhatsApp. Leia-a no Painel, em Comunicação. Telefone de emergências médicas: {{telefono}}."}'::jsonb, true, true);

-- 4. Los textos de fábrica que cambian. Los que escribió cada Prestadora no se tocan.
UPDATE public.mensajes_del_sistema
  SET i18n = '{"es-AR": "Un reemplazo puede cubrir el turno de guardia", "en": "A replacement can cover the guard shift", "pt-BR": "Um substituto pode cobrir o turno de plantão"}'::jsonb
  WHERE clave = 'relevo_disponible.asunto' AND prestadora_id IS NULL;
UPDATE public.mensajes_del_sistema
  SET i18n = '{"es-AR": "{{nombre}} puede cubrir el turno de guardia del {{fecha}}, de {{horaInicio}} a {{horaFin}}, y llega en {{minutos}} minutos. Elija el reemplazo o descarte la respuesta desde el Panel.", "en": "{{nombre}} can cover the guard shift on {{fecha}}, from {{horaInicio}} to {{horaFin}}, and arrives in {{minutos}} minutes. Choose the replacement or discard the answer from the Panel.", "pt-BR": "{{nombre}} pode cobrir o turno de plantão de {{fecha}}, das {{horaInicio}} às {{horaFin}}, e chega em {{minutos}} minutos. Escolha o substituto ou descarte a resposta pelo Painel."}'::jsonb
  WHERE clave = 'relevo_disponible.texto' AND prestadora_id IS NULL;
UPDATE public.mensajes_del_sistema
  SET i18n = '{"es-AR": "{{nombre}} puede cubrir el turno de guardia del {{fecha}}, de {{horaInicio}} a {{horaFin}}. Elija el reemplazo o descarte la respuesta desde el Panel.", "en": "{{nombre}} can cover the guard shift on {{fecha}}, from {{horaInicio}} to {{horaFin}}. Choose the replacement or discard the answer from the Panel.", "pt-BR": "{{nombre}} pode cobrir o turno de plantão de {{fecha}}, das {{horaInicio}} às {{horaFin}}. Escolha o substituto ou descarte a resposta pelo Painel."}'::jsonb
  WHERE clave = 'relevo_disponible.texto_sin_minutos' AND prestadora_id IS NULL;
UPDATE public.mensajes_del_sistema
  SET i18n = '{"es-AR": "El turno de guardia por el que se le consultó ya no necesita reemplazo.", "en": "The guard shift you were asked about no longer needs a replacement.", "pt-BR": "O turno de plantão sobre o qual foi consultado já não precisa de substituto."}'::jsonb
  WHERE clave = 'relevo_cerrado.cuerpo' AND prestadora_id IS NULL;
UPDATE public.mensajes_del_sistema
  SET i18n = '{"es-AR": "La foto es demasiado pesada. Elija una foto más liviana.", "en": "The photo is too large. Choose a smaller photo.", "pt-BR": "A foto é grande demais. Escolha uma foto menor."}'::jsonb
  WHERE clave = 'postulacion_publica.archivo_demasiado_grande' AND prestadora_id IS NULL;
UPDATE public.mensajes_del_sistema
  SET i18n = '{"es-AR": "La dirección del formulario no es correcta. Verifique el enlace.", "en": "The form address is not valid. Check the link.", "pt-BR": "O endereço do formulário não é válido. Verifique o link."}'::jsonb
  WHERE clave = 'postulacion_publica.prestadora_no_reconocida' AND prestadora_id IS NULL;
UPDATE public.mensajes_del_sistema
  SET i18n = '{"es-AR": "Esta persona no tiene documento cargado. Complete el documento en Contactos.", "en": "This person has no identity document on file. Complete the document in Contacts.", "pt-BR": "Esta pessoa não tem documento cadastrado. Complete o documento em Contatos."}'::jsonb
  WHERE clave = 'personas.error.la_persona_no_tiene_documento' AND prestadora_id IS NULL;

NOTIFY pgrst, 'reload schema';

COMMIT;
