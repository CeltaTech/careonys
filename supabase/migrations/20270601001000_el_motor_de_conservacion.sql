-- El motor de conservación de la historia clínica (paso 122 del plan).
--
-- Qué agrega:
--   1. La clase de registro «historia_clinica» y la regla de Argentina: diez años desde la última
--      atención (Ley 26.529, art. 18). Al vencer, el sistema avisa y espera: nunca borra solo.
--   2. La fecha de fallecimiento de la persona, que es el hecho desde el que corren algunos plazos.
--      Su cambio queda en el registro de actividad.
--   3. El motor: para cada Paciente con historia clínica dice qué regla de su país aplica, desde
--      qué fecha corre, cuándo vence y si está congelada.
--   4. El borrado de una historia vencida. Lo hace sólo la administración de la Prestadora, desde
--      el Panel, una por una. Es el único camino que pasa por encima de las protecciones que
--      impiden borrar un registro clínico. El Paciente y la persona no se borran.
--   5. El congelamiento ante una queja: mientras está vigente, el vencimiento no alcanza a la
--      historia clínica de ese Paciente ni a sus renglones del registro de accesos, que se guardan
--      aparte. Dura hasta diez años.
--   6. Los respaldos no se editan. Cada borrado queda anotado, y después de restaurar un respaldo
--      se vuelve a aplicar con interno.reaplicar_borrados_de_historia_clinica(prestadora).
--   7. Cuatro tablas clínicas más quedan versionadas, y ningún Paciente se puede borrar.

-- ===============================================================================================
-- 1. Las clases de registro y la regla de Argentina
-- ===============================================================================================

ALTER TABLE public.reglas_de_conservacion
  ADD CONSTRAINT reglas_de_conservacion_clase_conocida
  CHECK (clase_de_registro IN ('consultas_a_hce', 'historia_clinica'));

-- La historia clínica se cuenta desde un hecho del Paciente, y al vencer nunca se borra sola: se
-- avisa, o se conserva.
ALTER TABLE public.reglas_de_conservacion
  ADD CONSTRAINT reglas_de_conservacion_la_historia_clinica_avisa_y_espera
  CHECK (clase_de_registro <> 'historia_clinica'
         OR (hecho_de_inicio IN ('ultima_atencion', 'ultimo_registro', 'fallecimiento')
             AND al_vencer IN ('avisar', 'conservar')));

INSERT INTO public.reglas_de_conservacion
  (jurisdiccion, clase_de_registro, tramo, hecho_de_inicio, plazo_meses, al_vencer, fuente, vigencia_desde)
VALUES
  ('AR', 'historia_clinica', 1, 'ultima_atencion', 120, 'avisar', 'Ley 26.529, art. 18', DATE '2026-01-01')
ON CONFLICT ON CONSTRAINT reglas_de_conservacion_un_tramo_por_vigencia DO NOTHING;

-- ===============================================================================================
-- 2. Las acciones nuevas del registro de actividad
-- ===============================================================================================

INSERT INTO public.catalogo_acciones_registradas (accion, grupo, orden, la_hace_el_sistema)
SELECT v.accion, v.grupo, (SELECT max(orden) FROM public.catalogo_acciones_registradas) + v.n, v.sistema
  FROM (VALUES
    ('cambio_de_fecha_de_fallecimiento',       'modificacion_critica', 1, false),
    ('borrado_de_historia_clinica',            'borrado_de_datos',     2, false),
    ('alta_de_congelamiento',                  'modificacion_critica', 3, false),
    ('levantamiento_de_congelamiento',         'modificacion_critica', 4, false),
    ('aviso_de_historias_clinicas_vencidas',   'borrado_de_datos',     5, true)
  ) AS v(accion, grupo, n, sistema)
 WHERE NOT EXISTS (SELECT 1 FROM public.catalogo_acciones_registradas WHERE accion = v.accion);

-- ===============================================================================================
-- 3. La fecha de fallecimiento
-- ===============================================================================================

ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS fecha_fallecimiento date;

ALTER TABLE public.personas
  ADD CONSTRAINT personas_el_fallecimiento_es_de_una_persona_fisica
  CHECK (clase = 'fisica' OR fecha_fallecimiento IS NULL);

-- Ni en el futuro ni antes de nacer.
CREATE OR REPLACE FUNCTION interno.el_fallecimiento_es_valido()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'interno'
AS $$
BEGIN
  IF NEW.fecha_fallecimiento IS NOT NULL
     AND (NEW.fecha_fallecimiento > interno.hoy_de_la_prestadora(NEW.prestadora_id)
          OR NEW.fecha_fallecimiento < NEW.fecha_nacimiento) THEN
    RAISE EXCEPTION 'fallecimiento_no_valido' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS el_fallecimiento_es_valido ON public.personas;
CREATE TRIGGER el_fallecimiento_es_valido
  BEFORE INSERT OR UPDATE OF fecha_fallecimiento, fecha_nacimiento ON public.personas
  FOR EACH ROW EXECUTE FUNCTION interno.el_fallecimiento_es_valido();

-- Cada cambio de la fecha queda en el registro de actividad, con quién lo hizo. El dato en sí no
-- va al registro: sólo que cambió.
CREATE OR REPLACE FUNCTION interno.auditar_la_fecha_de_fallecimiento()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.fecha_fallecimiento IS NOT DISTINCT FROM OLD.fecha_fallecimiento THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'INSERT' AND NEW.fecha_fallecimiento IS NULL THEN
    RETURN NULL;
  END IF;
  INSERT INTO registro_actividad (prestadora_id, usuario_id, accion, tabla_afectada, registro_id, campos_cambiados)
  VALUES (NEW.prestadora_id, auth.uid(), 'cambio_de_fecha_de_fallecimiento', 'personas', NEW.id,
          ARRAY['fecha_fallecimiento']);
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION interno.auditar_la_fecha_de_fallecimiento() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS se_audita_la_fecha_de_fallecimiento ON public.personas;
CREATE TRIGGER se_audita_la_fecha_de_fallecimiento
  AFTER INSERT OR UPDATE OF fecha_fallecimiento ON public.personas
  FOR EACH ROW EXECUTE FUNCTION interno.auditar_la_fecha_de_fallecimiento();

-- ===============================================================================================
-- 4. El Paciente no se borra
-- ===============================================================================================

CREATE OR REPLACE FUNCTION interno.el_paciente_no_se_borra()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'interno'
AS $$
BEGIN
  RAISE EXCEPTION 'paciente_no_se_borra';
END;
$$;

DROP TRIGGER IF EXISTS el_paciente_no_se_borra ON public.pacientes;
CREATE TRIGGER el_paciente_no_se_borra
  BEFORE DELETE ON public.pacientes
  FOR EACH ROW EXECUTE FUNCTION interno.el_paciente_no_se_borra();

-- ===============================================================================================
-- 5. El paso por encima de las protecciones: sólo durante un borrado de historia clínica
-- ===============================================================================================

