-- El pago a los Asistentes pasa a ser una pieza aparte, con sus propias tablas.
--
-- La pieza calcula y guarda lo que se le paga a cada Asistente. Todo lo que decide cómo se paga
-- tiene que vivir en tablas de la pieza, para que se pueda sacar del producto sin arrastrar tablas
-- de Careonys. Hoy había tres datos del pago guardados en tablas de Careonys, y uno de Careonys
-- guardado en una tabla de la pieza. Esta migración los pone a cada uno en su lugar:
--
--   1. Las dos reglas de las suplencias (descontar al titular que faltó y pagarle un adicional al
--      suplente) estaban en la configuración de la escalada. Pasan a la configuración del pago.
--   2. Cada cuánto cobra un Asistente que cobra distinto que el resto estaba en su Legajo. Pasa a
--      una tabla de la pieza, una fila por Asistente.
--   3. El ajuste por índice del valor del Legajo estaba adentro de la regla del pago. El valor del
--      Legajo es de Careonys, así que el ajuste pasa a una tabla de Careonys.
--
-- Cada dato se copia con todo lo que tiene cada Prestadora y después se borra de donde estaba.
-- Ningún importe ni ningún período cambia.


-- 1. Las reglas de las suplencias, en la configuración del pago ---------------------------------

ALTER TABLE public.configuracion_pago_asistentes
  ADD COLUMN penalizar_titular_activa   boolean NOT NULL DEFAULT false,
  ADD COLUMN penalizar_titular_modo     text NULL,
  ADD COLUMN penalizar_titular_valor    numeric(14,2) NULL,
  ADD COLUMN penalizar_titular_moneda   public.moneda_iso NULL,
  ADD COLUMN compensar_suplente_activa  boolean NOT NULL DEFAULT false,
  ADD COLUMN compensar_suplente_modo    text NULL,
  ADD COLUMN compensar_suplente_valor   numeric(14,2) NULL,
  ADD COLUMN compensar_suplente_moneda  public.moneda_iso NULL;

ALTER TABLE public.configuracion_pago_asistentes
  ADD CONSTRAINT pago_penalizar_titular_modo_conocido
    CHECK (penalizar_titular_modo IN ('suma_fija', 'porcentaje')),
  ADD CONSTRAINT pago_penalizar_titular_valor_razonable
    CHECK (penalizar_titular_valor >= 0
           AND (penalizar_titular_modo IS DISTINCT FROM 'porcentaje' OR penalizar_titular_valor <= 100)),
  ADD CONSTRAINT pago_penalizar_titular_encendida_completa
    CHECK (NOT penalizar_titular_activa
           OR (penalizar_titular_modo IS NOT NULL AND penalizar_titular_valor IS NOT NULL)),
  ADD CONSTRAINT pago_penalizar_titular_suma_fija_con_moneda
    CHECK (penalizar_titular_modo IS DISTINCT FROM 'suma_fija' OR penalizar_titular_moneda IS NOT NULL),
  ADD CONSTRAINT pago_compensar_suplente_modo_conocido
    CHECK (compensar_suplente_modo IN ('suma_fija', 'porcentaje')),
  ADD CONSTRAINT pago_compensar_suplente_valor_razonable
    CHECK (compensar_suplente_valor >= 0
           AND (compensar_suplente_modo IS DISTINCT FROM 'porcentaje' OR compensar_suplente_valor <= 100)),
  ADD CONSTRAINT pago_compensar_suplente_encendida_completa
    CHECK (NOT compensar_suplente_activa
           OR (compensar_suplente_modo IS NOT NULL AND compensar_suplente_valor IS NOT NULL)),
  ADD CONSTRAINT pago_compensar_suplente_suma_fija_con_moneda
    CHECK (compensar_suplente_modo IS DISTINCT FROM 'suma_fija' OR compensar_suplente_moneda IS NOT NULL);

-- Se copia lo de cada Prestadora. Si todavía no tenía fila del pago, se le crea con la regla y la
-- frecuencia de fábrica, que es lo que ya regía para ella.
INSERT INTO public.configuracion_pago_asistentes (
  prestadora_id,
  penalizar_titular_activa, penalizar_titular_modo, penalizar_titular_valor, penalizar_titular_moneda,
  compensar_suplente_activa, compensar_suplente_modo, compensar_suplente_valor, compensar_suplente_moneda)
