-- Qué pasa cuando CeltaTech le apaga la prestación directa a una Prestadora.
--
-- 1. Se cancelan las guardias programadas de esa modalidad: las series de turnos de guardia que
--    siguen activas y los turnos de guardia que todavía no empezaron, tengan o no Asistente.
--    Los turnos de guardia en curso no se tocan: terminan como terminan siempre.
-- 2. La historia clínica electrónica (HCE) y las indicaciones de medicación son todas de la
--    prestación directa. Con esa modalidad apagada nadie las modifica ni les agrega nada. Durante
--    los días de consulta —los mismos de la suspensión; si CeltaTech no los informó, 30— las lee
--    sólo el Administrador de la Prestadora, o el soporte con permiso de acceso abierto. Pasado
--    ese plazo, sólo sale la exportación, que no se apaga nunca.
-- 3. Lo nuevo de esa modalidad ya no se carga: lo frena el servidor, que pide la función contratada.

-- Los días de consulta de una Prestadora: un solo lugar que leen la suspensión y el apagado de la
-- prestación directa. 30 si CeltaTech no los informó; -1 es sin límite; NULL si el valor guardado
-- no se entiende, y quien lo usa lo trata como plazo vencido.
CREATE OR REPLACE FUNCTION interno.dias_de_consulta(p_prestadora uuid)
RETURNS integer
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_valor jsonb;
  v_texto text;
BEGIN
  SELECT f.valor INTO v_valor
    FROM public.funciones_contratadas f
   WHERE f.prestadora_id = p_prestadora AND f.clave = 'careonys.dias_de_consulta';

  IF NOT FOUND THEN
    RETURN 30;
  END IF;

  v_texto := CASE jsonb_typeof(v_valor) WHEN 'number' THEN v_valor::text
                                        WHEN 'string' THEN v_valor #>> '{}' END;
  IF v_texto IS NULL OR v_texto !~ '^-?[0-9]{1,6}$' THEN
    RETURN NULL;
  END IF;
  RETURN v_texto::integer;
END;
$function$;