-- Mientras corre un borrado, esta tabla tiene un renglón con el número de esa transacción. Nadie
-- más que el dueño escribe en ella, y el renglón desaparece al terminar el borrado o al deshacerse
-- la transacción.
CREATE TABLE interno.borrados_en_curso (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestadora_id uuid NOT NULL REFERENCES public.prestadoras(id),
  paciente_id   uuid NOT NULL,
  txid          bigint NOT NULL
);
ALTER TABLE interno.borrados_en_curso ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON interno.borrados_en_curso FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION interno.hay_un_borrado_en_curso()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
  SELECT EXISTS (SELECT 1 FROM interno.borrados_en_curso WHERE txid = txid_current());
$$;

-- La consultan las protecciones, que corren con la sesión de quien intenta borrar.
REVOKE ALL ON FUNCTION interno.hay_un_borrado_en_curso() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION interno.hay_un_borrado_en_curso()
  TO authenticated, service_role, trabajo_sin_persona, copia_de_respaldo;

CREATE OR REPLACE FUNCTION interno.el_historial_clinico_no_se_toca()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'interno'
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND interno.hay_un_borrado_en_curso() THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'El historial del registro clínico no se edita y no se borra'
    USING ERRCODE = '42501';
END;
$$;

CREATE OR REPLACE FUNCTION interno.el_reporte_no_se_modifica()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'interno'
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND interno.hay_un_borrado_en_curso() THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'El Reporte forma parte de la historia clínica y no se modifica ni se borra: se corrige con una aclaración'
    USING ERRCODE = '42501';
END;
$$;

CREATE OR REPLACE FUNCTION interno.la_aclaracion_no_se_modifica()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'interno'
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND interno.hay_un_borrado_en_curso() THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'La aclaración del Reporte forma parte de la historia clínica y no se modifica ni se borra'
    USING ERRCODE = '42501';
END;
$$;

-- ===============================================================================================
-- 6. Cuatro tablas clínicas más se versionan
-- ===============================================================================================

-- La versión no se anota durante un borrado de historia clínica, y la de un registro sin Paciente
-- propio —el consentimiento de una medicación— lleva el Paciente de su indicación.
CREATE OR REPLACE FUNCTION interno.anotar_version_clinica()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
DECLARE
  v_fila      jsonb;
  v_anterior  jsonb;
  v_operacion text;
  v_version   integer;
  v_prest     uuid;
  v_paciente  uuid;
BEGIN
  IF interno.hay_un_borrado_en_curso() THEN
    RETURN NULL;
  END IF;

  IF TG_OP = 'DELETE' THEN
    v_fila := to_jsonb(OLD);
    v_operacion := 'baja';
  ELSIF TG_OP = 'INSERT' THEN
    v_fila := to_jsonb(NEW);
    v_operacion := 'alta';
  ELSE
    v_fila := to_jsonb(NEW);
    v_anterior := to_jsonb(OLD);
    -- Una escritura que no cambia ningún dato y no trae nota no es una versión nueva.
    IF (v_fila - 'updated_at' - 'nota_aclaratoria') = (v_anterior - 'updated_at' - 'nota_aclaratoria')
       AND (v_fila ->> 'nota_aclaratoria') IS NULL THEN
      RETURN NULL;
    END IF;
    v_operacion := 'modificacion';
  END IF;

  v_prest := (v_fila ->> 'prestadora_id')::uuid;
  IF v_prest IS NULL THEN
    RAISE EXCEPTION 'Un registro clínico sin Prestadora no se puede versionar';
  END IF;

  v_paciente := (v_fila ->> 'paciente_id')::uuid;
  IF v_paciente IS NULL AND (v_fila ->> 'indicacion_id') IS NOT NULL THEN
    SELECT i.paciente_id INTO v_paciente
      FROM indicaciones_medicacion i
     WHERE i.id = (v_fila ->> 'indicacion_id')::uuid;
  END IF;

  SELECT COALESCE(MAX(version), 0) + 1 INTO v_version
    FROM versiones_registro_clinico
   WHERE tabla = TG_TABLE_NAME AND registro_id = (v_fila ->> 'id')::uuid;

  INSERT INTO versiones_registro_clinico
    (prestadora_id, paciente_id, tabla, registro_id, version, operacion, datos,
     nota_aclaratoria, autor_id, credencial_rol)
  VALUES
    (v_prest, v_paciente, TG_TABLE_NAME, (v_fila ->> 'id')::uuid, v_version,
     v_operacion, v_fila, CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE v_fila ->> 'nota_aclaratoria' END,
     auth.uid(), COALESCE(auth.jwt() ->> 'role', session_user::text));

  RETURN NULL;
END;
$$;

-- El consentimiento no tiene Paciente propio: su primera versión lleva el de la indicación, y
-- se escribe antes de versionar la tabla, que saltea lo que ya tiene versión.
INSERT INTO public.versiones_registro_clinico
  (prestadora_id, paciente_id, tabla, registro_id, version, operacion, datos,
   nota_aclaratoria, autor_id, credencial_rol, momento)
SELECT c.prestadora_id, i.paciente_id, 'consentimientos_medicacion', c.id, 1, 'anterior_al_historial',
       to_jsonb(c), NULL, NULL, session_user::text, COALESCE(c.created_at, now())
  FROM public.consentimientos_medicacion c
  JOIN public.indicaciones_medicacion i ON i.id = c.indicacion_id
 WHERE NOT EXISTS (SELECT 1 FROM public.versiones_registro_clinico v
                    WHERE v.tabla = 'consentimientos_medicacion' AND v.registro_id = c.id);

SELECT interno.versionar_tabla_clinica('public.alertas'::regclass);
SELECT interno.versionar_tabla_clinica('public.hospitalizaciones_paciente'::regclass);
SELECT interno.versionar_tabla_clinica('public.informes_obra_social'::regclass);
SELECT interno.versionar_tabla_clinica('public.consentimientos_medicacion'::regclass);

-- ===============================================================================================
-- 7. El congelamiento ante una queja
-- ===============================================================================================

CREATE TABLE public.congelamientos_por_reclamo (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestadora_id  uuid NOT NULL REFERENCES public.prestadoras(id),
  paciente_id    uuid NOT NULL,
  motivo         text NOT NULL,
  desde          date NOT NULL,
  hasta          date NOT NULL,
  creado_por     uuid NOT NULL REFERENCES auth.users(id),
  creado_el      timestamptz NOT NULL DEFAULT now(),
  levantado_por  uuid REFERENCES auth.users(id),
  levantado_el   timestamptz,
  CONSTRAINT congelamiento_del_paciente_de_la_prestadora
    FOREIGN KEY (paciente_id, prestadora_id) REFERENCES public.pacientes(id, prestadora_id),
  CONSTRAINT el_motivo_no_va_vacio CHECK (btrim(motivo) <> ''),
  CONSTRAINT dura_hasta_diez_anios CHECK (hasta >= desde AND hasta <= (desde + interval '10 years')::date),
  CONSTRAINT se_levanta_con_quien_lo_levanto CHECK ((levantado_el IS NULL) = (levantado_por IS NULL))
);

