-- La incorporación lleva al Legajo todo lo que la persona cargó en su postulación.
--
-- Cuando el Panel incorpora a una persona desde su postulación aprobada, el backend crea su Legajo
-- con el trabajo de la Prestadora: un rol sin persona que sólo alcanza a una Prestadora por vez.
-- A ese rol le faltaban permisos para escribir los datos nuevos de la postulación, las
-- especialidades y la foto. También le faltaban dos permisos que la incorporación ya usaba:
-- anotar las referencias laborales y anotar en la postulación cuál es su Asistente.
-- Esta migración le da exactamente esos permisos, y ninguno más. No crea funciones.

-- ---------------------------------------------------------------------------------------------
-- Los datos de la postulación que pasan al Legajo.
-- ---------------------------------------------------------------------------------------------
GRANT INSERT (
  fecha_nacimiento, nacionalidad, obra_social, situacion_fiscal, experiencia_clinica, estudios,
  experiencia_laboral, distancia_maxima_km, disponible_urgencias, disponible_con_retiro,
  disponible_sin_retiro
) ON public.asistentes TO trabajo_sin_persona;

-- La foto se anota después de crear el Legajo, porque el lugar donde se guarda lleva el
-- identificador del Asistente, y ese identificador lo pone la base al crearlo.
GRANT UPDATE (foto_url) ON public.asistentes TO trabajo_sin_persona;

-- ---------------------------------------------------------------------------------------------
-- Las referencias laborales: una fila por cada referencia que la persona escribió.
-- La política que limita a la Prestadora ya existe.
-- ---------------------------------------------------------------------------------------------
GRANT INSERT (prestadora_id, asistente_id, nombre, telefono, vinculo, resultado)
  ON public.referencias_laborales_asistente TO trabajo_sin_persona;

-- ---------------------------------------------------------------------------------------------
-- La postulación anota cuál es su Asistente. Sólo esa columna.
-- La política que limita a la Prestadora ya existe.
-- ---------------------------------------------------------------------------------------------
GRANT UPDATE (asistente_id) ON public.postulaciones TO trabajo_sin_persona;

-- ---------------------------------------------------------------------------------------------
-- Las especialidades que la persona eligió. Sólo se agregan, y sólo en su Prestadora.
-- Si la incorporación falla, se borran solas al borrar el Legajo.
-- ---------------------------------------------------------------------------------------------
GRANT INSERT (prestadora_id, asistente_id, especialidad_id)
  ON public.especialidades_asistente TO trabajo_sin_persona;

CREATE POLICY especialidades_asistente_las_anota_el_trabajo ON public.especialidades_asistente
  FOR INSERT TO trabajo_sin_persona
  WITH CHECK (prestadora_id = interno.prestadora_actual());

-- ---------------------------------------------------------------------------------------------
-- La foto de la persona se copia al depósito de fotos del Legajo, en la carpeta de su Prestadora.
-- El trabajo sólo puede borrar una foto que ningún Legajo tiene anotada: es la copia de una
-- incorporación que falló.
-- ---------------------------------------------------------------------------------------------
CREATE POLICY fotos_identidad_las_sube_el_trabajo ON storage.objects
  FOR INSERT TO trabajo_sin_persona
  WITH CHECK (
    bucket_id = 'fotos-identidad'
    AND (storage.foldername(name))[1] = (interno.prestadora_actual())::text
  );

CREATE POLICY fotos_identidad_las_lee_el_trabajo ON storage.objects
  FOR SELECT TO trabajo_sin_persona
  USING (
    bucket_id = 'fotos-identidad'
    AND (storage.foldername(name))[1] = (interno.prestadora_actual())::text
  );

CREATE POLICY fotos_identidad_trabajo_borra_la_que_no_quedo ON storage.objects
  FOR DELETE TO trabajo_sin_persona
  USING (
    bucket_id = 'fotos-identidad'
    AND (storage.foldername(name))[1] = (interno.prestadora_actual())::text
    AND NOT EXISTS (SELECT 1 FROM public.asistentes a WHERE a.foto_url = objects.name)
  );

NOTIFY pgrst, 'reload schema';
