-- Cada Prestadora tiene dos listas: qué considera una emergencia y qué considera una urgencia.
-- Cada situación lleva sus acciones, quién las dispara (el sistema o una persona) y sus tiempos.
-- Todas las Prestadoras arrancan con las situaciones de fábrica y los tiempos que ya tenían.

-- 1. Las situaciones ------------------------------------------------------------------------
CREATE TABLE public.situaciones_de_alarma (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestadora_id uuid NOT NULL REFERENCES public.prestadoras(id) ON DELETE CASCADE,
  clave text,
  nombre text,
  clase text NOT NULL,
  la_elige_el_asistente boolean NOT NULL DEFAULT false,
  pide_detalle boolean NOT NULL DEFAULT false,
  servicio_de_emergencia text,
  minutos_entre_avisos integer,
  activo boolean NOT NULL DEFAULT true,
  orden integer NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT situaciones_de_alarma_nombre_segun_nivel CHECK (
    (clave IS NOT NULL AND nombre IS NULL) OR (clave IS NULL AND nombre IS NOT NULL AND btrim(nombre) <> '')),
  CONSTRAINT situaciones_de_alarma_clase_conocida CHECK (clase IN ('emergencia', 'urgencia')),
  CONSTRAINT situaciones_de_alarma_servicio_conocido CHECK (servicio_de_emergencia IN ('salud', 'bomberos', 'policia')),
  CONSTRAINT situaciones_de_alarma_minutos_entre_avisos CHECK (minutos_entre_avisos BETWEEN 1 AND 1440),
  -- Una situación propia de la Prestadora no la detecta el sistema: si el Asistente no pudiera
  -- elegirla, no la dispararía nadie.
  CONSTRAINT situaciones_de_alarma_propia_la_elige_el_asistente CHECK (clave IS NOT NULL OR la_elige_el_asistente),
  CONSTRAINT situaciones_de_alarma_una_por_clave UNIQUE (prestadora_id, clave),
  CONSTRAINT situaciones_de_alarma_id_y_prestadora UNIQUE (id, prestadora_id)
);

ALTER TABLE public.situaciones_de_alarma ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.situaciones_de_alarma FROM PUBLIC, anon, authenticated, trabajo_sin_persona;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.situaciones_de_alarma TO authenticated;
GRANT SELECT ON public.situaciones_de_alarma TO trabajo_sin_persona;
GRANT ALL ON public.situaciones_de_alarma TO service_role;

CREATE POLICY admin_prestadora_gestiona_situaciones_de_alarma ON public.situaciones_de_alarma
  FOR ALL TO authenticated
  USING ((prestadora_id = interno.prestadora_actual()) AND (interno.es_superadmin() OR interno.es_admin_prestadora()))
  WITH CHECK ((prestadora_id = interno.prestadora_actual()) AND (interno.es_superadmin() OR interno.es_admin_prestadora()));
CREATE POLICY coordinador_lee_situaciones_de_alarma ON public.situaciones_de_alarma
  FOR SELECT TO authenticated
  USING ((prestadora_id = interno.prestadora_actual()) AND interno.es_coordinador());
CREATE POLICY trabajo_sin_persona_lee_situaciones_de_alarma ON public.situaciones_de_alarma
  FOR SELECT TO trabajo_sin_persona
  USING (prestadora_id = interno.prestadora_actual());
CREATE POLICY asistente_lee_situaciones_de_alarma ON public.situaciones_de_alarma
  FOR SELECT TO authenticated
  USING ((prestadora_id = interno.prestadora_actual()) AND interno.es_asistente() AND activo AND la_elige_el_asistente);
CREATE POLICY zz_lectura_durante_la_suspension ON public.situaciones_de_alarma
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING ((CURRENT_USER = 'exportacion'::name) OR (SELECT interno.puede_leer_en_la_suspension()));
CREATE TRIGGER zz_freno_de_solo_lectura BEFORE INSERT OR DELETE OR UPDATE ON public.situaciones_de_alarma
  FOR EACH ROW EXECUTE FUNCTION interno.frenar_si_esta_en_solo_lectura();
CREATE TRIGGER trg_auditoria_acceso AFTER INSERT OR DELETE OR UPDATE ON public.situaciones_de_alarma
  FOR EACH ROW EXECUTE FUNCTION fn_auditoria_de_acceso_mutacion();

