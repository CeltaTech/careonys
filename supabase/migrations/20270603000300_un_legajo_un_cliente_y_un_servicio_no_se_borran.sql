-- Un Legajo, un Cliente y un Servicio no se borran nunca: se dan de baja y todo queda guardado. La
-- base ya lo hacía cumplir con las personas de Contactos y con los Pacientes; faltaban estos tres.
--
-- Se siguen borrando en una sola situación: el alta que no llegó a terminar. Son dos casos, y los
-- dos los hace el trabajo sin persona:
--   - un alta que falló por la mitad, para que no quede a medio cargar;
--   - una importación que la Prestadora rechazó.
-- En los dos la cuenta todavía no entró nunca, que es la misma condición con la que
-- `deshacer_el_alta_de_la_cuenta` borra la cuenta.
BEGIN;

CREATE OR REPLACE FUNCTION interno.el_alta_no_llego_a_terminar(p_tabla text, p_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_usuario uuid;
BEGIN
  IF coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '')
     <> 'trabajo_sin_persona' THEN
    RETURN false;
  END IF;

  IF p_tabla = 'asistentes' THEN
    SELECT a.usuario_id INTO v_usuario FROM public.asistentes a WHERE a.id = p_id;
  ELSIF p_tabla = 'clientes' THEN
    SELECT c.usuario_id INTO v_usuario FROM public.clientes c WHERE c.id = p_id;
  ELSIF p_tabla = 'servicios' THEN
    SELECT c.usuario_id INTO v_usuario
      FROM public.servicios s
      JOIN public.clientes c ON c.id = s.cliente_id
     WHERE s.id = p_id;
  END IF;

  RETURN v_usuario IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_usuario AND u.last_sign_in_at IS NOT NULL);
END;
$function$
;

ALTER FUNCTION interno.el_alta_no_llego_a_terminar(text, uuid) OWNER TO "postgres";
REVOKE ALL ON FUNCTION interno.el_alta_no_llego_a_terminar(text, uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION interno.el_alta_no_llego_a_terminar(text, uuid) TO "service_role";
GRANT ALL ON FUNCTION interno.el_alta_no_llego_a_terminar(text, uuid) TO "authenticated";
GRANT ALL ON FUNCTION interno.el_alta_no_llego_a_terminar(text, uuid) TO "trabajo_sin_persona";

-- El motivo del rechazo lo dice cada disparador.
CREATE OR REPLACE FUNCTION interno.no_se_borra_un_alta_terminada()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'interno'
AS $function$
BEGIN
  IF interno.el_alta_no_llego_a_terminar(TG_TABLE_NAME::text, OLD.id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION '%', TG_ARGV[0];
END;
$function$
;

ALTER FUNCTION interno.no_se_borra_un_alta_terminada() OWNER TO "postgres";
REVOKE ALL ON FUNCTION interno.no_se_borra_un_alta_terminada() FROM PUBLIC;
GRANT ALL ON FUNCTION interno.no_se_borra_un_alta_terminada() TO "service_role";

CREATE OR REPLACE TRIGGER "el_legajo_no_se_borra" BEFORE DELETE ON "public"."asistentes" FOR EACH ROW EXECUTE FUNCTION "interno"."no_se_borra_un_alta_terminada"('legajo_no_se_borra');
CREATE OR REPLACE TRIGGER "el_cliente_no_se_borra" BEFORE DELETE ON "public"."clientes" FOR EACH ROW EXECUTE FUNCTION "interno"."no_se_borra_un_alta_terminada"('cliente_no_se_borra');
CREATE OR REPLACE TRIGGER "el_servicio_no_se_borra" BEFORE DELETE ON "public"."servicios" FOR EACH ROW EXECUTE FUNCTION "interno"."no_se_borra_un_alta_terminada"('servicio_no_se_borra');

NOTIFY pgrst, 'reload schema';

COMMIT;
