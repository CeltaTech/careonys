-- La base exige el token a las cuentas del Panel.
--
-- El token es el número de 6 cifras que muestra una aplicación del teléfono y que cambia cada 30
-- segundos. Hasta ahora lo exigía sólo el backend. Pero la interfaz del Panel también lee la base
-- directo, con la sesión de quien entró. Una sesión que todavía no escribió el token podía leer
-- así los datos de su Prestadora sin pasar por el backend.
--
-- Desde esta migración lo exige también la base. Una cuenta del Panel (Administrador, Coordinador
-- y la cuenta de CeltaTech) que entró sin el token no tiene Prestadora ni rol: no ve ninguna fila
-- de ninguna tabla que dependa de la Prestadora o del rol. Sí ve su propia fila de cuenta, que el
-- Panel lee para saber que tiene que pedirle el token.
--
-- No cambia nada para los Asistentes, los Clientes, las personas autorizadas ni el trabajo sin
-- persona: ninguno de ellos usa el token.
--
-- Cómo se reconoce la sesión que escribió el token: Supabase anota en la sesión el nivel con que
-- se entró. «aal1» es sólo con la contraseña; «aal2» es con la contraseña y el token.

-- Si la sesión de quien consulta entró con el token. Lee sólo la sesión de quien llama, así que no
-- se saltea la RLS ni revela nada de nadie.
CREATE OR REPLACE FUNCTION interno.sesion_con_token()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path TO 'public', 'interno'
AS $$
  SELECT coalesce(auth.jwt() ->> 'aal', '') = 'aal2';
$$;

COMMENT ON FUNCTION interno.sesion_con_token() IS
  'Verdadero si la sesión de quien consulta entró con el token. Única definición: la usan la Prestadora de la sesión, los roles del Panel y las reglas de acceso que miran el rol por su cuenta.';

-- Las reglas de acceso con rol {public} la evalúan también para quien no inició sesión: sin este
-- permiso, esas lecturas fallarían en vez de devolver cero filas.
REVOKE ALL ON FUNCTION interno.sesion_con_token() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION interno.sesion_con_token()
  TO anon, authenticated, service_role, trabajo_sin_persona, copia_de_respaldo;

-- La Prestadora de quien consulta. Es el punto único del que dependen casi todas las reglas de
-- acceso. Una cuenta del Panel sin el token queda sin Prestadora, y entonces no alcanza ninguna.
CREATE OR REPLACE FUNCTION interno.prestadora_actual()
RETURNS uuid
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
  SELECT COALESCE(
    -- 1. El permiso de acceso que CeltaTech abrió para esta cuenta, mientras está vigente. Tapa
    --    todo lo demás. Lo abre siempre una cuenta del Panel, así que exige el token.
    (SELECT s.prestadora_id FROM permisos_de_acceso s
      WHERE s.admin_id = auth.uid()
        AND s.salida_at IS NULL
        AND s.expira_at > NOW()
        AND s.ultima_actividad_at > NOW() - INTERVAL '5 minutes'
        AND interno.sesion_con_token()
      ORDER BY s.entrada_at DESC LIMIT 1),

    -- 2. La Prestadora de la cuenta con la que se entró, si la cuenta no está desactivada. Es una
    --    sola: para trabajar en otra hay que salir de ésta y entrar allá, con la cuenta de allá.
    --    Las cuentas del Panel, además, sólo con el token.
    (SELECT prestadora_id FROM usuarios
      WHERE id = auth.uid()
        AND desactivada_en IS NULL
        AND (rol NOT IN ('admin_prestadora', 'coordinador', 'superadmin')
             OR interno.sesion_con_token())),

    -- 3. El trabajo sin persona y la copia de respaldo: la Prestadora para la que el backend
    --    generó su credencial.
    (SELECT NULLIF(auth.jwt() ->> 'prestadora_id', '')::uuid
      WHERE auth.jwt() ->> 'role' IN ('trabajo_sin_persona', 'copia_de_respaldo'))
  )
$$;

