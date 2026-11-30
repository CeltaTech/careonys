-- La presencia del Asistente durante el turno de guardia, y la Salida con el Paciente.
--
-- LA APLICACIÓN QUEDA ABIERTA TODO EL TURNO. Mientras el turno de guardia está en curso, el
-- teléfono del Asistente le manda al backend una señal cada minuto. Se guarda sólo la hora de la
-- última. Si pasan más minutos sin señal que los que tolera la Prestadora, hay alarma.
--
-- LA UBICACIÓN SE CONTROLA CADA TANTOS MINUTOS, los que fija la Prestadora, cuando eligió controlar
-- el viaje y el turno. De cada control queda la hora y si el teléfono estaba dentro o fuera del
-- domicilio. Las coordenadas del control quedan sólo mientras el turno sigue abierto: al cerrarlo,
-- la base las borra. Nadie del Panel ni el Asistente las lee nunca: lo que se ve es dentro o fuera.
--
-- LA SALIDA CON EL PACIENTE. El Asistente avisa que sale con el Paciente, con un motivo de la lista
-- de la Prestadora. Mientras dura, estar fuera del domicilio no es alarma. Si dura más que el
-- máximo que fija la Prestadora, hay alarma. Estar fuera sin una salida abierta le manda una
-- alarma al Coordinador.
--
-- LAS ALARMAS DE PRESENCIA. Una fila por cada vez que se abre una: la aplicación cerrada, el
-- teléfono fuera sin aviso o la salida excedida. Se resuelve sola cuando vuelve la señal, cuando el
-- teléfono vuelve al domicilio o cuando termina la salida. Mientras está abierta y nadie la
-- atendió, suena en el Panel. Las dos primeras cuentan además como un posible Egreso sin relevo,
-- que anota el backend con la función que ya existe.

-- Los dos valores de la Prestadora.
ALTER TABLE public.prestadoras
  ADD COLUMN minutos_de_aplicacion_cerrada_tolerados integer NOT NULL DEFAULT 10
    CHECK (minutos_de_aplicacion_cerrada_tolerados BETWEEN 1 AND 120),
  ADD COLUMN minutos_maximos_de_salida_con_el_paciente integer NOT NULL DEFAULT 120
    CHECK (minutos_maximos_de_salida_con_el_paciente BETWEEN 10 AND 720);

COMMENT ON COLUMN public.prestadoras.minutos_de_aplicacion_cerrada_tolerados IS
  'Cuántos minutos puede estar cerrada la aplicación del Asistente durante el turno de guardia antes de que haya alarma.';
COMMENT ON COLUMN public.prestadoras.minutos_maximos_de_salida_con_el_paciente IS
  'Cuántos minutos puede durar una Salida con el Paciente antes de que haya alarma.';

GRANT UPDATE (minutos_de_aplicacion_cerrada_tolerados) ON public.prestadoras TO trabajo_sin_persona;
GRANT UPDATE (minutos_maximos_de_salida_con_el_paciente) ON public.prestadoras TO trabajo_sin_persona;

-- La hora de la última señal de la aplicación.
ALTER TABLE public.turnos_guardia
  ADD COLUMN ultima_senal_de_la_aplicacion_at timestamptz;

COMMENT ON COLUMN public.turnos_guardia.ultima_senal_de_la_aplicacion_at IS
  'La última vez que la aplicación del Asistente avisó que estaba abierta durante el turno de guardia.';

-- Los controles de ubicación durante el turno de guardia.
CREATE TABLE public.controles_de_ubicacion_del_turno_guardia (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestadora_id uuid NOT NULL REFERENCES public.prestadoras(id) ON DELETE CASCADE,
  turno_guardia_id uuid NOT NULL,
  dentro boolean NOT NULL,
  controlado_at timestamptz NOT NULL DEFAULT now(),
  lat double precision,
  lng double precision,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT controles_de_ubicacion_turno_guardia
    FOREIGN KEY (turno_guardia_id, prestadora_id)
    REFERENCES public.turnos_guardia(id, prestadora_id) ON DELETE CASCADE,
  CONSTRAINT controles_de_ubicacion_coordenadas_juntas
    CHECK ((lat IS NULL) = (lng IS NULL))
);

