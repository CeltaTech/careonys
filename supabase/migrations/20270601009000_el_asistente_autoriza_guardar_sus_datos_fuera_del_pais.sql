-- El Asistente también autoriza a guardar sus propios datos fuera del país. La firma él desde su
-- aplicación, o la carga la Prestadora con el documento firmado. Cada Prestadora puede tener su
-- propio texto. La autorización se puede revocar. Si falta la firma, nada se frena.
--
-- Aparece en los mismos países que la del Contratante: los que tienen "exigido" en verdadero en
-- "autorizacion_datos_en_el_exterior_por_pais". No hay nada más que encender.
--
-- CÓMO SE VUELVE ATRÁS. Borrar las políticas del depósito, las funciones y las dos tablas de esta
-- migración, y volver a crear "es_una_autorizacion_cargada" sin la tercera tabla; se pierden las
-- autorizaciones firmadas por los Asistentes.

COMMENT ON TABLE "public"."autorizacion_datos_en_el_exterior_por_pais" IS 'Si la ley de cada país exige que el Contratante y el Asistente autoricen guardar sus datos fuera del país, con la norma. La autorización aparece sólo donde "exigido" es verdadero: si cambia la ley de un país, se cambia ese dato.';

CREATE TABLE IF NOT EXISTS "public"."autorizaciones_datos_en_el_exterior_del_asistente" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "prestadora_id" "uuid" NOT NULL,
    "asistente_id" "uuid" NOT NULL,
    "metodo" "text" NOT NULL,
    "estado" "text" NOT NULL,
    "documento_texto" "text" NOT NULL,
    "documento_verificador" "text" NOT NULL,
    "documento_idioma" "text" NOT NULL,
    "archivo_url" "text",
    "motivo_rechazo" "text",
    "cargado_por" "uuid" NOT NULL,
    "revisado_por" "uuid",
    "revisado_en" timestamp with time zone,
    "retirada_por" "uuid",
    "retirada_en" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "datos_exterior_asistente_check" CHECK ((("metodo" = 'aplicacion'::"text") OR ("archivo_url" IS NOT NULL))),
    CONSTRAINT "datos_exterior_asistente_check1" CHECK ((("estado" <> 'rechazada'::"text") OR ("length"("btrim"(COALESCE("motivo_rechazo", ''::"text"))) > 0))),
    CONSTRAINT "datos_exterior_asistente_documento_idioma_check" CHECK (("documento_idioma" = ANY (ARRAY['es-AR'::"text", 'en'::"text", 'pt-BR'::"text"]))),
    CONSTRAINT "datos_exterior_asistente_estado_check" CHECK (("estado" = ANY (ARRAY['pendiente'::"text", 'aceptada'::"text", 'rechazada'::"text", 'retirada'::"text"]))),
    CONSTRAINT "datos_exterior_asistente_metodo_check" CHECK (("metodo" = ANY (ARRAY['aplicacion'::"text", 'documento_firmado_panel'::"text", 'documento_firmado_asistente'::"text"])))
);

CREATE TABLE IF NOT EXISTS "public"."textos_autorizacion_datos_en_el_exterior_del_asistente" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "prestadora_id" "uuid" NOT NULL,
    "idioma" "text" NOT NULL,
    "cuerpo" "text" NOT NULL,
    "actualizado_por" "uuid",
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "textos_datos_exterior_asistente_cuerpo_check" CHECK (("length"("btrim"("cuerpo")) > 0)),
    CONSTRAINT "textos_datos_exterior_asistente_idioma_check" CHECK (("idioma" = ANY (ARRAY['es-AR'::"text", 'en'::"text", 'pt-BR'::"text"])))
);

ALTER TABLE ONLY "public"."autorizaciones_datos_en_el_exterior_del_asistente"
    ADD CONSTRAINT "datos_exterior_asistente_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."textos_autorizacion_datos_en_el_exterior_del_asistente"
    ADD CONSTRAINT "textos_datos_exterior_asistente_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."textos_autorizacion_datos_en_el_exterior_del_asistente"
    ADD CONSTRAINT "textos_datos_exterior_asistente_prestadora_id_idioma_key" UNIQUE ("prestadora_id", "idioma");

ALTER TABLE "public"."autorizaciones_datos_en_el_exterior_del_asistente" OWNER TO "postgres";

ALTER TABLE "public"."textos_autorizacion_datos_en_el_exterior_del_asistente" OWNER TO "postgres";

