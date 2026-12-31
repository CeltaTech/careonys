-- Cada Prestación lleva su alcance escrito en dos listas separadas: qué incluye y qué no incluye.
--
-- Una Prestación nueva cargada desde el Panel tiene por lo menos un renglón en lo que incluye, y
-- el alcance ya escrito no se puede dejar vacío. Quedan afuera de esa exigencia:
--   - las que ya existen, que se siguen corrigiendo aunque no tengan alcance;
--   - las que reemplazan a otra por un cambio de precio, que llevan el alcance de la anterior;
--   - las de la importación, porque la planilla no trae el alcance.
BEGIN;

CREATE OR REPLACE FUNCTION interno.renglones_completos(p_renglones text[])
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT coalesce(bool_and(coalesce(r, '') ~ '\S'), true) FROM unnest(p_renglones) AS r
$function$
;

ALTER FUNCTION interno.renglones_completos(text[]) OWNER TO "postgres";
REVOKE ALL ON FUNCTION interno.renglones_completos(text[]) FROM PUBLIC;
GRANT ALL ON FUNCTION interno.renglones_completos(text[]) TO "service_role";
GRANT ALL ON FUNCTION interno.renglones_completos(text[]) TO "authenticated";
GRANT ALL ON FUNCTION interno.renglones_completos(text[]) TO "trabajo_sin_persona";

ALTER TABLE public.prestaciones
  ADD COLUMN incluye text[] DEFAULT '{}'::text[] NOT NULL,
  ADD COLUMN no_incluye text[] DEFAULT '{}'::text[] NOT NULL,
  ADD CONSTRAINT prestaciones_alcance_sin_renglones_vacios
    CHECK (interno.renglones_completos(incluye) AND interno.renglones_completos(no_incluye));

COMMENT ON COLUMN public.prestaciones.incluye IS 'Qué incluye la Prestación, de a un renglón por cosa. Va separado de lo que no incluye para que no haya confusiones con el Cliente.';
COMMENT ON COLUMN public.prestaciones.no_incluye IS 'Qué no incluye la Prestación, de a un renglón por cosa.';

-- Corre con el rol de quien escribe: la exigencia es para las personas que cargan desde el Panel.
CREATE OR REPLACE FUNCTION interno.la_prestacion_lleva_su_alcance()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF current_user <> 'authenticated' OR cardinality(NEW.incluye) > 0 THEN
    RETURN NEW;
  END IF;
  IF (TG_OP = 'INSERT' AND NEW.prestacion_anterior_id IS NULL)
     OR (TG_OP = 'UPDATE' AND cardinality(OLD.incluye) > 0) THEN
    RAISE EXCEPTION 'prestacion_sin_alcance' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$
;

ALTER FUNCTION interno.la_prestacion_lleva_su_alcance() OWNER TO "postgres";
REVOKE ALL ON FUNCTION interno.la_prestacion_lleva_su_alcance() FROM PUBLIC;
GRANT ALL ON FUNCTION interno.la_prestacion_lleva_su_alcance() TO "service_role";

CREATE OR REPLACE TRIGGER "la_prestacion_lleva_su_alcance" BEFORE INSERT OR UPDATE OF "incluye" ON "public"."prestaciones" FOR EACH ROW EXECUTE FUNCTION "interno"."la_prestacion_lleva_su_alcance"();

-- La Coordinadora lee el alcance por la vista sin importes.
CREATE OR REPLACE VIEW "public"."prestaciones_sin_importes" WITH ("security_barrier"='true') AS
 SELECT "id",
    "prestadora_id",
    "servicio_id",
    "paciente_id",
    "tipo_servicio",
    "configuracion",
    "nota",
    "estado",
    "vigente_desde",
    "vigente_hasta",
    "prestacion_anterior_id",
    "created_at",
    ("forma_de_precio" IS NOT NULL) AS "tiene_precio",
    "incluye",
    "no_incluye"
   FROM "public"."prestaciones" "p"
  WHERE (("prestadora_id" = "interno"."prestadora_actual"()) AND "interno"."ve_la_prestacion"("paciente_id") AND (( SELECT "interno"."puede_leer_en_la_suspension"() AS "puede_leer_en_la_suspension") OR (CURRENT_USER = 'exportacion'::"name")));