-- Los roles del Panel: sin el token, la sesión no tiene ninguno.
CREATE OR REPLACE FUNCTION interno.es_admin_prestadora()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
  SELECT interno.sesion_con_token() AND EXISTS (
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
  SELECT interno.sesion_con_token()
     AND EXISTS (SELECT 1 FROM usuarios u WHERE u.id = auth.uid() AND u.rol = 'coordinador');
$$;

CREATE OR REPLACE FUNCTION interno.es_superadmin()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
  SELECT interno.sesion_con_token()
     AND EXISTS (SELECT 1 FROM usuarios WHERE id = auth.uid() AND rol = 'superadmin');
$$;

CREATE OR REPLACE FUNCTION interno.es_personal_de_la_prestadora()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
  SELECT interno.es_superadmin() OR (interno.sesion_con_token() AND EXISTS (
    SELECT 1 FROM usuarios u
     WHERE u.id = auth.uid()
       AND u.rol IN ('admin_prestadora', 'coordinador')
  ));
$$;

-- Las reglas de acceso que miran el rol del Panel por su cuenta, sin pasar por las funciones de
-- arriba. Quedan iguales y suman el token.
DROP POLICY IF EXISTS admin_prestadora_lee_los_cambios_de_su_prestadora ON public.auditoria_cambio_dueno_push;
CREATE POLICY admin_prestadora_lee_los_cambios_de_su_prestadora ON public.auditoria_cambio_dueno_push
  FOR SELECT
  USING (interno.sesion_con_token() AND EXISTS (
    SELECT 1 FROM public.usuarios u
     WHERE u.id = auth.uid()
       AND u.rol = 'admin_prestadora'
       AND u.prestadora_id = auditoria_cambio_dueno_push.prestadora_id));

DROP POLICY IF EXISTS admin_prestadora_lee_auditoria_de_su_prestadora ON public.auditoria_de_accesos;
CREATE POLICY admin_prestadora_lee_auditoria_de_su_prestadora ON public.auditoria_de_accesos
  FOR SELECT
  USING (interno.sesion_con_token() AND EXISTS (
    SELECT 1 FROM public.usuarios u
     WHERE u.id = auth.uid()
       AND u.rol = 'admin_prestadora'
       AND u.prestadora_id = auditoria_de_accesos.prestadora_id));

DROP POLICY IF EXISTS admin_prestadora_lee_su_prestadora ON public.prestadoras;
CREATE POLICY admin_prestadora_lee_su_prestadora ON public.prestadoras
  FOR SELECT
  USING (interno.sesion_con_token() AND EXISTS (
    SELECT 1 FROM public.usuarios u
     WHERE u.id = auth.uid()
       AND u.rol = 'admin_prestadora'
       AND u.prestadora_id = prestadoras.id));

DROP POLICY IF EXISTS coordinador_lee_su_prestadora ON public.prestadoras;
CREATE POLICY coordinador_lee_su_prestadora ON public.prestadoras
  FOR SELECT
  USING (interno.sesion_con_token() AND EXISTS (
    SELECT 1 FROM public.usuarios u
     WHERE u.id = auth.uid()
       AND u.rol = 'coordinador'
       AND u.prestadora_id = prestadoras.id));

DROP POLICY IF EXISTS panel_lee_catalogo_funciones_intermediacion ON public.catalogo_funciones_intermediacion;
CREATE POLICY panel_lee_catalogo_funciones_intermediacion ON public.catalogo_funciones_intermediacion
  FOR SELECT TO authenticated
  USING (interno.es_superadmin() OR (interno.sesion_con_token() AND EXISTS (
    SELECT 1 FROM public.usuarios u
     WHERE u.id = auth.uid()
       AND u.rol IN ('admin_prestadora', 'coordinador'))));

DROP POLICY IF EXISTS panel_lee_escalas_legales ON public.escalas_legales;
CREATE POLICY panel_lee_escalas_legales ON public.escalas_legales
  FOR SELECT
  USING (interno.es_superadmin() OR (interno.sesion_con_token() AND EXISTS (
    SELECT 1 FROM public.usuarios u
     WHERE u.id = auth.uid()
       AND u.rol = 'admin_prestadora')));

NOTIFY pgrst, 'reload schema';
