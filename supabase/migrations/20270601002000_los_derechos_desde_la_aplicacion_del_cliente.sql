-- El Cliente pide un derecho sobre sus datos desde su aplicación.
--
-- Hasta ahora una solicitud de derecho la cargaba sólo la administración de la Prestadora. Con esto
-- la puede cargar también el Cliente, con su propia sesión: el titular para sí o para uno de sus
-- Pacientes, y la persona autorizada sólo para sí. Y puede ver las suyas, con su estado y su
-- vencimiento.
--
-- El vencimiento lo sigue calculando la base, con el mismo disparador que usa el Panel. Toda alta,
-- venga de donde venga, queda en el registro de actividad.

-- Las personas por las que puede pedir quien inició sesión en la aplicación del Cliente.
--
-- El titular: él mismo y cada Paciente de su Cliente. La persona autorizada: sólo ella misma.
-- Todo dentro de la Prestadora de la sesión. La usa una política, así que conserva el permiso de
-- quien inició sesión.
CREATE OR REPLACE FUNCTION interno.personas_que_pide_la_sesion()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
  SELECT c.contratante_persona_id
    FROM clientes c
   WHERE c.usuario_id = auth.uid()
     AND c.prestadora_id = interno.prestadora_actual()
     AND c.contratante_persona_id IS NOT NULL
  UNION
  SELECT p.persona_id
    FROM pacientes p
    JOIN clientes c ON c.id = p.cliente_id AND c.prestadora_id = p.prestadora_id
   WHERE c.usuario_id = auth.uid()
     AND c.prestadora_id = interno.prestadora_actual()
     AND p.persona_id IS NOT NULL
  UNION
  SELECT a.persona_id
    FROM personas_autorizadas a
   WHERE a.usuario_id = auth.uid()
     AND a.prestadora_id = interno.prestadora_actual()
$$;

ALTER FUNCTION interno.personas_que_pide_la_sesion() OWNER TO postgres;
REVOKE ALL ON FUNCTION interno.personas_que_pide_la_sesion() FROM PUBLIC;
REVOKE ALL ON FUNCTION interno.personas_que_pide_la_sesion() FROM anon;
GRANT ALL ON FUNCTION interno.personas_que_pide_la_sesion() TO service_role;
GRANT ALL ON FUNCTION interno.personas_que_pide_la_sesion() TO authenticated;

-- El Cliente lee las solicitudes de las personas por las que puede pedir.
CREATE POLICY las_solicitudes_propias_las_lee_el_cliente
  ON public.solicitudes_de_derechos
  FOR SELECT TO authenticated
  USING (prestadora_id = interno.prestadora_actual()
         AND persona_id IN (SELECT interno.personas_que_pide_la_sesion()));

-- Pedir un derecho desde la aplicación del Cliente.
--
-- Quién puede: quien inició sesión, para una de las personas por las que puede pedir. La
-- Prestadora sale de la sesión, nunca del pedido. La fecha en que se recibió es ahora, y el
-- vencimiento lo calcula el disparador de la tabla.
CREATE OR REPLACE FUNCTION public.pedir_derecho_sobre_los_datos(p_persona uuid, p_tipo text)
RETURNS TABLE (id uuid, tipo text, recibida_en timestamp with time zone,
               vence_en timestamp with time zone, estado text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
#variable_conflict use_column
DECLARE
  v_usuario    uuid := auth.uid();
  v_prestadora uuid := interno.prestadora_actual();
BEGIN
  IF v_usuario IS NULL OR v_prestadora IS NULL THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;

  IF p_tipo IS NULL OR NOT EXISTS (SELECT 1 FROM catalogo_derechos_de_la_persona d
                                    WHERE d.clave = p_tipo) THEN
    RAISE EXCEPTION 'dato_invalido' USING ERRCODE = '22023';
  END IF;

  IF p_persona IS NULL OR p_persona NOT IN (SELECT interno.personas_que_pide_la_sesion()) THEN
    RAISE EXCEPTION 'no_encontrado' USING ERRCODE = 'P0002';
  END IF;

  RETURN QUERY
  INSERT INTO solicitudes_de_derechos AS s (prestadora_id, persona_id, tipo, recibida_en)
  VALUES (v_prestadora, p_persona, p_tipo, now())
  RETURNING s.id, s.tipo, s.recibida_en, s.vence_en, s.estado;
END;
$$;

ALTER FUNCTION public.pedir_derecho_sobre_los_datos(uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.pedir_derecho_sobre_los_datos(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pedir_derecho_sobre_los_datos(uuid, text) FROM anon;
GRANT ALL ON FUNCTION public.pedir_derecho_sobre_los_datos(uuid, text) TO service_role;
GRANT ALL ON FUNCTION public.pedir_derecho_sobre_los_datos(uuid, text) TO authenticated;

-- La acción nueva del registro de actividad.
INSERT INTO public.catalogo_acciones_registradas (accion, grupo, orden, la_hace_el_sistema)
SELECT v.accion, 'modificacion_critica', (SELECT max(orden) FROM public.catalogo_acciones_registradas) + v.n, false
  FROM (VALUES ('alta_de_solicitud_de_derecho', 1)) AS v(accion, n)
 WHERE NOT EXISTS (SELECT 1 FROM public.catalogo_acciones_registradas WHERE accion = v.accion);

-- Toda alta de una solicitud queda en el registro de actividad, la cargue el Panel o el Cliente.
-- La anota la base, así ninguna ruta puede olvidarse. Se anota quién la cargó y cuál es, nunca su
-- contenido.
CREATE OR REPLACE FUNCTION interno.anotar_alta_de_solicitud_de_derecho()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
BEGIN
  INSERT INTO registro_actividad (prestadora_id, usuario_id, accion, tabla_afectada, registro_id)
  VALUES (NEW.prestadora_id, NEW.cargada_por, 'alta_de_solicitud_de_derecho',
          'solicitudes_de_derechos', NEW.id);
  RETURN NULL;
END;
$$;

ALTER FUNCTION interno.anotar_alta_de_solicitud_de_derecho() OWNER TO postgres;
REVOKE ALL ON FUNCTION interno.anotar_alta_de_solicitud_de_derecho() FROM PUBLIC;
REVOKE ALL ON FUNCTION interno.anotar_alta_de_solicitud_de_derecho() FROM anon;
GRANT ALL ON FUNCTION interno.anotar_alta_de_solicitud_de_derecho() TO service_role;
GRANT ALL ON FUNCTION interno.anotar_alta_de_solicitud_de_derecho() TO authenticated;

CREATE OR REPLACE TRIGGER la_solicitud_de_derecho_queda_registrada
  AFTER INSERT ON public.solicitudes_de_derechos
  FOR EACH ROW EXECUTE FUNCTION interno.anotar_alta_de_solicitud_de_derecho();

NOTIFY pgrst, 'reload schema';