ALTER TABLE "public"."autorizaciones_datos_en_el_exterior_del_asistente" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."textos_autorizacion_datos_en_el_exterior_del_asistente" ENABLE ROW LEVEL SECURITY;

ALTER TABLE ONLY "public"."autorizaciones_datos_en_el_exterior_del_asistente"
    ADD CONSTRAINT "datos_exterior_asistente_cargado_por_fkey" FOREIGN KEY ("cargado_por") REFERENCES "public"."usuarios"("id");

ALTER TABLE ONLY "public"."autorizaciones_datos_en_el_exterior_del_asistente"
    ADD CONSTRAINT "datos_exterior_asistente_asistente_id_fkey" FOREIGN KEY ("asistente_id") REFERENCES "public"."asistentes"("id");

ALTER TABLE ONLY "public"."autorizaciones_datos_en_el_exterior_del_asistente"
    ADD CONSTRAINT "datos_exterior_asistente_prestadora_id_fkey" FOREIGN KEY ("prestadora_id") REFERENCES "public"."prestadoras"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."autorizaciones_datos_en_el_exterior_del_asistente"
    ADD CONSTRAINT "datos_exterior_asistente_revisado_por_fkey" FOREIGN KEY ("revisado_por") REFERENCES "public"."usuarios"("id");

ALTER TABLE ONLY "public"."autorizaciones_datos_en_el_exterior_del_asistente"
    ADD CONSTRAINT "datos_exterior_asistente_retirada_por_fkey" FOREIGN KEY ("retirada_por") REFERENCES "public"."usuarios"("id");

ALTER TABLE ONLY "public"."textos_autorizacion_datos_en_el_exterior_del_asistente"
    ADD CONSTRAINT "textos_datos_exterior_asistente_actualizado_por_fkey" FOREIGN KEY ("actualizado_por") REFERENCES "public"."usuarios"("id");

ALTER TABLE ONLY "public"."textos_autorizacion_datos_en_el_exterior_del_asistente"
    ADD CONSTRAINT "textos_datos_exterior_asistente_prestadora_id_fkey" FOREIGN KEY ("prestadora_id") REFERENCES "public"."prestadoras"("id") ON DELETE CASCADE;

CREATE OR REPLACE FUNCTION "interno"."documento_datos_en_el_exterior_del_asistente"("p_asistente" "uuid", "p_idioma" "text") RETURNS TABLE("titulo" "text", "texto" "text", "verificador" "text", "idioma" "text")
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
  WITH datos AS (
    SELECT a.prestadora_id, pr.pais, pr.nombre_fantasia, a.nombre AS asistente
      FROM asistentes a
      JOIN prestadoras pr ON pr.id = a.prestadora_id
     WHERE a.id = p_asistente
  ),
  fabrica AS (
    SELECT t.titulo, t.cuerpo
      FROM textos_consentimiento t, datos d
     WHERE t.clave = 'autorizacion_datos_en_el_exterior_del_asistente'
       AND t.jurisdiccion = d.pais
       AND t.idioma = p_idioma
       AND NOT t.es_borrador
       AND t.vigente_hasta IS NULL
       AND interno.el_pais_exige_autorizar_datos_en_el_exterior(d.pais)
     ORDER BY t.version DESC
     LIMIT 1
  ),
  armado AS (
    SELECT f.titulo,
           replace(replace(coalesce(o.cuerpo, f.cuerpo), '{{prestadora}}', d.nombre_fantasia), '{{asistente}}', d.asistente) AS texto
      FROM datos d
      JOIN fabrica f ON true
      LEFT JOIN textos_autorizacion_datos_en_el_exterior_del_asistente o ON o.prestadora_id = d.prestadora_id AND o.idioma = p_idioma
  )
  SELECT a.titulo, a.texto, encode(sha256(convert_to(a.texto, 'UTF8')), 'hex'), p_idioma
    FROM armado a;
$$;

CREATE OR REPLACE FUNCTION "public"."cerrar_datos_en_el_exterior_del_asistente_con_documento"("p_asistente" "uuid", "p_archivo" "text", "p_idioma" "text") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
DECLARE
  v_quien uuid := auth.uid();
  v_prestadora uuid := interno.prestadora_actual();
  v_doc record;
  v_id uuid;
