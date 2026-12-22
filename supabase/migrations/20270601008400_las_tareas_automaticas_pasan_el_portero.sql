-- Las tareas automáticas y la copia de respaldo vuelven a trabajar.
--
-- El portero que corre antes de cada pedido preguntaba quién entra con `auth.jwt()`. Las cuentas
-- automáticas (`trabajo_sin_persona` y `copia_de_respaldo`) no tienen permiso sobre el esquema
-- `auth`: la base les rechazaba todos los pedidos con `permission denied for schema auth`. El freno
-- de escritura y la constancia del mensaje de una solicitud de derechos tenían el mismo defecto.
--
-- Las tres funciones leen ahora el mismo dato de la sesión, con la misma expresión que usa
-- `auth.jwt()` por dentro. Lo demás queda igual: las Prestadoras suspendidas siguen limitadas.

CREATE OR REPLACE FUNCTION "interno"."portero_de_la_suspension"() RETURNS "void"
    LANGUAGE "plpgsql" STABLE
    SET "search_path" TO ''
    AS $$
DECLARE
  v_ruta   text;
  v_nombre text;
  v_estado text;
BEGIN
  -- El rol se lee de los datos de la sesión y no con `auth.jwt()`: las cuentas automáticas no
  -- tienen permiso sobre el esquema `auth`, y el pedido entero se cae.
  IF (coalesce(nullif(current_setting('request.jwt.claim', true), ''),
                nullif(current_setting('request.jwt.claims', true), ''))::jsonb ->> 'role') IS DISTINCT FROM 'authenticated' THEN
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


CREATE OR REPLACE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
DECLARE
  -- La columna que dice de qué Prestadora es la fila. En la tabla de las Prestadoras es su id.
  v_columna text := coalesce(TG_ARGV[0], 'prestadora_id');
  v_vieja uuid;
  v_nueva uuid;
BEGIN
  -- Frena sólo lo que carga una persona con sesión. El trabajo sin persona, la copia de respaldo
  -- y las migraciones pasan: levantar la suspensión es trabajo sin persona.
  -- El rol se lee de los datos de la sesión y no con `auth.jwt()`: las cuentas automáticas no
  -- tienen permiso sobre el esquema `auth`, y el pedido entero se cae.
  IF (coalesce(nullif(current_setting('request.jwt.claim', true), ''),
                nullif(current_setting('request.jwt.claims', true), ''))::jsonb ->> 'role') IS DISTINCT FROM 'authenticated' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  IF TG_OP <> 'INSERT' THEN
    v_vieja := (to_jsonb(OLD) ->> v_columna)::uuid;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    v_nueva := (to_jsonb(NEW) ->> v_columna)::uuid;
  END IF;

  -- Una fila sin Prestadora se mide por la Prestadora de quien la carga. Si tampoco se sabe cuál
  -- es, no pasa: falla cerrado.
  IF v_vieja IS NULL AND v_nueva IS NULL THEN
    v_nueva := interno.prestadora_actual();
    IF v_nueva IS NULL THEN
      RAISE EXCEPTION 'prestadora_en_solo_lectura' USING ERRCODE = 'CT423';
    END IF;
  END IF;

  IF (v_vieja IS NOT NULL AND interno.esta_en_solo_lectura(v_vieja))
     OR (v_nueva IS NOT NULL AND v_nueva IS DISTINCT FROM v_vieja AND interno.esta_en_solo_lectura(v_nueva)) THEN
    RAISE EXCEPTION 'prestadora_en_solo_lectura' USING ERRCODE = 'CT423';
  END IF;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;


CREATE OR REPLACE FUNCTION "interno"."solicitud_de_derecho_la_escribe_la_base"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public', 'interno'
    AS $$
DECLARE
  v_vence record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.recibida_en IS NULL OR NEW.recibida_en > now() THEN
      RAISE EXCEPTION 'fecha_invalida' USING ERRCODE = 'P0001';
    END IF;
    NEW.cargada_por      := interno.usuario_de_la_sesion();
    NEW.cargada_en       := now();
    NEW.estado           := 'pendiente';
    NEW.respondida_en    := NULL;
    NEW.respondida_por   := NULL;
    NEW.aviso_enviado_en := NULL;
    SELECT v.plazo_id, v.vence_en INTO v_vence
      FROM interno.vencimiento_de_la_solicitud(NEW.prestadora_id, NEW.tipo, NEW.recibida_en) v;
    NEW.plazo_id := v_vence.plazo_id;
    NEW.vence_en := v_vence.vence_en;
    RETURN NEW;
  END IF;

  -- Lo que no cambia nunca después del alta.
  IF (NEW.prestadora_id, NEW.persona_id, NEW.tipo, NEW.recibida_en, NEW.plazo_id, NEW.vence_en,
      NEW.cargada_por, NEW.cargada_en)
     IS DISTINCT FROM
     (OLD.prestadora_id, OLD.persona_id, OLD.tipo, OLD.recibida_en, OLD.plazo_id, OLD.vence_en,
      OLD.cargada_por, OLD.cargada_en) THEN
    -- Salvo la persona, que puede quedar vacía cuando se la borra del Directorio.
    IF NOT (NEW.persona_id IS NULL AND OLD.persona_id IS NOT NULL
            AND (NEW.prestadora_id, NEW.tipo, NEW.recibida_en, NEW.plazo_id, NEW.vence_en,
                 NEW.cargada_por, NEW.cargada_en)
                IS NOT DISTINCT FROM
                (OLD.prestadora_id, OLD.tipo, OLD.recibida_en, OLD.plazo_id, OLD.vence_en,
                 OLD.cargada_por, OLD.cargada_en)) THEN
      RAISE EXCEPTION 'no_se_edita' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- La constancia del aviso: sólo el trabajo sin persona, una vez.
  IF NEW.aviso_enviado_en IS DISTINCT FROM OLD.aviso_enviado_en THEN
    -- El rol se lee de los datos de la sesión y no con `auth.jwt()`: las cuentas automáticas no
    -- tienen permiso sobre el esquema `auth`, y el pedido entero se cae.
    IF OLD.aviso_enviado_en IS NOT NULL
       OR (coalesce(nullif(current_setting('request.jwt.claim', true), ''),
                nullif(current_setting('request.jwt.claims', true), ''))::jsonb ->> 'role') IS DISTINCT FROM 'trabajo_sin_persona' THEN
      RAISE EXCEPTION 'no_se_edita' USING ERRCODE = 'P0001';
    END IF;
    NEW.aviso_enviado_en := now();
  END IF;

  -- La respuesta: de pendiente a respondida, una vez.
  IF NEW.estado IS DISTINCT FROM OLD.estado THEN
    IF OLD.estado <> 'pendiente' THEN
      RAISE EXCEPTION 'ya_resuelta' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.estado <> 'respondida' THEN
      RAISE EXCEPTION 'dato_invalido' USING ERRCODE = 'P0001';
    END IF;
    NEW.respondida_en  := now();
    NEW.respondida_por := interno.usuario_de_la_sesion();
  ELSIF NEW.respondida_en IS DISTINCT FROM OLD.respondida_en
        OR NEW.respondida_por IS DISTINCT FROM OLD.respondida_por THEN
    RAISE EXCEPTION 'no_se_edita' USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;


NOTIFY pgrst, 'reload schema';
