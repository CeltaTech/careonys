-- Dos funciones que la ley pide sólo en algunos países. Cada una se enciende por país con un solo
-- dato, "exigido": donde es falso, la función existe pero no aparece ni se puede usar.
--
--   1. El delegado de protección de datos. Los diez países quedan anotados con su norma; antes
--      aparecía también en Chile, donde es voluntario.
--   2. La autorización del Contratante para guardar los datos fuera del país. La firma él desde su
--      aplicación, o la carga la Prestadora con el documento firmado. Cada Prestadora puede tener
--      su propio texto. La autorización se puede retirar. Si falta la firma, nada se frena.
--
-- PARA ENCENDER UN PAÍS: poner "exigido" en verdadero en su fila, con la norma en "fuente".
--
-- CÓMO SE VUELVE ATRÁS. Borrar las funciones y las tres tablas nuevas y la columna "exigido" del
-- delegado; se pierden las autorizaciones firmadas.

ALTER TABLE "public"."delegado_de_proteccion_de_datos_por_pais" ADD COLUMN "exigido" boolean DEFAULT false NOT NULL;

COMMENT ON TABLE "public"."delegado_de_proteccion_de_datos_por_pais" IS 'Si la ley de cada país exige nombrar al delegado de protección de datos, con la norma. Los casilleros del delegado aparecen sólo donde "exigido" es verdadero: si cambia la ley de un país, se cambia ese dato.';

INSERT INTO "public"."delegado_de_proteccion_de_datos_por_pais" ("pais", "fuente", "exigido") VALUES
  ('AR', 'La ley no lo pide: Ley 25.326', false),
  ('BR', 'Obligatorio: Ley 13.709 (LGPD), artículo 41. La Resolución CD/ANPD 2/2022 exceptúa a las empresas pequeñas, salvo tratamiento de alto riesgo', true),
  ('CL', 'Voluntario: Ley 19.628, artículo 50, en el texto que le da la Ley 21.719', false),
  ('CO', 'Obligatorio: Decreto 1377 de 2013, artículo 23, compilado en el Decreto 1081 de 2015. Admite una persona o un área', true),
  ('CR', 'No se encontró norma que lo pida: Ley 8968', false),
  ('EC', 'Obligatorio: Ley Orgánica de Protección de Datos Personales, artículo 48, y Resolución SPDP-SPD-2026-0005-R, artículo 14.1', true),
  ('MX', 'Obligatorio: Ley Federal de Protección de Datos Personales en Posesión de los Particulares, artículo 29. Admite una persona o un departamento', true),
  ('PA', 'Voluntario para el sector privado: Decreto Ejecutivo 285 de 2021, artículo 42', false),
  ('PE', 'Obligatorio para quien trata datos sensibles como actividad principal: Reglamento de la Ley 29733, Decreto Supremo 016-2024-JUS, artículo 37. Se aplica por etapas', true),
  ('UY', 'Obligatorio: Decreto 64/020, artículo 10', true)
ON CONFLICT ("pais") DO UPDATE SET "fuente" = EXCLUDED."fuente", "exigido" = EXCLUDED."exigido";

CREATE TABLE IF NOT EXISTS "public"."autorizacion_datos_en_el_exterior_por_pais" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "pais" "text" NOT NULL,
    "fuente" "text" NOT NULL,
    "exigido" boolean DEFAULT false NOT NULL,
    CONSTRAINT "autorizacion_datos_en_el_exterior_por_pais_fuente_check" CHECK (("length"("btrim"("fuente")) > 0)),
    CONSTRAINT "autorizacion_datos_en_el_exterior_por_pais_pais_check" CHECK (("pais" ~ '^[A-Z]{2}$'::"text"))
);

COMMENT ON TABLE "public"."autorizacion_datos_en_el_exterior_por_pais" IS 'Si la ley de cada país exige que el Contratante autorice guardar los datos fuera del país, con la norma. La autorización aparece sólo donde "exigido" es verdadero: si cambia la ley de un país, se cambia ese dato.';

ALTER TABLE ONLY "public"."autorizacion_datos_en_el_exterior_por_pais"
    ADD CONSTRAINT "autorizacion_datos_en_el_exterior_por_pais_pais_key" UNIQUE ("pais");