SELECT e.prestadora_id,
       e.penalizar_titular_activa, e.penalizar_titular_modo, e.penalizar_titular_valor, e.penalizar_titular_moneda,
       e.compensar_suplente_activa, e.compensar_suplente_modo, e.compensar_suplente_valor, e.compensar_suplente_moneda
  FROM public.configuracion_escalada_coordinador e
 WHERE e.penalizar_titular_activa OR e.penalizar_titular_modo IS NOT NULL OR e.penalizar_titular_valor IS NOT NULL
    OR e.compensar_suplente_activa OR e.compensar_suplente_modo IS NOT NULL OR e.compensar_suplente_valor IS NOT NULL
ON CONFLICT (prestadora_id) DO UPDATE SET
  penalizar_titular_activa  = EXCLUDED.penalizar_titular_activa,
  penalizar_titular_modo    = EXCLUDED.penalizar_titular_modo,
  penalizar_titular_valor   = EXCLUDED.penalizar_titular_valor,
  penalizar_titular_moneda  = EXCLUDED.penalizar_titular_moneda,
  compensar_suplente_activa = EXCLUDED.compensar_suplente_activa,
  compensar_suplente_modo   = EXCLUDED.compensar_suplente_modo,
  compensar_suplente_valor  = EXCLUDED.compensar_suplente_valor,
  compensar_suplente_moneda = EXCLUDED.compensar_suplente_moneda;

-- La moneda de la suma fija se sigue completando sola con la de la Prestadora, ahora sobre la
-- configuración del pago.
DROP TRIGGER completar_moneda_de_la_suplencia ON public.configuracion_escalada_coordinador;

CREATE TRIGGER completar_moneda_de_la_suplencia
  BEFORE INSERT OR UPDATE ON public.configuracion_pago_asistentes
  FOR EACH ROW EXECUTE FUNCTION interno.completar_moneda_de_la_suplencia();

ALTER TABLE public.configuracion_escalada_coordinador
  DROP COLUMN penalizar_titular_activa,
  DROP COLUMN penalizar_titular_modo,
  DROP COLUMN penalizar_titular_valor,
  DROP COLUMN penalizar_titular_moneda,
  DROP COLUMN compensar_suplente_activa,
  DROP COLUMN compensar_suplente_modo,
  DROP COLUMN compensar_suplente_valor,
  DROP COLUMN compensar_suplente_moneda;

-- Las tareas programadas guardan esta configuración con el trabajo de la Prestadora.
GRANT SELECT, INSERT, UPDATE ON public.configuracion_pago_asistentes TO trabajo_sin_persona;


-- 2. Cada cuánto cobra un Asistente que cobra distinto que el resto ----------------------------

CREATE TABLE public.frecuencia_pago_asistente (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestadora_id    uuid NOT NULL REFERENCES public.prestadoras(id) ON DELETE CASCADE,
  asistente_id     uuid NOT NULL REFERENCES public.asistentes(id) ON DELETE CASCADE,
  frecuencia_pago  jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT frecuencia_pago_asistente_una_por_asistente UNIQUE (asistente_id),
  CONSTRAINT frecuencia_pago_asistente_es_objeto CHECK (jsonb_typeof(frecuencia_pago) = 'object')
);

CREATE INDEX frecuencia_pago_asistente_por_prestadora ON public.frecuencia_pago_asistente (prestadora_id);

CREATE TRIGGER trg_auditoria_acceso
  AFTER INSERT OR UPDATE OR DELETE ON public.frecuencia_pago_asistente
  FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria_de_acceso_mutacion();

ALTER TABLE public.frecuencia_pago_asistente ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.frecuencia_pago_asistente FORCE ROW LEVEL SECURITY;

-- Las mismas puertas que el valor del Legajo: lee quien tiene el permiso de ver los pagos, sobre
-- los Asistentes que la base le deja ver; escribe sólo la administración.
CREATE POLICY lee_frecuencia_pago_quien_tiene_el_permiso ON public.frecuencia_pago_asistente
  FOR SELECT TO authenticated
  USING (prestadora_id = interno.prestadora_actual()
         AND interno.tiene_permiso('ver_pagos_asistente')
         AND EXISTS (SELECT 1 FROM public.asistentes a WHERE a.id = frecuencia_pago_asistente.asistente_id));

CREATE POLICY carga_frecuencia_pago_solo_la_administracion ON public.frecuencia_pago_asistente
  FOR INSERT TO authenticated
  WITH CHECK (prestadora_id = interno.prestadora_actual()
              AND (interno.es_superadmin() OR interno.es_admin_prestadora()));

