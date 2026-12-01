-- El sonido de las alarmas en el Panel se enciende y se apaga.
--
-- Lo decide la administración de cada Prestadora en la configuración del relevo, con un
-- interruptor que se guarda al tocarlo. Apagado, el Panel no suena, pero cada alarma se sigue
-- viendo igual: en el contador del menú y en la lista de alarmas. De fábrica, encendido.

alter table public.configuracion_escalada_coordinador
  add column sonido_de_alarma_activo boolean not null default true;

notify pgrst, 'reload schema';