COMMENT ON TABLE public.controles_de_ubicacion_del_turno_guardia IS
  'Cada control de la ubicación del Asistente durante el turno de guardia: la hora y si estaba dentro o fuera del domicilio. Las coordenadas se borran al cerrar el turno de guardia.';
COMMENT ON COLUMN public.controles_de_ubicacion_del_turno_guardia.lat IS
  'Sólo mientras el turno de guardia sigue abierto. Al cerrarlo, la base la borra.';
COMMENT ON COLUMN public.controles_de_ubicacion_del_turno_guardia.lng IS
  'Sólo mientras el turno de guardia sigue abierto. Al cerrarlo, la base la borra.';

CREATE INDEX controles_de_ubicacion_por_turno_guardia
  ON public.controles_de_ubicacion_del_turno_guardia (turno_guardia_id, controlado_at DESC);
CREATE INDEX controles_de_ubicacion_con_coordenadas
  ON public.controles_de_ubicacion_del_turno_guardia (turno_guardia_id)
  WHERE lat IS NOT NULL;

ALTER TABLE public.controles_de_ubicacion_del_turno_guardia ENABLE ROW LEVEL SECURITY;

CREATE POLICY coordinador_lee_controles_de_ubicacion ON public.controles_de_ubicacion_del_turno_guardia
  FOR SELECT TO authenticated
  USING (
    prestadora_id = interno.prestadora_actual()
    AND interno.coordinador_ve_el_turno_guardia(turno_guardia_id)
  );

CREATE POLICY administracion_lee_controles_de_ubicacion ON public.controles_de_ubicacion_del_turno_guardia
  FOR SELECT TO authenticated
  USING (
    prestadora_id = interno.prestadora_actual()
    AND interno.es_la_administracion_de_la_prestadora(prestadora_id)
  );

CREATE POLICY trabajo_sin_persona_de_esta_prestadora ON public.controles_de_ubicacion_del_turno_guardia
  TO trabajo_sin_persona
  USING (prestadora_id = interno.prestadora_actual())
  WITH CHECK (prestadora_id = interno.prestadora_actual());

-- Las coordenadas no las lee ninguna persona: el Panel ve sólo dentro o fuera y la hora.
REVOKE ALL ON public.controles_de_ubicacion_del_turno_guardia FROM PUBLIC, anon, authenticated, trabajo_sin_persona;
GRANT SELECT (id, prestadora_id, turno_guardia_id, dentro, controlado_at, created_at)
  ON public.controles_de_ubicacion_del_turno_guardia TO authenticated;
GRANT SELECT, INSERT ON public.controles_de_ubicacion_del_turno_guardia TO trabajo_sin_persona;
GRANT ALL ON public.controles_de_ubicacion_del_turno_guardia TO service_role;

CREATE TRIGGER trg_auditoria_acceso
  AFTER INSERT OR DELETE OR UPDATE ON public.controles_de_ubicacion_del_turno_guardia
  FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria_de_acceso_mutacion();

-- Un control que llega cuando el turno de guardia ya cerró queda sin coordenadas: el borrado del
-- cierre ya pasó y no vuelve a pasar.
CREATE OR REPLACE FUNCTION interno.el_control_de_un_turno_cerrado_no_guarda_coordenadas()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'interno'
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM turnos_guardia g
     WHERE g.id = NEW.turno_guardia_id
       AND g.checkout_at IS NULL
       AND g.estado = 'activa'
  ) THEN
    NEW.lat := NULL;
    NEW.lng := NULL;
  END IF;
  RETURN NEW;
END;
$function$;

