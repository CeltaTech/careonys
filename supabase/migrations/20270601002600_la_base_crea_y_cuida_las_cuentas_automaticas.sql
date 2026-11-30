-- La base crea y cuida sola las cuentas automáticas de cada Prestadora.
--
-- Hasta ahora las cuentas se creaban a mano y sus contraseñas vivían en el servidor, que tenía
-- que conocerlas todas de antemano. Con cada Prestadora nueva había que crear tres cuentas y
-- agregar tres contraseñas al servidor; y una cuenta desactivada por la alarma quedaba sin
-- funcionar hasta que alguien le pusiera otra contraseña.
--
-- Ahora:
--   - Al darse de alta una Prestadora, la base le crea sus tres cuentas: la del trabajo, la de la
--     copia de respaldo y la de la importación de planillas.
--   - Cada contraseña la genera la base al azar y la guarda en su caja de secretos (Supabase
--     Vault), cifrada. Nadie la ve ni la escribe.
--   - El servidor pide la contraseña de una cuenta con la cuenta que sólo pide la lista, que es la
--     única que la base deja preguntar. La de esa cuenta es la única que el servidor guarda.
--   - Si una cuenta de una Prestadora entra demasiadas veces, la base le pone otra contraseña,
--     cierra todas sus sesiones y anota la alarma. El servidor, en su próxima entrada, pide la
--     contraseña nueva y sigue trabajando. Quien tuviera la vieja queda afuera.
--   - La cuenta que pide la lista no cambia de contraseña ni se desactiva, porque su contraseña
--     vive en el servidor y nadie la repondría: sólo anota la alarma, una vez por ventana.
--
-- Las seis cuentas de las Prestadoras que ya existen reciben acá su contraseña nueva, que queda
-- en la caja de secretos. Las que el servidor tenía guardadas dejan de servir.

-- La contraseña nueva de una cuenta de una Prestadora: la genera, la pone, quita cualquier
-- desactivación, cierra las sesiones abiertas y la guarda en la caja de secretos.
CREATE FUNCTION interno.poner_contrasena_nueva(p_cuenta uuid) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path TO ''
AS $$
DECLARE
  v_contrasena text := encode(extensions.gen_random_bytes(32), 'base64');
  v_nombre     text := 'cuenta_automatica_' || p_cuenta;
  v_secreto    uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM interno.cuentas_automaticas
                  WHERE id = p_cuenta AND prestadora_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Sólo una cuenta automática de una Prestadora recibe su contraseña de la base';
  END IF;

  UPDATE auth.users
     SET encrypted_password = extensions.crypt(v_contrasena, extensions.gen_salt('bf', 10)),
         banned_until = NULL,
         updated_at = now()
   WHERE id = p_cuenta;
  DELETE FROM auth.sessions WHERE user_id = p_cuenta;

  SELECT id INTO v_secreto FROM vault.secrets WHERE name = v_nombre;
  IF v_secreto IS NULL THEN
    PERFORM vault.create_secret(v_contrasena, v_nombre);
  ELSE
    PERFORM vault.update_secret(v_secreto, v_contrasena);
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION interno.poner_contrasena_nueva(uuid) FROM PUBLIC, anon, authenticated;
-- La llama `interno.armar_el_pase`, que corre como `supabase_auth_admin`.
GRANT EXECUTE ON FUNCTION interno.poner_contrasena_nueva(uuid) TO supabase_auth_admin;

-- Las tres cuentas de una Prestadora. Crea sólo las que faltan.
CREATE FUNCTION interno.crear_las_cuentas_automaticas(p_prestadora uuid) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path TO ''
AS $$
DECLARE
  c        record;
  v_id     uuid;
  v_correo text;
