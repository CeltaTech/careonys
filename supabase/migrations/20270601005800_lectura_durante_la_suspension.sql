-- Quién lee y qué lee mientras la Prestadora está suspendida.
--
-- QUÉ HACE. La migración anterior frenó la escritura de una Prestadora suspendida. Ésta frena la
-- lectura, con la regla que decidió el Desarrollador:
--   * Durante los días de consulta sólo entra el Administrador de la Prestadora, que consulta y
--     exporta. Coordinadores, Asistentes y Clientes pierden el acceso: no se les abre la sesión, y
--     la que ya tenían abierta deja de leer.
--   * Pasados los días de consulta, el Administrador sólo exporta. La base le deja leer su propia
--     cuenta y la fila de su Prestadora, y nada más. Las tres exportaciones siguen andando siempre.
--   * Los días de consulta se cuentan desde el aviso de suspensión. Salen de la función contratada
--     careonys.dias_de_consulta, que informa CeltaTech; sin ella son 30.
--   * El soporte de CeltaTech con permiso de acceso abierto entra como el Administrador.
--
-- CÓMO LO HACE.
--   * interno.estado_de_la_consulta(): activa, en_consulta o vencida. Punto único de verdad.
--   * Una política restrictiva de lectura, zz_lectura_durante_la_suspension, en cada tabla de
--     public con columna de Prestadora y en la de las Prestadoras. Deja pasar la propia cuenta, la
--     fila de la propia Prestadora, al rol exportacion y, fuera de la suspensión, todo lo demás tal
--     como lo decidan las otras políticas.
--   * Las dos vistas que no corren con los permisos de quien consulta llevan la misma condición.
--   * Las exportaciones pasan a leer por funciones propias cuyo dueño es el rol exportacion: un rol
--     sin entrada y sin permiso para saltearse la protección por fila. Las políticas de aislamiento
--     siguen corriendo adentro, y la lectura de la historia clínica sigue anotándose.
--   * Un portero que PostgREST corre antes de cada pedido con sesión de una persona: cierra las
--     funciones de la base que se saltean la protección por fila, salvo las de una lista cerrada.
--   * La entrada: el armado del pase no le abre la sesión a quien perdió el acceso.
--
-- QUÉ QUEDA LIBRE. Lo que no es una persona con sesión —el trabajo sin persona, la copia de
-- respaldo, las migraciones— y lo que hace falta para entrar, salir y cuidar la propia cuenta.
--
-- CÓMO RESPONDE.
--   * A quien perdió el acceso: 42501 con el mensaje 'prestadora_suspendida', que el backend y la
--     interfaz ya reconocen. Al entrar, el servicio de acceso contesta 403 con el mismo mensaje.
--   * Al Administrador pasados los días de consulta: CT423 'prestadora_en_solo_lectura'.
--
-- FALLA CERRADO. Sin aviso de suspensión que diga desde cuándo, o con un número de días que no se
-- entiende, los días de consulta se dan por vencidos.
--
-- CÓMO SE VUELVE ATRÁS. Quitar el portero de authenticator, borrar las políticas
-- zz_lectura_durante_la_suspension, devolver las vistas y el armado del pase a su texto anterior y
-- borrar las funciones y el rol. No toca datos.

BEGIN;

-- EL ROL DE LAS EXPORTACIONES. Sin entrada y sin permiso para saltearse la protección por fila.
-- Hereda los permisos de tabla de authenticated, y con ellos sus políticas: lee sólo lo que vería
-- la persona que exporta.
DO $rol$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'exportacion') THEN
    CREATE ROLE "exportacion" NOLOGIN INHERIT NOBYPASSRLS;
  END IF;
END
$rol$;

GRANT "authenticated" TO "exportacion";
GRANT "exportacion" TO "postgres" WITH INHERIT FALSE, SET TRUE;


-- LOS DÍAS DE CONSULTA, en el catálogo de lo que CeltaTech puede informar.
INSERT INTO "public"."catalogo_de_funciones" ("orden", "clave", "tipo", "modo", "unidad", "necesita", "descripcion")
SELECT 910, 'careonys.dias_de_consulta', 'limite', 'bloquear', 'dias', '{}'::text[],
       '{"es-AR":"Días de consulta","en":"Consultation days","pt-BR":"Dias de consulta"}'::jsonb
 WHERE NOT EXISTS (SELECT 1 FROM "public"."catalogo_de_funciones" WHERE "clave" = 'careonys.dias_de_consulta');


CREATE OR REPLACE FUNCTION "interno"."estado_de_la_consulta"("p_prestadora" "uuid") RETURNS "text"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_alta   timestamptz;
  v_inicio timestamptz;
  v_valor  jsonb;
  v_texto  text;
  v_dias   integer;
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

  -- Sin aviso no se sabe desde cuándo corren: falla cerrado.
  IF v_inicio IS NULL THEN
    RETURN 'vencida';
  END IF;

  SELECT f.valor INTO v_valor
    FROM public.funciones_contratadas f
   WHERE f.prestadora_id = p_prestadora AND f.clave = 'careonys.dias_de_consulta';

  IF NOT FOUND THEN
    v_dias := 30;
  ELSE
    v_texto := CASE jsonb_typeof(v_valor) WHEN 'number' THEN v_valor::text
                                          WHEN 'string' THEN v_valor #>> '{}' END;
    IF v_texto IS NULL OR v_texto !~ '^-?[0-9]{1,6}$' THEN
      RETURN 'vencida';
    END IF;
    v_dias := v_texto::integer;
  END IF;

  -- -1 es sin límite, como en el resto de los límites del catálogo. Otro negativo no se entiende.
  IF v_dias = -1 THEN
    RETURN 'en_consulta';
  END IF;
  IF v_dias < 0 THEN
    RETURN 'vencida';
  END IF;

  RETURN CASE WHEN now() < v_inicio + make_interval(days => v_dias) THEN 'en_consulta' ELSE 'vencida' END;
