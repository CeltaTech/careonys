-- Sale el lugar preparado para guardar el recorrido completo del Asistente durante el turno de
-- guardia, punto por punto.
--
-- Nunca se usó: ninguna parte del sistema lo escribía ni lo leía, y está vacío en la nube y en la
-- base local. La ubicación durante el turno ya se controla cada tantos minutos, y al cerrar el
-- turno queda sólo la hora y si el Asistente estaba dentro o fuera del domicilio.
--
-- Con la tabla salen sus políticas, sus disparadores, sus índices y sus permisos.

DROP TABLE public.turnos_guardia_tracking_gps;

NOTIFY pgrst, 'reload schema';