BEGIN
  FOR c IN SELECT * FROM (VALUES
      ('trabajo',     'trabajo_sin_persona', NULL::text),
      ('copia',       'copia_de_respaldo',   NULL::text),
      ('importacion', 'trabajo_sin_persona', 'importación de planillas')
    ) AS t (prefijo, rol, trabajo)
  LOOP
    v_correo := c.prefijo || '-' || p_prestadora || '@cuentas-automaticas.invalid';
    CONTINUE WHEN EXISTS (SELECT 1 FROM auth.users WHERE email = v_correo);

    v_id := gen_random_uuid();
    INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                            created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
                            confirmation_token, recovery_token, email_change_token_new, email_change,
                            email_change_token_current, phone_change, phone_change_token,
                            reauthentication_token)
    VALUES ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_correo, '',
            now(), now(), now(), '{"provider":"email","providers":["email"]}', '{}',
            '', '', '', '', '', '', '', '');
    INSERT INTO auth.identities (id, user_id, provider_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
    VALUES (gen_random_uuid(), v_id, v_id::text,
            jsonb_build_object('sub', v_id::text, 'email', v_correo, 'email_verified', true),
            'email', now(), now(), now());
    INSERT INTO interno.cuentas_automaticas (id, prestadora_id, rol, trabajo)
    VALUES (v_id, p_prestadora, c.rol, c.trabajo);

    PERFORM interno.poner_contrasena_nueva(v_id);
  END LOOP;
END;
$$;

REVOKE EXECUTE ON FUNCTION interno.crear_las_cuentas_automaticas(uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION interno.crear_las_cuentas_de_la_prestadora_nueva() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path TO ''
AS $$
BEGIN
  PERFORM interno.crear_las_cuentas_automaticas(NEW.id);
  RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION interno.crear_las_cuentas_de_la_prestadora_nueva() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER crear_las_cuentas_automaticas
  AFTER INSERT ON public.prestadoras
  FOR EACH ROW EXECUTE FUNCTION interno.crear_las_cuentas_de_la_prestadora_nueva();

-- Borrar una cuenta se lleva también su contraseña de la caja de secretos.
CREATE OR REPLACE FUNCTION interno.borrar_la_cuenta_automatica() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path TO ''
AS $$
BEGIN
  DELETE FROM auth.users WHERE id = OLD.id;
  DELETE FROM vault.secrets WHERE name = 'cuenta_automatica_' || OLD.id;
  RETURN NULL;
END;
$$;

-- La contraseña de una cuenta de una Prestadora, para que el servidor entre con ella. Sólo la
-- cuenta que pide la lista puede preguntarla, y sólo recibe contraseñas de cuentas de una
-- Prestadora: la suya propia no está en la caja.
CREATE FUNCTION public.contrasena_de_la_cuenta_automatica(p_correo text) RETURNS text
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path TO ''
AS $$
  SELECT s.decrypted_secret
    FROM interno.cuentas_automaticas c
    JOIN auth.users u ON u.id = c.id
    JOIN vault.decrypted_secrets s ON s.name = 'cuenta_automatica_' || c.id
   WHERE u.email = p_correo
     AND c.prestadora_id IS NOT NULL
     AND auth.jwt() ->> 'role' = 'trabajo_sin_persona'
     AND COALESCE(auth.jwt() ->> 'prestadora_id', '') = ''
     AND auth.jwt() ->> 'trabajo' IS NULL
$$;

REVOKE EXECUTE ON FUNCTION public.contrasena_de_la_cuenta_automatica(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.contrasena_de_la_cuenta_automatica(text) TO trabajo_sin_persona;

-- La alarma ya no desactiva: le cambia la contraseña a la cuenta de una Prestadora, y a la que
-- pide la lista sólo la anota.
CREATE OR REPLACE FUNCTION interno.armar_el_pase(event jsonb) RETURNS jsonb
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

-- El correo de la alarma ya no dice que la cuenta quedó desactivada.
UPDATE public.mensajes_del_sistema
   SET i18n = '{"es-AR": "Cuenta automática con demasiadas entradas", "en": "Automatic account with too many sign-ins", "pt-BR": "Conta automática com entradas em excesso"}'::jsonb
 WHERE clave = 'alarma_de_cuenta_automatica.asunto';
UPDATE public.mensajes_del_sistema
   SET i18n = '{"es-AR": "La cuenta automática {{cuenta}} entró {{entradas}} veces en {{minutos}} minutos.", "en": "The automatic account {{cuenta}} signed in {{entradas}} times in {{minutos}} minutes.", "pt-BR": "A conta automática {{cuenta}} entrou {{entradas}} vezes em {{minutos}} minutos."}'::jsonb
 WHERE clave = 'alarma_de_cuenta_automatica.cuerpo';

-- Las Prestadoras que ya existen: crea las cuentas que les falten y a las que tienen les pone una
-- contraseña nueva, guardada en la caja de secretos.
DO $$
DECLARE
  v_prestadora uuid;
  v_cuenta     uuid;
BEGIN
  FOR v_prestadora IN SELECT id FROM public.prestadoras LOOP
    PERFORM interno.crear_las_cuentas_automaticas(v_prestadora);
  END LOOP;
  FOR v_cuenta IN SELECT id FROM interno.cuentas_automaticas c
                   WHERE c.prestadora_id IS NOT NULL
                     AND NOT EXISTS (SELECT 1 FROM vault.secrets s WHERE s.name = 'cuenta_automatica_' || c.id) LOOP
    PERFORM interno.poner_contrasena_nueva(v_cuenta);
  END LOOP;
END;
$$;

NOTIFY pgrst, 'reload schema';