ALTER TABLE ONLY "public"."autorizacion_datos_en_el_exterior_por_pais"
    ADD CONSTRAINT "autorizacion_datos_en_el_exterior_por_pais_pkey" PRIMARY KEY ("id");

ALTER TABLE "public"."autorizacion_datos_en_el_exterior_por_pais" OWNER TO "postgres";

ALTER TABLE "public"."autorizacion_datos_en_el_exterior_por_pais" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "autorizacion_exterior_por_pais_la_lee_quien_tiene_sesion" ON "public"."autorizacion_datos_en_el_exterior_por_pais" FOR SELECT TO "authenticated" USING (true);

CREATE TABLE IF NOT EXISTS "public"."autorizaciones_datos_en_el_exterior" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "prestadora_id" "uuid" NOT NULL,
    "paciente_id" "uuid" NOT NULL,
    "metodo" "text" NOT NULL,
    "estado" "text" NOT NULL,
    "documento_texto" "text" NOT NULL,
    "documento_verificador" "text" NOT NULL,
    "documento_idioma" "text" NOT NULL,
    "firmante_persona_id" "uuid",
    "archivo_url" "text",
    "motivo_rechazo" "text",
    "cargado_por" "uuid" NOT NULL,
    "revisado_por" "uuid",
    "revisado_en" timestamp with time zone,
    "retirada_por" "uuid",
    "retirada_en" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "autorizaciones_datos_en_el_exterior_check" CHECK ((("metodo" = 'aplicacion'::"text") OR ("archivo_url" IS NOT NULL))),
    CONSTRAINT "autorizaciones_datos_en_el_exterior_check1" CHECK ((("estado" <> 'rechazada'::"text") OR ("length"("btrim"(COALESCE("motivo_rechazo", ''::"text"))) > 0))),
    CONSTRAINT "autorizaciones_datos_en_el_exterior_documento_idioma_check" CHECK (("documento_idioma" = ANY (ARRAY['es-AR'::"text", 'en'::"text", 'pt-BR'::"text"]))),
    CONSTRAINT "autorizaciones_datos_en_el_exterior_estado_check" CHECK (("estado" = ANY (ARRAY['pendiente'::"text", 'aceptada'::"text", 'rechazada'::"text", 'retirada'::"text"]))),
    CONSTRAINT "autorizaciones_datos_en_el_exterior_metodo_check" CHECK (("metodo" = ANY (ARRAY['aplicacion'::"text", 'documento_firmado_panel'::"text", 'documento_firmado_cliente'::"text"])))
);

CREATE TABLE IF NOT EXISTS "public"."textos_autorizacion_datos_en_el_exterior" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "prestadora_id" "uuid" NOT NULL,
    "idioma" "text" NOT NULL,
    "cuerpo" "text" NOT NULL,
    "actualizado_por" "uuid",
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "textos_datos_en_el_exterior_cuerpo_check" CHECK (("length"("btrim"("cuerpo")) > 0)),
    CONSTRAINT "textos_datos_en_el_exterior_idioma_check" CHECK (("idioma" = ANY (ARRAY['es-AR'::"text", 'en'::"text", 'pt-BR'::"text"])))
);

ALTER TABLE ONLY "public"."autorizaciones_datos_en_el_exterior"
    ADD CONSTRAINT "autorizaciones_datos_en_el_exterior_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."textos_autorizacion_datos_en_el_exterior"
    ADD CONSTRAINT "textos_datos_en_el_exterior_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."textos_autorizacion_datos_en_el_exterior"
    ADD CONSTRAINT "textos_datos_en_el_exterior_prestadora_id_idioma_key" UNIQUE ("prestadora_id", "idioma");

ALTER TABLE "public"."autorizaciones_datos_en_el_exterior" OWNER TO "postgres";

ALTER TABLE "public"."textos_autorizacion_datos_en_el_exterior" OWNER TO "postgres";

ALTER TABLE "public"."autorizaciones_datos_en_el_exterior" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."textos_autorizacion_datos_en_el_exterior" ENABLE ROW LEVEL SECURITY;

ALTER TABLE ONLY "public"."autorizaciones_datos_en_el_exterior"
    ADD CONSTRAINT "autorizaciones_datos_en_el_exterior_cargado_por_fkey" FOREIGN KEY ("cargado_por") REFERENCES "public"."usuarios"("id");

