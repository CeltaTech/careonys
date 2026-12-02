-- Lo que queda de la suplencia.
--
-- Tres cosas:
--   1. En la configuración de cada Prestadora, dos reglas optativas para cuando un turno de guardia
--      lo cubre un suplente: cuánto se le descuenta al titular que faltó y cuánto se le agrega al
--      suplente que lo cubrió. Cada una se enciende sola, y dice si es una suma fija o un
--      porcentaje, y cuánto.
--   2. En el Legajo de cada Asistente, un valor optativo para cuando trabaja de suplente. Se
--      expresa en la moneda del mismo Legajo.
--   3. Ese valor nuevo pasa por los mismos caminos que los otros valores del Legajo: el valor que
--      regía en una fecha, el historial de valores anteriores y el ajuste por índice, con sus
--      propuestas y su revisión.
--
-- Todo importe se guarda con su moneda. Las sumas fijas de la configuración toman solas la moneda
-- de la Prestadora, igual que el resto de los importes del producto. Un porcentaje no es un
-- importe y no lleva moneda.


-- 1. Las dos reglas de la suplencia en la configuración de la Prestadora ------------------------

ALTER TABLE public.configuracion_escalada_coordinador
  ADD COLUMN penalizar_titular_activa   boolean NOT NULL DEFAULT false,
  ADD COLUMN penalizar_titular_modo     text NULL,
  ADD COLUMN penalizar_titular_valor    numeric(14,2) NULL,
  ADD COLUMN penalizar_titular_moneda   public.moneda_iso NULL,
  ADD COLUMN compensar_suplente_activa  boolean NOT NULL DEFAULT false,
  ADD COLUMN compensar_suplente_modo    text NULL,
  ADD COLUMN compensar_suplente_valor   numeric(14,2) NULL,
  ADD COLUMN compensar_suplente_moneda  public.moneda_iso NULL;

ALTER TABLE public.configuracion_escalada_coordinador
  ADD CONSTRAINT penalizar_titular_modo_conocido
    CHECK (penalizar_titular_modo IN ('suma_fija', 'porcentaje')),
  ADD CONSTRAINT penalizar_titular_valor_razonable
    CHECK (penalizar_titular_valor >= 0
           AND (penalizar_titular_modo IS DISTINCT FROM 'porcentaje' OR penalizar_titular_valor <= 100)),
  ADD CONSTRAINT penalizar_titular_encendida_completa
    CHECK (NOT penalizar_titular_activa
           OR (penalizar_titular_modo IS NOT NULL AND penalizar_titular_valor IS NOT NULL)),
  ADD CONSTRAINT penalizar_titular_suma_fija_con_moneda
    CHECK (penalizar_titular_modo IS DISTINCT FROM 'suma_fija' OR penalizar_titular_moneda IS NOT NULL),
  ADD CONSTRAINT compensar_suplente_modo_conocido
    CHECK (compensar_suplente_modo IN ('suma_fija', 'porcentaje')),
  ADD CONSTRAINT compensar_suplente_valor_razonable
    CHECK (compensar_suplente_valor >= 0
           AND (compensar_suplente_modo IS DISTINCT FROM 'porcentaje' OR compensar_suplente_valor <= 100)),
  ADD CONSTRAINT compensar_suplente_encendida_completa
    CHECK (NOT compensar_suplente_activa
           OR (compensar_suplente_modo IS NOT NULL AND compensar_suplente_valor IS NOT NULL)),
  ADD CONSTRAINT compensar_suplente_suma_fija_con_moneda
    CHECK (compensar_suplente_modo IS DISTINCT FROM 'suma_fija' OR compensar_suplente_moneda IS NOT NULL);

-- La moneda de cada suma fija se completa sola con la moneda de la Prestadora, como en el resto de
-- los importes. Se mira al dar de alta y al modificar, porque la fila de la configuración ya existe
-- y la regla se enciende después. Si la regla pasa a porcentaje, la moneda se borra.
-- No es una función con permisos propios: corre con los de quien escribe, y la moneda la lee la
-- función interna que ya usan los demás importes.
CREATE FUNCTION interno.completar_moneda_de_la_suplencia()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF NEW.penalizar_titular_modo = 'suma_fija' THEN
    IF NEW.penalizar_titular_moneda IS NULL THEN
      NEW.penalizar_titular_moneda := interno.moneda_de_prestadora(NEW.prestadora_id);
    END IF;
  ELSE
    NEW.penalizar_titular_moneda := NULL;
  END IF;

  IF NEW.compensar_suplente_modo = 'suma_fija' THEN
    IF NEW.compensar_suplente_moneda IS NULL THEN
      NEW.compensar_suplente_moneda := interno.moneda_de_prestadora(NEW.prestadora_id);
    END IF;
  ELSE
    NEW.compensar_suplente_moneda := NULL;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION interno.completar_moneda_de_la_suplencia() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER completar_moneda_de_la_suplencia
  BEFORE INSERT OR UPDATE ON public.configuracion_escalada_coordinador
  FOR EACH ROW EXECUTE FUNCTION interno.completar_moneda_de_la_suplencia();