ALTER FUNCTION interno.el_control_de_un_turno_cerrado_no_guarda_coordenadas() OWNER TO postgres;
REVOKE ALL ON FUNCTION interno.el_control_de_un_turno_cerrado_no_guarda_coordenadas() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER el_control_de_un_turno_cerrado_no_guarda_coordenadas
  BEFORE INSERT ON public.controles_de_ubicacion_del_turno_guardia
  FOR EACH ROW EXECUTE FUNCTION interno.el_control_de_un_turno_cerrado_no_guarda_coordenadas();

-- La Salida con el Paciente.
CREATE TABLE public.salidas_con_el_paciente (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestadora_id uuid NOT NULL REFERENCES public.prestadoras(id) ON DELETE CASCADE,
  turno_guardia_id uuid NOT NULL,
  registrado_por uuid NOT NULL REFERENCES public.usuarios(id),
  motivo_clave text NOT NULL CHECK (length(btrim(motivo_clave)) > 0),
  empezada_at timestamptz NOT NULL DEFAULT now(),
  terminada_at timestamptz,
  cliente_uuid uuid,
  cliente_uuid_fin uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT salidas_con_el_paciente_turno_guardia
    FOREIGN KEY (turno_guardia_id, prestadora_id)
    REFERENCES public.turnos_guardia(id, prestadora_id) ON DELETE CASCADE,
  CONSTRAINT salidas_con_el_paciente_fin_despues_del_inicio
    CHECK (terminada_at IS NULL OR terminada_at >= empezada_at)
);

COMMENT ON TABLE public.salidas_con_el_paciente IS
  'Cada Salida con el Paciente durante un turno de guardia: el motivo, cuándo empezó y cuándo terminó. Mientras dura, estar fuera del domicilio no es alarma.';
COMMENT ON COLUMN public.salidas_con_el_paciente.motivo_clave IS
  'La clave de la opción elegida en la lista de motivos de la Prestadora.';
COMMENT ON COLUMN public.salidas_con_el_paciente.cliente_uuid IS
  'El identificador que pone el teléfono para el aviso que abre la salida. Dos llegadas con el mismo identificador son el mismo hecho.';
COMMENT ON COLUMN public.salidas_con_el_paciente.cliente_uuid_fin IS
  'El identificador del aviso que cerró la salida. Un reenvío del cierre se reconoce por acá.';

CREATE UNIQUE INDEX salidas_con_el_paciente_una_abierta_por_turno_guardia
  ON public.salidas_con_el_paciente (turno_guardia_id) WHERE terminada_at IS NULL;
CREATE UNIQUE INDEX salidas_con_el_paciente_sin_repetir
  ON public.salidas_con_el_paciente (turno_guardia_id, cliente_uuid) WHERE cliente_uuid IS NOT NULL;
CREATE UNIQUE INDEX salidas_con_el_paciente_cierre_sin_repetir
  ON public.salidas_con_el_paciente (turno_guardia_id, cliente_uuid_fin) WHERE cliente_uuid_fin IS NOT NULL;
CREATE INDEX salidas_con_el_paciente_abiertas
  ON public.salidas_con_el_paciente (prestadora_id) WHERE terminada_at IS NULL;

ALTER TABLE public.salidas_con_el_paciente ENABLE ROW LEVEL SECURITY;

CREATE POLICY asistente_ve_salidas_de_su_turno_guardia ON public.salidas_con_el_paciente
  FOR SELECT TO authenticated
  USING (
    prestadora_id = interno.prestadora_actual()
    AND EXISTS (
      SELECT 1 FROM public.turnos_guardia g
       WHERE g.id = salidas_con_el_paciente.turno_guardia_id
         AND g.asistente_id = interno.asistente_de_la_sesion()
    )
  );