ALTER TABLE ONLY "public"."autorizaciones_datos_en_el_exterior"
    ADD CONSTRAINT "autorizaciones_datos_en_el_exterior_firmante_persona_id_fkey" FOREIGN KEY ("firmante_persona_id") REFERENCES "public"."personas"("id");

ALTER TABLE ONLY "public"."autorizaciones_datos_en_el_exterior"
    ADD CONSTRAINT "autorizaciones_datos_en_el_exterior_paciente_id_fkey" FOREIGN KEY ("paciente_id") REFERENCES "public"."pacientes"("id");

ALTER TABLE ONLY "public"."autorizaciones_datos_en_el_exterior"
    ADD CONSTRAINT "autorizaciones_datos_en_el_exterior_prestadora_id_fkey" FOREIGN KEY ("prestadora_id") REFERENCES "public"."prestadoras"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."autorizaciones_datos_en_el_exterior"
    ADD CONSTRAINT "autorizaciones_datos_en_el_exterior_revisado_por_fkey" FOREIGN KEY ("revisado_por") REFERENCES "public"."usuarios"("id");

ALTER TABLE ONLY "public"."autorizaciones_datos_en_el_exterior"
    ADD CONSTRAINT "autorizaciones_datos_en_el_exterior_retirada_por_fkey" FOREIGN KEY ("retirada_por") REFERENCES "public"."usuarios"("id");

ALTER TABLE ONLY "public"."textos_autorizacion_datos_en_el_exterior"
    ADD CONSTRAINT "textos_datos_en_el_exterior_actualizado_por_fkey" FOREIGN KEY ("actualizado_por") REFERENCES "public"."usuarios"("id");

ALTER TABLE ONLY "public"."textos_autorizacion_datos_en_el_exterior"
    ADD CONSTRAINT "textos_datos_en_el_exterior_prestadora_id_fkey" FOREIGN KEY ("prestadora_id") REFERENCES "public"."prestadoras"("id") ON DELETE CASCADE;

CREATE OR REPLACE FUNCTION "interno"."el_pais_exige_autorizar_datos_en_el_exterior"("p_pais" "text") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
  SELECT COALESCE((SELECT e.exigido FROM autorizacion_datos_en_el_exterior_por_pais e WHERE e.pais = p_pais), false);
$$;

ALTER FUNCTION "interno"."el_pais_exige_autorizar_datos_en_el_exterior"("p_pais" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "interno"."documento_autorizacion_datos_en_el_exterior"("p_paciente" "uuid", "p_idioma" "text") RETURNS TABLE("titulo" "text", "texto" "text", "verificador" "text", "idioma" "text")
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
  WITH datos AS (
    SELECT pa.prestadora_id, pr.pais, pr.nombre_fantasia,
           btrim(coalesce(pe.nombre, '') || ' ' || coalesce(pe.apellido, '')) AS paciente
      FROM pacientes pa
      JOIN prestadoras pr ON pr.id = pa.prestadora_id
      JOIN personas pe ON pe.id = pa.persona_id
     WHERE pa.id = p_paciente
  ),
  fabrica AS (
    SELECT t.titulo, t.cuerpo
      FROM textos_consentimiento t, datos d
     WHERE t.clave = 'autorizacion_datos_en_el_exterior'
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
           replace(replace(coalesce(o.cuerpo, f.cuerpo), '{{prestadora}}', d.nombre_fantasia), '{{paciente}}', d.paciente) AS texto
      FROM datos d
      JOIN fabrica f ON true
      LEFT JOIN textos_autorizacion_datos_en_el_exterior o ON o.prestadora_id = d.prestadora_id AND o.idioma = p_idioma
  )
  SELECT a.titulo, a.texto, encode(sha256(convert_to(a.texto, 'UTF8')), 'hex'), p_idioma
    FROM armado a;
$$;

CREATE OR REPLACE FUNCTION "interno"."firmante_autorizacion_datos_en_el_exterior"("p_paciente" "uuid") RETURNS "uuid"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
  SELECT CASE WHEN pe.clase = 'juridica' THEN NULL ELSE pe.id END
    FROM pacientes pa
    JOIN clientes c ON c.id = pa.cliente_id
    JOIN personas pe ON pe.id = c.contratante_persona_id
   WHERE pa.id = p_paciente;
$$;

CREATE OR REPLACE FUNCTION "public"."cerrar_autorizacion_datos_en_el_exterior_con_documento_firmado"("p_paciente" "uuid", "p_archivo" "text", "p_idioma" "text") RETURNS "uuid"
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
  IF NOT EXISTS (SELECT 1 FROM pacientes WHERE id = p_paciente AND prestadora_id = v_prestadora)
     OR NOT interno.alcanza_la_informacion_de_salud(p_paciente) THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;
  IF p_archivo NOT LIKE v_prestadora::text || '/' || p_paciente::text || '/autorizacion-%' THEN
    RAISE EXCEPTION 'archivo_invalido' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM autorizaciones_datos_en_el_exterior
              WHERE paciente_id = p_paciente AND estado IN ('aceptada', 'pendiente')) THEN
    RAISE EXCEPTION 'ya_hay_una_autorizacion' USING ERRCODE = '23505';
  END IF;

  SELECT * INTO v_doc FROM interno.documento_autorizacion_datos_en_el_exterior(p_paciente, p_idioma);
  IF v_doc.texto IS NULL THEN
    RAISE EXCEPTION 'sin_texto' USING ERRCODE = '22023';
  END IF;

  INSERT INTO autorizaciones_datos_en_el_exterior
    (prestadora_id, paciente_id, metodo, estado, documento_texto, documento_verificador, documento_idioma,
     firmante_persona_id, archivo_url, cargado_por, revisado_por, revisado_en)
  VALUES
    (v_prestadora, p_paciente, 'documento_firmado_panel', 'aceptada', v_doc.texto, v_doc.verificador, p_idioma,
     interno.firmante_autorizacion_datos_en_el_exterior(p_paciente), p_archivo, v_quien, v_quien, now())
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION "public"."documento_autorizacion_datos_en_el_exterior"("p_paciente" "uuid", "p_idioma" "text") RETURNS TABLE("titulo" "text", "texto" "text", "verificador" "text", "idioma" "text")
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
DECLARE
  v_prestadora uuid;
