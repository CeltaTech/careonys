-- El respaldo de cada Prestadora lleva también los catálogos generales a los que apuntan sus datos.
--
-- La restauración probada lo encontró: una base nueva se construye con las migraciones, y las
-- filas de catálogo que una migración da de alta con un identificador al azar —el índice de
-- precios, las vías de administración, los textos de consentimiento— nacen ahí con otro
-- identificador. Las filas de la Prestadora que apuntaban a las de antes quedaban apuntando a
-- nada. Y una fila de catálogo agregada después, fuera de las migraciones, no estaba en ningún
-- lado.
--
-- Entran las tablas de `public` sin columna de Prestadora a las que apunta, directa o
-- indirectamente, alguna tabla del respaldo. Son catálogos comunes a todas las Prestadoras, sin
-- datos de ninguna persona, y entran enteros. Una tabla nueva de ese tipo entra sola.
--
-- Y entran las filas comunes de las tablas de las Prestadoras: las que no tienen Prestadora, como
-- los mensajes del sistema, los tipos de Asistente o los valores del índice que trae el producto.
-- Tampoco estaban en ningún respaldo. Queda afuera toda fila sin Prestadora que apunta a una
-- cuenta, porque es de una persona y no es común.
--
-- Las dos funciones siguen siendo lo único que la cuenta `copia_de_respaldo` puede llamar.

CREATE OR REPLACE FUNCTION public.tablas_del_respaldo() RETURNS SETOF text
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path TO ''
AS $$
BEGIN
  IF auth.jwt() ->> 'role' IS DISTINCT FROM 'copia_de_respaldo' OR interno.prestadora_actual() IS NULL THEN
    RAISE EXCEPTION 'Sin permiso para la copia de respaldo' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
    WITH RECURSIVE de_la_prestadora AS (
      SELECT c.oid
        FROM pg_catalog.pg_class c
       WHERE c.relnamespace = 'public'::regnamespace
         AND c.relkind IN ('r', 'p') AND NOT c.relispartition
         AND (c.relname = 'prestadoras'
              OR EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a
                          WHERE a.attrelid = c.oid AND a.attname = 'prestadora_id' AND NOT a.attisdropped))
    ),
    apuntadas (oid) AS (
      SELECT k.confrelid FROM pg_catalog.pg_constraint k
       WHERE k.contype = 'f' AND k.conrelid IN (SELECT oid FROM de_la_prestadora)
      UNION
      SELECT k.confrelid FROM pg_catalog.pg_constraint k JOIN apuntadas p ON k.conrelid = p.oid
       WHERE k.contype = 'f'
    )
    SELECT 'public.prestadoras'
    UNION ALL
    (SELECT 'public.' || c.relname::text
       FROM pg_catalog.pg_class c
      WHERE c.oid IN (SELECT oid FROM de_la_prestadora) AND c.relname <> 'prestadoras'
      ORDER BY c.relname)
    UNION ALL
    (SELECT 'public.' || c.relname::text
       FROM pg_catalog.pg_class c
      WHERE c.oid IN (SELECT oid FROM apuntadas)
        AND c.oid NOT IN (SELECT oid FROM de_la_prestadora)
        AND c.relnamespace = 'public'::regnamespace
        AND c.relkind IN ('r', 'p') AND NOT c.relispartition
      ORDER BY c.relname)
    UNION ALL
    SELECT unnest(ARRAY['auth.users', 'auth.identities', 'auth.mfa_factors']);
END;
$$;

CREATE OR REPLACE FUNCTION public.filas_del_respaldo(p_tabla text, p_desde integer, p_cantidad integer) RETURNS jsonb
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path TO ''
AS $_$
DECLARE
  v_prestadora uuid := interno.prestadora_actual();
  v_nombre     text[];
  v_filtro     text;
  v_sin_persona text;
  v_orden      text;
  v_filas      jsonb;
