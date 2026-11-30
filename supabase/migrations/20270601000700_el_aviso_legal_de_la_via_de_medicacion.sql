-- El aviso legal de la vía de medicación, en Argentina.
--
-- Al aceptar una indicación de medicación sin ningún Asistente asignado al Paciente, si la vía pide
-- una habilitación que no todos los tipos de Asistente tienen, se muestra la advertencia del país.
-- El texto es el de docs/legal/argentina.md, sección de la habilitación por vía (Ley 24.004). El
-- aviso no frena nada: la indicación se acepta igual, y queda anotado quién lo vio y cuándo.
--
-- Quien acepta medicación en el Panel es la administración o un Coordinador. La lectura de las
-- advertencias quedaba sólo para la administración, así que el Coordinador aceptaba sin ver el
-- cartel. Ahora las lee todo el personal de la Prestadora. Son textos del producto, iguales para
-- todas las Prestadoras de un país, y no tienen ningún dato de nadie.

BEGIN;

INSERT INTO public.advertencias_legales (jurisdiccion, funcion_clave, texto_advertencia)
VALUES (
  'AR',
  'aceptar_medicacion_sin_asistente_habilitado',
  'Ningún Asistente asignado a este Paciente tiene la habilitación profesional que pide esta vía de administración (por ejemplo, la aplicación de inyectables exige enfermero o enfermera con matrícula). Si la medicación la administra un Asistente sin esa habilitación, puede haber responsabilidad por mala praxis ante un incidente.'
)
ON CONFLICT (jurisdiccion, funcion_clave) DO UPDATE
  SET texto_advertencia = EXCLUDED.texto_advertencia,
      updated_at = now();

DROP POLICY IF EXISTS "panel_lee_advertencias_legales" ON public.advertencias_legales;
CREATE POLICY "panel_lee_advertencias_legales" ON public.advertencias_legales
  FOR SELECT
  USING (interno.es_personal_de_la_prestadora());

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.advertencias_legales
                  WHERE jurisdiccion = 'AR'
                    AND funcion_clave = 'aceptar_medicacion_sin_asistente_habilitado') THEN
    RAISE EXCEPTION 'El aviso legal de la vía de medicación no quedó cargado';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