CREATE INDEX congelamientos_por_reclamo_del_paciente
  ON public.congelamientos_por_reclamo (prestadora_id, paciente_id);

ALTER TABLE public.congelamientos_por_reclamo ENABLE ROW LEVEL SECURITY;

CREATE POLICY lo_lee_la_administracion_de_la_prestadora ON public.congelamientos_por_reclamo
  FOR SELECT TO authenticated
  USING (prestadora_id = interno.prestadora_actual() AND interno.es_admin_prestadora());

-- Se escribe sólo por congelar_por_reclamo y levantar_congelamiento.
REVOKE ALL ON public.congelamientos_por_reclamo FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.congelamientos_por_reclamo TO authenticated;

CREATE OR REPLACE FUNCTION interno.paciente_congelado(p_prestadora uuid, p_paciente uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path TO 'public', 'interno'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM congelamientos_por_reclamo c
     WHERE c.prestadora_id = p_prestadora
       AND c.paciente_id = p_paciente
       AND c.levantado_el IS NULL
       AND c.desde <= interno.hoy_de_la_prestadora(p_prestadora)
       AND c.hasta >= interno.hoy_de_la_prestadora(p_prestadora));
$$;

-- Congelar la historia de un Paciente. Desde hoy hasta la fecha que se indique, nunca más de diez
-- años. Sólo la administración de la Prestadora.
CREATE OR REPLACE FUNCTION public.congelar_por_reclamo(p_paciente uuid, p_motivo text, p_hasta date)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
DECLARE
  v_prest uuid := interno.prestadora_actual();
  v_hoy   date;
  v_id    uuid;
