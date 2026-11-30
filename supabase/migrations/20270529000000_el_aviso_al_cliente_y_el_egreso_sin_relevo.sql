-- El Paciente nunca queda solo: el aviso al Cliente que la Prestadora no apaga, y el Egreso sin
-- relevo.
--
-- LOS DOS PLAZOS DEL AVISO AL CLIENTE. Cada Prestadora dice cuántos minutos se espera a que el
-- Coordinador resuelva antes de avisarle al Cliente: uno para el Asistente que no vino y otro para
-- el que se fue. No traen valor de fábrica y pueden ser cero. Entran en la confirmación de la
-- configuración del relevo, que es el único lugar donde se decide si la Prestadora puede asignar
-- turnos: mientras falte uno de los dos, la configuración del relevo cuenta como sin confirmar.
--
-- Las Prestadoras que ya habían confirmado la configuración del relevo pierden esa confirmación,
-- porque ahora les falta un dato. Vuelven a confirmarla cargando los dos plazos.
--
-- EL AVISO AL CLIENTE YA NO SE APAGA. Vencido el plazo sin que el Coordinador resuelva, el aviso
-- sale siempre, y lo manda la vuelta de los avisos con su propio plazo. La casilla que dejaba
-- encenderlo o apagarlo se va: la base ya no guarda ese aviso como encendido.
--
-- EL EGRESO SIN RELEVO. Es el Asistente que se fue del domicilio sin que llegara su relevo. Se anota
-- una sola vez por turno de guardia, con de dónde salió: el botón del Cliente, el relevo que entró
-- con el código del Cliente porque no encontró a nadie, la ubicación del teléfono fuera del
-- domicilio o la aplicación cerrada durante la guardia. Lo anota una sola función, que usan todos
-- esos caminos. Lo ven y lo atienden el Coordinador de ese turno y la administración.

-- Los dos plazos.
ALTER TABLE public.configuracion_escalada_coordinador
  ADD COLUMN minutos_aviso_cliente_no_vino integer
    CHECK (minutos_aviso_cliente_no_vino BETWEEN 0 AND 1440),
  ADD COLUMN minutos_aviso_cliente_se_fue integer
    CHECK (minutos_aviso_cliente_se_fue BETWEEN 0 AND 1440);

COMMENT ON COLUMN public.configuracion_escalada_coordinador.minutos_aviso_cliente_no_vino IS
  'Minutos desde que el Asistente no llegó hasta que el Cliente recibe el aviso, si el Coordinador no resolvió.';
COMMENT ON COLUMN public.configuracion_escalada_coordinador.minutos_aviso_cliente_se_fue IS
  'Minutos desde el Egreso sin relevo hasta que el Cliente recibe el aviso, si el Coordinador no lo atendió.';

-- Sin los dos plazos, la configuración del relevo no está confirmada.
UPDATE public.configuracion_escalada_coordinador
   SET relevo_confirmado_at = NULL,
       relevo_confirmado_por = NULL
 WHERE relevo_confirmado_at IS NOT NULL
   AND (minutos_aviso_cliente_no_vino IS NULL OR minutos_aviso_cliente_se_fue IS NULL);

ALTER TABLE public.configuracion_escalada_coordinador
  DROP CONSTRAINT configuracion_relevo_confirmada_completa;
ALTER TABLE public.configuracion_escalada_coordinador
  ADD CONSTRAINT configuracion_relevo_confirmada_completa CHECK (
    relevo_confirmado_at IS NULL OR (
      coordinador_backup_id IS NOT NULL
      AND convocatoria_modo IS NOT NULL
      AND orden_de_llamado IS NOT NULL
      AND (convocatoria_modo <> 'de_a_uno' OR convocatoria_minutos_por_persona IS NOT NULL)
      AND (NOT fase_automatica_activa OR convocatoria_arranque IS NOT NULL)
      AND minutos_aviso_cliente_no_vino IS NOT NULL
      AND minutos_aviso_cliente_se_fue IS NOT NULL
    )
  );