END;
$$;


ALTER FUNCTION "interno"."estado_de_la_consulta"("p_prestadora" "uuid") OWNER TO "postgres";

REVOKE ALL ON FUNCTION "interno"."estado_de_la_consulta"("p_prestadora" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "interno"."estado_de_la_consulta"("p_prestadora" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "interno"."estado_de_la_consulta"("p_prestadora" "uuid") TO "trabajo_sin_persona";


CREATE OR REPLACE FUNCTION "interno"."estado_de_la_consulta_de_la_sesion"() RETURNS "text"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_estado text := interno.estado_de_la_consulta(interno.prestadora_actual());
BEGIN
  -- Lo mismo que interno.estado_de_la_consulta, visto por quien inició sesión. Durante la
  -- suspensión sólo entran el Administrador y el soporte con permiso de acceso abierto; para los
  -- demás el estado es 'afuera'.
  IF v_estado IN ('en_consulta', 'vencida')
     AND NOT coalesce(interno.es_admin_prestadora() OR interno.es_superadmin(), false) THEN
    RETURN 'afuera';
  END IF;
  RETURN v_estado;
END;
$$;


ALTER FUNCTION "interno"."estado_de_la_consulta_de_la_sesion"() OWNER TO "postgres";

REVOKE ALL ON FUNCTION "interno"."estado_de_la_consulta_de_la_sesion"() FROM PUBLIC;
GRANT ALL ON FUNCTION "interno"."estado_de_la_consulta_de_la_sesion"() TO "authenticated";
GRANT ALL ON FUNCTION "interno"."estado_de_la_consulta_de_la_sesion"() TO "service_role";


-- La misma pregunta, para el backend: la hace con la sesión de la persona en cada pedido.
CREATE OR REPLACE FUNCTION "public"."estado_de_la_consulta_de_la_sesion"() RETURNS "text"
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
  SELECT interno.estado_de_la_consulta_de_la_sesion()
$$;


ALTER FUNCTION "public"."estado_de_la_consulta_de_la_sesion"() OWNER TO "postgres";

REVOKE ALL ON FUNCTION "public"."estado_de_la_consulta_de_la_sesion"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."estado_de_la_consulta_de_la_sesion"() FROM "anon";
GRANT ALL ON FUNCTION "public"."estado_de_la_consulta_de_la_sesion"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."estado_de_la_consulta_de_la_sesion"() TO "service_role";


CREATE OR REPLACE FUNCTION "interno"."puede_leer_en_la_suspension"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  -- Si quien consulta puede leer más allá de su propia cuenta y de la fila de su Prestadora. Sí,
  -- salvo una persona con sesión que perdió el acceso o cuyos días de consulta se terminaron.
  -- Ante cualquier duda, no.
  SELECT coalesce(
           (auth.jwt() ->> 'role') IS DISTINCT FROM 'authenticated'
           OR interno.estado_de_la_consulta_de_la_sesion() IN ('activa', 'en_consulta', 'sin_prestadora'),
           false)
$$;


ALTER FUNCTION "interno"."puede_leer_en_la_suspension"() OWNER TO "postgres";

REVOKE ALL ON FUNCTION "interno"."puede_leer_en_la_suspension"() FROM PUBLIC;
GRANT ALL ON FUNCTION "interno"."puede_leer_en_la_suspension"() TO "authenticated";
GRANT ALL ON FUNCTION "interno"."puede_leer_en_la_suspension"() TO "service_role";


CREATE OR REPLACE FUNCTION "interno"."cuenta_frenada_por_la_suspension"("p_usuario" "uuid") RETURNS boolean
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_rol        text;
  v_prestadora uuid;
BEGIN
  -- Si a esta persona no se le abre la sesión porque su Prestadora está suspendida. El
  -- Administrador y el soporte entran siempre; los demás, no mientras dure la suspensión.
  SELECT u.rol, u.prestadora_id INTO v_rol, v_prestadora
    FROM public.usuarios u
   WHERE u.id = p_usuario;
  IF NOT FOUND OR v_prestadora IS NULL OR v_rol IN ('admin_prestadora', 'superadmin') THEN
    RETURN false;
  END IF;
  RETURN interno.estado_de_la_consulta(v_prestadora) IN ('en_consulta', 'vencida');
END;
$$;


ALTER FUNCTION "interno"."cuenta_frenada_por_la_suspension"("p_usuario" "uuid") OWNER TO "postgres";

REVOKE ALL ON FUNCTION "interno"."cuenta_frenada_por_la_suspension"("p_usuario" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "interno"."cuenta_frenada_por_la_suspension"("p_usuario" "uuid") TO "supabase_auth_admin";
GRANT ALL ON FUNCTION "interno"."cuenta_frenada_por_la_suspension"("p_usuario" "uuid") TO "service_role";


CREATE OR REPLACE FUNCTION "interno"."prestadora_que_exporta"() RETURNS "uuid"
    LANGUAGE "plpgsql" STABLE
    SET "search_path" TO ''
    AS $$
DECLARE
  v_prestadora uuid := interno.prestadora_actual();
  v_estado     text;
BEGIN
  -- La Prestadora de quien exporta, comprobada antes de leer nada. Con la Prestadora activa
  -- exporta quien las políticas dejen; durante la suspensión, sólo el Administrador y el soporte
  -- con permiso de acceso abierto. Ante cualquier duda, no.
  IF v_prestadora IS NULL THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;
  v_estado := interno.estado_de_la_consulta_de_la_sesion();
  IF v_estado = 'afuera' THEN
    RAISE EXCEPTION 'prestadora_suspendida' USING ERRCODE = '42501';
  END IF;
  IF v_estado = 'activa' THEN
    RETURN v_prestadora;
  END IF;
  IF v_estado IN ('en_consulta', 'vencida')
     AND coalesce(interno.es_admin_prestadora() OR interno.es_superadmin(), false) THEN
    RETURN v_prestadora;
  END IF;
  RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
END;
$$;


ALTER FUNCTION "interno"."prestadora_que_exporta"() OWNER TO "postgres";

REVOKE ALL ON FUNCTION "interno"."prestadora_que_exporta"() FROM PUBLIC;
GRANT ALL ON FUNCTION "interno"."prestadora_que_exporta"() TO "authenticated";
GRANT ALL ON FUNCTION "interno"."prestadora_que_exporta"() TO "service_role";


-- LAS TRES EXPORTACIONES. Cada una lee lo mismo que leía la ruta del backend con la sesión de la
-- persona, y nada más. El dueño es el rol exportacion: la política del freno de lectura lo deja
-- pasar, y las de aislamiento siguen corriendo con la sesión de quien llama.

CREATE OR REPLACE FUNCTION "public"."exportar_para_facturar"("p_desde" "date", "p_hasta" "date") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
DECLARE
  v_p uuid := interno.prestadora_que_exporta();
  v_saldos jsonb;
BEGIN
  -- Lo que falta facturar en el tramo pedido, con los datos de las facturas y de los Clientes
  -- que hacen falta para saber a nombre de quién sale cada una.
  SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.fecha_emision), '[]'::jsonb) INTO v_saldos
    FROM public.saldos_cliente s
   WHERE s.prestadora_id = v_p
     AND s.facturado_at IS NULL
     AND s.periodo >= p_desde AND s.periodo <= p_hasta;

  RETURN jsonb_build_object(
    'saldos', v_saldos,
    'facturas', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                          'id', f.id, 'servicio_id', f.servicio_id, 'cliente_id', f.cliente_id, 'periodo', f.periodo)),
                        '[]'::jsonb)
                   FROM public.facturas_cliente f
                  WHERE f.prestadora_id = v_p
                    AND f.id IN (SELECT (x ->> 'factura_id')::uuid FROM jsonb_array_elements(v_saldos) x)),
    'clientes', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                          'id', c.id, 'numero_cliente', c.numero_cliente,
                          'contratante_persona_id', c.contratante_persona_id,
                          'nombre_visible', pe.nombre_visible)),
                        '[]'::jsonb)
                   FROM public.clientes c
                   LEFT JOIN public.personas pe
                     ON pe.id = c.contratante_persona_id AND pe.prestadora_id = c.prestadora_id
                  WHERE c.prestadora_id = v_p
                    AND c.id IN (SELECT (x ->> 'cliente_id')::uuid FROM jsonb_array_elements(v_saldos) x)));
