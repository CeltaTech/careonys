-- Sumar o retirar a alguien del equipo de un Servicio guarda la fila si no existe y la corrige si
-- ya existe. Para eso la base busca una regla de «uno solo por Servicio» sin condiciones, y las dos
-- que había llevaban una, así que contestaba con un error y no guardaba nada.
--
-- La regla queda igual: dos filas con la columna vacía no chocan entre sí.

BEGIN;

DROP INDEX public.equipo_servicio_un_asistente_por_servicio;
CREATE UNIQUE INDEX equipo_servicio_un_asistente_por_servicio
  ON public.equipo_servicio USING btree (servicio_id, asistente_id);

DROP INDEX public.equipo_servicio_un_usuario_por_servicio;
CREATE UNIQUE INDEX equipo_servicio_un_usuario_por_servicio
  ON public.equipo_servicio USING btree (servicio_id, usuario_id);

NOTIFY pgrst, 'reload schema';

COMMIT;
