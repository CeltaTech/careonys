-- Un documento firmado que ya quedó cargado se conserva tal como se cargó.
--
-- Alcanza a las autorizaciones firmadas, a los consentimientos de medicación y del Responsable
-- de pagos, a las recetas y a las instrucciones de acceso de las personas autorizadas. Nadie
-- puede reemplazar el archivo, borrarlo, ni soltarlo de la fila que lo nombra. Revocar una
-- autorización anota desde cuándo deja de regir y no toca el documento.
--
-- Sigue en pie lo que no es un documento cargado: el archivo que se subió y no llegó a
-- guardarse, y los documentos exigidos al Responsable de pagos, que se vuelven a presentar.
-- También el borrado de la historia clínica con el plazo de conservación vencido y el de una
-- Prestadora entera.

-- 1. La pregunta, en un solo lugar: ¿este archivo es un documento que se conserva?
CREATE FUNCTION interno.es_un_documento_que_se_conserva(p_deposito text, p_archivo text)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
  SELECT CASE p_deposito
    WHEN 'autorizaciones-monitoreo' THEN
      interno.es_una_autorizacion_cargada(p_archivo)
    WHEN 'prescripciones-medicacion' THEN
      interno.es_un_documento_firmado(p_archivo)
      OR EXISTS (SELECT 1 FROM indicaciones_medicacion i WHERE i.prescripcion_archivo_url = p_archivo)
    WHEN 'documentos-pagador' THEN
      EXISTS (SELECT 1 FROM consentimientos_pagador c WHERE c.archivo_firmado_url = p_archivo)
    WHEN 'instrucciones-acceso-personas-autorizadas' THEN
      EXISTS (SELECT 1 FROM instrucciones_acceso_personas_autorizadas i WHERE i.archivo_firmado_url = p_archivo)
    ELSE false
  END
  AND NOT EXISTS (
    SELECT 1 FROM archivos_por_borrar b WHERE b.deposito = p_deposito AND b.ruta = p_archivo
  );
$$;

REVOKE ALL ON FUNCTION interno.es_un_documento_que_se_conserva(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION interno.es_un_documento_que_se_conserva(text, text)
  TO anon, authenticated, trabajo_sin_persona, service_role;

-- 2. El archivo. Son restrictivas: se suman a cualquier otra política y ninguna las saltea.
CREATE POLICY zz_el_documento_cargado_no_se_reemplaza ON storage.objects
  AS RESTRICTIVE FOR UPDATE TO anon, authenticated, trabajo_sin_persona
  USING (NOT interno.es_un_documento_que_se_conserva(bucket_id, name))
  WITH CHECK (NOT interno.es_un_documento_que_se_conserva(bucket_id, name));

CREATE POLICY zz_el_documento_cargado_no_se_borra ON storage.objects
  AS RESTRICTIVE FOR DELETE TO anon, authenticated, trabajo_sin_persona
  USING (NOT interno.es_un_documento_que_se_conserva(bucket_id, name));

-- 3. La fila que nombra al documento.
CREATE FUNCTION interno.existe_la_prestadora(p_prestadora uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
  SELECT EXISTS (SELECT 1 FROM prestadoras p WHERE p.id = p_prestadora);
$$;

REVOKE ALL ON FUNCTION interno.existe_la_prestadora(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION interno.existe_la_prestadora(uuid)
  TO authenticated, trabajo_sin_persona, service_role;

-- El primer argumento es la columna que guarda la ruta del documento.
CREATE FUNCTION interno.conservar_el_documento_firmado()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'interno'
AS $$
DECLARE
  v_antes   jsonb := to_jsonb(OLD);
  v_archivo text  := v_antes ->> TG_ARGV[0];
  v_cerrado boolean := coalesce(v_antes ->> 'estado' IN ('cerrado', 'cerrada'), false);
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF v_archivo IS NOT NULL
       AND (to_jsonb(NEW) ->> TG_ARGV[0]) IS DISTINCT FROM v_archivo
       AND NOT interno.hay_un_borrado_en_curso() THEN
      RAISE EXCEPTION 'El documento ya está cargado y no se puede cambiar.' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF (v_archivo IS NOT NULL OR v_cerrado)
     AND NOT interno.hay_un_borrado_en_curso()
     AND interno.existe_la_prestadora((v_antes ->> 'prestadora_id')::uuid) THEN
    RAISE EXCEPTION 'El documento ya está firmado y no se puede borrar.' USING ERRCODE = '42501';
  END IF;
  RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION interno.conservar_el_documento_firmado() FROM PUBLIC;

CREATE TRIGGER conservar_el_documento_firmado
  BEFORE UPDATE OR DELETE ON public.consentimientos_medicacion
  FOR EACH ROW EXECUTE FUNCTION interno.conservar_el_documento_firmado('archivo_firmado_url');
CREATE TRIGGER conservar_el_documento_firmado
  BEFORE UPDATE OR DELETE ON public.consentimientos_pagador
  FOR EACH ROW EXECUTE FUNCTION interno.conservar_el_documento_firmado('archivo_firmado_url');
CREATE TRIGGER conservar_el_documento_firmado
  BEFORE UPDATE OR DELETE ON public.instrucciones_acceso_personas_autorizadas
  FOR EACH ROW EXECUTE FUNCTION interno.conservar_el_documento_firmado('archivo_firmado_url');
CREATE TRIGGER conservar_el_documento_firmado
  BEFORE UPDATE OR DELETE ON public.indicaciones_medicacion
  FOR EACH ROW EXECUTE FUNCTION interno.conservar_el_documento_firmado('prescripcion_archivo_url');

-- 4. El trabajo sin persona ya tenía escrito qué archivos puede retirar —el que subió y no llegó a
--    guardarse—, pero le faltaba el permiso sobre la tabla y el archivo quedaba suelto. Los
--    comprobantes del Cliente siguen fuera de su alcance.
GRANT DELETE ON TABLE storage.objects TO trabajo_sin_persona;

CREATE POLICY zz_el_trabajo_no_borra_comprobantes ON storage.objects
  AS RESTRICTIVE FOR DELETE TO trabajo_sin_persona
  USING (bucket_id <> 'comprobantes-cliente');

NOTIFY pgrst, 'reload schema';
