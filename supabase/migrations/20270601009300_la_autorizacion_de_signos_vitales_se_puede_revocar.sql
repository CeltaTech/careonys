-- La autorización para tomarle los signos vitales al Paciente se puede revocar desde la Ficha del
-- Cliente. El documento firmado se conserva, con quién lo aprobó, quién lo revocó y las dos fechas.

ALTER TABLE public.autorizaciones_monitoreo_paciente
  ADD COLUMN retirada_por uuid,
  ADD COLUMN retirada_en timestamptz;

ALTER TABLE public.autorizaciones_monitoreo_paciente
  ADD CONSTRAINT autorizaciones_monitoreo_paciente_retirada_por_fkey
  FOREIGN KEY (retirada_por) REFERENCES public.usuarios(id);

ALTER TABLE public.autorizaciones_monitoreo_paciente
  DROP CONSTRAINT autorizaciones_monitoreo_paciente_estado_check;
ALTER TABLE public.autorizaciones_monitoreo_paciente
  ADD CONSTRAINT autorizaciones_monitoreo_paciente_estado_check
  CHECK (estado = ANY (ARRAY['pendiente'::text, 'aceptada'::text, 'rechazada'::text, 'retirada'::text]));

CREATE OR REPLACE FUNCTION "public"."revisar_autorizacion_signos_vitales"("p_autorizacion" "uuid", "p_estado" "text", "p_motivo" "text") RETURNS boolean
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
    UPDATE autorizaciones_monitoreo_paciente a
       SET estado = 'retirada', retirada_por = v_quien, retirada_en = now()
     WHERE a.id = p_autorizacion
       AND a.prestadora_id = interno.prestadora_actual()
       AND a.estado = 'aceptada'
       AND interno.alcanza_la_informacion_de_salud(a.paciente_id);
    RETURN FOUND;
  END IF;

  UPDATE autorizaciones_monitoreo_paciente a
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

REVOKE ALL ON FUNCTION public.revisar_autorizacion_signos_vitales(uuid, text, text) FROM PUBLIC, anon;

NOTIFY pgrst, 'reload schema';
