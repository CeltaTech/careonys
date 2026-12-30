-- La matrícula depende sólo del tipo de Asistente. La Especialidad dice en qué se especializa y no
-- pide ningún documento, así que deja de guardar el nombre de una matrícula.
-- Si alguna Especialidad tuviera una anotada, la migración se detiene sin borrar nada.

BEGIN;

LOCK TABLE public.especialidades IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.especialidades WHERE tipo_matricula IS NOT NULL) THEN
    RAISE EXCEPTION 'Hay Especialidades con una matrícula anotada';
  END IF;
END;
$$;

ALTER TABLE public.especialidades DROP COLUMN tipo_matricula;

NOTIFY pgrst, 'reload schema';

COMMIT;
