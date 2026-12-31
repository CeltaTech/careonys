-- El nombre visible del Cliente se calcula al mostrarlo y no se guarda. Es el apellido y los nombres
-- de su Paciente; si tiene varios, los del más antiguo al que se le está brindando servicio. Si
-- coincide con el de otro Cliente se le agrega la localidad o el barrio, y si aun así coincide se le
-- antepone el Número de Cliente. El Cliente sin Paciente se nombra por su Contratante.
--
-- Son dos funciones porque son dos preguntas distintas:
--   - cómo se nombra a cada Cliente se decide mirando a todos los de la Prestadora, porque una
--     coincidencia no depende de quién mira. Esa función no devuelve ningún nombre;
--   - los nombres los lee la segunda con los permisos de quien pregunta, así que nadie ve el nombre
--     de un Paciente que no alcanza. A quien no alcanza al Paciente elegido se le muestra el
--     Contratante.
BEGIN;

CREATE OR REPLACE FUNCTION interno.como_se_nombra_a_cada_cliente()
 RETURNS TABLE(cliente_id uuid, paciente_id uuid, con_lugar boolean, con_numero boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  WITH sesion AS (
    SELECT p.id AS prestadora_id, interno.hoy_de_la_prestadora(p.id) AS hoy
      FROM public.prestadoras p
     WHERE p.id = interno.prestadora_actual()
       AND interno.es_personal_de_la_prestadora()
  ), elegido AS (
    SELECT DISTINCT ON (c.id)
           c.id AS cliente_id, pa.id AS paciente_id,
           lower(coalesce(pe.nombre_visible, co.nombre_visible)) AS nombre,
           lower(lu.nombre) AS lugar
      FROM sesion s
      JOIN public.clientes c ON c.prestadora_id = s.prestadora_id AND NOT c.pendiente_conformidad
      LEFT JOIN public.pacientes pa
        ON pa.cliente_id = c.id AND pa.prestadora_id = c.prestadora_id
       AND pa.deleted_at IS NULL AND NOT pa.pendiente_conformidad
      LEFT JOIN public.personas pe ON pe.id = pa.persona_id AND pe.prestadora_id = c.prestadora_id
      LEFT JOIN public.lugares lu ON lu.id = pe.lugar_id AND lu.prestadora_id = c.prestadora_id
      LEFT JOIN public.personas co ON co.id = c.contratante_persona_id AND co.prestadora_id = c.prestadora_id
     ORDER BY c.id,
              EXISTS (SELECT 1
                        FROM public.prestaciones pr
                        LEFT JOIN public.servicios sv ON sv.id = pr.servicio_id
                       WHERE pr.paciente_id = pa.id
                         AND pr.estado = 'vigente'
                         AND pr.vigente_desde <= s.hoy
                         AND (pr.vigente_hasta IS NULL OR pr.vigente_hasta >= s.hoy)
                         AND (sv.id IS NULL OR sv.estado = 'vigente')) DESC,
              pa.created_at, pa.id
  ), con_su_lugar AS (
    SELECT e.*,
           e.paciente_id IS NOT NULL AND e.lugar IS NOT NULL
             AND count(*) OVER (PARTITION BY e.nombre) > 1 AS con_lugar
      FROM elegido e
  )
  SELECT l.cliente_id, l.paciente_id, l.con_lugar,
         l.paciente_id IS NOT NULL
           AND count(*) OVER (PARTITION BY l.nombre, CASE WHEN l.con_lugar THEN l.lugar END) > 1
    FROM con_su_lugar l;
$function$
;

ALTER FUNCTION interno.como_se_nombra_a_cada_cliente() OWNER TO "postgres";
COMMENT ON FUNCTION interno.como_se_nombra_a_cada_cliente() IS 'De qué Paciente toma su nombre visible cada Cliente de la Prestadora, y si lleva la localidad y el Número de Cliente porque coincide con otro. No devuelve ningún nombre. Contesta sólo al personal de la Prestadora.';
REVOKE ALL ON FUNCTION interno.como_se_nombra_a_cada_cliente() FROM PUBLIC;
REVOKE ALL ON FUNCTION interno.como_se_nombra_a_cada_cliente() FROM "anon";
GRANT ALL ON FUNCTION interno.como_se_nombra_a_cada_cliente() TO "service_role";
GRANT ALL ON FUNCTION interno.como_se_nombra_a_cada_cliente() TO "authenticated";

CREATE OR REPLACE FUNCTION public.nombres_de_los_clientes(p_clientes uuid[] DEFAULT NULL)
 RETURNS TABLE(cliente_id uuid, nombre text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  SELECT c.id,
         coalesce(
           CASE WHEN n.con_numero THEN c.numero_cliente::text || ' - ' ELSE '' END
             || pe.nombre_visible
             || CASE WHEN n.con_lugar THEN coalesce(' (' || lu.nombre || ')', '') ELSE '' END,
           co.nombre_visible)
    FROM public.clientes c
    LEFT JOIN interno.como_se_nombra_a_cada_cliente() n ON n.cliente_id = c.id
    LEFT JOIN public.pacientes pa ON pa.id = n.paciente_id
    LEFT JOIN public.personas pe ON pe.id = pa.persona_id
    LEFT JOIN public.lugares lu ON lu.id = pe.lugar_id
    LEFT JOIN public.personas co ON co.id = c.contratante_persona_id
   WHERE p_clientes IS NULL OR c.id = ANY (p_clientes);
$function$
;

ALTER FUNCTION public.nombres_de_los_clientes(uuid[]) OWNER TO "postgres";
COMMENT ON FUNCTION public.nombres_de_los_clientes(uuid[]) IS 'El nombre visible de los Clientes que se piden, o de todos si no se pide ninguno. Punto único de verdad de cómo se nombra a un Cliente. Lee con los permisos de quien pregunta.';
REVOKE ALL ON FUNCTION public.nombres_de_los_clientes(uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.nombres_de_los_clientes(uuid[]) FROM "anon";
GRANT ALL ON FUNCTION public.nombres_de_los_clientes(uuid[]) TO "service_role";
GRANT ALL ON FUNCTION public.nombres_de_los_clientes(uuid[]) TO "authenticated";

NOTIFY pgrst, 'reload schema';

COMMIT;