CREATE POLICY edita_frecuencia_pago_solo_la_administracion ON public.frecuencia_pago_asistente
  FOR UPDATE TO authenticated
  USING (prestadora_id = interno.prestadora_actual()
         AND (interno.es_superadmin() OR interno.es_admin_prestadora()))
  WITH CHECK (prestadora_id = interno.prestadora_actual()
              AND (interno.es_superadmin() OR interno.es_admin_prestadora()));

CREATE POLICY borra_frecuencia_pago_solo_la_administracion ON public.frecuencia_pago_asistente
  FOR DELETE TO authenticated
  USING (prestadora_id = interno.prestadora_actual()
         AND (interno.es_superadmin() OR interno.es_admin_prestadora()));

CREATE POLICY trabajo_sin_persona_de_esta_prestadora ON public.frecuencia_pago_asistente
  FOR ALL TO trabajo_sin_persona
  USING (prestadora_id = interno.prestadora_actual())
  WITH CHECK (prestadora_id = interno.prestadora_actual());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.frecuencia_pago_asistente TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.frecuencia_pago_asistente TO trabajo_sin_persona;

-- Se copian sólo los Asistentes que tienen una frecuencia propia: los demás cobran con la de la
-- Prestadora, y eso es no tener fila.
INSERT INTO public.frecuencia_pago_asistente (prestadora_id, asistente_id, frecuencia_pago)
SELECT r.prestadora_id, r.asistente_id, r.frecuencia_pago
  FROM public.remuneraciones_asistente r
 WHERE r.frecuencia_pago <> '{}'::jsonb;

ALTER TABLE public.remuneraciones_asistente DROP COLUMN frecuencia_pago;


-- 3. El ajuste por índice del valor del Legajo, en una tabla de Careonys ------------------------

CREATE TABLE public.configuracion_ajuste_del_legajo (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestadora_id  uuid NOT NULL REFERENCES public.prestadoras(id) ON DELETE CASCADE,
  condiciones    jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT configuracion_ajuste_del_legajo_una_por_prestadora UNIQUE (prestadora_id),
  CONSTRAINT configuracion_ajuste_del_legajo_es_objeto CHECK (jsonb_typeof(condiciones) = 'object')
);

ALTER TABLE public.configuracion_ajuste_del_legajo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.configuracion_ajuste_del_legajo FORCE ROW LEVEL SECURITY;

CREATE POLICY panel_lee_configuracion_ajuste_del_legajo ON public.configuracion_ajuste_del_legajo
  FOR SELECT TO authenticated
  USING (prestadora_id = interno.prestadora_actual() AND interno.es_personal_de_la_prestadora());

CREATE POLICY carga_configuracion_ajuste_solo_la_administracion ON public.configuracion_ajuste_del_legajo
  FOR INSERT TO authenticated
  WITH CHECK (prestadora_id = interno.prestadora_actual()
              AND (interno.es_superadmin() OR interno.es_admin_prestadora()));

CREATE POLICY edita_configuracion_ajuste_solo_la_administracion ON public.configuracion_ajuste_del_legajo
  FOR UPDATE TO authenticated
  USING (prestadora_id = interno.prestadora_actual()
         AND (interno.es_superadmin() OR interno.es_admin_prestadora()))
  WITH CHECK (prestadora_id = interno.prestadora_actual()
              AND (interno.es_superadmin() OR interno.es_admin_prestadora()));

CREATE POLICY trabajo_sin_persona_de_esta_prestadora ON public.configuracion_ajuste_del_legajo
  FOR ALL TO trabajo_sin_persona
  USING (prestadora_id = interno.prestadora_actual())
  WITH CHECK (prestadora_id = interno.prestadora_actual());

GRANT SELECT, INSERT, UPDATE ON public.configuracion_ajuste_del_legajo TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.configuracion_ajuste_del_legajo TO trabajo_sin_persona;

INSERT INTO public.configuracion_ajuste_del_legajo (prestadora_id, condiciones)
SELECT c.prestadora_id,
       jsonb_strip_nulls(jsonb_build_object(
         'indice_de_actualizacion', c.regla -> 'indice_de_actualizacion',
         'meses_entre_actualizaciones', c.regla -> 'meses_entre_actualizaciones',
         'ajuste_por_indice', c.regla -> 'ajuste_por_indice'))
  FROM public.configuracion_pago_asistentes c
 WHERE c.regla ?| ARRAY['indice_de_actualizacion', 'meses_entre_actualizaciones', 'ajuste_por_indice'];