BEGIN
  IF v_prest IS NULL OR NOT interno.es_admin_prestadora() THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pacientes WHERE id = p_paciente AND prestadora_id = v_prest) THEN
    RAISE EXCEPTION 'paciente_no_encontrado' USING ERRCODE = 'P0002';
  END IF;
  IF p_motivo IS NULL OR btrim(p_motivo) = '' OR p_hasta IS NULL THEN
    RAISE EXCEPTION 'faltan_datos' USING ERRCODE = '22023';
  END IF;
  v_hoy := interno.hoy_de_la_prestadora(v_prest);
  IF p_hasta < v_hoy OR p_hasta > (v_hoy + interval '10 years')::date THEN
    RAISE EXCEPTION 'fecha_invalida' USING ERRCODE = '22023';
  END IF;

  INSERT INTO congelamientos_por_reclamo (prestadora_id, paciente_id, motivo, desde, hasta, creado_por)
  VALUES (v_prest, p_paciente, btrim(p_motivo), v_hoy, p_hasta, auth.uid())
  RETURNING id INTO v_id;

  INSERT INTO registro_actividad (prestadora_id, usuario_id, accion, tabla_afectada, registro_id, detalle)
  VALUES (v_prest, auth.uid(), 'alta_de_congelamiento', 'congelamientos_por_reclamo', v_id,
          jsonb_build_object('hasta', p_hasta));
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.levantar_congelamiento(p_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
DECLARE
  v_prest uuid := interno.prestadora_actual();
BEGIN
  IF v_prest IS NULL OR NOT interno.es_admin_prestadora() THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;

  UPDATE congelamientos_por_reclamo
     SET levantado_el = now(), levantado_por = auth.uid()
   WHERE id = p_id AND prestadora_id = v_prest AND levantado_el IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'no_encontrado' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO registro_actividad (prestadora_id, usuario_id, accion, tabla_afectada, registro_id)
  VALUES (v_prest, auth.uid(), 'levantamiento_de_congelamiento', 'congelamientos_por_reclamo', p_id);
  RETURN true;
END;
$$;

-- Los congelamientos que siguen vigentes, con el nombre del Paciente.
CREATE OR REPLACE FUNCTION public.congelamientos_vigentes()
RETURNS TABLE(id uuid, paciente_id uuid, nombre text, motivo text, desde date, hasta date)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
DECLARE
  v_prest uuid := interno.prestadora_actual();
BEGIN
  IF v_prest IS NULL OR NOT interno.es_admin_prestadora() THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT c.id, c.paciente_id, pe.nombre_visible, c.motivo, c.desde, c.hasta
      FROM congelamientos_por_reclamo c
      JOIN pacientes pa ON pa.id = c.paciente_id AND pa.prestadora_id = c.prestadora_id
      JOIN personas pe ON pe.id = pa.persona_id
     WHERE c.prestadora_id = v_prest
       AND c.levantado_el IS NULL
       AND c.hasta >= interno.hoy_de_la_prestadora(v_prest)
     ORDER BY c.hasta, pe.nombre_visible;
END;
$$;

-- Los renglones del registro de accesos de un Paciente congelado se guardan aparte cuando vence
-- su año, y se borran cuando el congelamiento termina.
CREATE TABLE public.consultas_a_hce_congeladas (
  id               uuid PRIMARY KEY,
  prestadora_id    uuid NOT NULL REFERENCES public.prestadoras(id),
  usuario_id       uuid,
  paciente_id      uuid,
  categorias       text[],
  momento          timestamptz NOT NULL,
  origen           text,
  credencial_rol   text,
  numero           bigint NOT NULL,
  congelamiento_id uuid NOT NULL REFERENCES public.congelamientos_por_reclamo(id),
  guardada_el      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX consultas_a_hce_congeladas_del_paciente
  ON public.consultas_a_hce_congeladas (prestadora_id, paciente_id);

ALTER TABLE public.consultas_a_hce_congeladas ENABLE ROW LEVEL SECURITY;

CREATE POLICY lo_lee_la_administracion_de_la_prestadora ON public.consultas_a_hce_congeladas
  FOR SELECT TO authenticated
  USING (prestadora_id = interno.prestadora_actual()
         AND (interno.es_superadmin() OR interno.es_admin_prestadora()));

REVOKE ALL ON public.consultas_a_hce_congeladas FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.consultas_a_hce_congeladas TO authenticated;

CREATE OR REPLACE FUNCTION public.borrar_consultas_a_hce_vencidas()
RETURNS TABLE(anio integer, renglones bigint)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
DECLARE
  v_prest    uuid := interno.prestadora_actual();
  v          record;
  v_hasta    record;
  v_cuantos  bigint;
  v_corte    uuid;
BEGIN
  IF v_prest IS NULL OR COALESCE(auth.jwt() ->> 'role', '') <> 'trabajo_sin_persona' THEN
    RAISE EXCEPTION 'sin_permiso_para_borrar_las_consultas_a_hce' USING ERRCODE = '42501';
  END IF;

  -- El mismo candado que la anotación: mientras se borra, nadie se cuelga de un renglón que se va.
  PERFORM pg_advisory_xact_lock(hashtextextended('consultas_a_hce:' || v_prest::text, 0));

  -- Lo que se guardó aparte por un congelamiento que ya terminó se borra ahora.
  WITH sueltas AS (
    DELETE FROM consultas_a_hce_congeladas k
     WHERE k.prestadora_id = v_prest
       AND NOT interno.paciente_congelado(v_prest, k.paciente_id)
    RETURNING 1)
  SELECT count(*) INTO v_cuantos FROM sueltas;
  IF v_cuantos > 0 THEN
    INSERT INTO registro_actividad (prestadora_id, usuario_id, accion, tabla_afectada, registro_id, detalle)
    VALUES (v_prest, NULL, 'borrado_por_vencimiento', 'consultas_a_hce_congeladas', NULL,
            jsonb_build_object('renglones', v_cuantos));
  END IF;

  LOOP
    SELECT * INTO v FROM interno.consultas_a_hce_por_vencer(v_prest);
    EXIT WHEN v.anio IS NULL OR v.se_borra_el > interno.hoy_de_la_prestadora(v_prest);

    SELECT a.numero, a.resumen INTO v_hasta
      FROM consultas_a_hce a
     WHERE a.prestadora_id = v_prest AND a.momento < v.hasta
     ORDER BY a.numero DESC
     LIMIT 1;

    SELECT count(*) INTO v_cuantos
      FROM consultas_a_hce a
     WHERE a.prestadora_id = v_prest AND a.numero <= v_hasta.numero;

    -- Los renglones de un Paciente congelado no se pierden: se guardan aparte antes del corte.
    INSERT INTO consultas_a_hce_congeladas
      (id, prestadora_id, usuario_id, paciente_id, categorias, momento, origen, credencial_rol,
       numero, congelamiento_id)
    SELECT a.id, a.prestadora_id, a.usuario_id, a.paciente_id, a.categorias, a.momento, a.origen,
           a.credencial_rol, a.numero,
           (SELECT c.id FROM congelamientos_por_reclamo c
             WHERE c.prestadora_id = v_prest AND c.paciente_id = a.paciente_id
               AND c.levantado_el IS NULL
               AND c.desde <= interno.hoy_de_la_prestadora(v_prest)
               AND c.hasta >= interno.hoy_de_la_prestadora(v_prest)
             ORDER BY c.hasta DESC LIMIT 1)
      FROM consultas_a_hce a
     WHERE a.prestadora_id = v_prest AND a.numero <= v_hasta.numero
       AND a.paciente_id IS NOT NULL
       AND interno.paciente_congelado(v_prest, a.paciente_id)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO cortes_de_consultas_a_hce (prestadora_id, anio, hasta_numero, ultimo_resumen, renglones)
    VALUES (v_prest, v.anio, v_hasta.numero, v_hasta.resumen, v_cuantos)
    RETURNING id INTO v_corte;

    DELETE FROM consultas_a_hce a
     WHERE a.prestadora_id = v_prest AND a.numero <= v_hasta.numero;

    INSERT INTO registro_actividad (prestadora_id, usuario_id, accion, tabla_afectada, registro_id, detalle)
    VALUES (v_prest, NULL, 'borrado_por_vencimiento', 'consultas_a_hce', v_corte,
            jsonb_build_object('anio', v.anio, 'renglones', v_cuantos, 'hasta_numero', v_hasta.numero));

    anio := v.anio;
    renglones := v_cuantos;
    RETURN NEXT;
  END LOOP;
END;
$$;

-- ===============================================================================================
-- 8. El motor
-- ===============================================================================================

-- Los dos hechos de cada Paciente que se pueden sacar de los registros: el último registro clínico
-- y la última atención, que es el último registro o la última llegada de un Asistente a una
-- guardia con ese Paciente, la que sea posterior.
CREATE OR REPLACE FUNCTION interno.ultimos_hechos_de_las_historias(p_prestadora uuid)
RETURNS TABLE(paciente_id uuid, ultimo_registro timestamptz, ultima_atencion timestamptz)
LANGUAGE sql
STABLE
SET search_path TO 'public', 'interno'
AS $$
  WITH registros(paciente_id, momento) AS (
    SELECT r.paciente_id, r.created_at FROM reportes r WHERE r.prestadora_id = p_prestadora
    UNION ALL
    SELECT a.paciente_id, a.escrita_at FROM aclaraciones_reporte a WHERE a.prestadora_id = p_prestadora
    UNION ALL
    SELECT a.paciente_id, a.created_at FROM alertas a WHERE a.prestadora_id = p_prestadora
    UNION ALL
    SELECT c.paciente_id, c.cargado_en FROM cargas_sujetas_a_aprobacion c WHERE c.prestadora_id = p_prestadora
    UNION ALL
    SELECT g.paciente_id, e.reportado_at
      FROM emergencias_turno_guardia e JOIN turnos_guardia g ON g.id = e.turno_guardia_id
     WHERE e.prestadora_id = p_prestadora
    UNION ALL
    SELECT h.paciente_id, h.created_at FROM historia_anterior_del_paciente h WHERE h.prestadora_id = p_prestadora
    UNION ALL
    -- La internación que se vació al borrar una historia queda sólo por las ausencias que cita.
    SELECT h.paciente_id, h.created_at FROM hospitalizaciones_paciente h
     WHERE h.prestadora_id = p_prestadora AND NOT (h.institucion = '' AND h.motivo IS NULL)
    UNION ALL
    SELECT i.paciente_id, GREATEST(i.created_at, i.updated_at) FROM indicaciones_medicacion i
     WHERE i.prestadora_id = p_prestadora
    UNION ALL
    SELECT i.paciente_id, c.created_at
      FROM consentimientos_medicacion c JOIN indicaciones_medicacion i ON i.id = c.indicacion_id
     WHERE c.prestadora_id = p_prestadora
    UNION ALL
    SELECT s.paciente_id, GREATEST(s.created_at, s.updated_at) FROM informacion_de_salud_del_paciente s
     WHERE s.prestadora_id = p_prestadora
    UNION ALL
    SELECT o.paciente_id, o.created_at FROM informes_obra_social o WHERE o.prestadora_id = p_prestadora
    UNION ALL
    SELECT v.paciente_id, GREATEST(v.created_at, v.updated_at) FROM rangos_referencia_vitales v
     WHERE v.prestadora_id = p_prestadora AND v.paciente_id IS NOT NULL
    UNION ALL
    SELECT v.paciente_id, v.momento FROM versiones_registro_clinico v
     WHERE v.prestadora_id = p_prestadora AND v.paciente_id IS NOT NULL
       AND v.tabla = ANY (interno.tablas_de_salud() || 'consentimientos_medicacion'::text)
  ), ultimos AS (
    SELECT r.paciente_id, max(r.momento) AS ultimo_registro
      FROM registros r
     WHERE r.momento IS NOT NULL
     GROUP BY r.paciente_id
  ), llegadas(paciente_id, momento) AS (
    SELECT g.paciente_id, g.checkin_at FROM turnos_guardia g
     WHERE g.prestadora_id = p_prestadora AND g.checkin_at IS NOT NULL
    UNION ALL
    SELECT gp.paciente_id, g.checkin_at
      FROM turno_guardia_pacientes gp JOIN turnos_guardia g ON g.id = gp.turno_guardia_id
     WHERE g.prestadora_id = p_prestadora AND g.checkin_at IS NOT NULL
  )
  SELECT u.paciente_id, u.ultimo_registro,
         GREATEST(u.ultimo_registro, (SELECT max(l.momento) FROM llegadas l WHERE l.paciente_id = u.paciente_id))
    FROM ultimos u;
$$;

-- Para cada Paciente con historia clínica: la regla de su país que aplica, el hecho y la fecha
-- desde la que corre, cuándo vence, si ya venció y si está congelada.
--
-- Aplican las reglas de la clase «historia_clinica» del país de la Prestadora que están vigentes
-- hoy, la última de cada tramo. Si hay varias, manda la que vence más tarde, y una que no vence
-- nunca —porque conserva, o porque su hecho todavía no pasó, como un fallecimiento sin fecha—
-- manda sobre todas. Un país sin regla no tiene vencimiento: el Paciente no aparece.
CREATE OR REPLACE FUNCTION interno.conservacion_de_historias_clinicas(p_prestadora uuid)
RETURNS TABLE(paciente_id uuid, vencida boolean, vence_el date, regla_id uuid, hecho_de_inicio text,
              inicio date, plazo_meses integer, al_vencer text, fuente text, jurisdiccion text,
              congelada boolean)
LANGUAGE sql
STABLE
SET search_path TO 'public', 'interno'
AS $$
  WITH pr AS (
    SELECT p.id, p.pais, p.zona_horaria, interno.hoy_de_la_prestadora(p.id) AS hoy
      FROM prestadoras p WHERE p.id = p_prestadora
  ), reglas AS (
    SELECT DISTINCT ON (r.tramo) r.*
      FROM reglas_de_conservacion r, pr
     WHERE r.jurisdiccion = pr.pais
       AND r.clase_de_registro = 'historia_clinica'
       AND r.vigencia_desde <= pr.hoy
       AND (r.vigencia_hasta IS NULL OR r.vigencia_hasta >= pr.hoy)
     ORDER BY r.tramo, r.vigencia_desde DESC
  ), hechos AS (
    SELECT h.paciente_id,
           (h.ultimo_registro AT TIME ZONE pr.zona_horaria)::date AS ultimo_registro,
           (h.ultima_atencion AT TIME ZONE pr.zona_horaria)::date AS ultima_atencion,
           pe.fecha_fallecimiento AS fallecimiento
      FROM interno.ultimos_hechos_de_las_historias(p_prestadora) h
      CROSS JOIN pr
      JOIN pacientes pa ON pa.id = h.paciente_id AND pa.prestadora_id = p_prestadora
      JOIN personas pe ON pe.id = pa.persona_id
  ), candidatas AS (
    SELECT h.paciente_id, r.id AS regla_id, r.tramo, r.hecho_de_inicio, r.plazo_meses, r.al_vencer,
           r.fuente, r.jurisdiccion,
           CASE r.hecho_de_inicio
             WHEN 'ultima_atencion' THEN h.ultima_atencion
             WHEN 'ultimo_registro' THEN h.ultimo_registro
             WHEN 'fallecimiento'   THEN h.fallecimiento
           END AS inicio
      FROM hechos h CROSS JOIN reglas r
  ), calculadas AS (
    SELECT c.*,
           CASE WHEN c.al_vencer = 'conservar' OR c.plazo_meses IS NULL OR c.inicio IS NULL THEN NULL
                ELSE (c.inicio + make_interval(months => c.plazo_meses))::date
           END AS vence_el
      FROM candidatas c
  )
  SELECT DISTINCT ON (k.paciente_id)
         k.paciente_id, COALESCE(k.vence_el <= pr.hoy, false), k.vence_el, k.regla_id,
         k.hecho_de_inicio, k.inicio, k.plazo_meses, k.al_vencer, k.fuente, k.jurisdiccion,
         interno.paciente_congelado(p_prestadora, k.paciente_id)
    FROM calculadas k CROSS JOIN pr
   ORDER BY k.paciente_id, k.vence_el DESC NULLS FIRST, k.tramo;
$$;

-- Las historias clínicas vencidas, para la pantalla de la administración. Sólo fechas y la regla
-- que se aplicó: nada del contenido clínico.
CREATE OR REPLACE FUNCTION public.historias_clinicas_vencidas()
RETURNS TABLE(paciente_id uuid, nombre text, hecho_de_inicio text, inicio date, vence_el date,
              plazo_meses integer, fuente text, jurisdiccion text, congelada boolean)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
DECLARE
  v_prest uuid := interno.prestadora_actual();
BEGIN
  IF v_prest IS NULL OR NOT interno.es_admin_prestadora() THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT m.paciente_id, pe.nombre_visible, m.hecho_de_inicio, m.inicio, m.vence_el, m.plazo_meses,
           m.fuente, m.jurisdiccion, m.congelada
      FROM interno.conservacion_de_historias_clinicas(v_prest) m
      JOIN pacientes pa ON pa.id = m.paciente_id AND pa.prestadora_id = v_prest
      JOIN personas pe ON pe.id = pa.persona_id
     WHERE m.vencida
     ORDER BY m.vence_el, pe.nombre_visible;
END;
$$;

-- ===============================================================================================
-- 9. El borrado de una historia clínica vencida
-- ===============================================================================================

-- Cada borrado queda anotado acá, sin nada del contenido. Esta tabla no viaja en los respaldos,
-- que copian sólo los esquemas public y auth, así que restaurar un respaldo no la hace retroceder.
CREATE TABLE interno.borrados_de_historia_clinica (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestadora_id uuid NOT NULL REFERENCES public.prestadoras(id),
  paciente_id   uuid NOT NULL,
  hasta         timestamptz NOT NULL,
  regla_id      uuid REFERENCES public.reglas_de_conservacion(id),
  borrado_por   uuid,
  borrado_el    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX borrados_de_historia_clinica_de_la_prestadora
  ON interno.borrados_de_historia_clinica (prestadora_id, borrado_el);
ALTER TABLE interno.borrados_de_historia_clinica ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON interno.borrados_de_historia_clinica FROM PUBLIC, anon, authenticated;

-- Los archivos de las historias borradas que todavía quedan en los depósitos. El backend los
-- borra con la sesión de la administración y anota cada uno al terminar.
CREATE TABLE public.archivos_por_borrar (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestadora_id uuid NOT NULL REFERENCES public.prestadoras(id),
  paciente_id   uuid NOT NULL,
  deposito      text NOT NULL,
  ruta          text NOT NULL,
  anotado_el    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT un_archivo_una_vez UNIQUE (deposito, ruta),
  CONSTRAINT deposito_de_la_historia_clinica
    CHECK (deposito IN ('reportes-fotos', 'prescripciones-medicacion', 'historia-anterior-pacientes'))
);

ALTER TABLE public.archivos_por_borrar ENABLE ROW LEVEL SECURITY;

CREATE POLICY lo_lee_la_administracion_de_la_prestadora ON public.archivos_por_borrar
  FOR SELECT TO authenticated
  USING (prestadora_id = interno.prestadora_actual() AND interno.es_admin_prestadora());

REVOKE ALL ON public.archivos_por_borrar FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.archivos_por_borrar TO authenticated;

-- En los depósitos, la administración alcanza sólo los archivos anotados para borrar.
CREATE POLICY historia_vencida_la_ve_la_administracion ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id IN ('reportes-fotos', 'prescripciones-medicacion', 'historia-anterior-pacientes')
         AND (storage.foldername(name))[1] = (interno.prestadora_actual())::text
         AND interno.es_admin_prestadora()
         AND EXISTS (SELECT 1 FROM public.archivos_por_borrar a
                      WHERE a.prestadora_id = interno.prestadora_actual()
                        AND a.deposito = objects.bucket_id AND a.ruta = objects.name));

CREATE POLICY historia_vencida_la_borra_la_administracion ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id IN ('reportes-fotos', 'prescripciones-medicacion', 'historia-anterior-pacientes')
         AND (storage.foldername(name))[1] = (interno.prestadora_actual())::text
         AND interno.es_admin_prestadora()
         AND EXISTS (SELECT 1 FROM public.archivos_por_borrar a
                      WHERE a.prestadora_id = interno.prestadora_actual()
                        AND a.deposito = objects.bucket_id AND a.ruta = objects.name));

-- Borra la historia clínica de un Paciente hasta un momento: todo registro clínico suyo escrito
-- hasta entonces, sus versiones y lo que cuelga de ellos. Las versiones de lo que no es clínico,
-- como un domicilio temporal, se quedan. La internación que citan las ausencias
-- de un Servicio no se borra: se vacía. Deja anotados los archivos. Devuelve cuántos renglones
-- tocó. No comprueba nada: la llaman borrar_historia_clinica y reaplicar_borrados_de_historia_clinica.
CREATE OR REPLACE FUNCTION interno.vaciar_historia_clinica(p_prestadora uuid, p_paciente uuid, p_hasta timestamptz)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
DECLARE
  v_reportes     uuid[];
  v_indicaciones uuid[];
  v_ids          uuid[] := '{}';
  v_parte        uuid[];
  v_vaciadas     integer;
BEGIN
  INSERT INTO interno.borrados_en_curso (prestadora_id, paciente_id, txid)
  VALUES (p_prestadora, p_paciente, txid_current());

  SELECT COALESCE(array_agg(r.id), '{}') INTO v_reportes
    FROM reportes r
   WHERE r.prestadora_id = p_prestadora AND r.paciente_id = p_paciente AND r.created_at <= p_hasta;

  SELECT COALESCE(array_agg(i.id), '{}') INTO v_indicaciones
    FROM indicaciones_medicacion i
   WHERE i.prestadora_id = p_prestadora AND i.paciente_id = p_paciente
     AND COALESCE(i.created_at, i.updated_at, '-infinity') <= p_hasta;

  INSERT INTO archivos_por_borrar (prestadora_id, paciente_id, deposito, ruta)
  SELECT p_prestadora, p_paciente, x.deposito, x.ruta FROM (
    SELECT 'reportes-fotos' AS deposito, r.foto_url AS ruta FROM reportes r
     WHERE r.id = ANY (v_reportes) AND r.foto_url IS NOT NULL
    UNION
    SELECT 'prescripciones-medicacion', i.prescripcion_archivo_url FROM indicaciones_medicacion i
     WHERE i.id = ANY (v_indicaciones) AND i.prescripcion_archivo_url IS NOT NULL
    UNION
    SELECT 'prescripciones-medicacion', c.archivo_firmado_url FROM consentimientos_medicacion c
     WHERE c.indicacion_id = ANY (v_indicaciones) AND c.archivo_firmado_url IS NOT NULL
    UNION
    SELECT 'historia-anterior-pacientes', h.documento_ruta FROM historia_anterior_del_paciente h
     WHERE h.prestadora_id = p_prestadora AND h.paciente_id = p_paciente
       AND h.created_at <= p_hasta AND h.documento_ruta IS NOT NULL
  ) x
  ON CONFLICT ON CONSTRAINT un_archivo_una_vez DO NOTHING;

  WITH d AS (DELETE FROM aclaraciones_reporte a WHERE a.reporte_id = ANY (v_reportes) RETURNING a.id)
  SELECT array_agg(d.id) INTO v_parte FROM d;
  v_ids := v_ids || COALESCE(v_parte, '{}');

  WITH d AS (DELETE FROM reportes r WHERE r.id = ANY (v_reportes) RETURNING r.id)
  SELECT array_agg(d.id) INTO v_parte FROM d;
  v_ids := v_ids || COALESCE(v_parte, '{}');

  WITH d AS (DELETE FROM consentimientos_medicacion c WHERE c.indicacion_id = ANY (v_indicaciones) RETURNING c.id)
  SELECT array_agg(d.id) INTO v_parte FROM d;
  v_ids := v_ids || COALESCE(v_parte, '{}');

  WITH d AS (DELETE FROM indicaciones_medicacion i WHERE i.id = ANY (v_indicaciones) RETURNING i.id)
  SELECT array_agg(d.id) INTO v_parte FROM d;
  v_ids := v_ids || COALESCE(v_parte, '{}');

  WITH d AS (DELETE FROM alertas a
              WHERE a.prestadora_id = p_prestadora AND a.paciente_id = p_paciente AND a.created_at <= p_hasta
             RETURNING a.id)
  SELECT array_agg(d.id) INTO v_parte FROM d;
  v_ids := v_ids || COALESCE(v_parte, '{}');

  WITH d AS (DELETE FROM cargas_sujetas_a_aprobacion c
              WHERE c.prestadora_id = p_prestadora AND c.paciente_id = p_paciente AND c.cargado_en <= p_hasta
             RETURNING c.id)
  SELECT array_agg(d.id) INTO v_parte FROM d;
  v_ids := v_ids || COALESCE(v_parte, '{}');

  WITH d AS (DELETE FROM historia_anterior_del_paciente h
              WHERE h.prestadora_id = p_prestadora AND h.paciente_id = p_paciente AND h.created_at <= p_hasta
             RETURNING h.id)
  SELECT array_agg(d.id) INTO v_parte FROM d;
  v_ids := v_ids || COALESCE(v_parte, '{}');

  WITH d AS (DELETE FROM informacion_de_salud_del_paciente s
              WHERE s.prestadora_id = p_prestadora AND s.paciente_id = p_paciente AND s.created_at <= p_hasta
             RETURNING s.id)
  SELECT array_agg(d.id) INTO v_parte FROM d;
  v_ids := v_ids || COALESCE(v_parte, '{}');

  WITH d AS (DELETE FROM informes_obra_social o
              WHERE o.prestadora_id = p_prestadora AND o.paciente_id = p_paciente AND o.created_at <= p_hasta
             RETURNING o.id)
  SELECT array_agg(d.id) INTO v_parte FROM d;
  v_ids := v_ids || COALESCE(v_parte, '{}');

  WITH d AS (DELETE FROM rangos_referencia_vitales v
              WHERE v.prestadora_id = p_prestadora AND v.paciente_id = p_paciente
                AND COALESCE(v.created_at, v.updated_at, '-infinity') <= p_hasta
             RETURNING v.id)
  SELECT array_agg(d.id) INTO v_parte FROM d;
  v_ids := v_ids || COALESCE(v_parte, '{}');

  -- La internación que citan las ausencias de un Servicio o un domicilio temporal se vacía; las
  -- demás se borran.
  UPDATE hospitalizaciones_paciente h
     SET institucion = '', motivo = NULL
   WHERE h.prestadora_id = p_prestadora AND h.paciente_id = p_paciente AND h.created_at <= p_hasta
     AND NOT (h.institucion = '' AND h.motivo IS NULL)
     AND (EXISTS (SELECT 1 FROM interrupciones_de_cobertura i WHERE i.hospitalizacion_id = h.id)
          OR EXISTS (SELECT 1 FROM domicilios_temporales_paciente t WHERE t.hospitalizacion_id = h.id));
  GET DIAGNOSTICS v_vaciadas = ROW_COUNT;

  WITH d AS (DELETE FROM hospitalizaciones_paciente h
              WHERE h.prestadora_id = p_prestadora AND h.paciente_id = p_paciente AND h.created_at <= p_hasta
                AND NOT EXISTS (SELECT 1 FROM interrupciones_de_cobertura i WHERE i.hospitalizacion_id = h.id)
                AND NOT EXISTS (SELECT 1 FROM domicilios_temporales_paciente t WHERE t.hospitalizacion_id = h.id)
             RETURNING h.id)
  SELECT array_agg(d.id) INTO v_parte FROM d;
  v_ids := v_ids || COALESCE(v_parte, '{}');

  WITH d AS (DELETE FROM emergencias_turno_guardia e
              USING turnos_guardia g
              WHERE g.id = e.turno_guardia_id AND g.paciente_id = p_paciente
                AND e.prestadora_id = p_prestadora AND e.reportado_at <= p_hasta
             RETURNING e.id)
  SELECT array_agg(d.id) INTO v_parte FROM d;
  v_ids := v_ids || COALESCE(v_parte, '{}');

  WITH d AS (DELETE FROM versiones_registro_clinico v
              WHERE v.prestadora_id = p_prestadora
                AND v.tabla = ANY (interno.tablas_de_salud() || 'consentimientos_medicacion'::text)
                AND ((v.paciente_id = p_paciente AND v.momento <= p_hasta) OR v.registro_id = ANY (v_ids))
             RETURNING v.id)
  SELECT array_agg(d.id) INTO v_parte FROM d;

  DELETE FROM interno.borrados_en_curso WHERE txid = txid_current() AND paciente_id = p_paciente;

  RETURN cardinality(v_ids) + COALESCE(cardinality(v_parte), 0) + v_vaciadas;
END;
$$;

REVOKE ALL ON FUNCTION interno.vaciar_historia_clinica(uuid, uuid, timestamptz) FROM PUBLIC, anon, authenticated;

-- El borrado desde el Panel. Sólo la administración de la Prestadora, sólo una historia vencida y
-- no congelada. Queda anotado y en el registro de actividad. Devuelve los archivos que falta borrar
-- de los depósitos.
CREATE OR REPLACE FUNCTION public.borrar_historia_clinica(p_paciente uuid)
RETURNS TABLE(deposito text, ruta text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
DECLARE
  v_prest    uuid := interno.prestadora_actual();
  v          record;
  v_cuantos  integer;
BEGIN
  IF v_prest IS NULL OR NOT interno.es_admin_prestadora() THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pacientes WHERE id = p_paciente AND prestadora_id = v_prest) THEN
    RAISE EXCEPTION 'paciente_no_encontrado' USING ERRCODE = 'P0002';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('historia_clinica:' || p_paciente::text, 0));

  SELECT * INTO v FROM interno.conservacion_de_historias_clinicas(v_prest) m WHERE m.paciente_id = p_paciente;
  IF v.paciente_id IS NULL OR NOT v.vencida THEN
    RAISE EXCEPTION 'historia_no_vencida' USING ERRCODE = '55000';
  END IF;
  IF v.congelada THEN
    RAISE EXCEPTION 'historia_congelada' USING ERRCODE = '55000';
  END IF;

  v_cuantos := interno.vaciar_historia_clinica(v_prest, p_paciente, now());

  INSERT INTO interno.borrados_de_historia_clinica (prestadora_id, paciente_id, hasta, regla_id, borrado_por)
  VALUES (v_prest, p_paciente, now(), v.regla_id, auth.uid());

  INSERT INTO registro_actividad (prestadora_id, usuario_id, accion, tabla_afectada, registro_id, detalle)
  VALUES (v_prest, auth.uid(), 'borrado_de_historia_clinica', 'pacientes', p_paciente,
          jsonb_build_object('renglones', v_cuantos));

  RETURN QUERY
    SELECT a.deposito, a.ruta FROM archivos_por_borrar a
     WHERE a.prestadora_id = v_prest
     ORDER BY a.anotado_el;