-- 2. El valor de la suplencia en el Legajo y en su historial ------------------------------------

ALTER TABLE public.remuneraciones_asistente
  ADD COLUMN valor_suplencia numeric(14,2) NULL,
  ADD CONSTRAINT remuneraciones_asistente_valor_suplencia_no_negativo CHECK (valor_suplencia >= 0);

ALTER TABLE public.remuneraciones_asistente_anteriores
  ADD COLUMN valor_suplencia numeric(14,2) NULL,
  ADD CONSTRAINT remuneraciones_anteriores_valor_suplencia_no_negativo CHECK (valor_suplencia >= 0);

-- Cada propuesta de ajuste guarda el valor de la suplencia de hoy y el propuesto, como los demás.
ALTER TABLE public.propuestas_de_ajuste_del_legajo
  ADD COLUMN valor_suplencia_actual    numeric(14,2) NULL,
  ADD COLUMN valor_suplencia_propuesto numeric(14,2) NULL;

-- Los permisos de las tres tablas son de tabla entera, salvo el del trabajo sin persona sobre el
-- Legajo, que alcanza sólo a las columnas con las que da de alta un Legajo nuevo. Esas altas no
-- cargan el valor de la suplencia, igual que no cargan el de la guardia ni el del mes, así que no
-- se le agrega. Las políticas de las tres tablas filtran filas y alcanzan a las columnas nuevas.


-- 3. El valor de la suplencia en todo lo que trata los valores del Legajo -----------------------

-- El valor que regía en una fecha. Cambia lo que devuelve, así que se borra y se vuelve a crear
-- con los mismos permisos que tenía.
DROP FUNCTION public.valor_del_legajo_en(uuid, date);

CREATE FUNCTION public.valor_del_legajo_en(p_asistente uuid, p_fecha date)
 RETURNS TABLE(valor_hora numeric, valor_turno_guardia numeric, valor_semana numeric, valor_mes numeric,
               valor_hora_extra numeric, valor_suplencia numeric, moneda text, unidad_medicion text, rige_desde date)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  SELECT x.valor_hora, x.valor_turno_guardia, x.valor_semana, x.valor_mes, x.valor_hora_extra, x.valor_suplencia,
         x.moneda, x.unidad_medicion, x.rige_desde
    FROM (
      SELECT r.valor_hora, r.valor_turno_guardia, r.valor_semana, r.valor_mes, r.valor_hora_extra, r.valor_suplencia,
             r.moneda::text AS moneda, r.unidad_medicion, r.rige_desde
        FROM public.remuneraciones_asistente r
       WHERE r.asistente_id = p_asistente
      UNION ALL
      SELECT h.valor_hora, h.valor_turno_guardia, h.valor_semana, h.valor_mes, h.valor_hora_extra, h.valor_suplencia,
             h.moneda::text, h.unidad_medicion, h.rige_desde
        FROM public.remuneraciones_asistente_anteriores h
       WHERE h.asistente_id = p_asistente
    ) x
   ORDER BY (x.rige_desde <= p_fecha) DESC,
            CASE WHEN x.rige_desde <= p_fecha THEN x.rige_desde END DESC NULLS LAST,
            x.rige_desde
   LIMIT 1;
$function$;