UPDATE public.configuracion_pago_asistentes
   SET regla = regla - 'indice_de_actualizacion' - 'meses_entre_actualizaciones' - 'ajuste_por_indice'
 WHERE regla ?| ARRAY['indice_de_actualizacion', 'meses_entre_actualizaciones', 'ajuste_por_indice'];

-- El ajuste diario lee las condiciones de su tabla nueva. Lo demás de la función queda igual.
CREATE OR REPLACE FUNCTION public.ajustar_valores_del_legajo_por_indice()
 RETURNS TABLE(aplicados integer, propuestos integer, sin_efecto integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_prest      uuid := interno.prestadora_actual();
  v_regla      jsonb;
  v_indice     text;
  v_meses      integer;
  v_ajuste     text;
  v_hoy        date;
  v            record;
  v_ancla      date;
  v_rige       date;
  v_base       date;
  v_nuevo      date;
  v_factor     numeric;
  v_hora       numeric;
  v_turno      numeric;
  v_semana     numeric;
  v_mes        numeric;
  v_extra      numeric;
  v_suplencia  numeric;
  v_propuesta  uuid;
BEGIN
  IF v_prest IS NULL OR coalesce(auth.jwt() ->> 'role', '') <> 'trabajo_sin_persona' THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;

  -- Dos corridas a la vez para la misma Prestadora harían el mismo ajuste dos veces.
  PERFORM pg_advisory_xact_lock(hashtextextended('ajuste_del_legajo:' || v_prest::text, 0));

  aplicados := 0;
  propuestos := 0;
  sin_efecto := 0;
  v_hoy := interno.hoy_de_la_prestadora(v_prest);

  SELECT c.condiciones INTO v_regla FROM public.configuracion_ajuste_del_legajo c
   WHERE c.prestadora_id = v_prest;

  SELECT x.indice, x.meses, x.ajuste INTO v_indice, v_meses, v_ajuste
    FROM interno.condiciones_del_ajuste_por_indice(coalesce(v_regla, '{}'::jsonb), NULL, NULL, NULL) x;

  -- Las pendientes que ya no corresponden: cambió el valor del Legajo o el índice.
  WITH vencidas AS (
    UPDATE public.propuestas_de_ajuste_del_legajo pr
       SET estado = 'sin_efecto'
     WHERE pr.prestadora_id = v_prest
       AND pr.estado = 'pendiente'
       AND (pr.indice IS DISTINCT FROM v_indice
            OR NOT EXISTS (
              SELECT 1 FROM public.remuneraciones_asistente r
               WHERE r.asistente_id = pr.asistente_id
                 AND r.prestadora_id = v_prest
                 AND r.rige_desde = pr.valor_rige_desde
                 AND r.moneda::text = pr.moneda
                 AND r.unidad_medicion = pr.unidad_medicion
                 AND r.valor_hora IS NOT DISTINCT FROM pr.valor_hora_actual
                 AND r.valor_turno_guardia IS NOT DISTINCT FROM pr.valor_turno_guardia_actual
                 AND r.valor_semana IS NOT DISTINCT FROM pr.valor_semana_actual
                 AND r.valor_mes IS NOT DISTINCT FROM pr.valor_mes_actual
                 AND r.valor_hora_extra IS NOT DISTINCT FROM pr.valor_hora_extra_actual
                 AND r.valor_suplencia IS NOT DISTINCT FROM pr.valor_suplencia_actual))
    RETURNING pr.id
  )
  SELECT count(*) INTO sin_efecto FROM vencidas;

  IF v_indice IS NULL THEN
    RETURN NEXT;
    RETURN;
  END IF;

  FOR v IN
    SELECT r.asistente_id, r.valor_hora, r.valor_turno_guardia, r.valor_semana, r.valor_mes, r.valor_hora_extra,
           r.valor_suplencia, r.moneda::text AS moneda, r.unidad_medicion, r.rige_desde
      FROM public.remuneraciones_asistente r
      JOIN public.asistentes a ON a.id = r.asistente_id AND a.prestadora_id = r.prestadora_id
     WHERE r.prestadora_id = v_prest
       AND a.estado <> 'cesado'
       AND r.rige_desde <= v_hoy
       AND greatest(coalesce(r.valor_hora, 0), coalesce(r.valor_turno_guardia, 0),
                    coalesce(r.valor_semana, 0), coalesce(r.valor_mes, 0), coalesce(r.valor_hora_extra, 0),
                    coalesce(r.valor_suplencia, 0)) > 0
       AND NOT EXISTS (SELECT 1 FROM public.propuestas_de_ajuste_del_legajo pr
                        WHERE pr.asistente_id = r.asistente_id AND pr.estado = 'pendiente')
     ORDER BY r.asistente_id
  LOOP
    SELECT greatest(date_trunc('month', v.rige_desde)::date, max(pr.rige_desde))
      INTO v_ancla
      FROM public.propuestas_de_ajuste_del_legajo pr
     WHERE pr.asistente_id = v.asistente_id
       AND pr.valor_rige_desde = v.rige_desde
       AND pr.estado = 'rechazada';

    v_rige := (v_ancla + make_interval(months => v_meses))::date;
    CONTINUE WHEN v_hoy < v_rige;

    v_base := (date_trunc('month', v.rige_desde) - interval '1 month')::date;
    v_nuevo := (v_rige - interval '1 month')::date;

    v_factor := interno.valor_del_indice_de_la_prestadora(v_prest, v_indice, v_nuevo)
              / NULLIF(interno.valor_del_indice_de_la_prestadora(v_prest, v_indice, v_base), 0);
    CONTINUE WHEN v_factor IS NULL;

    v_hora := round(v.valor_hora * v_factor, 2);
    v_turno := round(v.valor_turno_guardia * v_factor, 2);
    v_semana := round(v.valor_semana * v_factor, 2);
    v_mes := round(v.valor_mes * v_factor, 2);
    v_extra := round(v.valor_hora_extra * v_factor, 2);
    v_suplencia := round(v.valor_suplencia * v_factor, 2);
    CONTINUE WHEN (v_hora, v_turno, v_semana, v_mes, v_extra, v_suplencia) IS NOT DISTINCT FROM
                  (v.valor_hora, v.valor_turno_guardia, v.valor_semana, v.valor_mes, v.valor_hora_extra, v.valor_suplencia);

    -- Ya hubo un ajuste para ese mes sobre este valor (rechazado, por ejemplo): no se vuelve a proponer.
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.propuestas_de_ajuste_del_legajo pr
                           WHERE pr.asistente_id = v.asistente_id
                             AND pr.valor_rige_desde = v.rige_desde
                             AND pr.rige_desde = v_rige
                             AND pr.estado <> 'sin_efecto');

    INSERT INTO public.propuestas_de_ajuste_del_legajo (
      prestadora_id, asistente_id, indice, periodo_base, periodo_nuevo, factor, valor_rige_desde,
      rige_desde, moneda, unidad_medicion,
      valor_hora_actual, valor_hora_propuesto, valor_turno_guardia_actual, valor_turno_guardia_propuesto,
      valor_semana_actual, valor_semana_propuesto, valor_mes_actual, valor_mes_propuesto,
      valor_hora_extra_actual, valor_hora_extra_propuesto, valor_suplencia_actual, valor_suplencia_propuesto,
      estado)
    VALUES (v_prest, v.asistente_id, v_indice, v_base, v_nuevo, v_factor, v.rige_desde,
            v_rige, v.moneda, v.unidad_medicion,
            v.valor_hora, v_hora, v.valor_turno_guardia, v_turno,
            v.valor_semana, v_semana, v.valor_mes, v_mes,
            v.valor_hora_extra, v_extra, v.valor_suplencia, v_suplencia,
            CASE WHEN v_ajuste = 'automatico' THEN 'aplicada' ELSE 'pendiente' END)
    RETURNING id INTO v_propuesta;

    IF v_ajuste = 'automatico' THEN
      UPDATE public.remuneraciones_asistente
         SET valor_hora = v_hora, valor_turno_guardia = v_turno, valor_semana = v_semana, valor_mes = v_mes,
             valor_hora_extra = v_extra, valor_suplencia = v_suplencia, rige_desde = v_rige, updated_at = now()
       WHERE asistente_id = v.asistente_id AND prestadora_id = v_prest;

      INSERT INTO public.registro_actividad (prestadora_id, usuario_id, accion, tabla_afectada, registro_id, detalle)
      VALUES (v_prest, NULL, 'ajuste_del_legajo_aplicado', 'propuestas_de_ajuste_del_legajo', v_propuesta,
              jsonb_build_object('asistente_id', v.asistente_id, 'indice', v_indice, 'rige_desde', v_rige));
      aplicados := aplicados + 1;
    ELSE
      propuestos := propuestos + 1;
    END IF;
  END LOOP;

  RETURN NEXT;
END;
$function$;

NOTIFY pgrst, 'reload schema';
