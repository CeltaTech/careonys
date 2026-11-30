-- El relevo que no llega: lo que la Prestadora configura antes de operar, cómo se convoca a los
-- relevos y el aviso al teléfono del Coordinador.
--
-- LA CONFIGURACIÓN DEL RELEVO. Vive en la misma fila que ya guarda el Coordinador de respaldo y
-- los tiempos de la escalada. Se agregan:
--   * cómo se convoca: de a uno, o todos juntos;
--   * cuánto se espera a cada persona cuando se convoca de a uno;
--   * cuándo arranca la convocatoria automática, si la Prestadora la enciende: siempre, junto con
--     la alarma, o sólo si el Coordinador no actúa en el plazo que ya existe;
--   * el orden de llamado, que es una lista de grupos. Adentro de cada grupo el sistema ordena a
--     las personas por su Ponderación en el momento de la alarma;
--   * la confirmación. No hay valores de fábrica: mientras la Prestadora no confirma la
--     configuración, no puede asignar turnos.
--
-- LAS CUATRO ALERTAS TEMPRANAS se encienden o se apagan una por una. Hoy funcionan las cuatro, así
-- que nacen encendidas y nadie pierde una alerta que ya recibía.
--
-- LAS CONSULTAS A LOS RELEVOS. Cada pregunta guarda quién la hizo —el Coordinador o la
-- convocatoria automática—, el lugar en la lista, cuándo vence el plazo para contestar y si el
-- Coordinador descartó la respuesta. A nadie se le pregunta dos veces por la misma alarma, y lo
-- hace cumplir la base.
--
-- LA ALARMA guarda a quién eligió el Coordinador y si la convocatoria automática terminó la lista
-- sin nadie.
--
-- EL AVISO AL TELÉFONO DEL COORDINADOR. Las suscripciones de aviso al teléfono pasan a tener una
-- tercera audiencia: la persona del Panel. Cada suscripción es de una sola audiencia.

ALTER TABLE public.configuracion_escalada_coordinador
  ADD COLUMN convocatoria_modo text
    CHECK (convocatoria_modo IN ('de_a_uno', 'todos_juntos')),
  ADD COLUMN convocatoria_minutos_por_persona integer
    CHECK (convocatoria_minutos_por_persona > 0),
  ADD COLUMN convocatoria_arranque text
    CHECK (convocatoria_arranque IN ('siempre', 'si_no_actua')),
  ADD COLUMN orden_de_llamado text[]
    CHECK (orden_de_llamado <@ ARRAY['emergencia', 'franquero', 'padron', 'familiar']::text[]
           AND cardinality(orden_de_llamado) > 0),
  ADD COLUMN relevo_confirmado_at timestamptz,
  ADD COLUMN relevo_confirmado_por uuid REFERENCES public.usuarios(id),
  ADD COLUMN alerta_aviso_telefonico_activa boolean NOT NULL DEFAULT true,
  ADD COLUMN alerta_aviso_demora_activa boolean NOT NULL DEFAULT true,
  ADD COLUMN alerta_llegada_tardia_activa boolean NOT NULL DEFAULT true,
  ADD COLUMN alerta_sin_aviso_ni_salida_activa boolean NOT NULL DEFAULT true;

-- Confirmada quiere decir completa: no se confirma una configuración a la que le falta algo.
ALTER TABLE public.configuracion_escalada_coordinador
  ADD CONSTRAINT configuracion_relevo_confirmada_completa CHECK (
    relevo_confirmado_at IS NULL OR (
      coordinador_backup_id IS NOT NULL
      AND convocatoria_modo IS NOT NULL
      AND orden_de_llamado IS NOT NULL
      AND (convocatoria_modo <> 'de_a_uno' OR convocatoria_minutos_por_persona IS NOT NULL)
      AND (NOT fase_automatica_activa OR convocatoria_arranque IS NOT NULL)
    )
  );

ALTER TABLE public.consultas_de_relevo
  ADD COLUMN origen text NOT NULL DEFAULT 'coordinador'
    CHECK (origen IN ('coordinador', 'automatica')),
  ADD COLUMN lugar_en_la_lista integer,
  ADD COLUMN plazo_vence_at timestamptz,
  ADD COLUMN descartada_at timestamptz,
  ADD COLUMN descartada_por uuid REFERENCES public.usuarios(id);

ALTER TABLE public.consultas_de_relevo
  ADD CONSTRAINT consultas_de_relevo_una_por_persona UNIQUE (incidente_id, asistente_id);

ALTER TABLE public.incidentes_relevo
  ADD COLUMN elegido_asistente_id uuid REFERENCES public.asistentes(id),
  ADD COLUMN convocatoria_sin_nadie_at timestamptz;

ALTER TABLE public.push_subscriptions
  ADD COLUMN usuario_id uuid REFERENCES public.usuarios(id) ON DELETE CASCADE;

ALTER TABLE public.push_subscriptions DROP CONSTRAINT push_subscriptions_una_audiencia;
ALTER TABLE public.push_subscriptions
  ADD CONSTRAINT push_subscriptions_una_audiencia CHECK (
    num_nonnulls(asistente_id, cliente_id, usuario_id) = 1
  );

-- ¿La Prestadora confirmó la configuración del relevo? Falla cerrado: sin fila, no.
CREATE OR REPLACE FUNCTION interno.relevo_configurado(p_prestadora uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE((
    SELECT relevo_confirmado_at IS NOT NULL
      FROM configuracion_escalada_coordinador
     WHERE prestadora_id = p_prestadora
  ), false);
$function$;

ALTER FUNCTION interno.relevo_configurado(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION interno.relevo_configurado(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION interno.relevo_configurado(uuid) TO authenticated, trabajo_sin_persona;

-- Sin la configuración del relevo confirmada, ningún turno de guardia recibe Asistente. Vale para
-- todo lo que llega por la aplicación. Queda afuera sólo el mantenimiento que se conecta directo
-- con la cuenta dueña, igual que en el cierre del turno.
CREATE OR REPLACE FUNCTION interno.asignar_exige_el_relevo_configurado()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF session_user <> 'authenticator' AND current_user IN ('postgres', 'supabase_admin') THEN
    RETURN NEW;
  END IF;

  IF NEW.asistente_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.asistente_id IS NOT DISTINCT FROM OLD.asistente_id THEN
    RETURN NEW;
  END IF;

  IF NOT interno.relevo_configurado(NEW.prestadora_id) THEN
    RAISE EXCEPTION 'relevo_sin_configurar' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

CREATE TRIGGER asignar_exige_el_relevo_configurado
  BEFORE INSERT OR UPDATE OF asistente_id ON public.turnos_guardia
  FOR EACH ROW EXECUTE FUNCTION interno.asignar_exige_el_relevo_configurado();

NOTIFY pgrst, 'reload schema';
