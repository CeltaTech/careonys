-- El token es obligatorio para entrar al Panel.
--
-- El token es el número de 6 cifras que muestra una aplicación del teléfono y que cambia cada 30
-- segundos. Toda cuenta del Panel lo usa, en todas las Prestadoras por igual. El backend rechaza
-- cualquier pedido del Panel hecho sin él.
--
-- Esta migración agrega lo único que necesita la base: que el Administrador le pueda quitar el
-- token a un Coordinador que perdió el teléfono. Al volver a entrar, el Coordinador configura uno
-- nuevo. No hay recuperación por correo: esa usaba la clave de servicio, que no se usa.
--
-- El token del propio Administrador lo restablece CeltaTech. Para eso no hay nada acá.

-- La acción nueva del registro de actividad.
INSERT INTO public.catalogo_acciones_registradas (accion, grupo, orden, la_hace_el_sistema)
SELECT v.accion, 'permisos_y_membresia', (SELECT max(orden) FROM public.catalogo_acciones_registradas) + v.n, false
  FROM (VALUES ('baja_del_token', 1)) AS v(accion, n)
 WHERE NOT EXISTS (SELECT 1 FROM public.catalogo_acciones_registradas WHERE accion = v.accion);

-- Quitarle el token a un Coordinador.
--
-- Quién puede: sólo el Administrador de la misma Prestadora, y sólo si él entró con su propio
-- token. La Prestadora sale de la sesión de quien pide, nunca de un dato que venga en el pedido.
--
-- Qué hace: borra el token de esa cuenta y le cierra todas las sesiones, así la próxima vez que
-- entre tiene que configurar uno nuevo. Deja constancia en el registro de actividad.
--
-- Devuelve falso, sin decir por qué, cuando quien pide no puede hacerlo o la cuenta no es un
-- Coordinador de su Prestadora. Así no se puede averiguar qué cuentas existen en otra.
CREATE OR REPLACE FUNCTION public.quitar_el_token(p_usuario uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
DECLARE
  v_quien uuid := auth.uid();
  v_prestadora uuid;
  v_borrados integer;
BEGIN
  IF v_quien IS NULL OR p_usuario IS NULL THEN
    RETURN false;
  END IF;

  -- Quien pide tiene que haber entrado con su token.
  IF coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' THEN
    RETURN false;
  END IF;

  IF NOT coalesce(interno.es_admin_prestadora(), false) THEN
    RETURN false;
  END IF;

  v_prestadora := interno.prestadora_actual();
  IF v_prestadora IS NULL THEN
    RETURN false;
  END IF;

  -- Sólo un Coordinador de la misma Prestadora.
  PERFORM 1
     FROM usuarios
    WHERE id = p_usuario
      AND prestadora_id = v_prestadora
      AND rol = 'coordinador'
      FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  DELETE FROM auth.mfa_factors WHERE user_id = p_usuario;
  GET DIAGNOSTICS v_borrados = ROW_COUNT;

  -- Sin sesiones abiertas, la cuenta vuelve a pasar por la configuración del token.
  DELETE FROM auth.sessions WHERE user_id = p_usuario;

  IF v_borrados > 0 THEN
    INSERT INTO registro_actividad (prestadora_id, usuario_id, accion, tabla_afectada, registro_id)
    VALUES (v_prestadora, v_quien, 'baja_del_token', 'usuarios', p_usuario);
  END IF;

  RETURN true;
END;
$$;

COMMENT ON FUNCTION public.quitar_el_token(uuid) IS
  'El Administrador le quita el token a un Coordinador de su Prestadora. Exige que quien pide haya entrado con su token. Borra el token y las sesiones de esa cuenta y deja constancia en el registro de actividad.';

REVOKE ALL ON FUNCTION public.quitar_el_token(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.quitar_el_token(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.quitar_el_token(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