END;
$$;


CREATE OR REPLACE FUNCTION "public"."exportar_registro_de_accesos_por_borrar"() RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
DECLARE
  v_p       uuid := interno.prestadora_que_exporta();
  v_anio    integer;
  v_desde   timestamptz;
  v_hasta   timestamptz;
  v_filas   jsonb;
BEGIN
  -- El año del registro de accesos a la historia clínica que está por borrarse, con el nombre de
  -- cada Paciente. Fuera de la franja entre el preaviso y el borrado no devuelve renglones.
  SELECT v.anio, v.desde, v.hasta INTO v_anio, v_desde, v_hasta
    FROM public.consultas_a_hce_por_vencer() v
   LIMIT 1;
  IF v_anio IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'usuario_id', c.usuario_id, 'paciente_id', c.paciente_id,
           'categorias', c.categorias, 'momento', c.momento, 'origen', c.origen) ORDER BY c.numero),
         '[]'::jsonb)
    INTO v_filas
    FROM public.consultas_a_hce c
   WHERE c.prestadora_id = v_p
     AND c.momento >= v_desde AND c.momento < v_hasta;

  RETURN jsonb_build_object(
    'anio', v_anio, 'desde', v_desde, 'hasta', v_hasta,
    'renglones', v_filas,
    'pacientes', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', pa.id, 'nombre_visible', pe.nombre_visible)), '[]'::jsonb)
                    FROM public.pacientes pa
                    LEFT JOIN public.personas pe
                      ON pe.id = pa.persona_id AND pe.prestadora_id = pa.prestadora_id
                   WHERE pa.prestadora_id = v_p
                     AND pa.id IN (SELECT DISTINCT (x ->> 'paciente_id')::uuid FROM jsonb_array_elements(v_filas) x)));
END;
$$;


CREATE OR REPLACE FUNCTION "public"."exportar_datos_de_la_persona"("p_persona" "uuid", "p_origen" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
DECLARE
  v_p         uuid := interno.prestadora_que_exporta();
  v_persona   jsonb;
  v_pacientes jsonb;
  v_ids       jsonb;
  v_versiones jsonb := '[]'::jsonb;
BEGIN
  -- Los datos que la Prestadora tiene de una persona, para entregárselos. La historia de su
  -- registro clínico pasa por leer_informacion_de_salud, que anota la lectura en el registro de
  -- accesos. NULL si la persona no existe o quien exporta no la ve.
  SELECT to_jsonb(pe) INTO v_persona
    FROM public.personas pe
   WHERE pe.id = p_persona AND pe.prestadora_id = v_p;
  IF v_persona IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT coalesce(jsonb_agg(to_jsonb(pa)), '[]'::jsonb) INTO v_pacientes
    FROM public.pacientes pa
   WHERE pa.persona_id = p_persona AND pa.prestadora_id = v_p;

  SELECT coalesce(jsonb_agg(x -> 'id'), '[]'::jsonb) INTO v_ids
    FROM jsonb_array_elements(v_pacientes) x;

  IF jsonb_array_length(v_ids) > 0 THEN
    v_versiones := public.leer_informacion_de_salud(
      'versiones_registro_clinico', p_origen, NULL,
      jsonb_build_array(
        jsonb_build_object('columna', 'paciente_id', 'op', 'in', 'valor', v_ids),
        jsonb_build_object('columna', 'prestadora_id', 'op', 'eq', 'valor', v_p)),
      '[{"columna":"momento","desc":false}]'::jsonb);
  END IF;

  RETURN jsonb_build_object(
    'persona', v_persona,
    'pacientes', v_pacientes,
    'clientes', (SELECT coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb)
                   FROM public.clientes c
                  WHERE c.contratante_persona_id = p_persona AND c.prestadora_id = v_p),
    'personas_autorizadas', (SELECT coalesce(jsonb_agg(to_jsonb(a)), '[]'::jsonb)
                               FROM public.personas_autorizadas a
                              WHERE a.persona_id = p_persona AND a.prestadora_id = v_p),
    'versiones_registro_clinico', coalesce(v_versiones, '[]'::jsonb));
