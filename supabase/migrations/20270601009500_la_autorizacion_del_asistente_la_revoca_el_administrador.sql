-- La autorización del Asistente para guardar sus datos fuera del país la revoca sólo el
-- Administrador, desde el Panel. Aceptar y rechazar el documento sigue igual.

BEGIN;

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

  -- La revoca sólo el Administrador. Alcanza a la autorización vigente y conserva quién la había
  -- aprobado y cuándo.
  IF p_estado = 'retirada' THEN
    IF interno.es_admin_prestadora() IS NOT TRUE THEN
      RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
    END IF;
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

REVOKE ALL ON FUNCTION public.revisar_autorizacion_datos_en_el_exterior_del_asistente(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revisar_autorizacion_datos_en_el_exterior_del_asistente(uuid, text, text) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