BEGIN
  IF v_quien IS NULL OR NOT interno.es_personal_de_la_prestadora() THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;
  IF NOT public.alcanza_al_asistente_la_sesion(p_asistente) THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;
  IF p_archivo NOT LIKE v_prestadora::text || '/' || p_asistente::text || '/autorizacion-%' THEN
    RAISE EXCEPTION 'archivo_invalido' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM autorizaciones_datos_en_el_exterior_del_asistente
              WHERE asistente_id = p_asistente AND estado IN ('aceptada', 'pendiente')) THEN
    RAISE EXCEPTION 'ya_hay_una_autorizacion' USING ERRCODE = '23505';
  END IF;

  SELECT * INTO v_doc FROM interno.documento_datos_en_el_exterior_del_asistente(p_asistente, p_idioma);
  IF v_doc.texto IS NULL THEN
    RAISE EXCEPTION 'sin_texto' USING ERRCODE = '22023';
  END IF;

  INSERT INTO autorizaciones_datos_en_el_exterior_del_asistente
    (prestadora_id, asistente_id, metodo, estado, documento_texto, documento_verificador, documento_idioma,
     archivo_url, cargado_por, revisado_por, revisado_en)
  VALUES
    (v_prestadora, p_asistente, 'documento_firmado_panel', 'aceptada', v_doc.texto, v_doc.verificador, p_idioma,
     p_archivo, v_quien, v_quien, now())
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION "public"."documento_autorizacion_datos_en_el_exterior_del_asistente"("p_asistente" "uuid", "p_idioma" "text") RETURNS TABLE("titulo" "text", "texto" "text", "verificador" "text", "idioma" "text")
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
DECLARE
  v_prestadora uuid;
BEGIN
  SELECT a.prestadora_id INTO v_prestadora FROM asistentes a WHERE a.id = p_asistente;
  IF v_prestadora IS NULL OR v_prestadora <> interno.prestadora_actual() THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;
  IF auth.jwt() ->> 'role' IS DISTINCT FROM 'trabajo_sin_persona'
     AND NOT (interno.es_personal_de_la_prestadora() AND public.alcanza_al_asistente_la_sesion(p_asistente))
     AND interno.es_su_propio_legajo_de_asistente(p_asistente) IS NOT TRUE THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT * FROM interno.documento_datos_en_el_exterior_del_asistente(p_asistente, p_idioma);
END;
$$;

CREATE OR REPLACE FUNCTION "public"."registrar_autorizacion_datos_en_el_exterior_del_asistente"("p_usuario" "uuid", "p_asistente" "uuid", "p_idioma" "text", "p_verificador" "text", "p_archivo" "text") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
DECLARE
  v_prestadora uuid := interno.prestadora_actual();
  v_doc record;
  v_id uuid;
BEGIN
  IF auth.jwt() ->> 'role' IS DISTINCT FROM 'trabajo_sin_persona' OR v_prestadora IS NULL THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM asistentes a
     WHERE a.id = p_asistente AND a.prestadora_id = v_prestadora AND a.usuario_id = p_usuario
  ) THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM autorizaciones_datos_en_el_exterior_del_asistente
              WHERE asistente_id = p_asistente AND estado IN ('aceptada', 'pendiente')) THEN
    RAISE EXCEPTION 'ya_hay_una_autorizacion' USING ERRCODE = '23505';
  END IF;

  SELECT * INTO v_doc FROM interno.documento_datos_en_el_exterior_del_asistente(p_asistente, p_idioma);
  IF v_doc.texto IS NULL THEN
    RAISE EXCEPTION 'sin_texto' USING ERRCODE = '22023';
  END IF;

  IF p_archivo IS NULL THEN
    IF p_verificador IS DISTINCT FROM v_doc.verificador THEN
      RAISE EXCEPTION 'el_texto_cambio' USING ERRCODE = '22023';
    END IF;
    INSERT INTO autorizaciones_datos_en_el_exterior_del_asistente
      (prestadora_id, asistente_id, metodo, estado, documento_texto, documento_verificador, documento_idioma,
       cargado_por, revisado_en)
    VALUES
      (v_prestadora, p_asistente, 'aplicacion', 'aceptada', v_doc.texto, v_doc.verificador, p_idioma,
       p_usuario, now())
    RETURNING id INTO v_id;
  ELSE
    IF p_archivo NOT LIKE v_prestadora::text || '/' || p_asistente::text || '/autorizacion-%' THEN
      RAISE EXCEPTION 'archivo_invalido' USING ERRCODE = '22023';
    END IF;
    INSERT INTO autorizaciones_datos_en_el_exterior_del_asistente
      (prestadora_id, asistente_id, metodo, estado, documento_texto, documento_verificador, documento_idioma,
       archivo_url, cargado_por)
    VALUES
      (v_prestadora, p_asistente, 'documento_firmado_asistente', 'pendiente', v_doc.texto, v_doc.verificador, p_idioma,
       p_archivo, p_usuario)
    RETURNING id INTO v_id;
  END IF;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION "public"."revisar_autorizacion_datos_en_el_exterior_del_asistente"("p_autorizacion" "uuid", "p_estado" "text", "p_motivo" "text") RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
