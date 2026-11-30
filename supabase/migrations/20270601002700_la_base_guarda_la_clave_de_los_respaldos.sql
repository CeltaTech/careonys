-- La base guarda la clave de los respaldos de cada Prestadora.
--
-- Cada respaldo de una Prestadora —sus datos y sus archivos— sale cifrado con una clave propia de
-- ella. La clave tiene dos mitades: la pública, que cifra, y la privada, que abre.
--
-- Hasta ahora la mitad pública llegaba al servidor en una variable de entorno, y la privada se
-- guardaba afuera del sistema, a cargo de una persona. Con cada Prestadora nueva alguien tenía que
-- fabricar la clave y cargarla, y sin eso la Prestadora quedaba sin respaldo.
--
-- Ahora:
--   - Las dos mitades viven en la caja de secretos de la base (Supabase Vault), cifradas, una
--     clave por Prestadora. Nadie las ve ni las escribe.
--   - La primera vez que el servidor respalda a una Prestadora, fabrica la clave y la guarda. Desde
--     ahí, cada respaldo pide la mitad pública y cifra con ella.
--   - Sólo la cuenta de la copia de respaldo de esa Prestadora puede pedir su clave. Ninguna cuenta
--     alcanza la clave de otra Prestadora: no hay ninguna que abra todos los respaldos.
--   - Cada vez que alguien pide la mitad privada para abrir un respaldo, queda anotado.
--   - Una clave guardada no se reemplaza nunca: los respaldos ya hechos quedarían sin poder abrirse.
--   - Borrar una Prestadora se lleva su clave.

-- Cada entrega de la mitad privada: cuándo y de qué Prestadora. Queda fuera del registro de
-- actividad que ve la Prestadora, porque la pide el propio sistema para restaurar.
CREATE TABLE interno.entregas_de_la_clave_del_respaldo (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestadora_id uuid NOT NULL,
  entregada_en  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE interno.entregas_de_la_clave_del_respaldo ENABLE ROW LEVEL SECURITY;
-- Sin políticas: sólo la escribe la función que entrega la clave, que corre como su dueño.
REVOKE ALL ON interno.entregas_de_la_clave_del_respaldo FROM PUBLIC, anon, authenticated;

-- La Prestadora de la cuenta de la copia de respaldo que está pidiendo. Cualquier otra cuenta no
-- tiene ninguna: se corta.
CREATE FUNCTION interno.prestadora_de_la_copia_de_respaldo() RETURNS uuid
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path TO ''
AS $$
DECLARE
  v_prestadora uuid := interno.prestadora_actual();
BEGIN
  IF auth.jwt() ->> 'role' IS DISTINCT FROM 'copia_de_respaldo' OR v_prestadora IS NULL THEN
    RAISE EXCEPTION 'Sin permiso para la clave del respaldo' USING ERRCODE = '42501';
  END IF;
  RETURN v_prestadora;
END;
$$;

REVOKE EXECUTE ON FUNCTION interno.prestadora_de_la_copia_de_respaldo() FROM PUBLIC, anon, authenticated;

-- La mitad pública de la clave de la Prestadora, o nada si todavía no tiene.
CREATE FUNCTION public.clave_publica_del_respaldo() RETURNS text
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path TO ''
AS $$
DECLARE
  v_prestadora uuid := interno.prestadora_de_la_copia_de_respaldo();
BEGIN
  RETURN (SELECT decrypted_secret FROM vault.decrypted_secrets
           WHERE name = 'clave_publica_del_respaldo_' || v_prestadora);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.clave_publica_del_respaldo() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.clave_publica_del_respaldo() TO copia_de_respaldo;

-- Guarda la clave que fabricó el servidor, si la Prestadora todavía no tiene una. Devuelve la mitad
-- pública que queda guardada: si dos respaldos fabricaron una a la vez, los dos cifran con la misma.
CREATE FUNCTION public.guardar_la_clave_del_respaldo(p_publica text, p_privada text) RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path TO ''
AS $$
DECLARE
  v_prestadora uuid := interno.prestadora_de_la_copia_de_respaldo();
  v_guardada   text;
BEGIN
  IF p_publica IS NULL OR p_publica !~ '^age1[02-9ac-hj-np-z]{58}$'
     OR p_privada IS NULL OR p_privada !~ '^AGE-SECRET-KEY-1[02-9AC-HJ-NP-Z]{58}$' THEN
    RAISE EXCEPTION 'La clave del respaldo está mal formada' USING ERRCODE = '22023';
  END IF;

  -- Una Prestadora por vez: dos respaldos que llegan juntos no guardan dos claves.
  PERFORM pg_advisory_xact_lock(hashtextextended('clave_del_respaldo_' || v_prestadora, 0));

  SELECT decrypted_secret INTO v_guardada FROM vault.decrypted_secrets
   WHERE name = 'clave_publica_del_respaldo_' || v_prestadora;
  IF v_guardada IS NOT NULL THEN
    RETURN v_guardada;
  END IF;

  PERFORM vault.create_secret(p_privada, 'clave_privada_del_respaldo_' || v_prestadora);
  PERFORM vault.create_secret(p_publica, 'clave_publica_del_respaldo_' || v_prestadora);
  RETURN p_publica;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.guardar_la_clave_del_respaldo(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guardar_la_clave_del_respaldo(text, text) TO copia_de_respaldo;

-- La mitad privada de la clave de la Prestadora, para abrir un respaldo suyo. Queda anotada.
CREATE FUNCTION public.clave_privada_del_respaldo() RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path TO ''
AS $$
DECLARE
  v_prestadora uuid := interno.prestadora_de_la_copia_de_respaldo();
  v_privada    text;
BEGIN
  SELECT decrypted_secret INTO v_privada FROM vault.decrypted_secrets
   WHERE name = 'clave_privada_del_respaldo_' || v_prestadora;
  IF v_privada IS NOT NULL THEN
    INSERT INTO interno.entregas_de_la_clave_del_respaldo (prestadora_id) VALUES (v_prestadora);
  END IF;
  RETURN v_privada;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.clave_privada_del_respaldo() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.clave_privada_del_respaldo() TO copia_de_respaldo;

-- Borrar una Prestadora se lleva su clave de la caja de secretos.
CREATE FUNCTION interno.borrar_la_clave_del_respaldo() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path TO ''
AS $$
BEGIN
  DELETE FROM vault.secrets
   WHERE name IN ('clave_publica_del_respaldo_' || OLD.id, 'clave_privada_del_respaldo_' || OLD.id);
  RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION interno.borrar_la_clave_del_respaldo() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER borrar_la_clave_del_respaldo
  AFTER DELETE ON public.prestadoras
  FOR EACH ROW EXECUTE FUNCTION interno.borrar_la_clave_del_respaldo();

NOTIFY pgrst, 'reload schema';