BEGIN
  SELECT pa.prestadora_id INTO v_prestadora FROM pacientes pa WHERE pa.id = p_paciente;
  IF v_prestadora IS NULL OR v_prestadora <> interno.prestadora_actual() THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;
  IF auth.jwt() ->> 'role' IS DISTINCT FROM 'trabajo_sin_persona'
     AND NOT (interno.es_personal_de_la_prestadora() AND interno.alcanza_la_informacion_de_salud(p_paciente))
     AND NOT (p_paciente IN (SELECT interno.pacientes_del_cliente())
              AND interno.persona_autorizada_puede(auth.uid(), 'persona_autorizada_ficha_del_paciente')) THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT * FROM interno.documento_autorizacion_datos_en_el_exterior(p_paciente, p_idioma);
END;
$$;

CREATE OR REPLACE FUNCTION "public"."registrar_autorizacion_datos_en_el_exterior_del_titular"("p_usuario" "uuid", "p_paciente" "uuid", "p_idioma" "text", "p_verificador" "text", "p_archivo" "text") RETURNS "uuid"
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
    SELECT 1 FROM pacientes pa JOIN clientes c ON c.id = pa.cliente_id
     WHERE pa.id = p_paciente AND pa.prestadora_id = v_prestadora AND c.usuario_id = p_usuario
  ) THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM autorizaciones_datos_en_el_exterior
              WHERE paciente_id = p_paciente AND estado IN ('aceptada', 'pendiente')) THEN
    RAISE EXCEPTION 'ya_hay_una_autorizacion' USING ERRCODE = '23505';
  END IF;

  SELECT * INTO v_doc FROM interno.documento_autorizacion_datos_en_el_exterior(p_paciente, p_idioma);
  IF v_doc.texto IS NULL THEN
    RAISE EXCEPTION 'sin_texto' USING ERRCODE = '22023';
  END IF;

  IF p_archivo IS NULL THEN
    IF p_verificador IS DISTINCT FROM v_doc.verificador THEN
      RAISE EXCEPTION 'el_texto_cambio' USING ERRCODE = '22023';
    END IF;
    INSERT INTO autorizaciones_datos_en_el_exterior
      (prestadora_id, paciente_id, metodo, estado, documento_texto, documento_verificador, documento_idioma,
       firmante_persona_id, cargado_por, revisado_en)
    VALUES
      (v_prestadora, p_paciente, 'aplicacion', 'aceptada', v_doc.texto, v_doc.verificador, p_idioma,
       interno.firmante_autorizacion_datos_en_el_exterior(p_paciente), p_usuario, now())
    RETURNING id INTO v_id;
  ELSE
    IF p_archivo NOT LIKE v_prestadora::text || '/' || p_paciente::text || '/autorizacion-%' THEN
      RAISE EXCEPTION 'archivo_invalido' USING ERRCODE = '22023';
    END IF;
    INSERT INTO autorizaciones_datos_en_el_exterior
      (prestadora_id, paciente_id, metodo, estado, documento_texto, documento_verificador, documento_idioma,
       firmante_persona_id, archivo_url, cargado_por)
    VALUES
      (v_prestadora, p_paciente, 'documento_firmado_cliente', 'pendiente', v_doc.texto, v_doc.verificador, p_idioma,
       interno.firmante_autorizacion_datos_en_el_exterior(p_paciente), p_archivo, p_usuario)
    RETURNING id INTO v_id;
  END IF;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION "public"."revisar_autorizacion_datos_en_el_exterior"("p_autorizacion" "uuid", "p_estado" "text", "p_motivo" "text") RETURNS boolean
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
    UPDATE autorizaciones_datos_en_el_exterior a
       SET estado = 'retirada', retirada_por = v_quien, retirada_en = now()
     WHERE a.id = p_autorizacion
       AND a.prestadora_id = interno.prestadora_actual()
       AND a.estado = 'aceptada'
       AND interno.alcanza_la_informacion_de_salud(a.paciente_id);
    RETURN FOUND;
  END IF;

  UPDATE autorizaciones_datos_en_el_exterior a
     SET estado = p_estado,
         motivo_rechazo = CASE WHEN p_estado = 'rechazada' THEN v_motivo END,
         revisado_por = v_quien,
         revisado_en = now()
   WHERE a.id = p_autorizacion
     AND a.prestadora_id = interno.prestadora_actual()
     AND a.estado = 'pendiente'
     AND interno.alcanza_la_informacion_de_salud(a.paciente_id);
  RETURN FOUND;
