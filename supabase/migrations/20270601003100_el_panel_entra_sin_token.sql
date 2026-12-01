-- El Panel entra con usuario y contraseña, sin token.
--
-- Las cuentas del Panel (Administrador, Coordinador y la cuenta de CeltaTech) tienen su
-- Prestadora y su rol con sólo haber iniciado sesión. Ninguna regla de la base mira con qué nivel
-- de comprobación se entró.
--
-- Qué hace:
-- 1. La Prestadora de la sesión y los roles del Panel dejan de mirar el token.
-- 2. Las seis reglas de acceso que miraban el rol del Panel por su cuenta dejan de mirarlo.
-- 3. Borra la función que decía si la sesión entró con el token, y la que le quitaba el token a
--    un Coordinador.
-- 4. Borra del catálogo del registro de actividad la acción de quitar el token.
--
-- Qué se comprobó antes de borrar: en la base, ninguna otra función ni regla de acceso usa la
-- función del token, y ningún renglón del registro de actividad tiene la acción que se borra.
-- Cómo se vuelve atrás: con una migración nueva que vuelva a crear lo borrado.

-- 1. La Prestadora de quien consulta. Es el punto único del que dependen casi todas las reglas de
--    acceso.
CREATE OR REPLACE FUNCTION interno.prestadora_actual()
RETURNS uuid
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
  SELECT COALESCE(
    -- 1. El permiso de acceso que CeltaTech abrió para esta cuenta, mientras está vigente. Tapa
    --    todo lo demás.
    (SELECT s.prestadora_id FROM permisos_de_acceso s
      WHERE s.admin_id = auth.uid()
        AND s.salida_at IS NULL
        AND s.expira_at > NOW()
        AND s.ultima_actividad_at > NOW() - INTERVAL '5 minutes'
      ORDER BY s.entrada_at DESC LIMIT 1),

    -- 2. La Prestadora de la cuenta con la que se entró, si la cuenta no está desactivada. Es una
    --    sola: para trabajar en otra hay que salir de ésta y entrar allá, con la cuenta de allá.
    (SELECT prestadora_id FROM usuarios WHERE id = auth.uid() AND desactivada_en IS NULL),

    -- 3. El trabajo sin persona y la copia de respaldo: la Prestadora para la que el backend
    --    generó su credencial.
    (SELECT NULLIF(auth.jwt() ->> 'prestadora_id', '')::uuid
      WHERE auth.jwt() ->> 'role' IN ('trabajo_sin_persona', 'copia_de_respaldo'))
  )
$$;

-- Los roles del Panel.
CREATE OR REPLACE FUNCTION interno.es_admin_prestadora()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM usuarios u
    WHERE u.id = auth.uid() AND u.rol = 'admin_prestadora'
  );
$$;

CREATE OR REPLACE FUNCTION interno.es_coordinador()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
  SELECT EXISTS (SELECT 1 FROM usuarios u WHERE u.id = auth.uid() AND u.rol = 'coordinador');
$$;

CREATE OR REPLACE FUNCTION interno.es_superadmin()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
  SELECT EXISTS (SELECT 1 FROM usuarios WHERE id = auth.uid() AND rol = 'superadmin');
$$;

CREATE OR REPLACE FUNCTION interno.es_personal_de_la_prestadora()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
  SELECT interno.es_superadmin() OR EXISTS (
    SELECT 1 FROM usuarios u
     WHERE u.id = auth.uid()
       AND u.rol IN ('admin_prestadora', 'coordinador')
  );
$$;

-- 2. Las reglas de acceso que miran el rol del Panel por su cuenta.
DROP POLICY IF EXISTS admin_prestadora_lee_los_cambios_de_su_prestadora ON public.auditoria_cambio_dueno_push;
CREATE POLICY admin_prestadora_lee_los_cambios_de_su_prestadora ON public.auditoria_cambio_dueno_push
  FOR SELECT
  TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.usuarios u
     WHERE u.id = auth.uid()
       AND u.rol = 'admin_prestadora'
       AND u.prestadora_id = auditoria_cambio_dueno_push.prestadora_id));

DROP POLICY IF EXISTS admin_prestadora_lee_auditoria_de_su_prestadora ON public.auditoria_de_accesos;
CREATE POLICY admin_prestadora_lee_auditoria_de_su_prestadora ON public.auditoria_de_accesos
  FOR SELECT
  TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.usuarios u
     WHERE u.id = auth.uid()
       AND u.rol = 'admin_prestadora'
       AND u.prestadora_id = auditoria_de_accesos.prestadora_id));

DROP POLICY IF EXISTS admin_prestadora_lee_su_prestadora ON public.prestadoras;
CREATE POLICY admin_prestadora_lee_su_prestadora ON public.prestadoras
  FOR SELECT
  TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.usuarios u
     WHERE u.id = auth.uid()
       AND u.rol = 'admin_prestadora'
       AND u.prestadora_id = prestadoras.id));

DROP POLICY IF EXISTS coordinador_lee_su_prestadora ON public.prestadoras;
CREATE POLICY coordinador_lee_su_prestadora ON public.prestadoras
  FOR SELECT
  TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.usuarios u
     WHERE u.id = auth.uid()
       AND u.rol = 'coordinador'
       AND u.prestadora_id = prestadoras.id));

DROP POLICY IF EXISTS panel_lee_catalogo_funciones_intermediacion ON public.catalogo_funciones_intermediacion;
CREATE POLICY panel_lee_catalogo_funciones_intermediacion ON public.catalogo_funciones_intermediacion
  FOR SELECT
  TO authenticated
  USING (interno.es_superadmin() OR EXISTS (
    SELECT 1 FROM public.usuarios u
     WHERE u.id = auth.uid()
       AND u.rol IN ('admin_prestadora', 'coordinador')));

DROP POLICY IF EXISTS panel_lee_escalas_legales ON public.escalas_legales;
CREATE POLICY panel_lee_escalas_legales ON public.escalas_legales
  FOR SELECT
  TO authenticated
  USING (interno.es_superadmin() OR EXISTS (
    SELECT 1 FROM public.usuarios u
     WHERE u.id = auth.uid()
       AND u.rol = 'admin_prestadora'));

-- 3. Las dos funciones del token. Sin CASCADE: si algo todavía la usara, la migración falla
--    entera en vez de llevarse una regla de acceso por delante.
DROP FUNCTION IF EXISTS interno.sesion_con_token();
DROP FUNCTION IF EXISTS public.quitar_el_token(uuid);

-- 4. La acción del registro de actividad, sólo si ningún renglón la usa.
DELETE FROM public.catalogo_acciones_registradas c
 WHERE c.accion = 'baja_del_token'
   AND NOT EXISTS (SELECT 1 FROM public.registro_actividad r WHERE r.accion = c.accion);

NOTIFY pgrst, 'reload schema';
