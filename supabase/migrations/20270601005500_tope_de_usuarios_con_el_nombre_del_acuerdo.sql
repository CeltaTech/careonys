-- El tope de usuarios del Panel lleva el mismo nombre que usa CeltaTech en el acuerdo entre
-- los dos: careonys.usuarios_panel.max. Con otro nombre, el tope que manda CeltaTech no se
-- reconocería y quedaría ignorado.

BEGIN;

INSERT INTO public.catalogo_de_funciones (clave, tipo, modo, unidad, necesita, descripcion, orden)
SELECT 'careonys.usuarios_panel.max', tipo, modo, unidad, necesita, descripcion, orden
  FROM public.catalogo_de_funciones
 WHERE clave = 'careonys.usuarios_del_panel.max';

UPDATE public.funciones_contratadas
   SET clave = 'careonys.usuarios_panel.max'
 WHERE clave = 'careonys.usuarios_del_panel.max';

UPDATE public.catalogo_de_funciones
   SET necesita = array_replace(necesita, 'careonys.usuarios_del_panel.max', 'careonys.usuarios_panel.max')
 WHERE 'careonys.usuarios_del_panel.max' = ANY (necesita);

DELETE FROM public.catalogo_de_funciones WHERE clave = 'careonys.usuarios_del_panel.max';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.catalogo_de_funciones WHERE clave = 'careonys.usuarios_panel.max') THEN
    RAISE EXCEPTION 'falta el tope de usuarios del Panel';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
