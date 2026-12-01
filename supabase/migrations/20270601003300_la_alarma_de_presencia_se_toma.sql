-- La alarma de presencia se toma, como las demás alarmas que suenan.
--
-- Tomarla calla el Panel mientras dura la toma y deja a la vista quién la está atendiendo. La
-- alarma sigue abierta hasta que la situación termina: vuelve la señal de la aplicación, el
-- teléfono vuelve al domicilio o la salida con el Paciente termina. Lo resuelve el backend.

alter table public.alarmas_tomadas
  drop constraint alarmas_tomadas_tipo_conocido;

alter table public.alarmas_tomadas
  add constraint alarmas_tomadas_tipo_conocido check (tipo = any (array[
    'alerta_temprana_turno_guardia',
    'incidente_relevo',
    'turno_guardia_sin_cerrar',
    'incidente_turno_guardia_sin_cubrir',
    'emergencia_turno_guardia',
    'alarma_de_presencia'
  ]));

notify pgrst, 'reload schema';