END;
$$;

-- Anota los archivos que el backend ya borró del depósito. Sólo saca los que de verdad ya no están.
CREATE OR REPLACE FUNCTION public.anotar_archivos_borrados(p_deposito text, p_rutas text[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
DECLARE
  v_prest   uuid := interno.prestadora_actual();
  v_cuantos integer;
BEGIN
  IF v_prest IS NULL OR NOT interno.es_admin_prestadora() THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;
  DELETE FROM archivos_por_borrar a
   WHERE a.prestadora_id = v_prest
     AND a.deposito = p_deposito
     AND a.ruta = ANY (p_rutas)
     AND NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = a.deposito AND o.name = a.ruta);
  GET DIAGNOSTICS v_cuantos = ROW_COUNT;
  RETURN v_cuantos;
END;
$$;

-- Después de restaurar un respaldo: vuelve a borrar, Prestadora por Prestadora, todo lo que se
-- había borrado y el respaldo trajo de vuelta. Cada historia, hasta el momento en que se borró:
-- lo que se escribió después es historia nueva y se queda. La corre quien restaura, con la base
-- ya cargada. Devuelve cuántos renglones volvió a borrar.
CREATE OR REPLACE FUNCTION interno.reaplicar_borrados_de_historia_clinica(p_prestadora uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
DECLARE
  b         record;
  v_cuantos integer := 0;
BEGIN
  FOR b IN
    SELECT d.paciente_id, max(d.hasta) AS hasta
      FROM interno.borrados_de_historia_clinica d
     WHERE d.prestadora_id = p_prestadora
     GROUP BY d.paciente_id
  LOOP
    v_cuantos := v_cuantos + interno.vaciar_historia_clinica(p_prestadora, b.paciente_id, b.hasta);
  END LOOP;
  RETURN v_cuantos;
END;
$$;

REVOKE ALL ON FUNCTION interno.reaplicar_borrados_de_historia_clinica(uuid) FROM PUBLIC, anon, authenticated;

-- ===============================================================================================
-- 10. El aviso diario a la administración
-- ===============================================================================================

-- Cuántas historias vencidas y sin congelar hay, si alguna entró en la lista después del último
-- aviso: porque venció, o porque se levantó o terminó su congelamiento. Si no, cero.
CREATE OR REPLACE FUNCTION interno.aviso_de_historias_clinicas_vencidas_pendiente(p_prestadora uuid)
RETURNS integer
LANGUAGE sql
STABLE
SET search_path TO 'public', 'interno'
AS $$
  WITH vencidas AS (
    SELECT m.paciente_id, m.vence_el
      FROM interno.conservacion_de_historias_clinicas(p_prestadora) m
     WHERE m.vencida AND NOT m.congelada
  ), entrada AS (
    SELECT v.paciente_id,
           GREATEST(v.vence_el,
                    (SELECT max(COALESCE((c.levantado_el AT TIME ZONE p.zona_horaria)::date, c.hasta + 1))
                       FROM congelamientos_por_reclamo c
                      WHERE c.prestadora_id = p_prestadora AND c.paciente_id = v.paciente_id)) AS entro_el
      FROM vencidas v, prestadoras p
     WHERE p.id = p_prestadora
  ), ultimo AS (
    SELECT (max(r.created_at) AT TIME ZONE p.zona_horaria)::date AS dia
      FROM registro_actividad r, prestadoras p
     WHERE p.id = p_prestadora
       AND r.prestadora_id = p_prestadora
       AND r.accion = 'aviso_de_historias_clinicas_vencidas'
     GROUP BY p.zona_horaria
  )
  SELECT CASE
           WHEN EXISTS (SELECT 1 FROM entrada e
                         WHERE NOT EXISTS (SELECT 1 FROM ultimo)
                            OR e.entro_el > (SELECT u.dia FROM ultimo u))
           THEN (SELECT count(*) FROM vencidas)::integer
           ELSE 0
         END;
$$;

CREATE OR REPLACE FUNCTION public.aviso_de_historias_clinicas_vencidas_pendiente()
RETURNS integer
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
DECLARE
  v_prest uuid := interno.prestadora_actual();
BEGIN
  IF v_prest IS NULL OR COALESCE(auth.jwt() ->> 'role', '') <> 'trabajo_sin_persona' THEN
    RAISE EXCEPTION 'sin_permiso_para_avisar_las_historias_clinicas_vencidas' USING ERRCODE = '42501';
  END IF;
  RETURN interno.aviso_de_historias_clinicas_vencidas_pendiente(v_prest);
END;
$$;

CREATE OR REPLACE FUNCTION public.anotar_aviso_de_historias_clinicas_vencidas(p_cantidad integer)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
DECLARE
  v_prest uuid := interno.prestadora_actual();
BEGIN
  IF v_prest IS NULL OR COALESCE(auth.jwt() ->> 'role', '') <> 'trabajo_sin_persona' THEN
    RAISE EXCEPTION 'sin_permiso_para_avisar_las_historias_clinicas_vencidas' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('aviso_de_historias_clinicas:' || v_prest::text, 0));

  IF interno.aviso_de_historias_clinicas_vencidas_pendiente(v_prest) = 0 THEN
    RETURN false;
  END IF;

  INSERT INTO registro_actividad (prestadora_id, usuario_id, accion, tabla_afectada, registro_id, detalle)
  VALUES (v_prest, NULL, 'aviso_de_historias_clinicas_vencidas', 'pacientes', NULL,
          jsonb_build_object('cantidad', p_cantidad));
  RETURN true;
END;
$$;

-- El correo, en los tres idiomas.
INSERT INTO public.mensajes_del_sistema (clave, i18n, admite_texto_propio, activo) VALUES
  ('historias_clinicas_vencidas.asunto', '{"es-AR": "Historias clínicas vencidas: {{cantidad}}", "en": "Expired medical records: {{cantidad}}", "pt-BR": "Prontuários vencidos: {{cantidad}}"}'::jsonb, true, true),
  ('historias_clinicas_vencidas.texto', '{"es-AR": "Hay {{cantidad}} historias clínicas que cumplieron el plazo de conservación de su país. Revíselas en el Panel, en Conservación de datos. Ninguna se borra sin su confirmación.", "en": "{{cantidad}} medical records have reached the retention period of their country. Review them in the Panel, under Data retention. None is deleted without your confirmation.", "pt-BR": "Há {{cantidad}} prontuários que cumpriram o prazo de conservação do seu país. Revise-os no Painel, em Conservação de dados. Nenhum é excluído sem a sua confirmação."}'::jsonb, true, true);

-- ===============================================================================================
-- 11. Permisos de las funciones
-- ===============================================================================================

REVOKE ALL ON FUNCTION public.historias_clinicas_vencidas() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.borrar_historia_clinica(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.anotar_archivos_borrados(text, text[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.congelar_por_reclamo(uuid, text, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.levantar_congelamiento(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.congelamientos_vigentes() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.historias_clinicas_vencidas() TO authenticated;
GRANT EXECUTE ON FUNCTION public.borrar_historia_clinica(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.anotar_archivos_borrados(text, text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.congelar_por_reclamo(uuid, text, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.levantar_congelamiento(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.congelamientos_vigentes() TO authenticated;

REVOKE ALL ON FUNCTION public.aviso_de_historias_clinicas_vencidas_pendiente() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.anotar_aviso_de_historias_clinicas_vencidas(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.aviso_de_historias_clinicas_vencidas_pendiente() TO trabajo_sin_persona;
GRANT EXECUTE ON FUNCTION public.anotar_aviso_de_historias_clinicas_vencidas(integer) TO trabajo_sin_persona;

-- borrar_consultas_a_hce_vencidas se reemplazó: conserva los permisos que tenía.
REVOKE ALL ON FUNCTION public.borrar_consultas_a_hce_vencidas() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.borrar_consultas_a_hce_vencidas() TO trabajo_sin_persona;

NOTIFY pgrst, 'reload schema';