DECLARE
  v_quien uuid := auth.uid();
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
BEGIN
  IF v_quien IS NULL OR NOT interno.es_personal_de_la_prestadora() THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;
  IF p_estado NOT IN ('aceptada', 'rechazada', 'retirada') THEN
    RAISE EXCEPTION 'estado_invalido' USING ERRCODE = '22023';
  END IF;
  IF p_estado = 'rechazada' AND v_motivo IS NULL THEN
    RAISE EXCEPTION 'falta_el_motivo' USING ERRCODE = '22023';
  END IF;

  -- El retiro alcanza sólo a la autorización vigente y conserva quién la había aprobado y cuándo.
  IF p_estado = 'retirada' THEN
    UPDATE autorizaciones_datos_en_el_exterior_del_asistente a
       SET estado = 'retirada', retirada_por = v_quien, retirada_en = now()
     WHERE a.id = p_autorizacion
       AND a.prestadora_id = interno.prestadora_actual()
       AND a.estado = 'aceptada'
       AND public.alcanza_al_asistente_la_sesion(a.asistente_id);
    RETURN FOUND;
  END IF;

  UPDATE autorizaciones_datos_en_el_exterior_del_asistente a
     SET estado = p_estado,
         motivo_rechazo = CASE WHEN p_estado = 'rechazada' THEN v_motivo END,
         revisado_por = v_quien,
         revisado_en = now()
   WHERE a.id = p_autorizacion
     AND a.prestadora_id = interno.prestadora_actual()
     AND a.estado = 'pendiente'
     AND public.alcanza_al_asistente_la_sesion(a.asistente_id);
  RETURN FOUND;
END;
$$;

ALTER FUNCTION "interno"."documento_datos_en_el_exterior_del_asistente"("p_asistente" "uuid", "p_idioma" "text") OWNER TO "postgres";

ALTER FUNCTION "public"."cerrar_datos_en_el_exterior_del_asistente_con_documento"("p_asistente" "uuid", "p_archivo" "text", "p_idioma" "text") OWNER TO "postgres";

ALTER FUNCTION "public"."documento_autorizacion_datos_en_el_exterior_del_asistente"("p_asistente" "uuid", "p_idioma" "text") OWNER TO "postgres";

ALTER FUNCTION "public"."registrar_autorizacion_datos_en_el_exterior_del_asistente"("p_usuario" "uuid", "p_asistente" "uuid", "p_idioma" "text", "p_verificador" "text", "p_archivo" "text") OWNER TO "postgres";

ALTER FUNCTION "public"."revisar_autorizacion_datos_en_el_exterior_del_asistente"("p_autorizacion" "uuid", "p_estado" "text", "p_motivo" "text") OWNER TO "postgres";

CREATE INDEX "datos_exterior_asistente_prestadora" ON "public"."autorizaciones_datos_en_el_exterior_del_asistente" USING "btree" ("prestadora_id");

CREATE UNIQUE INDEX "datos_exterior_asistente_una_aceptada" ON "public"."autorizaciones_datos_en_el_exterior_del_asistente" USING "btree" ("asistente_id") WHERE ("estado" = 'aceptada'::"text");

CREATE UNIQUE INDEX "datos_exterior_asistente_una_pendiente" ON "public"."autorizaciones_datos_en_el_exterior_del_asistente" USING "btree" ("asistente_id") WHERE ("estado" = 'pendiente'::"text");

CREATE OR REPLACE TRIGGER "trg_auditoria_acceso" AFTER INSERT OR DELETE OR UPDATE ON "public"."autorizaciones_datos_en_el_exterior_del_asistente" FOR EACH ROW EXECUTE FUNCTION "public"."fn_auditoria_de_acceso_mutacion"();