END;
$$;

ALTER FUNCTION "interno"."documento_autorizacion_datos_en_el_exterior"("p_paciente" "uuid", "p_idioma" "text") OWNER TO "postgres";

ALTER FUNCTION "interno"."firmante_autorizacion_datos_en_el_exterior"("p_paciente" "uuid") OWNER TO "postgres";

ALTER FUNCTION "public"."cerrar_autorizacion_datos_en_el_exterior_con_documento_firmado"("p_paciente" "uuid", "p_archivo" "text", "p_idioma" "text") OWNER TO "postgres";

ALTER FUNCTION "public"."documento_autorizacion_datos_en_el_exterior"("p_paciente" "uuid", "p_idioma" "text") OWNER TO "postgres";

ALTER FUNCTION "public"."registrar_autorizacion_datos_en_el_exterior_del_titular"("p_usuario" "uuid", "p_paciente" "uuid", "p_idioma" "text", "p_verificador" "text", "p_archivo" "text") OWNER TO "postgres";

ALTER FUNCTION "public"."revisar_autorizacion_datos_en_el_exterior"("p_autorizacion" "uuid", "p_estado" "text", "p_motivo" "text") OWNER TO "postgres";

CREATE INDEX "autorizaciones_datos_en_el_exterior_prestadora" ON "public"."autorizaciones_datos_en_el_exterior" USING "btree" ("prestadora_id");

CREATE UNIQUE INDEX "autorizaciones_datos_en_el_exterior_una_aceptada" ON "public"."autorizaciones_datos_en_el_exterior" USING "btree" ("paciente_id") WHERE ("estado" = 'aceptada'::"text");

CREATE UNIQUE INDEX "autorizaciones_datos_en_el_exterior_una_pendiente" ON "public"."autorizaciones_datos_en_el_exterior" USING "btree" ("paciente_id") WHERE ("estado" = 'pendiente'::"text");

CREATE OR REPLACE TRIGGER "la_persona_del_rol_tiene_documento_firmante" BEFORE INSERT OR UPDATE OF "firmante_persona_id" ON "public"."autorizaciones_datos_en_el_exterior" FOR EACH ROW EXECUTE FUNCTION "interno"."la_persona_del_rol_tiene_documento"('firmante_persona_id');