-- 2. Las acciones de cada situación. Sin fila, la situación no lleva esa acción. Con los minutos
--    vacíos vale el tiempo general de la Prestadora.
CREATE TABLE public.acciones_de_situacion (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestadora_id uuid NOT NULL REFERENCES public.prestadoras(id) ON DELETE CASCADE,
  situacion_id uuid NOT NULL,
  accion text NOT NULL,
  modo text NOT NULL,
  minutos integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT acciones_de_situacion_de_su_situacion FOREIGN KEY (situacion_id, prestadora_id)
    REFERENCES public.situaciones_de_alarma (id, prestadora_id) ON DELETE CASCADE,
  CONSTRAINT acciones_de_situacion_accion_conocida CHECK (
    accion IN ('avisar_a_los_demas_coordinadores', 'avisar_al_cliente', 'buscar_reemplazo')),
  CONSTRAINT acciones_de_situacion_modo_conocido CHECK (modo IN ('sola', 'persona')),
  CONSTRAINT acciones_de_situacion_minutos CHECK (minutos BETWEEN 0 AND 1440),
  CONSTRAINT acciones_de_situacion_una_por_accion UNIQUE (situacion_id, accion)
);
CREATE INDEX acciones_de_situacion_por_prestadora ON public.acciones_de_situacion (prestadora_id);

ALTER TABLE public.acciones_de_situacion ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.acciones_de_situacion FROM PUBLIC, anon, authenticated, trabajo_sin_persona;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.acciones_de_situacion TO authenticated;
GRANT SELECT ON public.acciones_de_situacion TO trabajo_sin_persona;
GRANT ALL ON public.acciones_de_situacion TO service_role;

CREATE POLICY admin_prestadora_gestiona_acciones_de_situacion ON public.acciones_de_situacion
  FOR ALL TO authenticated
  USING ((prestadora_id = interno.prestadora_actual()) AND (interno.es_superadmin() OR interno.es_admin_prestadora()))
  WITH CHECK ((prestadora_id = interno.prestadora_actual()) AND (interno.es_superadmin() OR interno.es_admin_prestadora()));
CREATE POLICY coordinador_lee_acciones_de_situacion ON public.acciones_de_situacion
  FOR SELECT TO authenticated
  USING ((prestadora_id = interno.prestadora_actual()) AND interno.es_coordinador());
CREATE POLICY trabajo_sin_persona_lee_acciones_de_situacion ON public.acciones_de_situacion
  FOR SELECT TO trabajo_sin_persona
  USING (prestadora_id = interno.prestadora_actual());
CREATE POLICY zz_lectura_durante_la_suspension ON public.acciones_de_situacion
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING ((CURRENT_USER = 'exportacion'::name) OR (SELECT interno.puede_leer_en_la_suspension()));
CREATE TRIGGER zz_freno_de_solo_lectura BEFORE INSERT OR DELETE OR UPDATE ON public.acciones_de_situacion
  FOR EACH ROW EXECUTE FUNCTION interno.frenar_si_esta_en_solo_lectura();
CREATE TRIGGER trg_auditoria_acceso AFTER INSERT OR DELETE OR UPDATE ON public.acciones_de_situacion
  FOR EACH ROW EXECUTE FUNCTION fn_auditoria_de_acceso_mutacion();

-- 3. Constancia de cada acción ejecutada: impide que una misma acción salga dos veces.
CREATE TABLE public.acciones_de_alarma_ejecutadas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestadora_id uuid NOT NULL REFERENCES public.prestadoras(id) ON DELETE CASCADE,
  tipo text NOT NULL,
  referencia_id uuid NOT NULL,
  accion text NOT NULL,
  ejecutada_at timestamptz NOT NULL DEFAULT now(),
  ejecutada_por uuid,
  CONSTRAINT acciones_de_alarma_ejecutadas_tipo_conocido CHECK (tipo IN (
    'alerta_temprana_turno_guardia', 'incidente_relevo', 'incidente_turno_guardia_sin_cubrir',
    'emergencia_turno_guardia', 'egreso_sin_relevo')),
  CONSTRAINT acciones_de_alarma_ejecutadas_accion_conocida CHECK (
    accion IN ('avisar_a_los_demas_coordinadores', 'avisar_al_cliente', 'buscar_reemplazo')),
  CONSTRAINT acciones_de_alarma_ejecutadas_una_vez UNIQUE (tipo, referencia_id, accion)
);
CREATE INDEX acciones_de_alarma_ejecutadas_por_prestadora ON public.acciones_de_alarma_ejecutadas (prestadora_id);
ALTER TABLE public.acciones_de_alarma_ejecutadas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.acciones_de_alarma_ejecutadas FROM PUBLIC, anon, authenticated, trabajo_sin_persona;
GRANT SELECT ON public.acciones_de_alarma_ejecutadas TO authenticated;
GRANT SELECT, INSERT ON public.acciones_de_alarma_ejecutadas TO trabajo_sin_persona;
GRANT ALL ON public.acciones_de_alarma_ejecutadas TO service_role;
CREATE POLICY panel_lee_acciones_de_alarma_ejecutadas ON public.acciones_de_alarma_ejecutadas
  FOR SELECT TO authenticated
  USING ((prestadora_id = interno.prestadora_actual()) AND interno.es_personal_de_la_prestadora());
CREATE POLICY trabajo_sin_persona_de_esta_prestadora ON public.acciones_de_alarma_ejecutadas
  FOR ALL TO trabajo_sin_persona
  USING (prestadora_id = interno.prestadora_actual())
  WITH CHECK (prestadora_id = interno.prestadora_actual());