CREATE OR REPLACE TRIGGER "trg_auditoria_acceso" AFTER INSERT OR DELETE OR UPDATE ON "public"."textos_autorizacion_datos_en_el_exterior_del_asistente" FOR EACH ROW EXECUTE FUNCTION "public"."fn_auditoria_de_acceso_mutacion"();

CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."autorizaciones_datos_en_el_exterior_del_asistente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();

CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."textos_autorizacion_datos_en_el_exterior_del_asistente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();

CREATE POLICY "datos_exterior_asistente_las_lee_el_trabajo" ON "public"."autorizaciones_datos_en_el_exterior_del_asistente" FOR SELECT TO "trabajo_sin_persona" USING (("prestadora_id" = "interno"."prestadora_actual"()));

CREATE POLICY "datos_exterior_asistente_las_ve_el_asistente" ON "public"."autorizaciones_datos_en_el_exterior_del_asistente" FOR SELECT TO "authenticated" USING ((("prestadora_id" = "interno"."prestadora_actual"()) AND ("asistente_id" = "interno"."asistente_de_la_sesion"())));

CREATE POLICY "datos_exterior_asistente_las_ve_el_coordinador" ON "public"."autorizaciones_datos_en_el_exterior_del_asistente" FOR SELECT TO "authenticated" USING ((("prestadora_id" = "interno"."prestadora_actual"()) AND "interno"."coordinador_alcanza_asistente"("asistente_id")));

CREATE POLICY "datos_exterior_asistente_las_ve_la_administracion" ON "public"."autorizaciones_datos_en_el_exterior_del_asistente" FOR SELECT TO "authenticated" USING ("interno"."es_la_administracion_de_la_prestadora"("prestadora_id"));

CREATE POLICY "textos_datos_exterior_asistente_los_escribe_la_administracion" ON "public"."textos_autorizacion_datos_en_el_exterior_del_asistente" TO "authenticated" USING ("interno"."es_la_administracion_de_la_prestadora"("prestadora_id")) WITH CHECK ("interno"."es_la_administracion_de_la_prestadora"("prestadora_id"));

CREATE POLICY "textos_datos_exterior_asistente_los_lee_el_trabajo" ON "public"."textos_autorizacion_datos_en_el_exterior_del_asistente" FOR SELECT TO "trabajo_sin_persona" USING (("prestadora_id" = "interno"."prestadora_actual"()));

CREATE POLICY "textos_datos_exterior_asistente_los_lee_su_prestadora" ON "public"."textos_autorizacion_datos_en_el_exterior_del_asistente" FOR SELECT TO "authenticated" USING ("interno"."lee_la_configuracion"("prestadora_id"));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."autorizaciones_datos_en_el_exterior_del_asistente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."textos_autorizacion_datos_en_el_exterior_del_asistente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

REVOKE ALL ON TABLE "public"."autorizaciones_datos_en_el_exterior_del_asistente" FROM PUBLIC, "anon", "authenticated", "trabajo_sin_persona";

REVOKE ALL ON TABLE "public"."textos_autorizacion_datos_en_el_exterior_del_asistente" FROM PUBLIC, "anon", "authenticated", "trabajo_sin_persona";

REVOKE ALL ON FUNCTION "interno"."documento_datos_en_el_exterior_del_asistente"("p_asistente" "uuid", "p_idioma" "text") FROM PUBLIC, "anon", "authenticated", "trabajo_sin_persona";

REVOKE ALL ON FUNCTION "public"."cerrar_datos_en_el_exterior_del_asistente_con_documento"("p_asistente" "uuid", "p_archivo" "text", "p_idioma" "text") FROM PUBLIC, "anon", "authenticated", "trabajo_sin_persona";

REVOKE ALL ON FUNCTION "public"."documento_autorizacion_datos_en_el_exterior_del_asistente"("p_asistente" "uuid", "p_idioma" "text") FROM PUBLIC, "anon", "authenticated", "trabajo_sin_persona";

REVOKE ALL ON FUNCTION "public"."registrar_autorizacion_datos_en_el_exterior_del_asistente"("p_usuario" "uuid", "p_asistente" "uuid", "p_idioma" "text", "p_verificador" "text", "p_archivo" "text") FROM PUBLIC, "anon", "authenticated", "trabajo_sin_persona";