BEGIN
  IF auth.jwt() ->> 'role' IS DISTINCT FROM 'copia_de_respaldo' OR v_prestadora IS NULL THEN
    RAISE EXCEPTION 'Sin permiso para la copia de respaldo' USING ERRCODE = '42501';
  END IF;
  IF p_tabla IS NULL OR p_tabla NOT IN (SELECT public.tablas_del_respaldo()) THEN
    RAISE EXCEPTION 'Tabla fuera de la copia de respaldo' USING ERRCODE = '22023';
  END IF;
  IF p_desde IS NULL OR p_desde < 0 OR p_cantidad IS NULL OR p_cantidad NOT BETWEEN 1 AND 5000 THEN
    RAISE EXCEPTION 'Tramo de la copia de respaldo mal pedido' USING ERRCODE = '22023';
  END IF;

  v_nombre := pg_catalog.parse_ident(p_tabla);

  -- Una tabla de las Prestadoras puede tener filas comunes, sin Prestadora, que trae el producto
  -- para todas: entran también. Pero sólo las que no son de ninguna persona: una fila sin
  -- Prestadora que apunta a una cuenta es de alguien, y no es común.
  SELECT coalesce(string_agg(format(' AND t.%I IS NULL', a.attname), '' ORDER BY a.attnum), '')
    INTO v_sin_persona
    FROM pg_catalog.pg_constraint k
    JOIN pg_catalog.pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = ANY (k.conkey)
   WHERE k.conrelid = format('%I.%I', v_nombre[1], v_nombre[2])::regclass AND k.contype = 'f'
     AND k.confrelid IN ('public.usuarios'::regclass, 'auth.users'::regclass);

  v_filtro := CASE
    WHEN p_tabla = 'public.prestadoras'  THEN 't.id = $1'
    WHEN p_tabla = 'auth.users'          THEN 't.id IN (SELECT u.id FROM public.usuarios u WHERE u.prestadora_id = $1)'
    WHEN p_tabla = 'auth.identities'     THEN 't.user_id IN (SELECT u.id FROM public.usuarios u WHERE u.prestadora_id = $1)'
    WHEN p_tabla = 'auth.mfa_factors'    THEN 't.user_id IN (SELECT u.id FROM public.usuarios u WHERE u.prestadora_id = $1)'
    WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a
                  WHERE a.attrelid = format('%I.%I', v_nombre[1], v_nombre[2])::regclass
                    AND a.attname = 'prestadora_id' AND NOT a.attisdropped AND NOT a.attnotnull)
                                         THEN '(t.prestadora_id = $1 OR (t.prestadora_id IS NULL' || v_sin_persona || '))'
    WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a
                  WHERE a.attrelid = format('%I.%I', v_nombre[1], v_nombre[2])::regclass
                    AND a.attname = 'prestadora_id' AND NOT a.attisdropped)
                                         THEN 't.prestadora_id = $1'
    -- Un catálogo general: es de todas las Prestadoras y entra entero.
    ELSE 'true'
  END;

  -- Siempre el mismo orden, el de la clave primaria, para que los tramos no se pisen.
  SELECT string_agg(format('t.%I', a.attname), ', ' ORDER BY array_position(i.indkey::int2[], a.attnum))
    INTO v_orden
    FROM pg_catalog.pg_index i
    JOIN pg_catalog.pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
   WHERE i.indrelid = format('%I.%I', v_nombre[1], v_nombre[2])::regclass AND i.indisprimary;
  IF v_orden IS NULL THEN
    RAISE EXCEPTION 'La tabla % no tiene clave primaria', p_tabla;
  END IF;

  EXECUTE format(
    'SELECT coalesce(jsonb_agg(x.fila), ''[]''::jsonb) FROM (SELECT to_jsonb(t) AS fila FROM %I.%I t WHERE %s ORDER BY %s OFFSET $2 LIMIT $3) x',
    v_nombre[1], v_nombre[2], v_filtro, v_orden)
    INTO v_filas
    USING v_prestadora, p_desde, p_cantidad;

  RETURN v_filas;
END;
$_$;

REVOKE ALL ON FUNCTION public.tablas_del_respaldo() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.filas_del_respaldo(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tablas_del_respaldo() TO copia_de_respaldo;
GRANT EXECUTE ON FUNCTION public.filas_del_respaldo(text, integer, integer) TO copia_de_respaldo;

NOTIFY pgrst, 'reload schema';