CREATE POLICY asistente_empieza_salida_en_su_turno_guardia ON public.salidas_con_el_paciente
  FOR INSERT TO authenticated
  WITH CHECK (
    prestadora_id = interno.prestadora_actual()
    AND registrado_por = auth.uid()
    AND terminada_at IS NULL
    AND EXISTS (
      SELECT 1 FROM public.turnos_guardia g
       WHERE g.id = salidas_con_el_paciente.turno_guardia_id
         AND g.asistente_id = interno.asistente_de_la_sesion()
         AND g.estado = 'activa'
         AND g.checkout_at IS NULL
    )
  );

CREATE POLICY asistente_termina_su_salida ON public.salidas_con_el_paciente
  FOR UPDATE TO authenticated
  USING (
    prestadora_id = interno.prestadora_actual()
    AND terminada_at IS NULL
    AND EXISTS (
      SELECT 1 FROM public.turnos_guardia g
       WHERE g.id = salidas_con_el_paciente.turno_guardia_id
         AND g.asistente_id = interno.asistente_de_la_sesion()
    )
  )
  WITH CHECK (
    prestadora_id = interno.prestadora_actual()
    AND EXISTS (
      SELECT 1 FROM public.turnos_guardia g
       WHERE g.id = salidas_con_el_paciente.turno_guardia_id
         AND g.asistente_id = interno.asistente_de_la_sesion()
    )
  );

CREATE POLICY coordinador_lee_salidas_con_el_paciente ON public.salidas_con_el_paciente
  FOR SELECT TO authenticated
  USING (
    prestadora_id = interno.prestadora_actual()
    AND interno.coordinador_ve_el_turno_guardia(turno_guardia_id)
  );

CREATE POLICY administracion_lee_salidas_con_el_paciente ON public.salidas_con_el_paciente
  FOR SELECT TO authenticated
  USING (
    prestadora_id = interno.prestadora_actual()
    AND interno.es_la_administracion_de_la_prestadora(prestadora_id)
  );

CREATE POLICY trabajo_sin_persona_de_esta_prestadora ON public.salidas_con_el_paciente
  TO trabajo_sin_persona
  USING (prestadora_id = interno.prestadora_actual())
  WITH CHECK (prestadora_id = interno.prestadora_actual());

REVOKE ALL ON public.salidas_con_el_paciente FROM PUBLIC, anon, authenticated, trabajo_sin_persona;
GRANT SELECT, INSERT ON public.salidas_con_el_paciente TO authenticated;
GRANT UPDATE (terminada_at), UPDATE (cliente_uuid_fin) ON public.salidas_con_el_paciente TO authenticated;
GRANT SELECT ON public.salidas_con_el_paciente TO trabajo_sin_persona;
GRANT UPDATE (terminada_at) ON public.salidas_con_el_paciente TO trabajo_sin_persona;
GRANT ALL ON public.salidas_con_el_paciente TO service_role;

CREATE TRIGGER trg_auditoria_acceso
  AFTER INSERT OR DELETE OR UPDATE ON public.salidas_con_el_paciente
  FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria_de_acceso_mutacion();

-- Las alarmas de presencia.
CREATE TABLE public.alarmas_de_presencia (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestadora_id uuid NOT NULL REFERENCES public.prestadoras(id) ON DELETE CASCADE,
  turno_guardia_id uuid NOT NULL,
  clase text NOT NULL
    CHECK (clase IN ('aplicacion_cerrada', 'fuera_sin_aviso', 'salida_excedida')),
  abierta_at timestamptz NOT NULL DEFAULT now(),
  resuelta_at timestamptz,
  atendida_at timestamptz,
  atendida_por uuid REFERENCES public.usuarios(id),
  ultima_notificacion_at timestamptz,
  veces_notificado integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT alarmas_de_presencia_turno_guardia
    FOREIGN KEY (turno_guardia_id, prestadora_id)
    REFERENCES public.turnos_guardia(id, prestadora_id) ON DELETE CASCADE,
  CONSTRAINT alarmas_de_presencia_atendida_completa
    CHECK ((atendida_at IS NULL) = (atendida_por IS NULL))
);