REVOKE ALL ON FUNCTION "public"."revisar_autorizacion_datos_en_el_exterior_del_asistente"("p_autorizacion" "uuid", "p_estado" "text", "p_motivo" "text") FROM PUBLIC, "anon", "authenticated", "trabajo_sin_persona";

GRANT ALL ON FUNCTION "interno"."documento_datos_en_el_exterior_del_asistente"("p_asistente" "uuid", "p_idioma" "text") TO "service_role";

GRANT ALL ON FUNCTION "public"."cerrar_datos_en_el_exterior_del_asistente_con_documento"("p_asistente" "uuid", "p_archivo" "text", "p_idioma" "text") TO "service_role";

GRANT ALL ON FUNCTION "public"."cerrar_datos_en_el_exterior_del_asistente_con_documento"("p_asistente" "uuid", "p_archivo" "text", "p_idioma" "text") TO "authenticated";

GRANT ALL ON FUNCTION "public"."documento_autorizacion_datos_en_el_exterior_del_asistente"("p_asistente" "uuid", "p_idioma" "text") TO "service_role";

GRANT ALL ON FUNCTION "public"."documento_autorizacion_datos_en_el_exterior_del_asistente"("p_asistente" "uuid", "p_idioma" "text") TO "authenticated";

GRANT ALL ON FUNCTION "public"."documento_autorizacion_datos_en_el_exterior_del_asistente"("p_asistente" "uuid", "p_idioma" "text") TO "trabajo_sin_persona";

GRANT ALL ON FUNCTION "public"."registrar_autorizacion_datos_en_el_exterior_del_asistente"("p_usuario" "uuid", "p_asistente" "uuid", "p_idioma" "text", "p_verificador" "text", "p_archivo" "text") TO "service_role";

GRANT ALL ON FUNCTION "public"."registrar_autorizacion_datos_en_el_exterior_del_asistente"("p_usuario" "uuid", "p_asistente" "uuid", "p_idioma" "text", "p_verificador" "text", "p_archivo" "text") TO "trabajo_sin_persona";

GRANT ALL ON FUNCTION "public"."revisar_autorizacion_datos_en_el_exterior_del_asistente"("p_autorizacion" "uuid", "p_estado" "text", "p_motivo" "text") TO "service_role";

GRANT ALL ON FUNCTION "public"."revisar_autorizacion_datos_en_el_exterior_del_asistente"("p_autorizacion" "uuid", "p_estado" "text", "p_motivo" "text") TO "authenticated";

GRANT ALL ON TABLE "public"."autorizaciones_datos_en_el_exterior_del_asistente" TO "service_role";

GRANT SELECT ON TABLE "public"."autorizaciones_datos_en_el_exterior_del_asistente" TO "authenticated";

GRANT SELECT ON TABLE "public"."autorizaciones_datos_en_el_exterior_del_asistente" TO "trabajo_sin_persona";

GRANT ALL ON TABLE "public"."textos_autorizacion_datos_en_el_exterior_del_asistente" TO "service_role";

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE "public"."textos_autorizacion_datos_en_el_exterior_del_asistente" TO "authenticated";

GRANT SELECT ON TABLE "public"."textos_autorizacion_datos_en_el_exterior_del_asistente" TO "trabajo_sin_persona";

COMMENT ON TABLE "public"."autorizaciones_datos_en_el_exterior_del_asistente" IS 'Cada autorización de un Asistente para guardar sus datos fuera del país, con el texto exacto que se firmó.';

COMMENT ON TABLE "public"."textos_autorizacion_datos_en_el_exterior_del_asistente" IS 'El texto propio de cada Prestadora para la autorización del Asistente. Sin texto propio se usa el de fábrica.';

-- El documento firmado se guarda en el mismo depósito, en la carpeta del Asistente.
CREATE OR REPLACE FUNCTION "interno"."es_una_autorizacion_cargada"("p_archivo" "text") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
  SELECT EXISTS (SELECT 1 FROM autorizaciones_monitoreo_paciente a WHERE a.archivo_url = p_archivo)
      OR EXISTS (SELECT 1 FROM autorizaciones_datos_en_el_exterior a WHERE a.archivo_url = p_archivo)
      OR EXISTS (SELECT 1 FROM autorizaciones_datos_en_el_exterior_del_asistente a WHERE a.archivo_url = p_archivo);
$$;

