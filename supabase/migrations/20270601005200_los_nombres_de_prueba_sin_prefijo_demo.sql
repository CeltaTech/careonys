-- Los datos de prueba se llaman como se llamaría cualquier persona o Servicio, sin el prefijo
-- «DEMO» delante. Todos saben que son inventados y que se borran al terminar el desarrollo.
--
-- Se corrigen los nombres de Asistentes, cuentas, Servicios y personas, las observaciones de las
-- ausencias y el nombre del Paciente copiado en los informes para la obra social. El historial
-- clínico no se toca: la base no deja cambiar una versión ya escrita.

update public.asistentes set nombre = regexp_replace(nombre, '^DEMO( —)? ', '') where nombre like 'DEMO %';
update public.usuarios set nombre = regexp_replace(nombre, '^DEMO( —)? ', '') where nombre like 'DEMO %';
update public.servicios set etiqueta = regexp_replace(etiqueta, '^DEMO( —)? ', '') where etiqueta like 'DEMO %';
-- El nombre visible de la persona se arma solo a partir del nombre.
update public.personas set nombre = regexp_replace(nombre, '^DEMO( —)? ', '') where nombre like 'DEMO %';
update public.ausencias set observaciones = regexp_replace(observaciones, '^DEMO( —)? ', '') where observaciones like 'DEMO %';
update public.informes_obra_social
   set contenido = replace(contenido::text, 'DEMO — ', '')::jsonb
 where contenido::text like '%DEMO — %';

NOTIFY pgrst, 'reload schema';