REVOKE ALL ON FUNCTION public.valor_del_legajo_en(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.valor_del_legajo_en(uuid, date) TO service_role, authenticated, trabajo_sin_persona;

-- Al cambiar un valor del Legajo, la fila anterior pasa al historial. El valor de la suplencia
-- cuenta como cambio y viaja al historial con los demás.
CREATE OR REPLACE FUNCTION interno.guardar_el_valor_anterior_del_legajo()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF (NEW.valor_hora, NEW.valor_turno_guardia, NEW.valor_semana, NEW.valor_mes, NEW.valor_hora_extra, NEW.valor_suplencia,
      NEW.moneda, NEW.unidad_medicion)
     IS NOT DISTINCT FROM
     (OLD.valor_hora, OLD.valor_turno_guardia, OLD.valor_semana, OLD.valor_mes, OLD.valor_hora_extra, OLD.valor_suplencia,
      OLD.moneda, OLD.unidad_medicion) THEN
    IF NEW.rige_desde IS NULL OR NEW.rige_desde < OLD.rige_desde THEN
      NEW.rige_desde := OLD.rige_desde;
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.rige_desde IS NULL OR NEW.rige_desde = OLD.rige_desde THEN
    NEW.rige_desde := greatest(OLD.rige_desde, interno.hoy_de_la_prestadora(NEW.prestadora_id));
  END IF;

  IF NEW.rige_desde < OLD.rige_desde THEN
    RAISE EXCEPTION 'rige_desde_anterior:' USING ERRCODE = '23514';
  END IF;

  IF NEW.rige_desde > OLD.rige_desde THEN
    INSERT INTO public.remuneraciones_asistente_anteriores (
      prestadora_id, asistente_id, valor_hora, valor_turno_guardia, valor_semana, valor_mes, valor_hora_extra,
      valor_suplencia, moneda, unidad_medicion, rige_desde, rige_hasta, reemplazado_por)
    VALUES (OLD.prestadora_id, OLD.asistente_id, OLD.valor_hora, OLD.valor_turno_guardia, OLD.valor_semana, OLD.valor_mes,
            OLD.valor_hora_extra, OLD.valor_suplencia, OLD.moneda, OLD.unidad_medicion, OLD.rige_desde, NEW.rige_desde,
            interno.usuario_registrado_de_la_sesion());
  END IF;

  RETURN NEW;
END;
$function$;

-- La administración acepta o rechaza una propuesta de ajuste. Al aceptarla, el valor de la
-- suplencia también se reemplaza por el propuesto.
CREATE OR REPLACE FUNCTION public.revisar_propuesta_de_ajuste_del_legajo(p_propuesta uuid, p_aceptar boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_prest  uuid := interno.prestadora_actual();
  v_quien  uuid := interno.usuario_de_la_sesion();
  pr       public.propuestas_de_ajuste_del_legajo;
  r        public.remuneraciones_asistente;
BEGIN
  IF v_prest IS NULL OR v_quien IS NULL
     OR NOT interno.es_la_administracion_de_la_prestadora(v_prest)
     OR NOT interno.tiene_permiso('ver_pagos_asistente') THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;
  IF p_aceptar IS NULL THEN
    RAISE EXCEPTION 'dato_invalido' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO pr FROM public.propuestas_de_ajuste_del_legajo
   WHERE id = p_propuesta AND prestadora_id = v_prest
   FOR UPDATE;
  IF NOT FOUND OR pr.estado <> 'pendiente' THEN
    RAISE EXCEPTION 'no_encontrado' USING ERRCODE = 'P0002';
  END IF;

  IF NOT p_aceptar THEN
    UPDATE public.propuestas_de_ajuste_del_legajo
       SET estado = 'rechazada', revisada_por = v_quien, revisada_en = now()
     WHERE id = pr.id;

    INSERT INTO public.registro_actividad (prestadora_id, usuario_id, accion, tabla_afectada, registro_id, detalle)
    VALUES (v_prest, v_quien, 'ajuste_del_legajo_rechazado', 'propuestas_de_ajuste_del_legajo', pr.id,
            jsonb_build_object('asistente_id', pr.asistente_id, 'indice', pr.indice, 'rige_desde', pr.rige_desde));
    RETURN;
  END IF;

  SELECT * INTO r FROM public.remuneraciones_asistente
   WHERE asistente_id = pr.asistente_id AND prestadora_id = v_prest
   FOR UPDATE;
  IF NOT FOUND
     OR r.rige_desde <> pr.valor_rige_desde
     OR r.moneda::text <> pr.moneda
     OR r.unidad_medicion <> pr.unidad_medicion
     OR (r.valor_hora, r.valor_turno_guardia, r.valor_semana, r.valor_mes, r.valor_hora_extra, r.valor_suplencia)
        IS DISTINCT FROM
        (pr.valor_hora_actual, pr.valor_turno_guardia_actual, pr.valor_semana_actual, pr.valor_mes_actual,
         pr.valor_hora_extra_actual, pr.valor_suplencia_actual) THEN
    RAISE EXCEPTION 'ya_reemplazado' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.remuneraciones_asistente
     SET valor_hora = pr.valor_hora_propuesto, valor_turno_guardia = pr.valor_turno_guardia_propuesto,
         valor_semana = pr.valor_semana_propuesto, valor_mes = pr.valor_mes_propuesto,
         valor_hora_extra = pr.valor_hora_extra_propuesto, valor_suplencia = pr.valor_suplencia_propuesto,
         rige_desde = pr.rige_desde, updated_at = now()
   WHERE asistente_id = pr.asistente_id AND prestadora_id = v_prest;

  UPDATE public.propuestas_de_ajuste_del_legajo
     SET estado = 'aceptada', revisada_por = v_quien, revisada_en = now()
   WHERE id = pr.id;

  INSERT INTO public.registro_actividad (prestadora_id, usuario_id, accion, tabla_afectada, registro_id, detalle)
  VALUES (v_prest, v_quien, 'ajuste_del_legajo_aceptado', 'propuestas_de_ajuste_del_legajo', pr.id,
          jsonb_build_object('asistente_id', pr.asistente_id, 'indice', pr.indice, 'rige_desde', pr.rige_desde));
END;
$function$;

-- El ajuste por índice, de a una Prestadora por vez. El valor de la suplencia se ajusta con el
-- mismo factor que los demás valores del Legajo.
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

  SELECT c.regla INTO v_regla FROM public.configuracion_pago_asistentes c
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
