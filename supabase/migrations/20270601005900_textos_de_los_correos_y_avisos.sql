-- Textos de los correos y avisos que manda el sistema, revisados uno por uno por el Desarrollador
-- (planilla de revisión de textos, pestaña «Correos y avisos»).
--
-- Cambia sólo el castellano de los textos de fábrica. Los que escribió cada Prestadora para sí quedan
-- como están, y el inglés y el portugués se ponen al día aparte. Si alguna clave no se encuentra, la
-- migración entera se deshace.

BEGIN;

CREATE TEMP TABLE textos_nuevos (clave text PRIMARY KEY, texto text NOT NULL) ON COMMIT DROP;

INSERT INTO textos_nuevos (clave, texto) VALUES
  ('alerta_temprana_sin_resolver.asunto', 'Posible ausencia sin atender'),
  ('incidente_relevo_fase_automatica.asunto', 'Búsqueda de reemplazo en curso'),
  ('incidente_turno_guardia_sin_cubrir.asunto', 'Turno sin cobertura: empieza pronto'),
  ('incidente_turno_guardia_sin_cubrir.asunto_ya_empezo', 'Turno sin cobertura: ya empezó'),
  ('turno_sin_cubrir.cuerpo', 'El turno de {{pacientes}} del {{fecha}}, de {{horaInicio}} a {{horaFin}}, se halla sin cobertura.'),
  ('comun.a_cargo', 'A cargo de {{asistente}}. Debía terminar hace {{atraso}}.'),
  ('origen_de_alerta.aviso_telefonico', 'aviso por teléfono'),
  ('turnos_guardia.error.relevo_sin_configurar', 'Reemplazos y suplencias sin configurar.'),
  ('apoderado.quitar_aviso', '¿Quitar la autorización?'),
  ('documento_para_firmar.enviar', 'Enviar por correo'),
  ('documento_para_firmar.enviado', 'Enviado'),
  ('entrada_desde_equipo_nuevo.asunto', 'Ingreso desde un equipo nuevo'),
  ('entrada_desde_equipo_nuevo.texto', '{{nombre}}: si no fue usted, cambie su contraseña y cierre la sesión en todos los equipos.'),
  ('clave_recuperada.asunto', 'Confirmación de cambio de contraseña'),
  ('clave_recuperada.texto', '{{nombre}}, se cambió la contraseña de su cuenta. Si no realizó esta acción, avise de inmediato.');

DO $$
DECLARE
  faltan text;
BEGIN
  SELECT string_agg(n.clave, ', ') INTO faltan
    FROM textos_nuevos n
   WHERE NOT EXISTS (
     SELECT 1 FROM public.mensajes_del_sistema m WHERE m.clave = n.clave AND m.prestadora_id IS NULL);
  IF faltan IS NOT NULL THEN
    RAISE EXCEPTION 'No se encontraron estos mensajes de fábrica: %', faltan;
  END IF;
END $$;

UPDATE public.mensajes_del_sistema m
   SET i18n = jsonb_set(m.i18n, '{es-AR}', to_jsonb(n.texto))
  FROM textos_nuevos n
 WHERE m.clave = n.clave
   AND m.prestadora_id IS NULL;

COMMIT;

NOTIFY pgrst, 'reload schema';