CREATE OR REPLACE TRIGGER "trg_auditoria_acceso" AFTER INSERT OR DELETE OR UPDATE ON "public"."autorizaciones_datos_en_el_exterior" FOR EACH ROW EXECUTE FUNCTION "public"."fn_auditoria_de_acceso_mutacion"();

CREATE OR REPLACE TRIGGER "trg_auditoria_acceso" AFTER INSERT OR DELETE OR UPDATE ON "public"."textos_autorizacion_datos_en_el_exterior" FOR EACH ROW EXECUTE FUNCTION "public"."fn_auditoria_de_acceso_mutacion"();

CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."autorizaciones_datos_en_el_exterior" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();

CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."textos_autorizacion_datos_en_el_exterior" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();

CREATE POLICY "autorizaciones_datos_en_el_exterior_las_lee_el_trabajo" ON "public"."autorizaciones_datos_en_el_exterior" FOR SELECT TO "trabajo_sin_persona" USING (("prestadora_id" = "interno"."prestadora_actual"()));

CREATE POLICY "autorizaciones_datos_en_el_exterior_las_ve_el_cliente" ON "public"."autorizaciones_datos_en_el_exterior" FOR SELECT TO "authenticated" USING ((("paciente_id" IN ( SELECT "interno"."pacientes_del_cliente"() AS "pacientes_del_cliente")) AND "interno"."persona_autorizada_puede"("auth"."uid"(), 'persona_autorizada_ficha_del_paciente'::"text")));

CREATE POLICY "autorizaciones_datos_en_el_exterior_las_ve_el_coordinador" ON "public"."autorizaciones_datos_en_el_exterior" FOR SELECT TO "authenticated" USING ((("prestadora_id" = "interno"."prestadora_actual"()) AND "interno"."coordinador_ve_al_paciente"("paciente_id")));

CREATE POLICY "autorizaciones_datos_en_el_exterior_las_ve_la_administracion" ON "public"."autorizaciones_datos_en_el_exterior" FOR SELECT TO "authenticated" USING ("interno"."es_la_administracion_de_la_prestadora"("prestadora_id"));

CREATE POLICY "textos_datos_en_el_exterior_los_escribe_la_administracion" ON "public"."textos_autorizacion_datos_en_el_exterior" TO "authenticated" USING ("interno"."es_la_administracion_de_la_prestadora"("prestadora_id")) WITH CHECK ("interno"."es_la_administracion_de_la_prestadora"("prestadora_id"));

CREATE POLICY "textos_datos_en_el_exterior_los_lee_el_trabajo" ON "public"."textos_autorizacion_datos_en_el_exterior" FOR SELECT TO "trabajo_sin_persona" USING (("prestadora_id" = "interno"."prestadora_actual"()));

CREATE POLICY "textos_datos_en_el_exterior_los_lee_su_prestadora" ON "public"."textos_autorizacion_datos_en_el_exterior" FOR SELECT TO "authenticated" USING ("interno"."lee_la_configuracion"("prestadora_id"));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."autorizaciones_datos_en_el_exterior" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."textos_autorizacion_datos_en_el_exterior" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE OR REPLACE FUNCTION "interno"."es_una_autorizacion_cargada"("p_archivo" "text") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
  SELECT EXISTS (SELECT 1 FROM autorizaciones_monitoreo_paciente a WHERE a.archivo_url = p_archivo)
      OR EXISTS (SELECT 1 FROM autorizaciones_datos_en_el_exterior a WHERE a.archivo_url = p_archivo);
$$;

REVOKE ALL ON TABLE "public"."autorizaciones_datos_en_el_exterior" FROM PUBLIC, "anon", "authenticated", "trabajo_sin_persona";

REVOKE ALL ON TABLE "public"."textos_autorizacion_datos_en_el_exterior" FROM PUBLIC, "anon", "authenticated", "trabajo_sin_persona";

REVOKE ALL ON TABLE "public"."autorizacion_datos_en_el_exterior_por_pais" FROM PUBLIC, "anon", "authenticated", "trabajo_sin_persona";