REVOKE ALL ON FUNCTION interno.dias_de_consulta(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION interno.dias_de_consulta(uuid) TO service_role, trabajo_sin_persona;

-- En qué punto está un plazo de consulta que empezó en p_inicio: en_consulta o vencida.
CREATE OR REPLACE FUNCTION interno.punto_del_plazo_de_consulta(p_prestadora uuid, p_inicio timestamptz)
RETURNS text
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_dias integer := interno.dias_de_consulta(p_prestadora);
BEGIN
  -- Sin inicio o sin un plazo que se entienda: falla cerrado.
  IF p_inicio IS NULL OR v_dias IS NULL THEN
    RETURN 'vencida';
  END IF;
  -- -1 es sin límite, como en el resto de los límites del catálogo. Otro negativo no se entiende.
  IF v_dias = -1 THEN
    RETURN 'en_consulta';
  END IF;
  IF v_dias < 0 THEN
    RETURN 'vencida';
  END IF;
  RETURN CASE WHEN now() < p_inicio + make_interval(days => v_dias) THEN 'en_consulta' ELSE 'vencida' END;
END;
$function$;

REVOKE ALL ON FUNCTION interno.punto_del_plazo_de_consulta(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION interno.punto_del_plazo_de_consulta(uuid, timestamptz) TO service_role, trabajo_sin_persona;

-- La suspensión cuenta sus días con el mismo plazo.
CREATE OR REPLACE FUNCTION interno.estado_de_la_consulta(p_prestadora uuid)
RETURNS text
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_alta   timestamptz;
  v_inicio timestamptz;
BEGIN
  -- En qué punto de la suspensión está la Prestadora:
  --   sin_prestadora  no hay Prestadora que mirar;
  --   activa          no está suspendida;
  --   en_consulta     está suspendida y corren los días de consulta;
  --   vencida         está suspendida y los días de consulta se terminaron.
  IF p_prestadora IS NULL THEN
    RETURN 'sin_prestadora';
  END IF;
  IF NOT interno.esta_en_solo_lectura(p_prestadora) THEN
    RETURN 'activa';
  END IF;

  -- Los días se cuentan desde el primer aviso de suspensión o de cancelación posterior a la
  -- última vez que la suscripción quedó al día.
  SELECT max(a.emitido_en) INTO v_alta
    FROM public.avisos_comerciales_procesados a
   WHERE a.prestadora_id = p_prestadora AND a.aplicado
     AND a.tipo IN ('suscripcion.activada', 'suscripcion.reactivada', 'suscripcion.en_mora');

  SELECT min(a.emitido_en) INTO v_inicio
    FROM public.avisos_comerciales_procesados a
   WHERE a.prestadora_id = p_prestadora AND a.aplicado
     AND a.tipo IN ('suscripcion.suspendida', 'suscripcion.cancelada')
     AND (v_alta IS NULL OR a.emitido_en > v_alta);

  RETURN interno.punto_del_plazo_de_consulta(p_prestadora, v_inicio);
END;
$function$;

-- En qué punto está la prestación directa de una Prestadora:
--   activa       está encendida, o nunca estuvo encendida y no hay nada de ella que cuidar;
--   en_consulta  CeltaTech la apagó y corren los días de consulta;
--   vencida      CeltaTech la apagó y los días de consulta se terminaron.
CREATE OR REPLACE FUNCTION interno.estado_de_la_prestacion_directa(p_prestadora uuid)
RETURNS text
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_activa  boolean;
  v_apagada timestamptz;
BEGIN
  IF p_prestadora IS NULL THEN
    RETURN 'vencida';
  END IF;

  SELECT m.activa, m.desactivada_en INTO v_activa, v_apagada
    FROM public.prestadora_modalidades m
   WHERE m.prestadora_id = p_prestadora AND m.modalidad = 'directa';

  IF NOT FOUND OR v_activa OR v_apagada IS NULL THEN
    RETURN 'activa';
  END IF;
  RETURN interno.punto_del_plazo_de_consulta(p_prestadora, v_apagada);
END;
$function$;

REVOKE ALL ON FUNCTION interno.estado_de_la_prestacion_directa(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION interno.estado_de_la_prestacion_directa(uuid) TO service_role, trabajo_sin_persona;

-- El límite que la prestación directa apagada le pone a la información de salud de quien inició
-- sesión. La llaman las tres funciones de salud, que corren con los permisos de quien consulta.
-- p_exporta dice si quien lee es la exportación: la lectura de salud lo sabe porque, adentro de
-- una exportación, corre con el rol exportacion, que ninguna sesión puede tomar por su cuenta.
CREATE OR REPLACE FUNCTION interno.salud_con_la_prestacion_directa_apagada(p_escribe boolean, p_exporta boolean)
RETURNS void
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_estado text := interno.estado_de_la_prestacion_directa(interno.prestadora_actual());
BEGIN
  IF v_estado = 'activa' THEN
    RETURN;
  END IF;
  -- El Administrador lee durante los días de consulta, y exporta siempre.
  IF NOT coalesce(p_escribe, true)
     AND (v_estado = 'en_consulta' OR coalesce(p_exporta, false))
     AND coalesce(interno.es_admin_prestadora() OR interno.es_superadmin(), false) THEN
    RETURN;
  END IF;
  RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
END;
$function$;

REVOKE ALL ON FUNCTION interno.salud_con_la_prestacion_directa_apagada(boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION interno.salud_con_la_prestacion_directa_apagada(boolean, boolean) TO authenticated, service_role;

-- Cancela lo programado de la prestación directa de una Prestadora y devuelve cuánto canceló.
-- Sólo la llama interno.guardar_funciones_contratadas cuando CeltaTech apaga esa modalidad, y
-- esa función lo anota en el mismo renglón del registro de actividad que el cambio de funciones.
CREATE OR REPLACE FUNCTION interno.cancelar_lo_programado_de_la_prestacion_directa(p_prestadora uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_series         uuid[];
  v_turnos         uuid[];
  v_interrupciones integer;
BEGIN
  IF p_prestadora IS NULL THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;

  WITH s AS (
    UPDATE public.series_turnos_guardia
       SET estado = 'cancelada', cancelacion_origen = 'prestadora', cancelado_at = now()
     WHERE prestadora_id = p_prestadora
       AND canal_modalidad = 'directa'
       AND estado = 'activa'
    RETURNING id)
  SELECT coalesce(array_agg(id), '{}') INTO v_series FROM s;

  -- Los que todavía no empezaron, con Asistente o sin él. Los que están en curso siguen.
  WITH t AS (
    UPDATE public.turnos_guardia
       SET estado = 'cancelada', cancelacion_origen = 'prestadora',
           cancelacion_alcance = 'prestacion', interrupcion_id = NULL
     WHERE prestadora_id = p_prestadora
       AND canal_modalidad = 'directa'
       AND checkin_at IS NULL
       AND estado IN ('programada', 'pausada', 'suspendida')
    RETURNING id)
  SELECT coalesce(array_agg(id), '{}') INTO v_turnos FROM t;

  -- Las pausas y suspensiones que colgaban de lo cancelado quedan levantadas.
  UPDATE public.interrupciones_de_cobertura
     SET levantada_desde = greatest(desde, interno.hoy_de_la_prestadora(prestadora_id)),
         levantada_at    = now(),
         levantada_por   = interno.usuario_de_la_sesion()
   WHERE prestadora_id = p_prestadora
     AND tipo IN ('pausa', 'suspension')
     AND levantada_at IS NULL
     AND (turno_guardia_id = ANY (v_turnos) OR serie_id = ANY (v_series));
  GET DIAGNOSTICS v_interrupciones = ROW_COUNT;

  -- Los turnos sin cubrir que estaban avisados dejan de estarlo. Esa cuenta trabaja con la
  -- Prestadora de la sesión, que es la misma cuando la orden llega de CeltaTech.
  IF interno.prestadora_actual() = p_prestadora THEN
    PERFORM interno.anotar_turnos_sin_cubrir();
  END IF;

  RETURN jsonb_build_object('series_canceladas', cardinality(v_series),
                            'turnos_guardia_cancelados', cardinality(v_turnos),
                            'interrupciones_levantadas', v_interrupciones);
END;
$function$;

REVOKE ALL ON FUNCTION interno.cancelar_lo_programado_de_la_prestacion_directa(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION interno.cancelar_lo_programado_de_la_prestacion_directa(uuid) TO service_role;

-- Lo que se canceló al apagar la prestación directa se anota con datos con nombre, como todo
-- dato del registro de actividad.
INSERT INTO public.catalogo_datos_del_registro (clave, orden)
SELECT v.clave, (SELECT COALESCE(max(orden), 0) FROM public.catalogo_datos_del_registro) + v.n
  FROM (VALUES ('series_canceladas', 1), ('turnos_guardia_cancelados', 2), ('interrupciones_levantadas', 3)) AS v(clave, n);

-- Guardar lo que CeltaTech habilita: igual que antes, y si la prestación directa pasa de
-- encendida a apagada, se cancela lo programado de ella.
CREATE OR REPLACE FUNCTION interno.guardar_funciones_contratadas(p_prestadora uuid, p_funciones jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_antes   jsonb;
  v_despues jsonb;
  v_modalidad text;
  v_directa_antes boolean;
  v_directa_despues boolean;
  v_cancelado jsonb := '{}'::jsonb;
BEGIN
  IF p_funciones IS NULL OR jsonb_typeof(p_funciones) <> 'object' THEN
    RAISE EXCEPTION 'funciones_ilegibles';
  END IF;

  -- Un valor que no corresponde a su tipo no se adivina: se rechaza el juego entero.
  IF EXISTS (
    SELECT 1 FROM jsonb_each(p_funciones) e
      JOIN public.catalogo_de_funciones c ON c.clave = e.key
     WHERE (c.tipo = 'funcion' AND jsonb_typeof(e.value) <> 'boolean')
        OR (c.tipo = 'limite' AND (jsonb_typeof(e.value) <> 'number'
                                   OR (e.value #>> '{}')::numeric < -1
                                   OR (e.value #>> '{}')::numeric <> trunc((e.value #>> '{}')::numeric)))
  ) THEN
    RAISE EXCEPTION 'funciones_ilegibles';
  END IF;

  SELECT COALESCE(jsonb_object_agg(clave, valor), '{}'::jsonb) INTO v_antes
    FROM public.funciones_contratadas WHERE prestadora_id = p_prestadora;

  SELECT m.activa INTO v_directa_antes
    FROM public.prestadora_modalidades m
   WHERE m.prestadora_id = p_prestadora AND m.modalidad = 'directa';

  DELETE FROM public.funciones_contratadas WHERE prestadora_id = p_prestadora;
  INSERT INTO public.funciones_contratadas (prestadora_id, clave, valor)
  SELECT p_prestadora, e.key, e.value
    FROM jsonb_each(p_funciones) e
    JOIN public.catalogo_de_funciones c ON c.clave = e.key;

  SELECT COALESCE(jsonb_object_agg(clave, valor), '{}'::jsonb) INTO v_despues
    FROM public.funciones_contratadas WHERE prestadora_id = p_prestadora;

  -- Las dos modalidades siguen donde se leían, y quedan como dice el juego nuevo.
  FOREACH v_modalidad IN ARRAY ARRAY['directa', 'intermediacion'] LOOP
    INSERT INTO public.prestadora_modalidades (prestadora_id, modalidad, activa, activada_en)
    VALUES (p_prestadora, v_modalidad,
            COALESCE(v_despues -> ('careonys.' || v_modalidad || '.habilitado') = 'true'::jsonb, false),
            now())
    ON CONFLICT (prestadora_id, modalidad) DO UPDATE
       SET activa = EXCLUDED.activa,
           activada_en    = CASE WHEN EXCLUDED.activa AND NOT prestadora_modalidades.activa THEN now() ELSE prestadora_modalidades.activada_en END,
           desactivada_en = CASE WHEN NOT EXCLUDED.activa AND prestadora_modalidades.activa THEN now() ELSE prestadora_modalidades.desactivada_en END;
  END LOOP;

  v_directa_despues := COALESCE(v_despues -> 'careonys.directa.habilitado' = 'true'::jsonb, false);
  IF COALESCE(v_directa_antes, false) AND NOT v_directa_despues THEN
    v_cancelado := interno.cancelar_lo_programado_de_la_prestacion_directa(p_prestadora);
  END IF;

  IF v_antes IS DISTINCT FROM v_despues THEN
    INSERT INTO public.registro_actividad (prestadora_id, usuario_id, accion, tabla_afectada, registro_id, detalle)
    VALUES (p_prestadora, NULL, 'funciones_contratadas_cambiadas', 'funciones_contratadas', p_prestadora,
            jsonb_build_object(
              'funciones_encendidas', (SELECT COALESCE(jsonb_agg(d.key ORDER BY d.key), '[]'::jsonb)
                                         FROM jsonb_each(v_despues) d
                                        WHERE d.value = 'true'::jsonb
                                          AND v_antes -> d.key IS DISTINCT FROM 'true'::jsonb),
              'funciones_apagadas',   (SELECT COALESCE(jsonb_agg(a.key ORDER BY a.key), '[]'::jsonb)
                                         FROM jsonb_each(v_antes) a
                                        WHERE a.value = 'true'::jsonb
                                          AND v_despues -> a.key IS DISTINCT FROM 'true'::jsonb),
              'topes_cambiados',      (SELECT COALESCE(jsonb_object_agg(d.key, d.value), '{}'::jsonb)
                                         FROM jsonb_each(v_despues) d
                                        WHERE jsonb_typeof(d.value) = 'number'
                                          AND v_antes -> d.key IS DISTINCT FROM d.value))
            || v_cancelado);
  END IF;
END;
$function$;

-- Las tres funciones de salud: igual que antes, más el límite de la prestación directa apagada.
CREATE OR REPLACE FUNCTION public.leer_informacion_de_salud(p_tabla text, p_origen text, p_columnas text[] DEFAULT NULL::text[], p_filtros jsonb DEFAULT '[]'::jsonb, p_orden jsonb DEFAULT '[]'::jsonb, p_limite integer DEFAULT NULL::integer, p_contar boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public', 'interno'
AS $function$
DECLARE
  v_antes     text := coalesce(current_setting('careonys.lectura_de_salud', true), '');
  v_orden     text;
  v_sql       text;
  v_resultado jsonb;
  v_pacientes uuid[];
BEGIN
  PERFORM interno.pedido_de_salud_valido(p_tabla, p_origen);
  PERFORM interno.salud_con_la_prestacion_directa_apagada(false, current_user = 'exportacion');
  IF p_limite IS NOT NULL AND (p_limite < 1 OR p_limite > 5000) THEN
    RAISE EXCEPTION 'pedido_invalido' USING ERRCODE = '22023';
  END IF;

  v_orden := interno.orden_del_pedido(p_tabla, p_orden);
  v_sql := format(
    'WITH f AS MATERIALIZED (
       SELECT %s AS fila, %s AS pacientes, row_number() OVER (ORDER BY %s) AS n
         FROM public.%I t
        WHERE %s
        ORDER BY %s %s)
     SELECT %s, (SELECT array_agg(DISTINCT p) FROM f, unnest(f.pacientes) p WHERE p IS NOT NULL)
       FROM f',
    CASE WHEN p_contar THEN 'NULL::jsonb' ELSE interno.fila_del_pedido(p_tabla, p_columnas) END,
    interno.pacientes_de_la_fila(p_tabla), v_orden, p_tabla,
    interno.condicion_del_pedido(p_tabla, 't', p_filtros), v_orden,
    CASE WHEN p_limite IS NULL THEN '' ELSE 'LIMIT ' || p_limite END,
    CASE WHEN p_contar THEN 'to_jsonb(count(*))'
         ELSE 'coalesce(jsonb_agg(f.fila ORDER BY f.n), ''[]''::jsonb)' END);

  PERFORM set_config('careonys.lectura_de_salud', 'anotada', true);
  EXECUTE v_sql INTO v_resultado, v_pacientes;
  PERFORM set_config('careonys.lectura_de_salud', v_antes, true);

  PERFORM interno.anotar_lo_que_se_leyo(p_tabla, v_pacientes, p_origen);
  RETURN v_resultado;
END;
$function$;

CREATE OR REPLACE FUNCTION public.modificar_informacion_de_salud(p_tabla text, p_origen text, p_cambios jsonb, p_filtros jsonb, p_columnas_devueltas text[] DEFAULT NULL::text[])
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public', 'interno'
AS $function$
DECLARE
  v_antes     text := coalesce(current_setting('careonys.lectura_de_salud', true), '');
  v_cols      text[];
  v_lista     text;
  v_sql       text;
  v_resultado jsonb;
  v_pacientes uuid[];
BEGIN
  PERFORM interno.pedido_de_salud_valido(p_tabla, p_origen);
  PERFORM interno.salud_con_la_prestacion_directa_apagada(true, false);
  IF p_cambios IS NULL OR jsonb_typeof(p_cambios) <> 'object'
     OR p_filtros IS NULL OR jsonb_typeof(p_filtros) <> 'array' OR jsonb_array_length(p_filtros) = 0 THEN
    RAISE EXCEPTION 'pedido_invalido' USING ERRCODE = '22023';
  END IF;
  v_cols := ARRAY(SELECT interno.columna_del_pedido(p_tabla, k) FROM jsonb_object_keys(p_cambios) k);
  IF cardinality(v_cols) = 0 OR v_cols && ARRAY['id', 'prestadora_id'] THEN
    RAISE EXCEPTION 'pedido_invalido' USING ERRCODE = '22023';
  END IF;
  SELECT string_agg(format('%I', c), ', ') INTO v_lista FROM unnest(v_cols) c;

  v_sql := format(
    'WITH u AS (
       UPDATE public.%I t SET (%s) = (SELECT %s FROM jsonb_populate_record(NULL::public.%I, $1))
        WHERE %s
       RETURNING t.*),
     f AS (SELECT %s AS fila, %s AS pacientes FROM u t)
     SELECT coalesce(jsonb_agg(f.fila), ''[]''::jsonb),
            (SELECT array_agg(DISTINCT p) FROM f, unnest(f.pacientes) p WHERE p IS NOT NULL)
       FROM f',
    p_tabla, v_lista, v_lista, p_tabla,
    interno.condicion_del_pedido(p_tabla, 't', p_filtros),
    CASE WHEN p_columnas_devueltas IS NULL THEN 'jsonb_build_object(''id'', t.id)'
         ELSE interno.fila_del_pedido(p_tabla, p_columnas_devueltas) END,
    interno.pacientes_de_la_fila(p_tabla));

  PERFORM set_config('careonys.lectura_de_salud', 'anotada', true);
  EXECUTE v_sql INTO v_resultado, v_pacientes USING p_cambios;
  PERFORM set_config('careonys.lectura_de_salud', v_antes, true);

  PERFORM interno.anotar_lo_que_se_leyo(p_tabla, v_pacientes, p_origen);
  RETURN v_resultado;
END;
$function$;

CREATE OR REPLACE FUNCTION public.agregar_informacion_de_salud(p_tabla text, p_origen text, p_fila jsonb, p_columnas_devueltas text[] DEFAULT NULL::text[])
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public', 'interno'
AS $function$
DECLARE
  v_antes     text := coalesce(current_setting('careonys.lectura_de_salud', true), '');
  v_cols      text[];
  v_lista     text;
  v_sql       text;
  v_resultado jsonb;
  v_pacientes uuid[];
BEGIN
  PERFORM interno.pedido_de_salud_valido(p_tabla, p_origen);
  PERFORM interno.salud_con_la_prestacion_directa_apagada(true, false);
  IF p_fila IS NULL OR jsonb_typeof(p_fila) <> 'object' THEN
    RAISE EXCEPTION 'pedido_invalido' USING ERRCODE = '22023';
  END IF;
  v_cols := ARRAY(SELECT interno.columna_del_pedido(p_tabla, k) FROM jsonb_object_keys(p_fila) k);
  IF cardinality(v_cols) = 0 THEN
    RAISE EXCEPTION 'pedido_invalido' USING ERRCODE = '22023';
  END IF;
  SELECT string_agg(format('%I', c), ', ') INTO v_lista FROM unnest(v_cols) c;

  -- Sólo las columnas que llegaron: las demás toman su valor de fábrica.
  v_sql := format(
    'WITH i AS (
       INSERT INTO public.%I (%s) SELECT %s FROM jsonb_populate_record(NULL::public.%I, $1)
       RETURNING *),
     f AS (SELECT %s AS fila, %s AS pacientes FROM i t)
     SELECT coalesce(jsonb_agg(f.fila), ''[]''::jsonb),
            (SELECT array_agg(DISTINCT p) FROM f, unnest(f.pacientes) p WHERE p IS NOT NULL)
       FROM f',
    p_tabla, v_lista, v_lista, p_tabla,
    CASE WHEN p_columnas_devueltas IS NULL THEN 'jsonb_build_object(''id'', t.id)'
         ELSE interno.fila_del_pedido(p_tabla, p_columnas_devueltas) END,
    interno.pacientes_de_la_fila(p_tabla));

  PERFORM set_config('careonys.lectura_de_salud', 'anotada', true);
  EXECUTE v_sql INTO v_resultado, v_pacientes USING p_fila;
  PERFORM set_config('careonys.lectura_de_salud', v_antes, true);

  PERFORM interno.anotar_lo_que_se_leyo(p_tabla, v_pacientes, p_origen);
  RETURN v_resultado;
END;
$function$;

NOTIFY pgrst, 'reload schema';