END;
$$;


CREATE OR REPLACE FUNCTION "public"."exportar_solicitudes_de_derechos"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
DECLARE
  v_p uuid := interno.prestadora_que_exporta();
BEGIN
  -- Las solicitudes de derechos de la Prestadora, la que vence primero arriba, con la persona que
  -- pidió y los días de aviso de su plazo.
  RETURN (
    SELECT coalesce(jsonb_agg(
             jsonb_build_object(
               'id', s.id, 'persona_id', s.persona_id, 'tipo', s.tipo, 'recibida_en', s.recibida_en,
               'vence_en', s.vence_en, 'estado', s.estado, 'respondida_en', s.respondida_en,
               'cargada_en', s.cargada_en,
               'persona', CASE WHEN pe.id IS NULL THEN NULL ELSE jsonb_build_object(
                            'nombre', pe.nombre, 'apellido', pe.apellido, 'nombre_visible', pe.nombre_visible) END,
               'plazo', CASE WHEN pl.id IS NULL THEN NULL ELSE jsonb_build_object('dias_de_aviso', pl.dias_de_aviso) END)
             ORDER BY s.vence_en ASC NULLS LAST, s.recibida_en ASC),
           '[]'::jsonb)
      FROM public.solicitudes_de_derechos s
      LEFT JOIN public.personas pe ON pe.id = s.persona_id AND pe.prestadora_id = s.prestadora_id
      LEFT JOIN public.plazos_de_respuesta_de_derechos pl ON pl.id = s.plazo_id
     WHERE s.prestadora_id = v_p);
END;
$$;


-- Las modalidades de trabajo encendidas de la Prestadora. No es una exportación, pero la interfaz
-- la lee al arrancar para saber qué secciones mostrar, también pasados los días de consulta.
CREATE OR REPLACE FUNCTION "public"."modalidades_activas_de_la_sesion"() RETURNS "text"[]
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
DECLARE
  v_p uuid := interno.prestadora_actual();
BEGIN
  IF v_p IS NULL THEN
    RETURN ARRAY[]::text[];
  END IF;
  IF interno.estado_de_la_consulta_de_la_sesion() = 'afuera' THEN
    RAISE EXCEPTION 'prestadora_suspendida' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce((SELECT array_agg(m.modalidad ORDER BY m.modalidad)
                     FROM public.prestadora_modalidades m
                    WHERE m.prestadora_id = v_p AND m.activa), ARRAY[]::text[]);
END;
$$;


REVOKE ALL ON FUNCTION "public"."exportar_para_facturar"("p_desde" "date", "p_hasta" "date") FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."exportar_para_facturar"("p_desde" "date", "p_hasta" "date") FROM "anon";
GRANT ALL ON FUNCTION "public"."exportar_para_facturar"("p_desde" "date", "p_hasta" "date") TO "authenticated";
REVOKE ALL ON FUNCTION "public"."exportar_registro_de_accesos_por_borrar"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."exportar_registro_de_accesos_por_borrar"() FROM "anon";
GRANT ALL ON FUNCTION "public"."exportar_registro_de_accesos_por_borrar"() TO "authenticated";
REVOKE ALL ON FUNCTION "public"."exportar_datos_de_la_persona"("p_persona" "uuid", "p_origen" "text") FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."exportar_datos_de_la_persona"("p_persona" "uuid", "p_origen" "text") FROM "anon";
GRANT ALL ON FUNCTION "public"."exportar_datos_de_la_persona"("p_persona" "uuid", "p_origen" "text") TO "authenticated";
REVOKE ALL ON FUNCTION "public"."exportar_solicitudes_de_derechos"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."exportar_solicitudes_de_derechos"() FROM "anon";
GRANT ALL ON FUNCTION "public"."exportar_solicitudes_de_derechos"() TO "authenticated";
REVOKE ALL ON FUNCTION "public"."modalidades_activas_de_la_sesion"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."modalidades_activas_de_la_sesion"() FROM "anon";
GRANT ALL ON FUNCTION "public"."modalidades_activas_de_la_sesion"() TO "authenticated";


-- El dueño de las cinco es el rol exportacion. Para traspasarlas necesita crear en public, y se le
-- quita en seguida. Los permisos se dan antes, porque después sólo los podría dar el dueño nuevo.
GRANT CREATE ON SCHEMA "public" TO "exportacion";
ALTER FUNCTION "public"."exportar_para_facturar"("p_desde" "date", "p_hasta" "date") OWNER TO "exportacion";
ALTER FUNCTION "public"."exportar_registro_de_accesos_por_borrar"() OWNER TO "exportacion";
ALTER FUNCTION "public"."exportar_datos_de_la_persona"("p_persona" "uuid", "p_origen" "text") OWNER TO "exportacion";
ALTER FUNCTION "public"."exportar_solicitudes_de_derechos"() OWNER TO "exportacion";
ALTER FUNCTION "public"."modalidades_activas_de_la_sesion"() OWNER TO "exportacion";
REVOKE CREATE ON SCHEMA "public" FROM "exportacion";