CREATE POLICY zz_lectura_durante_la_suspension ON public.acciones_de_alarma_ejecutadas
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING ((CURRENT_USER = 'exportacion'::name) OR (SELECT interno.puede_leer_en_la_suspension()));
CREATE TRIGGER zz_freno_de_solo_lectura BEFORE INSERT OR DELETE OR UPDATE ON public.acciones_de_alarma_ejecutadas
  FOR EACH ROW EXECUTE FUNCTION interno.frenar_si_esta_en_solo_lectura();

-- 4. Que actúe cualquier Coordinador en una emergencia: sí o no, y después de cuántos minutos.
ALTER TABLE public.configuracion_escalada_coordinador
  ADD COLUMN cualquier_coordinador_en_emergencia boolean NOT NULL DEFAULT true,
  ADD COLUMN minutos_cualquier_coordinador_en_emergencia integer NOT NULL DEFAULT 45
    CONSTRAINT minutos_cualquier_coordinador_en_emergencia_rango
    CHECK (minutos_cualquier_coordinador_en_emergencia BETWEEN 0 AND 1440);
UPDATE public.configuracion_escalada_coordinador SET
  cualquier_coordinador_en_emergencia = (minutos_antes_todos_los_coordinadores IS NOT NULL),
  minutos_cualquier_coordinador_en_emergencia = coalesce(minutos_antes_todos_los_coordinadores, 45);

-- 5. Qué situación eligió el Asistente. El texto libre deja de ser obligatorio si la eligió.
ALTER TABLE public.emergencias_turno_guardia
  ADD COLUMN situacion_id uuid,
  ADD CONSTRAINT emergencias_turno_guardia_situacion FOREIGN KEY (situacion_id, prestadora_id)
    REFERENCES public.situaciones_de_alarma (id, prestadora_id),
  DROP CONSTRAINT emergencias_turno_guardia_detalle_salvo_en_el_relevo,
  ADD CONSTRAINT emergencias_turno_guardia_detalle_o_situacion
    CHECK (relevo_de_emergencia OR detalle IS NOT NULL OR situacion_id IS NOT NULL);
CREATE INDEX emergencias_turno_guardia_por_situacion ON public.emergencias_turno_guardia (situacion_id);

-- 6. Los teléfonos de emergencia, por clase.
--    Fuente: https://www.argentina.gob.ar/tema/emergencias (bomberos 100, policía 911).
ALTER TABLE public.telefonos_de_emergencia
  ADD COLUMN clase text NOT NULL DEFAULT 'salud'
    CONSTRAINT telefonos_de_emergencia_clase_conocida CHECK (clase IN ('salud', 'bomberos', 'policia'));
DROP INDEX public.un_telefono_de_emergencia_por_jurisdiccion;
CREATE UNIQUE INDEX un_telefono_de_emergencia_por_jurisdiccion
  ON public.telefonos_de_emergencia (jurisdiccion, clase) WHERE activo;
INSERT INTO public.telefonos_de_emergencia (jurisdiccion, clase, telefono) VALUES
  ('AR', 'bomberos', '100'), ('AR', 'policia', '911');

-- 7. El Egreso sin relevo pasa a ser una alarma que se toma y que llega a los demás Coordinadores.
ALTER TABLE public.escalones_de_alarma_avisados
  DROP CONSTRAINT escalones_de_alarma_avisados_tipo_conocido,
  ADD CONSTRAINT escalones_de_alarma_avisados_tipo_conocido CHECK (tipo IN (
    'alerta_temprana_turno_guardia', 'incidente_relevo', 'turno_guardia_sin_cerrar',
    'incidente_turno_guardia_sin_cubrir', 'emergencia_turno_guardia', 'egreso_sin_relevo'));
ALTER TABLE public.alarmas_tomadas
  DROP CONSTRAINT alarmas_tomadas_tipo_conocido,
  ADD CONSTRAINT alarmas_tomadas_tipo_conocido CHECK (tipo IN (
    'alerta_temprana_turno_guardia', 'incidente_relevo', 'turno_guardia_sin_cerrar',
    'incidente_turno_guardia_sin_cubrir', 'emergencia_turno_guardia', 'alarma_de_presencia', 'egreso_sin_relevo'));

