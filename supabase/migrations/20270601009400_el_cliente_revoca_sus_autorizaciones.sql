-- El Cliente revoca desde su aplicación las autorizaciones que firmó: la que le permite a un Asistente
-- registrar los signos vitales y la de guardar los datos fuera del país. La autorización revocada deja
-- de valer en el momento y queda guardada con la fecha, la persona que la revocó y el documento firmado.

CREATE OR REPLACE FUNCTION public.revocar_autorizacion_signos_vitales_del_titular(p_usuario uuid, p_paciente uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
DECLARE
  v_prestadora uuid := interno.prestadora_actual();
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
  UPDATE autorizaciones_monitoreo_paciente
     SET estado = 'retirada', retirada_por = p_usuario, retirada_en = now()
   WHERE paciente_id = p_paciente AND prestadora_id = v_prestadora AND estado = 'aceptada';
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.revocar_autorizacion_signos_vitales_del_titular(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revocar_autorizacion_signos_vitales_del_titular(uuid, uuid) TO service_role, trabajo_sin_persona;

CREATE OR REPLACE FUNCTION public.revocar_autorizacion_datos_en_el_exterior_del_titular(p_usuario uuid, p_paciente uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
DECLARE
  v_prestadora uuid := interno.prestadora_actual();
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
  UPDATE autorizaciones_datos_en_el_exterior
     SET estado = 'retirada', retirada_por = p_usuario, retirada_en = now()
   WHERE paciente_id = p_paciente AND prestadora_id = v_prestadora AND estado = 'aceptada';
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.revocar_autorizacion_datos_en_el_exterior_del_titular(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revocar_autorizacion_datos_en_el_exterior_del_titular(uuid, uuid) TO service_role, trabajo_sin_persona;

-- El mensaje a la administración y al Coordinador del Servicio.
INSERT INTO public.mensajes_del_sistema (clave, i18n, admite_texto_propio, activo) VALUES
  ('autorizacion_revocada.asunto', '{"es-AR": "Autorización revocada", "en": "Authorization revoked", "pt-BR": "Autorização revogada"}'::jsonb, true, true),
  ('autorizacion_revocada.texto_signos_vitales', '{"es-AR": "{{cliente}} revocó la autorización al Asistente para el cuidado de {{paciente}}. Si fue un error, puede volver a firmarla en su aplicación.", "en": "{{cliente}} revoked the authorization to the Assistant for the care of {{paciente}}. If this was a mistake, they can sign it again in their application.", "pt-BR": "{{cliente}} revogou a autorização ao Assistente para o cuidado de {{paciente}}. Se foi um erro, pode assiná-la novamente em seu aplicativo."}'::jsonb, true, true),
  ('autorizacion_revocada.texto_datos_en_el_exterior', '{"es-AR": "{{cliente}} revocó la autorización para guardar los datos fuera del país para el cuidado de {{paciente}}. Si fue un error, puede volver a firmarla en su aplicación.", "en": "{{cliente}} revoked the authorization to store the data outside the country for the care of {{paciente}}. If this was a mistake, they can sign it again in their application.", "pt-BR": "{{cliente}} revogou a autorização para guardar os dados fora do país para o cuidado de {{paciente}}. Se foi um erro, pode assiná-la novamente em seu aplicativo."}'::jsonb, true, true);

NOTIFY pgrst, 'reload schema';
