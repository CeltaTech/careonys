-- El aviso al teléfono de la persona del Panel, y las alertas tempranas que se apagan.
--
-- EL AVISO AL TELÉFONO. La persona del Panel —quien coordina, su respaldo, la administración—
-- recibe en su teléfono las alarmas que hoy le llegan por WhatsApp y correo. Su suscripción la guarda
-- el backend con el trabajo de la Prestadora, igual que las del Asistente y las del Cliente, así que
-- ese trabajo necesita poder escribir la columna nueva. Y la persona borra la suya con su propia
-- sesión: ve y borra sólo las suyas, adentro de la Prestadora en la que está trabajando.
--
-- EL CAMBIO DE DUEÑO DE UN TELÉFONO se sigue anotando cuando la persona del Panel se queda con una
-- suscripción que era de otra persona del Panel: la anotación admite esa tercera audiencia.
--
-- UNA ALERTA TEMPRANA APAGADA NO SE ANOTA. La Prestadora enciende o apaga cada una de las cuatro.
-- El backend ya no anota las que están apagadas, pero una de ellas —el aviso telefónico— la anota el
-- Panel directo en la base. La base lo hace cumplir para todas, venga de donde venga: la inserción
-- de una alerta apagada se rechaza con el motivo «alerta_apagada».
--
-- DOS FRASES NUEVAS, para los dos rechazos que decide la base: el de la alerta apagada y el del
-- turno al que no se le puede asignar Asistente porque falta confirmar la configuración del relevo.

GRANT INSERT (usuario_id), UPDATE (usuario_id) ON public.push_subscriptions TO trabajo_sin_persona;

CREATE POLICY usuario_panel_ve_sus_push_subscriptions ON public.push_subscriptions
  FOR SELECT TO authenticated
  USING (usuario_id = auth.uid() AND prestadora_id = interno.prestadora_actual());

CREATE POLICY usuario_panel_borra_sus_push_subscriptions ON public.push_subscriptions
  FOR DELETE TO authenticated
  USING (usuario_id = auth.uid() AND prestadora_id = interno.prestadora_actual());

ALTER TABLE public.auditoria_cambio_dueno_push
  DROP CONSTRAINT auditoria_cambio_dueno_push_rol_anterior_check,
  DROP CONSTRAINT auditoria_cambio_dueno_push_rol_nuevo_check;
ALTER TABLE public.auditoria_cambio_dueno_push
  ADD CONSTRAINT auditoria_cambio_dueno_push_rol_anterior_check
    CHECK (rol_anterior IN ('asistente', 'cliente', 'usuario_panel')),
  ADD CONSTRAINT auditoria_cambio_dueno_push_rol_nuevo_check
    CHECK (rol_nuevo IN ('asistente', 'cliente', 'usuario_panel'));

-- ¿Está encendida esta alerta temprana en esta Prestadora? Lee la configuración aunque quien anota
-- no la pueda leer —un Coordinador, un Asistente—, por eso se saltea la RLS. Sin fila, rige lo de
-- fábrica de cada columna, que es encendida: nadie pierde una alerta que ya recibía.
CREATE OR REPLACE FUNCTION interno.alerta_temprana_encendida(p_prestadora uuid, p_fuente text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE((
    SELECT CASE p_fuente
             WHEN 'aviso_telefonico' THEN c.alerta_aviso_telefonico_activa
             WHEN 'aviso_demora_asistente' THEN c.alerta_aviso_demora_activa
             WHEN 'calculo_llegada_tardia' THEN c.alerta_llegada_tardia_activa
             WHEN 'sin_aviso_ni_salida' THEN c.alerta_sin_aviso_ni_salida_activa
             ELSE true
           END
      FROM configuracion_escalada_coordinador c
     WHERE c.prestadora_id = p_prestadora
  ), true);
$function$;

ALTER FUNCTION interno.alerta_temprana_encendida(uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION interno.alerta_temprana_encendida(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION interno.alerta_temprana_encendida(uuid, text) TO authenticated, trabajo_sin_persona;

CREATE OR REPLACE FUNCTION interno.alerta_temprana_apagada_no_se_anota()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT interno.alerta_temprana_encendida(NEW.prestadora_id, NEW.fuente) THEN
    RAISE EXCEPTION 'alerta_apagada' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$function$;

ALTER FUNCTION interno.alerta_temprana_apagada_no_se_anota() OWNER TO postgres;
REVOKE ALL ON FUNCTION interno.alerta_temprana_apagada_no_se_anota() FROM PUBLIC, anon;

CREATE TRIGGER alerta_temprana_apagada_no_se_anota
  BEFORE INSERT ON public.alertas_tempranas_turno_guardia
  FOR EACH ROW EXECUTE FUNCTION interno.alerta_temprana_apagada_no_se_anota();

INSERT INTO public.mensajes_del_sistema (clave, i18n, admite_texto_propio, activo) VALUES
  ('alertas_tempranas.error.alerta_apagada', '{"es-AR": "Esta alerta temprana está apagada. Enciéndala en Configuración para anotarla.", "en": "This early warning is turned off. Turn it on in Settings to log it.", "pt-BR": "Este alerta antecipado está desligado. Ligue-o em Configuração para registrá-lo."}'::jsonb, true, true),
  ('turnos_guardia.error.relevo_sin_configurar', '{"es-AR": "Falta confirmar la configuración del relevo. Confírmela en Configuración y vuelva a intentarlo.", "en": "The relief settings have not been confirmed. Confirm them in Settings and try again.", "pt-BR": "Falta confirmar a configuração da rendição. Confirme-a em Configuração e tente novamente."}'::jsonb, true, true);

NOTIFY pgrst, 'reload schema';