-- El aviso al Cliente del relevo que no llegó ya no se enciende ni se apaga desde los avisos.
UPDATE public.configuracion_notificaciones
   SET notificar_cliente = false
 WHERE evento = 'incidente_relevo_sin_resolver'
   AND notificar_cliente;

ALTER TABLE public.configuracion_notificaciones
  ADD CONSTRAINT configuracion_notificaciones_el_relevo_no_elige_al_cliente CHECK (
    evento <> 'incidente_relevo_sin_resolver' OR NOT notificar_cliente
  );

-- Cuándo se le avisó al Cliente que el relevo no llegó. Se le avisa una sola vez por incidente.
ALTER TABLE public.incidentes_relevo
  ADD COLUMN cliente_avisado_at timestamptz;

-- El Egreso sin relevo.
CREATE TABLE public.egresos_sin_relevo (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestadora_id uuid NOT NULL REFERENCES public.prestadoras(id) ON DELETE CASCADE,
  turno_guardia_id uuid NOT NULL,
  asistente_id uuid,
  origen text NOT NULL
    CHECK (origen IN ('boton_del_cliente', 'relevo_sin_nadie', 'ubicacion_fuera', 'aplicacion_cerrada')),
  detectado_at timestamptz NOT NULL DEFAULT now(),
  atendido_at timestamptz,
  atendido_por uuid REFERENCES public.usuarios(id),
  cliente_avisado_at timestamptz,
  ultima_notificacion_at timestamptz,
  veces_notificado integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT egresos_sin_relevo_turno_guardia
    FOREIGN KEY (turno_guardia_id, prestadora_id)
    REFERENCES public.turnos_guardia(id, prestadora_id) ON DELETE CASCADE,
  CONSTRAINT egresos_sin_relevo_asistente
    FOREIGN KEY (asistente_id, prestadora_id)
    REFERENCES public.asistentes(id, prestadora_id),
  CONSTRAINT egresos_sin_relevo_atendido_completo
    CHECK ((atendido_at IS NULL) = (atendido_por IS NULL))
);

COMMENT ON TABLE public.egresos_sin_relevo IS
  'El Asistente que se fue del domicilio sin que llegara su relevo. Uno por turno de guardia.';

CREATE UNIQUE INDEX egresos_sin_relevo_uno_por_turno_guardia
  ON public.egresos_sin_relevo (turno_guardia_id);
CREATE INDEX egresos_sin_relevo_sin_atender
  ON public.egresos_sin_relevo (prestadora_id)
  WHERE atendido_at IS NULL;
CREATE INDEX egresos_sin_relevo_del_asistente
  ON public.egresos_sin_relevo (prestadora_id, asistente_id);

ALTER TABLE public.egresos_sin_relevo ENABLE ROW LEVEL SECURITY;

CREATE POLICY coordinador_lee_egresos_sin_relevo ON public.egresos_sin_relevo
  FOR SELECT TO authenticated
  USING (
    prestadora_id = interno.prestadora_actual()
    AND interno.coordinador_ve_el_turno_guardia(turno_guardia_id)
  );

CREATE POLICY coordinador_atiende_egresos_sin_relevo ON public.egresos_sin_relevo
  FOR UPDATE TO authenticated
  USING (
    prestadora_id = interno.prestadora_actual()
    AND interno.es_coordinador()
    AND atendido_at IS NULL
    AND interno.coordinador_ve_el_turno_guardia(turno_guardia_id)
  )
  WITH CHECK (
    prestadora_id = interno.prestadora_actual()
    AND interno.es_coordinador()
    AND atendido_at IS NOT NULL
    AND atendido_por = auth.uid()
  );

CREATE POLICY administracion_lee_egresos_sin_relevo ON public.egresos_sin_relevo
  FOR SELECT TO authenticated
  USING (
    prestadora_id = interno.prestadora_actual()
    AND interno.es_la_administracion_de_la_prestadora(prestadora_id)
  );

