-- Tres refuerzos de seguridad.
--
-- 1. Cada depósito de archivos dice cuánto puede pesar un archivo y de qué tipos puede ser. Hay
--    archivos que suben derecho desde las aplicaciones, sin pasar por el backend, y el único lugar
--    donde se los puede frenar es la base.
-- 2. El registro de lo que se hace con un permiso de acceso no se puede cambiar, borrar ni vaciar.
-- 3. Quien da soporte toca los formularios de fábrica y los de la Prestadora que tiene abierta con
--    su permiso, y ninguno más. Y una cuenta de soporte desactivada deja de tener ese alcance.

UPDATE storage.buckets
   SET file_size_limit = 10485760, allowed_mime_types = ARRAY['application/pdf', 'image/jpeg', 'image/png']
 WHERE id IN ('autorizaciones-monitoreo', 'certificados-medicos', 'documentos-pagador', 'instrucciones-acceso-personas-autorizadas');

UPDATE storage.buckets
   SET file_size_limit = 5242880, allowed_mime_types = ARRAY['image/jpeg', 'image/png']
 WHERE id = 'fotos-identidad';

UPDATE storage.buckets
   SET file_size_limit = 8388608, allowed_mime_types = ARRAY['image/jpeg', 'image/png']
 WHERE id = 'reportes-fotos';

UPDATE storage.buckets
   SET file_size_limit = 2097152, allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp']
 WHERE id = 'marca-prestadoras';

UPDATE storage.buckets
   SET file_size_limit = 20971520,
       allowed_mime_types = ARRAY['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/heic']
 WHERE id = 'prescripciones-medicacion';

-- Estos dos reciben lo que la Prestadora trae de su sistema anterior, en el formato en que esté.
UPDATE storage.buckets
   SET file_size_limit = 52428800
 WHERE id IN ('originales-importacion', 'historia-anterior-pacientes');

CREATE OR REPLACE TRIGGER trg_auditoria_de_accesos_no_se_toca
  BEFORE DELETE OR UPDATE ON public.auditoria_de_accesos
  FOR EACH ROW EXECUTE FUNCTION interno.el_registro_de_actividad_no_se_toca();

CREATE OR REPLACE TRIGGER trg_auditoria_de_accesos_no_se_vacia
  BEFORE TRUNCATE ON public.auditoria_de_accesos
  FOR EACH STATEMENT EXECUTE FUNCTION interno.el_registro_de_actividad_no_se_toca();

CREATE OR REPLACE FUNCTION interno.es_superadmin()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
  SELECT EXISTS (SELECT 1 FROM usuarios WHERE id = auth.uid() AND rol = 'superadmin' AND desactivada_en IS NULL);
$$;

ALTER POLICY superadmin_gestiona_formularios ON public.formularios_declarados
  USING (interno.es_superadmin() AND (prestadora_id IS NULL OR prestadora_id = interno.prestadora_actual()))
  WITH CHECK (interno.es_superadmin() AND (prestadora_id IS NULL OR prestadora_id = interno.prestadora_actual()));

ALTER POLICY superadmin_gestiona_secciones ON public.formulario_secciones
  USING (interno.es_superadmin() AND (prestadora_id IS NULL OR prestadora_id = interno.prestadora_actual()))
  WITH CHECK (interno.es_superadmin() AND (prestadora_id IS NULL OR prestadora_id = interno.prestadora_actual()));

ALTER POLICY superadmin_gestiona_campos ON public.formulario_campos
  USING (interno.es_superadmin() AND (prestadora_id IS NULL OR prestadora_id = interno.prestadora_actual()))
  WITH CHECK (interno.es_superadmin() AND (prestadora_id IS NULL OR prestadora_id = interno.prestadora_actual()));

NOTIFY pgrst, 'reload schema';