COMMENT ON TABLE public.alarmas_de_presencia IS
  'Las alarmas de presencia de un turno de guardia: la aplicación cerrada más tiempo del tolerado, el Asistente fuera del domicilio sin aviso o la Salida con el Paciente que superó su máximo. Se resuelven solas cuando la situación termina.';

CREATE UNIQUE INDEX alarmas_de_presencia_una_abierta_por_clase
  ON public.alarmas_de_presencia (turno_guardia_id, clase) WHERE resuelta_at IS NULL;
CREATE INDEX alarmas_de_presencia_abiertas
  ON public.alarmas_de_presencia (prestadora_id) WHERE resuelta_at IS NULL;

ALTER TABLE public.alarmas_de_presencia ENABLE ROW LEVEL SECURITY;

CREATE POLICY coordinador_lee_alarmas_de_presencia ON public.alarmas_de_presencia
  FOR SELECT TO authenticated
  USING (
    prestadora_id = interno.prestadora_actual()
    AND interno.coordinador_ve_el_turno_guardia(turno_guardia_id)
  );

CREATE POLICY coordinador_atiende_alarmas_de_presencia ON public.alarmas_de_presencia
  FOR UPDATE TO authenticated
  USING (
    prestadora_id = interno.prestadora_actual()
    AND interno.es_coordinador()
    AND atendida_at IS NULL
    AND interno.coordinador_ve_el_turno_guardia(turno_guardia_id)
  )
  WITH CHECK (
    prestadora_id = interno.prestadora_actual()
    AND interno.es_coordinador()
    AND atendida_at IS NOT NULL
    AND atendida_por = auth.uid()
  );

CREATE POLICY administracion_lee_alarmas_de_presencia ON public.alarmas_de_presencia
  FOR SELECT TO authenticated
  USING (
    prestadora_id = interno.prestadora_actual()
    AND interno.es_la_administracion_de_la_prestadora(prestadora_id)
  );

CREATE POLICY administracion_atiende_alarmas_de_presencia ON public.alarmas_de_presencia
  FOR UPDATE TO authenticated
  USING (
    prestadora_id = interno.prestadora_actual()
    AND interno.es_la_administracion_de_la_prestadora(prestadora_id)
    AND atendida_at IS NULL
  )
  WITH CHECK (
    prestadora_id = interno.prestadora_actual()
    AND interno.es_la_administracion_de_la_prestadora(prestadora_id)
    AND atendida_at IS NOT NULL
    AND atendida_por = auth.uid()
  );

CREATE POLICY trabajo_sin_persona_de_esta_prestadora ON public.alarmas_de_presencia
  TO trabajo_sin_persona
  USING (prestadora_id = interno.prestadora_actual())
  WITH CHECK (prestadora_id = interno.prestadora_actual());

-- Nadie la abre a mano: la abre y la resuelve la vuelta de la presencia. La persona del Panel sólo
-- la atiende.
REVOKE ALL ON public.alarmas_de_presencia FROM PUBLIC, anon, authenticated, trabajo_sin_persona;
GRANT SELECT ON public.alarmas_de_presencia TO authenticated;
GRANT UPDATE (atendida_at), UPDATE (atendida_por) ON public.alarmas_de_presencia TO authenticated;
GRANT SELECT, INSERT ON public.alarmas_de_presencia TO trabajo_sin_persona;
GRANT UPDATE (resuelta_at), UPDATE (ultima_notificacion_at), UPDATE (veces_notificado)
  ON public.alarmas_de_presencia TO trabajo_sin_persona;
GRANT ALL ON public.alarmas_de_presencia TO service_role;

CREATE TRIGGER trg_auditoria_acceso
  AFTER INSERT OR DELETE OR UPDATE ON public.alarmas_de_presencia
  FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria_de_acceso_mutacion();