CREATE OR REPLACE FUNCTION interno.alarmas_a_la_vista_del_coordinador(p_tipo text)
 RETURNS uuid[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'interno'
AS $function$
DECLARE
  v_prestadora uuid := interno.prestadora_actual();
  v_llegaron uuid[];
  v_abiertas uuid[];
BEGIN
  IF v_prestadora IS NULL OR NOT interno.es_coordinador() THEN
    RETURN '{}';
  END IF;

  SELECT coalesce(array_agg(e.referencia_id), '{}') INTO v_llegaron
    FROM escalones_de_alarma_avisados e
   WHERE e.prestadora_id = v_prestadora
     AND e.tipo = p_tipo
     AND e.escalon = 'todos_los_coordinadores';

  IF p_tipo = 'alerta_temprana_turno_guardia' THEN
    SELECT coalesce(array_agg(x.id), '{}') INTO v_abiertas FROM alertas_tempranas_turno_guardia x
     WHERE x.id = ANY (v_llegaron) AND x.resuelto_at IS NULL;
  ELSIF p_tipo = 'incidente_relevo' THEN
    SELECT coalesce(array_agg(x.id), '{}') INTO v_abiertas FROM incidentes_relevo x
     WHERE x.id = ANY (v_llegaron)
       AND (x.resuelto_at IS NULL
            OR (x.titular_llego_at IS NOT NULL AND x.titular_decision IS NULL));
  ELSIF p_tipo = 'incidente_turno_guardia_sin_cubrir' THEN
    SELECT coalesce(array_agg(x.id), '{}') INTO v_abiertas FROM incidentes_turno_guardia_sin_cubrir x
     WHERE x.id = ANY (v_llegaron) AND x.resuelto_at IS NULL;
  ELSIF p_tipo = 'emergencia_turno_guardia' THEN
    SELECT coalesce(array_agg(x.id), '{}') INTO v_abiertas FROM emergencias_turno_guardia x
     WHERE x.id = ANY (v_llegaron) AND x.atendida_at IS NULL;
  ELSIF p_tipo = 'turno_guardia_sin_cerrar' THEN
    SELECT coalesce(array_agg(x.id), '{}') INTO v_abiertas FROM turnos_guardia x
     WHERE x.id = ANY (v_llegaron) AND x.estado = 'activa';
  ELSIF p_tipo = 'egreso_sin_relevo' THEN
    SELECT coalesce(array_agg(x.id), '{}') INTO v_abiertas
    FROM egresos_sin_relevo x WHERE x.id = ANY (v_llegaron) AND x.atendido_at IS NULL;
  ELSE
    v_abiertas := '{}';
  END IF;

  RETURN v_abiertas || interno.alarmas_que_tengo_tomadas(p_tipo);
END;
$function$;

CREATE OR REPLACE FUNCTION interno.turnos_guardia_a_la_vista_por_una_alarma(p_solo_las_tomadas boolean)
 RETURNS uuid[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'interno'
AS $function$
DECLARE
  v_tipo text;
  v_turnos_guardia uuid[] := '{}';
  v_referencias uuid[];
BEGIN
  IF NOT interno.es_coordinador() THEN
    RETURN '{}';
  END IF;
  FOREACH v_tipo IN ARRAY ARRAY['alerta_temprana_turno_guardia', 'incidente_relevo', 'turno_guardia_sin_cerrar',
                                'incidente_turno_guardia_sin_cubrir', 'emergencia_turno_guardia', 'egreso_sin_relevo'] LOOP
    v_referencias := CASE WHEN p_solo_las_tomadas THEN interno.alarmas_que_tengo_tomadas(v_tipo)
                          ELSE interno.alarmas_a_la_vista_del_coordinador(v_tipo) END;
    IF cardinality(v_referencias) > 0 THEN
      v_turnos_guardia := v_turnos_guardia || ARRAY(SELECT interno.turnos_guardia_de_las_alarmas(v_tipo, v_referencias));
    END IF;
  END LOOP;
  RETURN v_turnos_guardia;
END;
$function$;

CREATE OR REPLACE FUNCTION interno.turnos_guardia_de_las_alarmas(p_tipo text, p_referencias uuid[])
 RETURNS SETOF uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'interno'
AS $function$
BEGIN
  IF p_tipo = 'alerta_temprana_turno_guardia' THEN
    RETURN QUERY SELECT x.turno_guardia_id FROM alertas_tempranas_turno_guardia x WHERE x.id = ANY (p_referencias);
  ELSIF p_tipo = 'incidente_relevo' THEN
    RETURN QUERY SELECT x.turno_guardia_entrante_id FROM incidentes_relevo x
                  WHERE x.id = ANY (p_referencias) AND x.turno_guardia_entrante_id IS NOT NULL
                 UNION
                 SELECT x.turno_guardia_saliente_id FROM incidentes_relevo x
                  WHERE x.id = ANY (p_referencias) AND x.turno_guardia_saliente_id IS NOT NULL;
  ELSIF p_tipo = 'incidente_turno_guardia_sin_cubrir' THEN
    RETURN QUERY SELECT x.turno_guardia_id FROM incidentes_turno_guardia_sin_cubrir x WHERE x.id = ANY (p_referencias);
  ELSIF p_tipo = 'emergencia_turno_guardia' THEN
    RETURN QUERY SELECT x.turno_guardia_id FROM emergencias_turno_guardia x WHERE x.id = ANY (p_referencias);
  ELSIF p_tipo = 'egreso_sin_relevo' THEN
    RETURN QUERY SELECT x.turno_guardia_id FROM egresos_sin_relevo x WHERE x.id = ANY (p_referencias);
  ELSIF p_tipo = 'turno_guardia_sin_cerrar' THEN
    RETURN QUERY SELECT unnest(p_referencias);
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION interno.la_alarma_esta_a_la_vista(p_tipo text, p_referencia uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO 'public', 'interno'
AS $function$
DECLARE
  v_tabla text := CASE p_tipo
    WHEN 'alerta_temprana_turno_guardia' THEN 'alertas_tempranas_turno_guardia'
    WHEN 'incidente_relevo' THEN 'incidentes_relevo'
    WHEN 'incidente_turno_guardia_sin_cubrir' THEN 'incidentes_turno_guardia_sin_cubrir'
    WHEN 'emergencia_turno_guardia' THEN 'emergencias_turno_guardia'
    WHEN 'turno_guardia_sin_cerrar' THEN 'turnos_guardia'
    WHEN 'egreso_sin_relevo' THEN 'egresos_sin_relevo'
  END;
  v_antes text := coalesce(current_setting('careonys.lectura_de_salud', true), '');
  v_la_ve boolean;
BEGIN
  IF v_tabla IS NULL OR p_referencia IS NULL THEN
    RETURN false;
  END IF;
  IF v_tabla = 'emergencias_turno_guardia' THEN
    PERFORM set_config('careonys.lectura_de_salud', 'anotada', true);
  END IF;
  EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I WHERE id = $1)', v_tabla) INTO v_la_ve USING p_referencia;
  IF v_tabla = 'emergencias_turno_guardia' THEN
    PERFORM set_config('careonys.lectura_de_salud', v_antes, true);
  END IF;
  RETURN coalesce(v_la_ve, false);
END;
$function$;

CREATE OR REPLACE FUNCTION interno.la_alarma_la_resuelve_quien_la_tomo()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'interno'
AS $function$
DECLARE
  v_tipo text;
  v_resuelve boolean;
  v_actor uuid := interno.usuario_de_la_sesion();
  v_quien uuid;
  v_asistente uuid;
BEGIN
  IF TG_TABLE_NAME = 'alertas_tempranas_turno_guardia' THEN
    v_tipo := 'alerta_temprana_turno_guardia';
    v_resuelve := OLD.resuelto_at IS NULL AND NEW.resuelto_at IS NOT NULL;
  ELSIF TG_TABLE_NAME = 'incidentes_relevo' THEN
    v_tipo := 'incidente_relevo';
    v_resuelve := (OLD.resuelto_at IS NULL AND NEW.resuelto_at IS NOT NULL)
                  OR (OLD.titular_decision IS NULL AND NEW.titular_decision IS NOT NULL);
  ELSIF TG_TABLE_NAME = 'incidentes_turno_guardia_sin_cubrir' THEN
    v_tipo := 'incidente_turno_guardia_sin_cubrir';
    v_resuelve := OLD.resuelto_at IS NULL AND NEW.resuelto_at IS NOT NULL;
  ELSIF TG_TABLE_NAME = 'emergencias_turno_guardia' THEN
    v_tipo := 'emergencia_turno_guardia';
    v_resuelve := OLD.atendida_at IS NULL AND NEW.atendida_at IS NOT NULL;
    v_actor := coalesce(v_actor, NEW.atendida_por);
  ELSIF TG_TABLE_NAME = 'egresos_sin_relevo' THEN
    v_tipo := 'egreso_sin_relevo';
    v_resuelve := OLD.atendido_at IS NULL AND NEW.atendido_at IS NOT NULL;
    v_actor := coalesce(v_actor, NEW.atendido_por);
  ELSIF TG_TABLE_NAME = 'turnos_guardia' THEN
    v_tipo := 'turno_guardia_sin_cerrar';
    v_resuelve := OLD.estado = 'activa' AND NEW.estado IS DISTINCT FROM 'activa';
  END IF;

  IF NOT coalesce(v_resuelve, false) OR v_actor IS NULL OR NOT interno.es_usuario_del_panel(v_actor) THEN
    RETURN NEW;
  END IF;

  v_quien := interno.quien_tiene_la_alarma(NEW.prestadora_id, v_tipo, NEW.id);
  IF v_quien IS NOT NULL AND v_quien <> v_actor THEN
    RAISE EXCEPTION 'alarma_tomada_por_otra_persona' USING ERRCODE = '42501';
  END IF;

  -- Fuera de su zona, el Coordinador atiende la emergencia sólo si la tomó. Con sesión lo exige
  -- también la política; acá queda para lo que entra sin persona, que la política no mira.
  IF TG_TABLE_NAME = 'emergencias_turno_guardia' AND v_quien IS NULL AND interno.es_coordinador_de(v_actor) THEN
    SELECT g.asistente_id INTO v_asistente FROM turnos_guardia g WHERE g.id = NEW.turno_guardia_id;
    IF NOT interno.coordinador_alcanza_asistente_de(v_actor, v_asistente) THEN
      RAISE EXCEPTION 'alarma_fuera_de_la_zona' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

CREATE TRIGGER la_alarma_la_resuelve_quien_la_tomo BEFORE UPDATE ON public.egresos_sin_relevo
  FOR EACH ROW EXECUTE FUNCTION interno.la_alarma_la_resuelve_quien_la_tomo();

CREATE POLICY coordinador_ve_la_alarma_que_llego_a_todos ON public.egresos_sin_relevo
  FOR SELECT TO authenticated
  USING ((prestadora_id = interno.prestadora_actual())
    AND (id = ANY ((SELECT interno.alarmas_a_la_vista_del_coordinador('egreso_sin_relevo'))::uuid[])));
DROP POLICY coordinador_atiende_egresos_sin_relevo ON public.egresos_sin_relevo;
CREATE POLICY coordinador_atiende_egresos_sin_relevo ON public.egresos_sin_relevo
  FOR UPDATE TO authenticated
  USING ((prestadora_id = interno.prestadora_actual()) AND interno.es_coordinador() AND (atendido_at IS NULL)
    AND (interno.coordinador_ve_el_turno_guardia(turno_guardia_id)
      OR (id = ANY ((SELECT interno.alarmas_que_tengo_tomadas('egreso_sin_relevo'))::uuid[]))))
  WITH CHECK ((prestadora_id = interno.prestadora_actual()) AND interno.es_coordinador()
    AND (atendido_at IS NOT NULL) AND (atendido_por = auth.uid()));

-- 8. Las situaciones de fábrica. Las acciones se cargan sólo con la situación recién creada: si la
--    administración quitó una acción, volver a correr esta función no se la devuelve.
CREATE FUNCTION public.sembrar_situaciones_de_alarma(p_prestadora_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_reemplazo text;
BEGIN
  SELECT CASE WHEN c.fase_automatica_activa THEN 'sola' ELSE 'persona' END INTO v_reemplazo
  FROM configuracion_escalada_coordinador c WHERE c.prestadora_id = p_prestadora_id;

  WITH nuevas AS (
    INSERT INTO situaciones_de_alarma
      (prestadora_id, clave, clase, la_elige_el_asistente, pide_detalle, servicio_de_emergencia, orden)
    VALUES
      (p_prestadora_id, 'emergencia_medica', 'emergencia', true, false, 'salud', 10),
      (p_prestadora_id, 'incendio', 'emergencia', true, false, 'bomberos', 20),
      (p_prestadora_id, 'hecho_policial', 'emergencia', true, false, 'policia', 30),
      (p_prestadora_id, 'otras', 'emergencia', true, true, NULL, 40),
      (p_prestadora_id, 'relevo_de_emergencia', 'emergencia', false, false, NULL, 50),
      (p_prestadora_id, 'paciente_sin_asistente', 'emergencia', false, false, NULL, 60),
      (p_prestadora_id, 'posible_ausencia', 'urgencia', false, false, NULL, 10),
      (p_prestadora_id, 'relevo_que_no_llego', 'urgencia', false, false, NULL, 20),
      (p_prestadora_id, 'turno_proximo_sin_asistente', 'urgencia', false, false, NULL, 30),
      (p_prestadora_id, 'asistente_fuera_del_domicilio', 'urgencia', false, false, NULL, 40)
    ON CONFLICT DO NOTHING
    RETURNING id, clave
  )
  INSERT INTO acciones_de_situacion (prestadora_id, situacion_id, accion, modo)
  SELECT p_prestadora_id, n.id, a.accion, a.modo
  FROM nuevas n
  JOIN (VALUES
    ('emergencia_medica', 'avisar_al_cliente', 'persona'),
    ('incendio', 'avisar_al_cliente', 'persona'),
    ('hecho_policial', 'avisar_al_cliente', 'persona'),
    ('otras', 'avisar_al_cliente', 'persona'),
    ('relevo_de_emergencia', 'avisar_al_cliente', 'persona'),
    ('paciente_sin_asistente', 'buscar_reemplazo', coalesce(v_reemplazo, 'persona')),
    ('posible_ausencia', 'avisar_a_los_demas_coordinadores', 'sola'),
    ('relevo_que_no_llego', 'avisar_a_los_demas_coordinadores', 'sola'),
    ('relevo_que_no_llego', 'buscar_reemplazo', coalesce(v_reemplazo, 'persona')),
    ('turno_proximo_sin_asistente', 'avisar_a_los_demas_coordinadores', 'sola'),
    ('asistente_fuera_del_domicilio', 'avisar_a_los_demas_coordinadores', 'sola'),
    ('asistente_fuera_del_domicilio', 'avisar_al_cliente', 'persona')
  ) AS a (clave, accion, modo) ON a.clave = n.clave
  ON CONFLICT DO NOTHING;
END;
$function$;
REVOKE ALL ON FUNCTION public.sembrar_situaciones_de_alarma(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.sembrar_configuracion_prestadora(p_prestadora_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tabla TEXT;
BEGIN
  IF NOT interno.le_corresponde(p_prestadora_id) THEN
    RAISE EXCEPTION 'sembrar_configuracion_prestadora: esa Prestadora no es la de quien llama';
  END IF;

  -- La fila de los datos de contacto, que ya no lleva el nombre: el de la Prestadora vive en
  -- `prestadoras.nombre_fantasia`, y uno solo.
  INSERT INTO configuracion_prestadora (prestadora_id)
  VALUES (p_prestadora_id)
  ON CONFLICT (prestadora_id) DO NOTHING;

  FOR v_tabla IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_constraint pk ON pk.conrelid = c.oid AND pk.contype = 'p'
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = pk.conkey[1]
    WHERE n.nspname = 'public'
      AND c.relkind = 'r'
      AND c.relname LIKE 'configuracion\_%'
      AND c.relname <> 'configuracion_prestadora'
      AND array_length(pk.conkey, 1) = 1
      AND a.attname = 'prestadora_id'
    ORDER BY c.relname
  LOOP
    BEGIN
      EXECUTE format(
        'INSERT INTO public.%I (prestadora_id) VALUES ($1) ON CONFLICT DO NOTHING',
        v_tabla
      ) USING p_prestadora_id;
    EXCEPTION WHEN not_null_violation THEN
      RAISE EXCEPTION
        'No se puede sembrar la configuración de la Prestadora: la tabla % tiene una columna obligatoria sin valor de arranque. Póngale un DEFAULT a esa columna, o sáquele la forma de una fila por Prestadora.',
        v_tabla;
    END;
  END LOOP;

  -- Los motivos de cierre con los que arranca. De acá en adelante la lista es de ella: los
  -- puede sacar, apagar, y agregar los suyos.
  INSERT INTO motivos_cierre_servicio (prestadora_id, clave, pide_detalle, orden)
  VALUES
    (p_prestadora_id, 'fin_demanda',           false, 10),
    (p_prestadora_id, 'fallecimiento',         false, 20),
    (p_prestadora_id, 'internacion',           false, 30),
    (p_prestadora_id, 'corte_de_pago',         false, 50),
    (p_prestadora_id, 'mudanza_fuera_de_zona', false, 60),
    (p_prestadora_id, 'otro',                  true,  99)
  ON CONFLICT DO NOTHING;

  -- Y las causas de sustitución, con el mismo criterio.
  INSERT INTO motivos_sustitucion_turno_guardia (prestadora_id, clave, pide_detalle, orden)
  VALUES
    (p_prestadora_id, 'emergencia', false, 10),
    (p_prestadora_id, 'otro',       true,  99)
  ON CONFLICT DO NOTHING;

  -- Y los motivos de los viáticos al cubrir un turno de guardia, con el mismo criterio.
  INSERT INTO motivos_viatico_turno_guardia (prestadora_id, clave, orden)
  VALUES
    (p_prestadora_id, 'traslado', 10),
    (p_prestadora_id, 'comida',   20)
  ON CONFLICT DO NOTHING;

  -- Y cómo puede terminar un turno que quedó sin nadie. Los dos primeros los escribe el motor
  -- cuando la base ya lo dice; los demás los elige quien coordina.
  INSERT INTO finales_turno_guardia_sin_cubrir
    (prestadora_id, clave, es_defecto_grave, pide_detalle, lo_escribe_el_sistema, orden)
  VALUES
    (p_prestadora_id, 'llego_un_relevo',               false, false, true,  10),
    (p_prestadora_id, 'ya_no_hacia_falta',             false, false, true,  20),
    (p_prestadora_id, 'lo_cubrio_la_coordinadora',     false, false, false, 30),
    (p_prestadora_id, 'se_extendio_el_turno_guardia',          false, false, false, 40),
    (p_prestadora_id, 'quedo_solo_con_consentimiento', true,  false, false, 50),
    (p_prestadora_id, 'no_fue_nadie',                  true,  false, false, 60),
    (p_prestadora_id, 'se_resolvio_de_otra_manera',    false, true,  false, 99)
  ON CONFLICT DO NOTHING;

  -- Y por qué se cierra un turno de guardia desde el Panel. El del Paciente solo y el del
  -- reemplazo relevado por el titular los escribe la base; los demás los elige quien cierra.
  INSERT INTO motivos_cierre_turno_guardia
    (prestadora_id, clave, pide_detalle, lo_escribe_el_sistema, orden)
  VALUES
    (p_prestadora_id, 'fallo_el_telefono_del_asistente',  false, false, 10),
    (p_prestadora_id, 'fallo_la_ubicacion_del_asistente', false, false, 20),
    (p_prestadora_id, 'lo_cubrio_el_coordinador',         false, false, 30),
    (p_prestadora_id, 'se_olvido_de_marcar_la_salida',    false, false, 40),
    (p_prestadora_id, 'paciente_solo_con_permiso',        false, true,  50),
    (p_prestadora_id, 'relevado_por_el_titular',          false, true,  60),
    (p_prestadora_id, 'otro',                             true,  false, 99)
  ON CONFLICT DO NOTHING;

  -- Y los motivos con los que se resuelve una postulación o una Guardia. La lista la arma
  -- `sembrar_motivos_resolucion`, que sigue siendo el punto único: acá se la llama, no se la copia.
  PERFORM sembrar_motivos_resolucion(p_prestadora_id);
  PERFORM sembrar_situaciones_de_alarma(p_prestadora_id);
END;
$function$;

SELECT public.sembrar_situaciones_de_alarma(p.id) FROM public.prestadoras p;

-- 9. Los nombres de fábrica y el mensaje al Cliente ante una emergencia.
INSERT INTO public.mensajes_del_sistema (clave, i18n, admite_texto_propio, activo) VALUES
  ('situacion_de_alarma.emergencia_medica', '{"es-AR": "Emergencia médica", "en": "Medical emergency", "pt-BR": "Emergência médica"}'::jsonb, true, true),
  ('situacion_de_alarma.incendio', '{"es-AR": "Incendio", "en": "Fire", "pt-BR": "Incêndio"}'::jsonb, true, true),
  ('situacion_de_alarma.hecho_policial', '{"es-AR": "Hecho policial", "en": "Police matter", "pt-BR": "Ocorrência policial"}'::jsonb, true, true),
  ('situacion_de_alarma.otras', '{"es-AR": "Otras", "en": "Other", "pt-BR": "Outras"}'::jsonb, true, true),
  ('situacion_de_alarma.relevo_de_emergencia', '{"es-AR": "Relevo de emergencia", "en": "Emergency relief", "pt-BR": "Substituição de emergência"}'::jsonb, true, true),
  ('situacion_de_alarma.paciente_sin_asistente', '{"es-AR": "Paciente sin Asistente", "en": "Patient without an Assistant", "pt-BR": "Paciente sem Assistente"}'::jsonb, true, true),
  ('situacion_de_alarma.posible_ausencia', '{"es-AR": "Posible ausencia", "en": "Possible absence", "pt-BR": "Possível ausência"}'::jsonb, true, true),
  ('situacion_de_alarma.relevo_que_no_llego', '{"es-AR": "Relevo que no llegó", "en": "Relief that did not arrive", "pt-BR": "Substituição que não chegou"}'::jsonb, true, true),
  ('situacion_de_alarma.turno_proximo_sin_asistente', '{"es-AR": "Turno de guardia próximo sin Asistente", "en": "Upcoming guard shift without an Assistant", "pt-BR": "Turno de plantão próximo sem Assistente"}'::jsonb, true, true),
  ('situacion_de_alarma.asistente_fuera_del_domicilio', '{"es-AR": "Asistente fuera del domicilio", "en": "Assistant away from the home", "pt-BR": "Assistente fora do domicílio"}'::jsonb, true, true),
  ('relevo_de_emergencia_cliente.titulo', '{"es-AR": "Relevo de emergencia", "en": "Emergency relief", "pt-BR": "Substituição de emergência"}'::jsonb, true, true),
  ('relevo_de_emergencia_cliente.cuerpo', '{"es-AR": "En el turno de guardia del {{fecha}}, de {{horaInicio}} a {{horaFin}}, el Asistente avisó que no puede continuar. Comuníquese con su Coordinador.", "en": "During the guard shift on {{fecha}}, from {{horaInicio}} to {{horaFin}}, the Assistant reported being unable to continue. Contact your Coordinator.", "pt-BR": "No turno de plantão de {{fecha}}, das {{horaInicio}} às {{horaFin}}, o Assistente avisou que não pode continuar. Entre em contato com o seu Coordenador."}'::jsonb, true, true),
  ('emergencia_en_turno_guardia_cliente.titulo', '{"es-AR": "Emergencia en el turno de guardia", "en": "Emergency during the guard shift", "pt-BR": "Emergência no turno de plantão"}'::jsonb, true, true),
  ('emergencia_en_turno_guardia_cliente.cuerpo', '{"es-AR": "En el turno de guardia del {{fecha}}, de {{horaInicio}} a {{horaFin}}, el Asistente avisó una emergencia. Comuníquese con su Coordinador.", "en": "During the guard shift on {{fecha}}, from {{horaInicio}} to {{horaFin}}, the Assistant reported an emergency. Contact your Coordinator.", "pt-BR": "No turno de plantão de {{fecha}}, das {{horaInicio}} às {{horaFin}}, o Assistente avisou uma emergência. Entre em contato com o seu Coordenador."}'::jsonb, true, true);

NOTIFY pgrst, 'reload schema';
