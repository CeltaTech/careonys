-- El delegado de protección de datos de cada Prestadora: su nombre y su correo.
--
-- Lo que crea:
--   1. Un catálogo de los países cuya ley nombra al delegado, con la norma de la que sale. Los dos
--      casilleros aparecen sólo si el país de la Prestadora tiene fila acá.
--   2. Los datos del delegado de cada Prestadora. Los dos son opcionales: el producto no bloquea
--      nada por razones legales.
--
-- Lo cargan y lo ven sólo la administración de la Prestadora y la cuenta de CeltaTech con permiso
-- de acceso abierto. Ningún trabajo sin persona lo usa, así que no lo lee.
--
-- CÓMO SE VUELVE ATRÁS. Borrar las dos tablas; se pierde lo que cada Prestadora haya cargado.

CREATE TABLE IF NOT EXISTS "public"."delegado_de_proteccion_de_datos" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "prestadora_id" "uuid" NOT NULL,
    "nombre" "text",
    "correo" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "actualizado_por" "uuid",
    CONSTRAINT "delegado_de_proteccion_de_datos_correo_check" CHECK ((("correo" IS NULL) OR ("length"("btrim"("correo")) > 0))),
    CONSTRAINT "delegado_de_proteccion_de_datos_nombre_check" CHECK ((("nombre" IS NULL) OR ("length"("btrim"("nombre")) > 0)))
);

ALTER TABLE ONLY "public"."delegado_de_proteccion_de_datos" FORCE ROW LEVEL SECURITY;

ALTER TABLE "public"."delegado_de_proteccion_de_datos" OWNER TO "postgres";

COMMENT ON TABLE "public"."delegado_de_proteccion_de_datos" IS 'El delegado de protección de datos de la Prestadora: su nombre y su correo, los dos opcionales. Una fila por Prestadora.';

CREATE TABLE IF NOT EXISTS "public"."delegado_de_proteccion_de_datos_por_pais" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "pais" "text" NOT NULL,
    "fuente" "text" NOT NULL,
    CONSTRAINT "delegado_de_proteccion_de_datos_por_pais_fuente_check" CHECK (("length"("btrim"("fuente")) > 0)),
    CONSTRAINT "delegado_de_proteccion_de_datos_por_pais_pais_check" CHECK (("pais" ~ '^[A-Z]{2}$'::"text"))
);

ALTER TABLE "public"."delegado_de_proteccion_de_datos_por_pais" OWNER TO "postgres";

COMMENT ON TABLE "public"."delegado_de_proteccion_de_datos_por_pais" IS 'Países cuya ley nombra al delegado de protección de datos, con la norma de la que sale.';

ALTER TABLE ONLY "public"."delegado_de_proteccion_de_datos"
    ADD CONSTRAINT "delegado_de_proteccion_de_datos_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."delegado_de_proteccion_de_datos"
    ADD CONSTRAINT "delegado_de_proteccion_de_datos_prestadora_id_key" UNIQUE ("prestadora_id");

ALTER TABLE ONLY "public"."delegado_de_proteccion_de_datos_por_pais"
    ADD CONSTRAINT "delegado_de_proteccion_de_datos_por_pais_pais_key" UNIQUE ("pais");

ALTER TABLE ONLY "public"."delegado_de_proteccion_de_datos_por_pais"
    ADD CONSTRAINT "delegado_de_proteccion_de_datos_por_pais_pkey" PRIMARY KEY ("id");

CREATE OR REPLACE TRIGGER "trg_auditoria_acceso" AFTER INSERT OR DELETE OR UPDATE ON "public"."delegado_de_proteccion_de_datos" FOR EACH ROW EXECUTE FUNCTION "public"."fn_auditoria_de_acceso_mutacion"();

ALTER TABLE ONLY "public"."delegado_de_proteccion_de_datos"
    ADD CONSTRAINT "delegado_de_proteccion_de_datos_actualizado_por_fkey" FOREIGN KEY ("actualizado_por") REFERENCES "public"."usuarios"("id") ON DELETE SET NULL;

ALTER TABLE ONLY "public"."delegado_de_proteccion_de_datos"
    ADD CONSTRAINT "delegado_de_proteccion_de_datos_prestadora_id_fkey" FOREIGN KEY ("prestadora_id") REFERENCES "public"."prestadoras"("id") ON DELETE CASCADE;

CREATE POLICY "administracion_carga_al_delegado" ON "public"."delegado_de_proteccion_de_datos" TO "authenticated" USING ((("prestadora_id" = "interno"."prestadora_actual"()) AND ("interno"."es_superadmin"() OR "interno"."es_admin_prestadora"()))) WITH CHECK ((("prestadora_id" = "interno"."prestadora_actual"()) AND ("interno"."es_superadmin"() OR "interno"."es_admin_prestadora"())));

ALTER TABLE "public"."delegado_de_proteccion_de_datos" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."delegado_de_proteccion_de_datos_por_pais" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "delegado_por_pais_lo_lee_quien_tiene_sesion" ON "public"."delegado_de_proteccion_de_datos_por_pais" FOR SELECT TO "authenticated" USING (true);

REVOKE ALL ON TABLE "public"."delegado_de_proteccion_de_datos" FROM PUBLIC, "anon", "authenticated", "trabajo_sin_persona";
REVOKE ALL ON TABLE "public"."delegado_de_proteccion_de_datos_por_pais" FROM PUBLIC, "anon", "authenticated", "trabajo_sin_persona";

GRANT ALL ON TABLE "public"."delegado_de_proteccion_de_datos" TO "service_role";
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE "public"."delegado_de_proteccion_de_datos" TO "authenticated";

GRANT ALL ON TABLE "public"."delegado_de_proteccion_de_datos_por_pais" TO "service_role";
GRANT SELECT ON TABLE "public"."delegado_de_proteccion_de_datos_por_pais" TO "authenticated";

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."delegado_de_proteccion_de_datos" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."delegado_de_proteccion_de_datos" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();

INSERT INTO "public"."delegado_de_proteccion_de_datos_por_pais" ("pais", "fuente") VALUES
  ('EC', 'Obligatorio: Ley Orgánica de Protección de Datos Personales, artículo 48, y Resolución SPDP-SPD-2026-0005-R, artículo 14.1'),
  ('UY', 'Obligatorio: Decreto 64/020, artículo 10'),
  ('CL', 'Voluntario: Ley 19.628, artículo 50, en el texto que le da la Ley 21.719');

NOTIFY pgrst, 'reload schema';