-- Al cerrar el turno de guardia: se borran las coordenadas de los controles, se resuelven las
-- alarmas de presencia abiertas y se termina la salida que haya quedado abierta.
CREATE OR REPLACE FUNCTION interno.al_cerrar_el_turno_guardia_borrar_la_presencia()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'interno'
AS $function$
BEGIN
  UPDATE controles_de_ubicacion_del_turno_guardia
     SET lat = NULL, lng = NULL
   WHERE turno_guardia_id = NEW.id
     AND lat IS NOT NULL;

  UPDATE alarmas_de_presencia
     SET resuelta_at = now()
   WHERE turno_guardia_id = NEW.id
     AND resuelta_at IS NULL;

  UPDATE salidas_con_el_paciente
     SET terminada_at = greatest(empezada_at, coalesce(NEW.checkout_at, now()))
   WHERE turno_guardia_id = NEW.id
     AND terminada_at IS NULL;

  RETURN NEW;
END;
$function$;

ALTER FUNCTION interno.al_cerrar_el_turno_guardia_borrar_la_presencia() OWNER TO postgres;
REVOKE ALL ON FUNCTION interno.al_cerrar_el_turno_guardia_borrar_la_presencia() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER al_cerrar_el_turno_guardia_borrar_la_presencia
  AFTER UPDATE OF checkout_at, estado ON public.turnos_guardia
  FOR EACH ROW
  WHEN (
    (OLD.checkout_at IS NULL AND NEW.checkout_at IS NOT NULL)
    OR (OLD.estado IS DISTINCT FROM NEW.estado AND NEW.estado NOT IN ('programada', 'activa', 'pausada'))
  )
  EXECUTE FUNCTION interno.al_cerrar_el_turno_guardia_borrar_la_presencia();

-- La lista de motivos de la Salida con el Paciente. La Prestadora puede sumar los suyos.
INSERT INTO public.listas_de_opciones (prestadora_id, clave, i18n, admite_opciones_propias, orden, activa)
SELECT NULL, 'motivos_de_salida_con_el_paciente',
       jsonb_build_object('es-AR', 'Motivos de salida con el Paciente',
                          'en', 'Reasons for an outing with the Patient',
                          'pt-BR', 'Motivos de saída com o Paciente'),
       true, 0, true
 WHERE NOT EXISTS (
   SELECT 1 FROM public.listas_de_opciones
    WHERE prestadora_id IS NULL AND clave = 'motivos_de_salida_con_el_paciente'
 );

INSERT INTO public.opciones_de_lista (prestadora_id, lista_id, clave, i18n, orden, activa)
SELECT NULL, l.id, o.clave, o.i18n, o.orden, true
  FROM public.listas_de_opciones l
 CROSS JOIN (
   SELECT 'consulta_medica' AS clave, 10 AS orden,
          jsonb_build_object('es-AR', 'Consulta médica', 'en', 'Medical appointment', 'pt-BR', 'Consulta médica') AS i18n
   UNION ALL
   SELECT 'estudio_o_analisis', 20,
          jsonb_build_object('es-AR', 'Estudio o análisis', 'en', 'Test or lab work', 'pt-BR', 'Exame ou análise')
   UNION ALL
   SELECT 'paseo', 30,
          jsonb_build_object('es-AR', 'Paseo', 'en', 'Walk', 'pt-BR', 'Passeio')
   UNION ALL
   SELECT 'tramite', 40,
          jsonb_build_object('es-AR', 'Trámite', 'en', 'Errand', 'pt-BR', 'Trâmite')
 ) o
 WHERE l.prestadora_id IS NULL
   AND l.clave = 'motivos_de_salida_con_el_paciente'
   AND NOT EXISTS (
     SELECT 1 FROM public.opciones_de_lista x
      WHERE x.lista_id = l.id AND x.prestadora_id IS NULL AND x.clave = o.clave
   );

