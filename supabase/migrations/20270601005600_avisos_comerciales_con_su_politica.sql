-- La tabla de los cambios de paquete ya aplicados nació con la protección por fila encendida pero
-- sin ninguna política. Nadie la lee ni la escribe directo: lo hace sólo la función que aplica
-- cada cambio de paquete, que corre como dueña. Igual toda tabla lleva su política, y ésta dice lo
-- mismo que las demás: cada fila se ve sólo desde su propia Prestadora.

BEGIN;

CREATE POLICY cada_prestadora_ve_sus_avisos_comerciales
  ON public.avisos_comerciales_procesados
  FOR SELECT
  TO trabajo_sin_persona
  USING (prestadora_id = interno.prestadora_actual());

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
     WHERE schemaname = 'public' AND tablename = 'avisos_comerciales_procesados'
  ) THEN
    RAISE EXCEPTION 'la tabla de avisos comerciales sigue sin política';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