-- El alcance que carga el Coordinador queda anotado con el resto de su decisión.
CREATE OR REPLACE FUNCTION "interno"."columnas_que_decide"("p_tabla" "text") RETURNS "text"[]
    LANGUAGE "sql" IMMUTABLE
    AS $$
  SELECT CASE p_tabla
    WHEN 'servicios' THEN ARRAY['etiqueta', 'estado', 'vigente_desde', 'vigente_hasta']
    WHEN 'prestaciones' THEN ARRAY['paciente_id', 'servicio_id', 'tipo_servicio', 'configuracion',
      'precio_lista_id', 'precio_lista_snapshot', 'tipo_descuento', 'valor_descuento', 'precio_final',
      'nota', 'estado', 'moneda', 'vigente_desde', 'vigente_hasta', 'forma_de_precio',
      'sentido_del_ajuste', 'prestacion_anterior_id', 'precio_turno_guardia_adicional',
      'precio_hora_adicional', 'incluye', 'no_incluye']
    WHEN 'equipo_servicio' THEN ARRAY['servicio_id', 'asistente_id', 'usuario_id', 'situacion',
      'cubre_francos', 'motivo']
    WHEN 'tareas_del_servicio' THEN ARRAY['servicio_id', 'tarea_id', 'tipo_asistente_id']
    WHEN 'series_turnos_guardia' THEN ARRAY['servicio_id', 'asistente_id', 'paciente_id',
      'dias_semana', 'hora_inicio', 'hora_fin', 'modalidad', 'canal_modalidad', 'vigente_desde',
      'vigente_hasta', 'estado', 'cancelacion_origen', 'cancelado_at', 'dias_hasta_el_fin']
    WHEN 'series_turnos_guardia_pacientes' THEN ARRAY['serie_id', 'paciente_id']
    WHEN 'turnos_guardia' THEN ARRAY['servicio_id', 'asistente_id', 'paciente_id', 'serie_id',
      'coordinador_id', 'fecha', 'hora_inicio', 'hora_fin', 'dias_hasta_el_fin', 'modalidad',
      'canal_modalidad', 'estado', 'cancelacion_origen', 'cancelacion_alcance', 'interrupcion_id']
    WHEN 'turno_guardia_pacientes' THEN ARRAY['turno_guardia_id', 'paciente_id']
    WHEN 'asignaciones_de_turno_guardia' THEN ARRAY['turno_guardia_id', 'serie_id', 'ausencia_id',
      'asistente_id', 'asistente_anterior_id', 'estado', 'respondida_at', 'retirada_at', 'retirada_por']
    WHEN 'interrupciones_de_cobertura' THEN ARRAY['tipo', 'alcance', 'servicio_id', 'prestacion_id',
      'serie_id', 'turno_guardia_id', 'paciente_id', 'desde', 'vuelta', 'motivo_id', 'detalle',
      'levantada_desde', 'levantada_at', 'levantada_por']
    WHEN 'turnos_guardia_cobertura' THEN ARRAY['turno_guardia_original_id', 'ausencia_id',
      'cobertura_de_ausencia_id', 'asistente_titular_id', 'asistente_sustituto_id', 'motivo',
      'motivo_detalle']
    WHEN 'coberturas_de_ausencia' THEN ARRAY['ausencia_id', 'serie_id', 'asistente_sustituto_id',
      'motivo', 'motivo_detalle', 'objetada_at', 'aceptada_at']
    ELSE ARRAY[]::text[]
  END
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;
