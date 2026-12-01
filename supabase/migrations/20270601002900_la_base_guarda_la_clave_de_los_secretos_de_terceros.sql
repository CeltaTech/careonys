-- La base fabrica y guarda la clave de las contraseñas de otros servicios de cada Prestadora.
--
-- Una Prestadora guarda en el sistema las contraseñas con las que habla con otros servicios:
-- WhatsApp, el proveedor de mensajes de texto, el software de cobranzas y el de facturación. El
-- servidor las cifra con una clave propia de esa Prestadora antes de guardarlas.
--
-- Hasta ahora esa clave tenía que llegar al servidor en una variable de entorno, y alguien tenía
-- que fabricarla y cargarla por cada Prestadora. Sin ella la Prestadora no podía guardar ninguna
-- de esas contraseñas.
--
-- Ahora:
--   - La clave vive en la caja de secretos de la base (Supabase Vault), cifrada, una por
--     Prestadora. Nadie la ve ni la escribe.
--   - La primera vez que el servidor la pide, la base la fabrica: 32 bytes al azar.
--   - Sólo la cuenta del trabajo de esa Prestadora puede pedirla. Ninguna cuenta alcanza la clave
--     de otra Prestadora: no hay ninguna que abra las contraseñas de todas.
--   - La clave se guarda con su número de versión, para poder cambiarla algún día sin perder lo que
--     se cifró con la anterior.
--   - Borrar una Prestadora se lleva su clave.

-- La clave de la Prestadora de la cuenta que pide. La fabrica si todavía no existe. Devuelve
-- {"version": 1, "claves": {"1": "<32 bytes en base64>"}}.
CREATE FUNCTION public.clave_de_los_secretos_de_terceros() RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path TO ''
AS $$
DECLARE
  v_prestadora uuid := interno.prestadora_actual();
  v_nombre     text;
  v_guardada   text;
  v_nueva      jsonb;
BEGIN
  -- Sólo la cuenta del trabajo de una Prestadora. La de la lista no tiene Prestadora, y la de la
  -- importación de planillas no maneja contraseñas de otros servicios.
  IF auth.jwt() ->> 'role' IS DISTINCT FROM 'trabajo_sin_persona'
     OR auth.jwt() ->> 'trabajo' IS NOT NULL
     OR v_prestadora IS NULL THEN
    RAISE EXCEPTION 'Sin permiso para la clave de los secretos' USING ERRCODE = '42501';
  END IF;

  v_nombre := 'clave_de_los_secretos_de_terceros_' || v_prestadora;

  SELECT decrypted_secret INTO v_guardada FROM vault.decrypted_secrets WHERE name = v_nombre;
  IF v_guardada IS NOT NULL THEN
    RETURN v_guardada::jsonb;
  END IF;

  -- Una Prestadora por vez: dos pedidos que llegan juntos no fabrican dos claves.
  PERFORM pg_advisory_xact_lock(hashtextextended(v_nombre, 0));
  SELECT decrypted_secret INTO v_guardada FROM vault.decrypted_secrets WHERE name = v_nombre;
  IF v_guardada IS NOT NULL THEN
    RETURN v_guardada::jsonb;
  END IF;

  v_nueva := jsonb_build_object(
    'version', 1,
    'claves', jsonb_build_object('1', encode(extensions.gen_random_bytes(32), 'base64')));
  PERFORM vault.create_secret(v_nueva::text, v_nombre);
  RETURN v_nueva;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.clave_de_los_secretos_de_terceros() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.clave_de_los_secretos_de_terceros() TO trabajo_sin_persona;

-- Borrar una Prestadora se lleva su clave de la caja de secretos.
CREATE FUNCTION interno.borrar_la_clave_de_los_secretos_de_terceros() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path TO ''
AS $$
BEGIN
  DELETE FROM vault.secrets WHERE name = 'clave_de_los_secretos_de_terceros_' || OLD.id;
  RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION interno.borrar_la_clave_de_los_secretos_de_terceros() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER borrar_la_clave_de_los_secretos_de_terceros
  AFTER DELETE ON public.prestadoras
  FOR EACH ROW EXECUTE FUNCTION interno.borrar_la_clave_de_los_secretos_de_terceros();

NOTIFY pgrst, 'reload schema';
