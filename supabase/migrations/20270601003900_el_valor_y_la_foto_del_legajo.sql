-- El valor y la foto del Legajo del Asistente.
--
-- Al incorporar a una persona desde su postulación, el honorario que pretendió pasa a ser el valor
-- de su Legajo, con su moneda. Esa fila la escribe el trabajo de la Prestadora, que hasta ahora
-- podía anotar el valor por hora pero no la moneda. Se le da sólo esa columna más: la unidad queda
-- en la que trae la tabla, que es por hora, y el día desde el que rige lo pone la base.
--
-- La foto del Legajo vive en un depósito privado y la aplicación del Asistente la muestra con un
-- enlace temporal que pide con su propia sesión. El depósito sólo se la dejaba leer a quien
-- administra o coordina y al trabajo de la Prestadora. El Asistente ahora puede leer la suya, y
-- ninguna otra: la carpeta tiene que ser la de su Prestadora y la de su propio Legajo. Si la
-- sesión no tiene Legajo en esa Prestadora, la comparación da nulo y no deja leer nada.

GRANT INSERT (moneda) ON public.remuneraciones_asistente TO trabajo_sin_persona;

CREATE POLICY fotos_identidad_el_asistente_lee_la_suya
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'fotos-identidad'
    AND name = (interno.prestadora_actual())::text || '/' || (interno.asistente_de_la_sesion())::text || '/perfil'
  );

NOTIFY pgrst, 'reload schema';