-- LA POLÍTICA DEL FRENO DE LECTURA, una por tabla. Es restrictiva: se suma a las demás y no abre
-- nada que ellas cierren.

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."accesos_de_emergencia" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."accesos_intermediacion" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."aclaraciones_reporte" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."alarmas_de_presencia" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."alarmas_tomadas" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."alertas" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."alertas_tempranas_turno_guardia" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."antecedentes_del_cliente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."antecedentes_del_legajo" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."apoderados" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."archivos_por_borrar" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."asignaciones_de_turno_guardia" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."asistente_lugares" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."asistentes" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."auditoria_advertencias_legales" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."auditoria_asignaciones_con_aviso" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."auditoria_cambio_dueno_push" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."auditoria_de_accesos" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."auditoria_reasignaciones_por_emergencia" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."auditoria_respuesta_automatica_whatsapp" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."ausencias" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."ausencias_cambios_de_fecha" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."autorizaciones_monitoreo_paciente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."avisos_baja_servicio_con_deuda" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."avisos_comerciales_procesados" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."avisos_de_documento_enviados" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."avisos_de_email_cambiado" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."bajas_de_servicio" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."bases_de_datos_inscriptas" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."calificaciones_asistente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."cambios_de_clave_habilitados" AS RESTRICTIVE FOR SELECT TO "authenticated" USING ((("usuario_id" = ( SELECT "auth"."uid"() AS "uid")) OR (CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."cambios_de_la_decision" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."cargas_sujetas_a_aprobacion" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."certificados" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."cierre_servicio_asistentes" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."cierres_servicio_paciente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."clientes" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."coberturas_de_ausencia" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."cobros_cliente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."cobros_intermediacion" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."codigos_al_telefono" AS RESTRICTIVE FOR SELECT TO "authenticated" USING ((("usuario_id" = ( SELECT "auth"."uid"() AS "uid")) OR (CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."codigos_de_presencia" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."conceptos_liquidacion" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."condiciones_comerciales_servicio" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."conexiones_con_software_externo" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."configuracion_ajuste_del_legajo" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."configuracion_alarmas_tomadas" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."configuracion_alertas_ia" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."configuracion_ausencia_automatica" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."configuracion_ausencias" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."configuracion_aviso_cierre_del_servicio" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."configuracion_aviso_turno_guardia_sin_cubrir" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."configuracion_calculo_candidatos" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."configuracion_de_hce" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."configuracion_equipo_paciente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."configuracion_escalada_coordinador" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."configuracion_escalada_relevo" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."configuracion_facturacion_clientes" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."configuracion_funciones_intermediacion" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."configuracion_incidentes_turno_guardia_sin_cubrir" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."configuracion_medicacion" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."configuracion_mensaje_de_texto_prestadora" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."configuracion_notificaciones" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."configuracion_pago_asistentes" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."configuracion_prestadora" AS RESTRICTIVE FOR SELECT TO "authenticated" USING ((("prestadora_id" = ( SELECT "interno"."prestadora_actual"() AS "prestadora_actual")) OR (CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."configuracion_reclutamiento" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."configuracion_referencias_laborales" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."configuracion_respuesta_automatica_whatsapp" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."configuracion_visibilidad_app" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."configuracion_whatsapp_prestadora" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."congelamientos_por_reclamo" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."consentimientos_asistente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."consentimientos_medicacion" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."consentimientos_paciente_solo" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."consentimientos_pagador" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."constancias_de_revision_del_registro_de_accesos" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."consultas_a_hce" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."consultas_a_hce_congeladas" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."consultas_de_relevo" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."contactos_emergencia_cliente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."contactos_vistos_intermediacion" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."contenidos" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."contenidos_archivos" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."controles_de_ubicacion_del_turno_guardia" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."conversaciones_intermediacion" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."conversaciones_leidas" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."conversaciones_whatsapp" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."correcciones_factura_cliente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."cortes_de_consultas_a_hce" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."cronograma_de_guardias" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."datos_bancarios_asistente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."datos_reservados_asistente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."decisiones_de_coordinacion" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."desafios_de_llave" AS RESTRICTIVE FOR SELECT TO "authenticated" USING ((("usuario_id" = ( SELECT "auth"."uid"() AS "uid")) OR (CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."descansos_turno_guardia" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."descuentos_del_servicio" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."documentos_asistente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."documentos_pagador" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."domicilio_asistente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."domicilios_temporales_paciente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."egresos_sin_relevo" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."elecciones_de_horas" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."emergencias_turno_guardia" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."enlaces_consentimiento_pagador" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."entrevistas_postulacion" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."envios_de_correo" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."equipo_servicio" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."equipos_conocidos" AS RESTRICTIVE FOR SELECT TO "authenticated" USING ((("usuario_id" = ( SELECT "auth"."uid"() AS "uid")) OR (CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."escalones_de_alarma_avisados" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."especialidad_que_pide_la_tarea" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."especialidades" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."especialidades_asistente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."estados_de_cuenta_externos" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."etapas_incorporacion_asistente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."excepciones_de_relevo" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."excepciones_por_documentos" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."extensiones_de_turno_guardia" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."facturas_cliente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."facturas_cliente_items" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."finales_turno_guardia_sin_cubrir" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."formas_de_cobro_intermediacion" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."formulario_campos" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."formulario_secciones" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."formularios_declarados" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."frecuencia_pago_asistente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."funciones_contratadas" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."historia_anterior_del_paciente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."hospitalizaciones_paciente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."importaciones_prestadora" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."incidentes_de_seguridad" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."incidentes_relevo" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."incidentes_turno_guardia_sin_cubrir" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."indicaciones_medicacion" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."informacion_de_salud_del_paciente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."informes_obra_social" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."inscripcion_del_responsable_de_las_bases" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."instrucciones_acceso_personas_autorizadas" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."interrupciones_de_cobertura" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."liquidaciones_asistente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."liquidaciones_asistente_items" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."lista_de_comprobacion_baja_servicio" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."lista_precios" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."listas_de_opciones" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."llaves_de_dispositivo" AS RESTRICTIVE FOR SELECT TO "authenticated" USING ((("usuario_id" = ( SELECT "auth"."uid"() AS "uid")) OR (CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."lugares" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."mensajes_asistente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."mensajes_del_sistema" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."mensajes_intermediacion" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."mensajes_whatsapp" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."motivos_aviso_previo_turno_guardia" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."motivos_cierre_servicio" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."motivos_cierre_turno_guardia" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."motivos_reactivacion_servicio" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."motivos_resolucion" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."motivos_sustitucion_turno_guardia" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."motivos_viatico_turno_guardia" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."notificaciones_cierre_servicio" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."opciones_de_lista" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."organismos_por_tipo_documento" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."pacientes" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."pacientes_de_incidentes" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."pagadores_del_servicio" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."pedidos_de_clave_nueva" AS RESTRICTIVE FOR SELECT TO "authenticated" USING ((("usuario_id" = ( SELECT "auth"."uid"() AS "uid")) OR (CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."pedidos_de_codigo_al_telefono" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."pedidos_de_importacion" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."permisos_de_acceso" AS RESTRICTIVE FOR SELECT TO "authenticated" USING ((("admin_id" = ( SELECT "auth"."uid"() AS "uid")) OR (CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."permisos_personas_autorizadas" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."permisos_prestadora" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."personal_emergencia" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."personas" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."personas_autorizadas" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."plantillas_whatsapp" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."plazos_de_ubicacion_avisados" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."postulaciones" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."prestaciones" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."prestadora_modalidades" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."prestadoras" AS RESTRICTIVE FOR SELECT TO "authenticated" USING ((("id" = ( SELECT "interno"."prestadora_actual"() AS "prestadora_actual")) OR (CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."propuestas_de_ajuste_del_legajo" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."propuestas_de_ajuste_por_indice" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."prorrogas_de_gracia_documento" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."push_subscriptions" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."rangos_referencia_vitales" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."reactivaciones_de_servicio" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."referencias_laborales_asistente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."registro_actividad" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."reglas_de_los_mensajes" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."relacion_laboral_asistente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."relaciones_laborales" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."remuneraciones_asistente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."remuneraciones_asistente_anteriores" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."reportes" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."resoluciones" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."respuestas_preparadas_whatsapp" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."restricciones_de_cobranza" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."salidas_con_el_paciente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."secretos_de_terceros" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."series_turnos_guardia" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."series_turnos_guardia_pacientes" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."servicios" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."solicitudes_de_derechos" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."tareas_del_servicio" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."tareas_que_alcanza_la_prohibicion" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."tareas_tipo_asistente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."telefonos_de_la_persona" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."textos_autorizacion_signos_vitales" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."textos_consentimiento_medicacion" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."textos_consentimiento_pagador" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."tipos_asistente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."tipos_de_cambio_del_resumen_de_pago" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."tipos_documento_asistente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."tipos_documento_pagador" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."tipos_documento_por_tipo_asistente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."tokens_activacion_cuenta" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."tokens_recuperacion_clave" AS RESTRICTIVE FOR SELECT TO "authenticated" USING ((("usuario_id" = ( SELECT "auth"."uid"() AS "uid")) OR (CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."turno_guardia_comprobaciones" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."turno_guardia_guardias" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."turno_guardia_pacientes" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."turnos_guardia" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."turnos_guardia_cobertura" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."turnos_guardia_tracking_gps" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."turnos_sin_cubrir_avisados" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."uso_ia" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."usuario_lugares" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."usuarios" AS RESTRICTIVE FOR SELECT TO "authenticated" USING ((("id" = ( SELECT "auth"."uid"() AS "uid")) OR (CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."valores_acordados_del_servicio" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."valores_de_indice" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."verificaciones_asistente" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."versiones_registro_clinico" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."vias_que_alcanza_la_prohibicion" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."viaticos_de_cobertura" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."zona_lugares" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));

CREATE POLICY "zz_lectura_durante_la_suspension" ON "public"."zonas_cobertura" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));


-- El depósito de archivos: pasados los días de consulta, o para quien perdió el acceso, sólo el
-- logo de la Prestadora, que se lee con dirección pública de todos modos.
CREATE POLICY "zz_lectura_durante_la_suspension" ON "storage"."objects" AS RESTRICTIVE FOR SELECT TO "authenticated" USING ((("bucket_id" = 'marca-prestadoras'::"text") OR (CURRENT_USER = 'exportacion'::"name") OR ( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension")));


-- LAS DOS VISTAS que leen con los permisos de su dueño: la política de las tablas no las alcanza,
-- así que llevan la misma condición escrita adentro.
CREATE OR REPLACE VIEW "public"."prestaciones_sin_importes" WITH ("security_barrier"='true') AS
 SELECT "id",
    "prestadora_id",
    "servicio_id",
    "paciente_id",
    "tipo_servicio",
    "configuracion",
    "nota",
    "estado",
    "vigente_desde",
    "vigente_hasta",
    "prestacion_anterior_id",
    "created_at",
    ("forma_de_precio" IS NOT NULL) AS "tiene_precio"
   FROM "public"."prestaciones" "p"
  WHERE (("prestadora_id" = "interno"."prestadora_actual"()) AND "interno"."ve_la_prestacion"("paciente_id") AND (( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension") OR (CURRENT_USER = 'exportacion'::"name")));

COMMENT ON VIEW "public"."prestaciones_sin_importes" IS 'Las prestaciones de los Pacientes que ve quien inició sesión, sin el precio. Es lo que lee la Coordinadora; la tabla con el precio la leen la administración y quien gestiona la facturación.';

CREATE OR REPLACE VIEW "public"."saldos_cliente" WITH ("security_barrier"='true') AS
 SELECT "factura_id",
    "prestadora_id",
    "cliente_id",
    "periodo",
    "moneda",
    "monto_total",
    "monto_facturado",
    "comprobante_tipo",
    "comprobante_numero",
    "facturado_at",
    "correcciones_neto",
    "correcciones_contadas",
    "monto_a_cobrar",
    "cobrado",
    "saldo",
    "estado",
    "estado_guardado",
    "fecha_emision",
    "fecha_vencimiento",
    "cobros_contados",
    "ultimo_cobro_fecha",
    "origenes",
    "actualizado_en",
    "servicio_id",
    "periodo_hasta"
   FROM "interno"."saldos_de_las_facturas" "s"
  WHERE (((("prestadora_id" = "interno"."prestadora_actual"()) AND ("interno"."gestiona_la_facturacion"() OR "interno"."ve_el_estado_de_cuenta"())) OR (("cliente_id" = "interno"."cliente_id_de_usuario"("auth"."uid"())) AND "interno"."persona_autorizada_puede"("auth"."uid"(), 'persona_autorizada_dinero'::"text"))) AND (( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension") OR (CURRENT_USER = 'exportacion'::"name")));

COMMENT ON VIEW "public"."saldos_cliente" IS 'El saldo de cada factura de Cliente: lo que se le reclama menos lo cobrado, con el estado calculado, de que origenes salio el dato y cuando se actualizo. Unico punto de verdad de esa resta.';


-- EL PORTERO. PostgREST lo corre antes de cada pedido. Para quien no es una persona con sesión no
-- hace nada. A quien perdió el acceso lo frena entero. Al Administrador con los días de consulta
-- vencidos le deja sólo lo que hace falta para llegar a las exportaciones: las funciones de la
-- lista, su propia cuenta, la fila de su Prestadora, las tablas sin Prestadora (las listas que
-- trae el producto) y las tablas libres del freno de escritura, cuya lectura igual cierra la
-- política de cada una. Las funciones de la base que se saltean la protección por fila quedan
-- cerradas: ninguna política las alcanza, y por eso las cierra el portero.
CREATE OR REPLACE FUNCTION "interno"."portero_de_la_suspension"() RETURNS "void"
    LANGUAGE "plpgsql" STABLE
    SET "search_path" TO ''
    AS $$
DECLARE
  v_ruta   text;
  v_nombre text;
  v_estado text;
BEGIN
  IF (auth.jwt() ->> 'role') IS DISTINCT FROM 'authenticated' THEN
    RETURN;
  END IF;

  v_ruta := coalesce(current_setting('request.path', true), '');
  v_estado := interno.estado_de_la_consulta_de_la_sesion();
  IF v_estado IN ('activa', 'en_consulta', 'sin_prestadora') THEN
    RETURN;
  END IF;

  IF v_ruta = '/rpc/estado_de_la_consulta_de_la_sesion' THEN
    RETURN;
  END IF;

  IF v_estado = 'afuera' THEN
    RAISE EXCEPTION 'prestadora_suspendida' USING ERRCODE = '42501';
  END IF;

  IF v_estado = 'vencida' THEN
    IF v_ruta LIKE '/rpc/%' THEN
      v_nombre := substr(v_ruta, 6);
      IF v_nombre IN ('tiene_permiso_la_sesion', 'permisos_efectivos_de_la_sesion', 'funciones_habilitadas',
                      'consultas_a_hce_por_vencer', 'modalidades_activas_de_la_sesion',
                      'exportar_para_facturar', 'exportar_registro_de_accesos_por_borrar',
                      'exportar_datos_de_la_persona', 'exportar_solicitudes_de_derechos') THEN
        RETURN;
      END IF;
    ELSE
      v_nombre := substr(v_ruta, 2);
      IF v_nombre IN ('usuarios', 'prestadoras', 'configuracion_prestadora', 'permisos_de_acceso')
         OR v_nombre = ANY (interno.tablas_libres_del_solo_lectura())
         OR (v_nombre <> '' AND v_nombre !~ '/' AND EXISTS (
               SELECT 1 FROM pg_catalog.pg_class c
                 JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = 'public' AND c.relname = v_nombre
                  AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a
                                   WHERE a.attrelid = c.oid AND a.attname = 'prestadora_id' AND NOT a.attisdropped)
                  AND c.relname <> 'prestadoras')) THEN
        RETURN;
      END IF;
    END IF;
  END IF;

  -- Cualquier otro caso, también un estado que no se conoce: cerrado.
  RAISE EXCEPTION 'prestadora_en_solo_lectura' USING ERRCODE = 'CT423';
END;
$$;


ALTER FUNCTION "interno"."portero_de_la_suspension"() OWNER TO "postgres";

REVOKE ALL ON FUNCTION "interno"."portero_de_la_suspension"() FROM PUBLIC;
GRANT ALL ON FUNCTION "interno"."portero_de_la_suspension"() TO "anon";
GRANT ALL ON FUNCTION "interno"."portero_de_la_suspension"() TO "authenticated";
GRANT ALL ON FUNCTION "interno"."portero_de_la_suspension"() TO "service_role";
GRANT ALL ON FUNCTION "interno"."portero_de_la_suspension"() TO "trabajo_sin_persona";
GRANT ALL ON FUNCTION "interno"."portero_de_la_suspension"() TO "copia_de_respaldo";

-- El portero corre con el rol de quien pide y consulta la lista única de tablas libres: es sólo
-- una lista de nombres, sin datos.
GRANT EXECUTE ON FUNCTION "interno"."tablas_libres_del_solo_lectura"() TO "authenticated";

ALTER ROLE "authenticator" SET "pgrst.db_pre_request" TO 'interno.portero_de_la_suspension';


-- LA ENTRADA. A una persona que perdió el acceso no se le arma el pase: el servicio de acceso
-- contesta 403 con el mensaje 'prestadora_suspendida', que la pantalla de ingreso ya muestra. Vale
-- también al renovar la sesión, así que la que estaba abierta se cierra en la próxima renovación.
CREATE OR REPLACE FUNCTION interno.armar_el_pase(event jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $$
DECLARE
  v_cuenta   interno.cuentas_automaticas;
  v_alarma   interno.alarma_de_las_cuentas_automaticas;
  v_entradas integer;
  v_datos    jsonb;
BEGIN
  SELECT * INTO v_cuenta FROM interno.cuentas_automaticas
   WHERE id = (event ->> 'user_id')::uuid;

  -- Una persona: el pase sale como siempre.
  IF NOT FOUND THEN
    -- Una persona cuya Prestadora está suspendida, salvo el Administrador y el soporte: sin pase.
    IF interno.cuenta_frenada_por_la_suspension((event ->> 'user_id')::uuid) THEN
      RETURN jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'prestadora_suspendida'));
    END IF;
    RETURN event;
  END IF;

  -- Sólo se cuentan las entradas con contraseña: renovar el pase no es entrar.
  IF event ->> 'authentication_method' = 'password' THEN
    SELECT * INTO v_alarma FROM interno.alarma_de_las_cuentas_automaticas;
    -- Sin la regla no se sabe cuántas son demasiadas: no entra nadie.
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Falta la regla de la alarma de las cuentas automáticas';
    END IF;

    DELETE FROM interno.entradas_de_cuentas_automaticas
     WHERE cuenta_id = v_cuenta.id AND creada_en < now() - v_alarma.ventana;
    INSERT INTO interno.entradas_de_cuentas_automaticas (cuenta_id, prestadora_id)
      VALUES (v_cuenta.id, v_cuenta.prestadora_id);
    SELECT count(*) INTO v_entradas FROM interno.entradas_de_cuentas_automaticas
     WHERE cuenta_id = v_cuenta.id;

    -- La cuenta que pide la lista: se anota la alarma una vez por ventana, y sigue entrando.
    IF v_cuenta.prestadora_id IS NULL AND v_entradas = v_alarma.entradas_maximas + 1 THEN
      INSERT INTO interno.alarmas_de_cuentas_automaticas (cuenta_id, prestadora_id, cuenta, entradas, ventana)
        SELECT v_cuenta.id, NULL, split_part(u.email, '@', 1), v_entradas, v_alarma.ventana
          FROM auth.users u WHERE u.id = v_cuenta.id;
    END IF;

    IF v_cuenta.prestadora_id IS NOT NULL AND v_entradas > v_alarma.entradas_maximas THEN
      INSERT INTO interno.alarmas_de_cuentas_automaticas (cuenta_id, prestadora_id, cuenta, entradas, ventana)
        SELECT v_cuenta.id, v_cuenta.prestadora_id, split_part(u.email, '@', 1), v_entradas, v_alarma.ventana
          FROM auth.users u WHERE u.id = v_cuenta.id;
      -- Contraseña nueva y todas las sesiones cerradas, también la de esta entrada. El servidor
      -- pide la nueva en su próxima entrada; quien tenía la vieja queda afuera.
      PERFORM interno.poner_contrasena_nueva(v_cuenta.id);
      DELETE FROM interno.entradas_de_cuentas_automaticas WHERE cuenta_id = v_cuenta.id;
      -- El pase de esta entrada sale igual, porque si no Supabase deshace todo lo anterior. Pero
      -- sale sin rol de trabajo y sin Prestadora: no abre nada.
      RETURN jsonb_build_object('claims',
        ((event -> 'claims') - 'prestadora_id' - 'trabajo') || jsonb_build_object('role', 'anon'));
    END IF;
  END IF;

  v_datos := (event -> 'claims') || jsonb_build_object('role', v_cuenta.rol);
  IF v_cuenta.prestadora_id IS NOT NULL THEN
    v_datos := v_datos || jsonb_build_object('prestadora_id', v_cuenta.prestadora_id);
  END IF;
  IF v_cuenta.trabajo IS NOT NULL THEN
    v_datos := v_datos || jsonb_build_object('trabajo', v_cuenta.trabajo);
  ELSE
    v_datos := v_datos - 'trabajo';
  END IF;
  RETURN jsonb_build_object('claims', v_datos);
END;
$$;


-- EL CONTROL. Toda tabla de public con columna de Prestadora, y la de las Prestadoras, tiene la
-- política del freno de lectura; y no hay otra vista que lea con los permisos de su dueño. Si
-- falta algo, la migración entera no corre.
DO $control$
DECLARE
  v_faltan text;
  v_vistas text;
BEGIN
  SELECT string_agg(c.relname, ', ') INTO v_faltan
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relispartition
     AND (c.relname = 'prestadoras' OR EXISTS (
           SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'prestadora_id' AND NOT a.attisdropped))
     AND NOT EXISTS (SELECT 1 FROM pg_policies p
                      WHERE p.schemaname = 'public' AND p.tablename = c.relname
                        AND p.policyname = 'zz_lectura_durante_la_suspension'
                        AND p.permissive = 'RESTRICTIVE' AND p.cmd = 'SELECT');
  IF v_faltan IS NOT NULL THEN
    RAISE EXCEPTION 'Tablas sin el freno de lectura: %', v_faltan;
  END IF;

  SELECT string_agg(c.relname, ', ') INTO v_vistas
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind IN ('v', 'm')
     AND NOT coalesce('security_invoker=true' = ANY (c.reloptions), false)
     AND c.relname NOT IN ('prestaciones_sin_importes', 'saldos_cliente');
  IF v_vistas IS NOT NULL THEN
    RAISE EXCEPTION 'Vistas que leen con los permisos de su dueño sin el freno de lectura: %', v_vistas;
  END IF;
END
$control$;

COMMIT;

NOTIFY pgrst, 'reload schema';
NOTIFY pgrst, 'reload config';