-- Los textos de los avisos nuevos.
INSERT INTO public.mensajes_del_sistema (clave, i18n, admite_texto_propio, activo) VALUES
  ('presencia_aplicacion_cerrada.asunto', '{"es-AR": "Aplicación cerrada durante el turno de guardia", "en": "App closed during the guard shift", "pt-BR": "Aplicativo fechado durante o turno de plantão"}'::jsonb, true, true),
  ('presencia_aplicacion_cerrada.texto', '{"es-AR": "La aplicación del Asistente está cerrada desde hace {{minutos}} minutos. Comuníquese con el Asistente.", "en": "The app of the Assistant has been closed for {{minutos}} minutes. Contact the Assistant.", "pt-BR": "O aplicativo do Assistente está fechado há {{minutos}} minutos. Entre em contato com o Assistente."}'::jsonb, true, true),
  ('presencia_fuera_sin_aviso.asunto', '{"es-AR": "Asistente fuera del domicilio sin aviso", "en": "Assistant away from the home without notice", "pt-BR": "Assistente fora do domicílio sem aviso"}'::jsonb, true, true),
  ('presencia_fuera_sin_aviso.texto', '{"es-AR": "El teléfono del Asistente está fuera del domicilio y no hay ninguna Salida con el Paciente abierta. Comuníquese con el Asistente.", "en": "The phone of the Assistant is away from the home and there is no open outing with the Patient. Contact the Assistant.", "pt-BR": "O telefone do Assistente está fora do domicílio e não há nenhuma saída com o Paciente aberta. Entre em contato com o Assistente."}'::jsonb, true, true),
  ('salida_con_el_paciente_excedida.asunto', '{"es-AR": "Salida con el Paciente excedida", "en": "Outing with the Patient over its limit", "pt-BR": "Saída com o Paciente excedida"}'::jsonb, true, true),
  ('salida_con_el_paciente_excedida.texto', '{"es-AR": "La Salida con el Paciente lleva {{minutos}} minutos y superó el tiempo máximo. Comuníquese con el Asistente.", "en": "The outing with the Patient has lasted {{minutos}} minutes and is over the maximum time. Contact the Assistant.", "pt-BR": "A saída com o Paciente já dura {{minutos}} minutos e passou do tempo máximo. Entre em contato com o Assistente."}'::jsonb, true, true),
  ('salida_con_el_paciente_cliente.titulo', '{"es-AR": "Salida con el Paciente", "en": "Outing with the Patient", "pt-BR": "Saída com o Paciente"}'::jsonb, true, true),
  ('salida_con_el_paciente_cliente.cuerpo', '{"es-AR": "En el turno de guardia del {{fecha}}, de {{horaInicio}} a {{horaFin}}, el Asistente salió con el Paciente. Motivo: {{motivo}}.", "en": "During the guard shift on {{fecha}}, from {{horaInicio}} to {{horaFin}}, the Assistant went out with the Patient. Reason: {{motivo}}.", "pt-BR": "No turno de plantão de {{fecha}}, das {{horaInicio}} às {{horaFin}}, o Assistente saiu com o Paciente. Motivo: {{motivo}}."}'::jsonb, true, true),
  ('vuelta_con_el_paciente_cliente.titulo', '{"es-AR": "Regreso al domicilio", "en": "Back home", "pt-BR": "Retorno ao domicílio"}'::jsonb, true, true),
  ('vuelta_con_el_paciente_cliente.cuerpo', '{"es-AR": "En el turno de guardia del {{fecha}}, de {{horaInicio}} a {{horaFin}}, el Asistente regresó al domicilio con el Paciente.", "en": "During the guard shift on {{fecha}}, from {{horaInicio}} to {{horaFin}}, the Assistant came back home with the Patient.", "pt-BR": "No turno de plantão de {{fecha}}, das {{horaInicio}} às {{horaFin}}, o Assistente voltou ao domicílio com o Paciente."}'::jsonb, true, true);

NOTIFY pgrst, 'reload schema';