REVOKE ALL ON FUNCTION "interno"."documento_autorizacion_datos_en_el_exterior"("p_paciente" "uuid", "p_idioma" "text") FROM PUBLIC, "anon", "authenticated", "trabajo_sin_persona";

REVOKE ALL ON FUNCTION "interno"."firmante_autorizacion_datos_en_el_exterior"("p_paciente" "uuid") FROM PUBLIC, "anon", "authenticated", "trabajo_sin_persona";

REVOKE ALL ON FUNCTION "public"."cerrar_autorizacion_datos_en_el_exterior_con_documento_firmado"("p_paciente" "uuid", "p_archivo" "text", "p_idioma" "text") FROM PUBLIC, "anon", "authenticated", "trabajo_sin_persona";

REVOKE ALL ON FUNCTION "public"."documento_autorizacion_datos_en_el_exterior"("p_paciente" "uuid", "p_idioma" "text") FROM PUBLIC, "anon", "authenticated", "trabajo_sin_persona";

REVOKE ALL ON FUNCTION "public"."registrar_autorizacion_datos_en_el_exterior_del_titular"("p_usuario" "uuid", "p_paciente" "uuid", "p_idioma" "text", "p_verificador" "text", "p_archivo" "text") FROM PUBLIC, "anon", "authenticated", "trabajo_sin_persona";

REVOKE ALL ON FUNCTION "public"."revisar_autorizacion_datos_en_el_exterior"("p_autorizacion" "uuid", "p_estado" "text", "p_motivo" "text") FROM PUBLIC, "anon", "authenticated", "trabajo_sin_persona";

REVOKE ALL ON FUNCTION "interno"."el_pais_exige_autorizar_datos_en_el_exterior"("p_pais" "text") FROM PUBLIC, "anon", "authenticated", "trabajo_sin_persona";

GRANT ALL ON TABLE "public"."autorizacion_datos_en_el_exterior_por_pais" TO "service_role";

GRANT SELECT ON TABLE "public"."autorizacion_datos_en_el_exterior_por_pais" TO "authenticated";

GRANT ALL ON FUNCTION "interno"."documento_autorizacion_datos_en_el_exterior"("p_paciente" "uuid", "p_idioma" "text") TO "service_role";

GRANT ALL ON FUNCTION "interno"."firmante_autorizacion_datos_en_el_exterior"("p_paciente" "uuid") TO "service_role";

GRANT ALL ON FUNCTION "public"."cerrar_autorizacion_datos_en_el_exterior_con_documento_firmado"("p_paciente" "uuid", "p_archivo" "text", "p_idioma" "text") TO "service_role";

GRANT ALL ON FUNCTION "public"."cerrar_autorizacion_datos_en_el_exterior_con_documento_firmado"("p_paciente" "uuid", "p_archivo" "text", "p_idioma" "text") TO "authenticated";

GRANT ALL ON FUNCTION "public"."documento_autorizacion_datos_en_el_exterior"("p_paciente" "uuid", "p_idioma" "text") TO "service_role";

GRANT ALL ON FUNCTION "public"."documento_autorizacion_datos_en_el_exterior"("p_paciente" "uuid", "p_idioma" "text") TO "authenticated";

GRANT ALL ON FUNCTION "public"."documento_autorizacion_datos_en_el_exterior"("p_paciente" "uuid", "p_idioma" "text") TO "trabajo_sin_persona";

GRANT ALL ON FUNCTION "public"."registrar_autorizacion_datos_en_el_exterior_del_titular"("p_usuario" "uuid", "p_paciente" "uuid", "p_idioma" "text", "p_verificador" "text", "p_archivo" "text") TO "service_role";

GRANT ALL ON FUNCTION "public"."registrar_autorizacion_datos_en_el_exterior_del_titular"("p_usuario" "uuid", "p_paciente" "uuid", "p_idioma" "text", "p_verificador" "text", "p_archivo" "text") TO "trabajo_sin_persona";

GRANT ALL ON FUNCTION "public"."revisar_autorizacion_datos_en_el_exterior"("p_autorizacion" "uuid", "p_estado" "text", "p_motivo" "text") TO "service_role";

GRANT ALL ON FUNCTION "public"."revisar_autorizacion_datos_en_el_exterior"("p_autorizacion" "uuid", "p_estado" "text", "p_motivo" "text") TO "authenticated";