CREATE POLICY administracion_atiende_egresos_sin_relevo ON public.egresos_sin_relevo
  FOR UPDATE TO authenticated
  USING (
    prestadora_id = interno.prestadora_actual()
    AND interno.es_la_administracion_de_la_prestadora(prestadora_id)
    AND atendido_at IS NULL
  )
  WITH CHECK (
    prestadora_id = interno.prestadora_actual()
    AND interno.es_la_administracion_de_la_prestadora(prestadora_id)
    AND atendido_at IS NOT NULL
    AND atendido_por = auth.uid()
  );

CREATE POLICY trabajo_sin_persona_de_esta_prestadora ON public.egresos_sin_relevo
  TO trabajo_sin_persona
  USING (prestadora_id = interno.prestadora_actual())
  WITH CHECK (prestadora_id = interno.prestadora_actual());

-- Nadie lo anota a mano: lo anota la función de abajo. La persona del Panel sólo lo atiende.
REVOKE ALL ON public.egresos_sin_relevo FROM PUBLIC, anon, authenticated, trabajo_sin_persona;
GRANT SELECT ON public.egresos_sin_relevo TO authenticated;
GRANT UPDATE (atendido_at), UPDATE (atendido_por) ON public.egresos_sin_relevo TO authenticated;
GRANT SELECT ON public.egresos_sin_relevo TO trabajo_sin_persona;
GRANT UPDATE (cliente_avisado_at), UPDATE (ultima_notificacion_at), UPDATE (veces_notificado)
  ON public.egresos_sin_relevo TO trabajo_sin_persona;
GRANT ALL ON public.egresos_sin_relevo TO service_role;

