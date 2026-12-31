-- El Certificado de Aptitud se da de baja y puede llevar fecha de vencimiento.
--
-- La baja es una decisión de la Prestadora y gana sobre el calendario. Lleva motivo, queda anotada en
-- el registro de actividad y no se deshace: para volver a tener certificado se emite otro. La da
-- quien ya podía emitirlo: la administración, y el Coordinador para los Asistentes que alcanza.
BEGIN;

ALTER TABLE "public"."certificados"
    ADD COLUMN "dado_de_baja_en" timestamp with time zone,
    ADD COLUMN "dado_de_baja_por" "uuid",
    ADD COLUMN "motivo_de_la_baja" "text",
    ADD CONSTRAINT "certificados_vence_despues_de_emitido" CHECK (("fecha_vencimiento" >= "fecha_emision")),
    ADD CONSTRAINT "certificados_la_baja_lleva_motivo" CHECK ((("activo" IS DISTINCT FROM false) OR (("dado_de_baja_en" IS NOT NULL) AND ("motivo_de_la_baja" IS NOT NULL))));

ALTER TABLE ONLY "public"."certificados"
    ADD CONSTRAINT "certificados_dado_de_baja_por_fkey" FOREIGN KEY ("dado_de_baja_por") REFERENCES "public"."usuarios"("id");

CREATE OR REPLACE FUNCTION "interno"."la_baja_del_certificado"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
BEGIN
  -- La baja es definitiva: para volver a tenerlo se emite otro.
  IF OLD.activo IS FALSE THEN
    RAISE EXCEPTION 'no_encontrado' USING ERRCODE = 'P0002';
  END IF;

  IF NEW.activo IS DISTINCT FROM FALSE THEN
    NEW.dado_de_baja_en := NULL;
    NEW.dado_de_baja_por := NULL;
    NEW.motivo_de_la_baja := NULL;
    RETURN NEW;
  END IF;

  NEW.motivo_de_la_baja := btrim(coalesce(NEW.motivo_de_la_baja, ''));
  IF NEW.motivo_de_la_baja = '' THEN
    RAISE EXCEPTION 'falta_el_motivo' USING ERRCODE = 'P0001';
  END IF;
  -- Quién y cuándo los pone la base, nunca el pedido.
  NEW.dado_de_baja_en := now();
  NEW.dado_de_baja_por := auth.uid();

  INSERT INTO registro_actividad (prestadora_id, usuario_id, accion, tabla_afectada, registro_id, campos_cambiados)
  VALUES (NEW.prestadora_id, auth.uid(), 'modificacion_critica', 'certificados', NEW.id,
          ARRAY['activo', 'motivo_de_la_baja']);
  RETURN NEW;
END;
$$;

ALTER FUNCTION "interno"."la_baja_del_certificado"() OWNER TO "postgres";
REVOKE ALL ON FUNCTION "interno"."la_baja_del_certificado"() FROM PUBLIC;
GRANT ALL ON FUNCTION "interno"."la_baja_del_certificado"() TO "service_role";

CREATE OR REPLACE TRIGGER "la_baja_del_certificado" BEFORE UPDATE ON "public"."certificados" FOR EACH ROW EXECUTE FUNCTION "interno"."la_baja_del_certificado"();

NOTIFY pgrst, 'reload schema';

COMMIT;