CREATE POLICY "autorizaciones_asistente_las_lee_el_personal" ON "storage"."objects" FOR SELECT TO "authenticated" USING ((("bucket_id" = 'autorizaciones-monitoreo'::"text") AND (("storage"."foldername"("name"))[1] = ("interno"."prestadora_actual"())::"text") AND "interno"."es_personal_de_la_prestadora"() AND "public"."alcanza_al_asistente_la_sesion"("interno"."paciente_de_la_ruta"("name"))));

CREATE POLICY "autorizaciones_asistente_panel_sube_documento" ON "storage"."objects" FOR INSERT TO "authenticated" WITH CHECK ((("bucket_id" = 'autorizaciones-monitoreo'::"text") AND (("storage"."foldername"("name"))[1] = ("interno"."prestadora_actual"())::"text") AND "interno"."es_personal_de_la_prestadora"() AND "public"."alcanza_al_asistente_la_sesion"("interno"."paciente_de_la_ruta"("name"))));

CREATE POLICY "autorizaciones_asistente_panel_borra_documento_sin_cargar" ON "storage"."objects" FOR DELETE TO "authenticated" USING ((("bucket_id" = 'autorizaciones-monitoreo'::"text") AND (("storage"."foldername"("name"))[1] = ("interno"."prestadora_actual"())::"text") AND "interno"."es_personal_de_la_prestadora"() AND "public"."alcanza_al_asistente_la_sesion"("interno"."paciente_de_la_ruta"("name")) AND (NOT "interno"."es_una_autorizacion_cargada"("name"))));

CREATE POLICY "autorizaciones_asistente_panel_reemplaza_documento_sin_cargar" ON "storage"."objects" FOR UPDATE TO "authenticated" USING ((("bucket_id" = 'autorizaciones-monitoreo'::"text") AND (("storage"."foldername"("name"))[1] = ("interno"."prestadora_actual"())::"text") AND "interno"."es_personal_de_la_prestadora"() AND "public"."alcanza_al_asistente_la_sesion"("interno"."paciente_de_la_ruta"("name")) AND (NOT "interno"."es_una_autorizacion_cargada"("name")))) WITH CHECK ((("bucket_id" = 'autorizaciones-monitoreo'::"text") AND (("storage"."foldername"("name"))[1] = ("interno"."prestadora_actual"())::"text") AND "interno"."es_personal_de_la_prestadora"() AND "public"."alcanza_al_asistente_la_sesion"("interno"."paciente_de_la_ruta"("name"))));

-- El texto de fábrica, igual en los diez países y en los tres idiomas. Se usa sólo donde está exigido.
INSERT INTO "public"."textos_consentimiento" ("jurisdiccion", "clave", "version", "idioma", "titulo", "cuerpo", "puntos_clave", "es_borrador")
SELECT p."pais", 'autorizacion_datos_en_el_exterior_del_asistente', 1, t."idioma", t."titulo", t."cuerpo", '{}', false
  FROM "public"."autorizacion_datos_en_el_exterior_por_pais" p
 CROSS JOIN (VALUES
  ('es-AR', 'Autorización para guardar los datos fuera del país', E'Por medio de la presente, yo, {{asistente}}, autorizo de manera expresa a {{prestadora}} a guardar mis datos personales, incluidos los datos de salud, en servidores ubicados dentro y fuera del país.\n\nLos datos se guardan con el único fin de administrar mi Legajo y mis guardias.\n\nPuedo revocar esta autorización en cualquier momento, con un pedido a {{prestadora}}.'),
  ('en', 'Authorization to store data outside the country', E'By means of this document, I, {{asistente}}, expressly authorize {{prestadora}} to store my personal data, including health data, on servers located inside and outside the country.\n\nThe data is stored for the sole purpose of managing my record and my shifts.\n\nI may revoke this authorization at any time by sending a request to {{prestadora}}.'),
  ('pt-BR', 'Autorização para armazenar os dados fora do país', E'Por meio da presente, eu, {{asistente}}, autorizo expressamente {{prestadora}} a armazenar os meus dados pessoais, incluídos os dados de saúde, em servidores localizados dentro e fora do país.\n\nOs dados são armazenados com a única finalidade de administrar o meu Legajo e os meus plantões.\n\nPosso revogar esta autorização a qualquer momento, mediante um pedido a {{prestadora}}.')
) AS t("idioma", "titulo", "cuerpo");

NOTIFY pgrst, 'reload schema';