-- Anota el Egreso sin relevo de un turno de guardia. Es la única puerta para anotarlo, y la usan
-- todos los caminos que lo detectan.
--
-- Falla cerrado: sin Prestadora en la sesión, con un turno de guardia de otra Prestadora o con un
-- turno en el que el Asistente nunca entró, no anota nada. Si el turno ya tiene su Egreso sin
-- relevo, devuelve ése y avisa que no es nuevo: el primero que lo detectó es el que vale.
CREATE OR REPLACE FUNCTION interno.anotar_egreso_sin_relevo(
  p_turno_guardia_id uuid,
  p_origen text,
  p_detectado_at timestamptz DEFAULT now()
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'interno'
AS $function$
DECLARE
  v_prestadora uuid := interno.prestadora_actual();
  v_asistente uuid;
  v_id uuid;
BEGIN
  IF v_prestadora IS NULL THEN
    RAISE EXCEPTION 'sin_prestadora' USING ERRCODE = '42501';
  END IF;

  IF p_origen IS NULL OR p_origen NOT IN ('boton_del_cliente', 'relevo_sin_nadie', 'ubicacion_fuera', 'aplicacion_cerrada') THEN
    RAISE EXCEPTION 'origen_desconocido' USING ERRCODE = '22023';
  END IF;

  SELECT tg.asistente_id
    INTO v_asistente
    FROM turnos_guardia tg
   WHERE tg.id = p_turno_guardia_id
     AND tg.prestadora_id = v_prestadora
     AND tg.checkin_at IS NOT NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'turno_guardia_sin_entrada' USING ERRCODE = '42501';
  END IF;

  INSERT INTO egresos_sin_relevo (prestadora_id, turno_guardia_id, asistente_id, origen, detectado_at)
  VALUES (v_prestadora, p_turno_guardia_id, v_asistente, p_origen, COALESCE(p_detectado_at, now()))
  ON CONFLICT (turno_guardia_id) DO NOTHING
  RETURNING id INTO v_id;

  IF v_id IS NOT NULL THEN
    RETURN jsonb_build_object('id', v_id, 'nuevo', true);
  END IF;

  SELECT e.id INTO v_id
    FROM egresos_sin_relevo e
   WHERE e.turno_guardia_id = p_turno_guardia_id
     AND e.prestadora_id = v_prestadora;
  RETURN jsonb_build_object('id', v_id, 'nuevo', false);
END;
$function$;

ALTER FUNCTION interno.anotar_egreso_sin_relevo(uuid, text, timestamptz) OWNER TO postgres;
REVOKE ALL ON FUNCTION interno.anotar_egreso_sin_relevo(uuid, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION interno.anotar_egreso_sin_relevo(uuid, text, timestamptz) TO trabajo_sin_persona, service_role;

CREATE OR REPLACE FUNCTION public.anotar_egreso_sin_relevo(
  p_turno_guardia_id uuid,
  p_origen text,
  p_detectado_at timestamptz DEFAULT now()
)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'interno'
AS $function$
  SELECT interno.anotar_egreso_sin_relevo(p_turno_guardia_id, p_origen, p_detectado_at);
$function$;

ALTER FUNCTION public.anotar_egreso_sin_relevo(uuid, text, timestamptz) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.anotar_egreso_sin_relevo(uuid, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anotar_egreso_sin_relevo(uuid, text, timestamptz) TO trabajo_sin_persona, service_role;

-- Los textos de los avisos nuevos.
INSERT INTO public.mensajes_del_sistema (clave, i18n, admite_texto_propio, activo) VALUES
  ('egreso_sin_relevo.asunto', '{"es-AR": "Egreso sin relevo", "en": "Left without relief", "pt-BR": "Saída sem rendição"}'::jsonb, true, true),
  ('egreso_sin_relevo.boton_del_cliente', '{"es-AR": "El Cliente avisó que el Paciente quedó sin Asistente.", "en": "The Client reported that the Patient was left without an Assistant.", "pt-BR": "O Cliente avisou que o Paciente ficou sem Assistente."}'::jsonb, true, true),
  ('egreso_sin_relevo.relevo_sin_nadie', '{"es-AR": "El relevo entró con el código del Cliente porque no encontró a nadie en el domicilio.", "en": "The relief checked in with the code of the Client because nobody was at the home.", "pt-BR": "A rendição entrou com o código do Cliente porque não encontrou ninguém no domicílio."}'::jsonb, true, true),
  ('egreso_sin_relevo.ubicacion_fuera', '{"es-AR": "El teléfono del Asistente está fuera del domicilio.", "en": "The phone of the Assistant is away from the home.", "pt-BR": "O telefone do Assistente está fora do domicílio."}'::jsonb, true, true),
  ('egreso_sin_relevo.aplicacion_cerrada', '{"es-AR": "El Asistente cerró la aplicación durante el turno de guardia.", "en": "The Assistant closed the app during the guard shift.", "pt-BR": "O Assistente fechou o aplicativo durante o turno de plantão."}'::jsonb, true, true),
  ('egreso_sin_relevo_cliente.titulo', '{"es-AR": "Paciente sin Asistente", "en": "Patient without an Assistant", "pt-BR": "Paciente sem Assistente"}'::jsonb, true, true),
  ('egreso_sin_relevo_cliente.cuerpo', '{"es-AR": "En el turno de guardia del {{fecha}}, de {{horaInicio}} a {{horaFin}}, el Asistente se retiró y el relevo todavía no llegó. Ante cualquier duda, comuníquese con su Coordinador.", "en": "During the guard shift on {{fecha}}, from {{horaInicio}} to {{horaFin}}, the Assistant left and the relief has not arrived yet. If you have any questions, contact your Coordinator.", "pt-BR": "No turno de plantão de {{fecha}}, das {{horaInicio}} às {{horaFin}}, o Assistente saiu e a rendição ainda não chegou. Em caso de dúvida, entre em contato com o seu Coordenador."}'::jsonb, true, true),
  ('paciente_sin_asistente.asunto', '{"es-AR": "Paciente sin Asistente", "en": "Patient without an Assistant", "pt-BR": "Paciente sem Assistente"}'::jsonb, true, true),
  ('paciente_sin_asistente.texto', '{"es-AR": "El Cliente avisó desde la aplicación que el Paciente está sin Asistente.", "en": "The Client reported from the app that the Patient is without an Assistant.", "pt-BR": "O Cliente avisou pelo aplicativo que o Paciente está sem Assistente."}'::jsonb, true, true);

NOTIFY pgrst, 'reload schema';