GRANT ALL ON TABLE "public"."autorizaciones_datos_en_el_exterior" TO "service_role";

GRANT SELECT ON TABLE "public"."autorizaciones_datos_en_el_exterior" TO "authenticated";

GRANT SELECT ON TABLE "public"."autorizaciones_datos_en_el_exterior" TO "trabajo_sin_persona";

GRANT ALL ON TABLE "public"."textos_autorizacion_datos_en_el_exterior" TO "service_role";

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE "public"."textos_autorizacion_datos_en_el_exterior" TO "authenticated";

GRANT SELECT ON TABLE "public"."textos_autorizacion_datos_en_el_exterior" TO "trabajo_sin_persona";

GRANT ALL ON FUNCTION "interno"."el_pais_exige_autorizar_datos_en_el_exterior"("p_pais" "text") TO "service_role";

INSERT INTO "public"."autorizacion_datos_en_el_exterior_por_pais" ("pais", "fuente", "exigido") VALUES
  ('AR', 'No se encontró norma que pida la autorización de la persona cuando hay contrato de transferencia: Ley 25.326, artículo 12', false),
  ('BR', 'No se encontró norma que pida la autorización de la persona. Los datos se guardan en Brasil', false),
  ('CL', 'No se encontró norma que pida la autorización de la persona: Ley 19.628, en el texto que le da la Ley 21.719', false),
  ('CO', 'No se encontró norma que pida la autorización de la persona para entregar los datos al encargado', false),
  ('CR', 'Ley 8968, artículos 14 y 31, inciso f: transferir sin consentimiento expreso es falta gravísima', true),
  ('EC', 'Entregar los datos al encargado no es transferencia: Ley Orgánica de Protección de Datos Personales, artículo 4, y Resolución SPDP-SPD-2026-0004-R, artículo 23', false),
  ('MX', 'Entregar los datos al encargado es remisión, no transferencia, y no pide autorización: artículo 53 del Reglamento', false),
  ('PA', 'Ley 81 de 2019, artículo 13: los datos de salud piden consentimiento explícito', true),
  ('PE', 'No se encontró norma que pida la autorización de la persona cuando hay contrato de transferencia', false),
  ('UY', 'No se encontró norma que pida la autorización de la persona cuando hay cláusulas contractuales: Resolución 18/024', false);

-- El texto de fábrica, igual en los diez países y en los tres idiomas. Se usa sólo donde está exigido.
INSERT INTO "public"."textos_consentimiento" ("jurisdiccion", "clave", "version", "idioma", "titulo", "cuerpo", "puntos_clave", "es_borrador")
SELECT p."pais", 'autorizacion_datos_en_el_exterior', 1, t."idioma", t."titulo", t."cuerpo", '{}', false
  FROM "public"."autorizacion_datos_en_el_exterior_por_pais" p
 CROSS JOIN (VALUES
  ('es-AR', 'Autorización para guardar los datos fuera del país', E'Por medio de la presente, en mi carácter de contratante del servicio, autorizo de manera expresa a {{prestadora}} a guardar en servidores ubicados en Brasil mis datos personales y los de {{paciente}}, incluidos los datos de salud.\n\nLos datos se guardan allí con el único fin de prestar y administrar el servicio contratado.\n\nPuedo retirar esta autorización en cualquier momento, con un pedido a {{prestadora}}.'),
  ('en', 'Authorization to store data outside the country', E'By means of this document, in my capacity as the contracting party of the service, I expressly authorize {{prestadora}} to store my personal data and the personal data of {{paciente}}, including health data, on servers located in Brazil.\n\nThe data is stored there for the sole purpose of providing and managing the contracted service.\n\nI may withdraw this authorization at any time by sending a request to {{prestadora}}.'),
  ('pt-BR', 'Autorização para armazenar os dados fora do país', E'Por meio da presente, na qualidade de contratante do serviço, autorizo expressamente {{prestadora}} a armazenar em servidores localizados no Brasil os meus dados pessoais e os de {{paciente}}, incluídos os dados de saúde.\n\nOs dados são armazenados nesses servidores com a única finalidade de prestar e administrar o serviço contratado.\n\nPosso retirar esta autorização a qualquer momento, mediante um pedido a {{prestadora}}.')
) AS t("idioma", "titulo", "cuerpo");

NOTIFY pgrst, 'reload schema';
