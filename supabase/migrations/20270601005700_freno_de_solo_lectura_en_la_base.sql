-- El freno de la Prestadora suspendida pasa también a la base.
--
-- QUÉ HACE. Cuando CeltaTech suspende o cancela a una Prestadora, la base enciende la función
-- contratada careonys.modo_lectura. Hasta ahora lo hacía cumplir sólo el backend, ruta por ruta.
-- Desde esta migración lo hace cumplir también la base: un disparador en cada tabla de public con
-- columna de Prestadora, y en la tabla de las Prestadoras, rechaza toda carga, cambio o borrado
-- que haga una persona con sesión de una Prestadora en solo lectura.
--
-- POR QUÉ. El backend es la puerta principal, pero no la única: las funciones de la base que
-- llama la interfaz y cualquier ruta nueva que se olvide del freno escriben igual. Con el freno en
-- la base, la regla «la Prestadora suspendida no carga nada nuevo, venga de donde venga» no
-- depende de que nadie se acuerde.
--
-- QUÉ QUEDA LIBRE.
--   * Lo que no es una persona con sesión: el trabajo sin persona, la copia de respaldo y las
--     migraciones. Levantar la suspensión (aplicar_aviso_comercial) es trabajo sin persona.
--   * Las anotaciones de auditoría —leer la historia clínica tiene que seguir anotándose— y lo
--     que hace falta para entrar, salir y cuidar la propia cuenta. Esas tablas no llevan el
--     disparador, y la lista única vive en interno.tablas_libres_del_solo_lectura().
--   * La exportación: la anota el trabajo sin persona.
--
-- CÓMO RESPONDE. Con el error 'prestadora_en_solo_lectura' y el código CT423, que el backend
-- traduce al mismo 423 que ya contesta su propio freno.
--
-- FALLA CERRADO. Si la fila no dice de qué Prestadora es y la sesión tampoco, no pasa.
--
-- El disparador no tiene privilegio de dueño: corre con los permisos de quien escribe. Se llama
-- zz_ para correr último entre los BEFORE de cada tabla y ver la Prestadora que completan los
-- demás.
--
-- Un control en cada publicación (scripts/verificar_freno_de_solo_lectura.mjs) falla si una tabla
-- nueva con columna de Prestadora no lleva el freno y tampoco está en la lista libre.
--
-- CÓMO SE VUELVE ATRÁS. Borrar los disparadores zz_freno_de_solo_lectura y las tres funciones; no
-- toca datos.

BEGIN;

CREATE OR REPLACE FUNCTION "interno"."esta_en_solo_lectura"("p_prestadora" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  -- Si la Prestadora está suspendida o cancelada. Lo dice el mismo renglón que lee el backend:
  -- la función contratada careonys.modo_lectura con valor verdadero. Sin renglón, no lo está.
  SELECT coalesce(bool_or(f.valor = 'true'::jsonb), false)
    FROM public.funciones_contratadas f
   WHERE f.prestadora_id = p_prestadora
     AND f.clave = 'careonys.modo_lectura'
$$;


ALTER FUNCTION "interno"."esta_en_solo_lectura"("p_prestadora" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
DECLARE
  -- La columna que dice de qué Prestadora es la fila. En la tabla de las Prestadoras es su id.
  v_columna text := coalesce(TG_ARGV[0], 'prestadora_id');
  v_vieja uuid;
  v_nueva uuid;
BEGIN
  -- Frena sólo lo que carga una persona con sesión. El trabajo sin persona, la copia de respaldo
  -- y las migraciones pasan: levantar la suspensión es trabajo sin persona.
  IF coalesce(auth.jwt() ->> 'role', '') <> 'authenticated' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  IF TG_OP <> 'INSERT' THEN
    v_vieja := (to_jsonb(OLD) ->> v_columna)::uuid;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    v_nueva := (to_jsonb(NEW) ->> v_columna)::uuid;
  END IF;

  -- Una fila sin Prestadora se mide por la Prestadora de quien la carga. Si tampoco se sabe cuál
  -- es, no pasa: falla cerrado.
  IF v_vieja IS NULL AND v_nueva IS NULL THEN
    v_nueva := interno.prestadora_actual();
    IF v_nueva IS NULL THEN
      RAISE EXCEPTION 'prestadora_en_solo_lectura' USING ERRCODE = 'CT423';
    END IF;
  END IF;

  IF (v_vieja IS NOT NULL AND interno.esta_en_solo_lectura(v_vieja))
     OR (v_nueva IS NOT NULL AND v_nueva IS DISTINCT FROM v_vieja AND interno.esta_en_solo_lectura(v_nueva)) THEN
    RAISE EXCEPTION 'prestadora_en_solo_lectura' USING ERRCODE = 'CT423';
  END IF;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;


ALTER FUNCTION "interno"."frenar_si_esta_en_solo_lectura"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "interno"."tablas_libres_del_solo_lectura"() RETURNS "text"[]
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO ''
    AS $$
  -- Las únicas tablas con columna de Prestadora que no llevan el freno de solo lectura: las
  -- anotaciones de auditoría y lo que hace falta para entrar, salir y cuidar la propia cuenta.
  -- Es la lista única: la lee el control scripts/verificar_freno_de_solo_lectura.mjs.
  SELECT ARRAY[
    'auditoria_advertencias_legales',
    'auditoria_asignaciones_con_aviso',
    'auditoria_cambio_dueno_push',
    'auditoria_de_accesos',
    'auditoria_reasignaciones_por_emergencia',
    'auditoria_respuesta_automatica_whatsapp',
    'constancias_de_revision_del_registro_de_accesos',
    'consultas_a_hce',
    'consultas_a_hce_congeladas',
    'cortes_de_consultas_a_hce',
    'registro_actividad',
    'cambios_de_clave_habilitados',
    'codigos_al_telefono',
    'desafios_de_llave',
    'equipos_conocidos',
    'llaves_de_dispositivo',
    'pedidos_de_clave_nueva',
    'pedidos_de_codigo_al_telefono',
    'tokens_recuperacion_clave'
  ]::text[]
$$;


ALTER FUNCTION "interno"."tablas_libres_del_solo_lectura"() OWNER TO "postgres";

REVOKE ALL ON FUNCTION "interno"."esta_en_solo_lectura"("p_prestadora" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "interno"."esta_en_solo_lectura"("p_prestadora" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "interno"."esta_en_solo_lectura"("p_prestadora" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "interno"."esta_en_solo_lectura"("p_prestadora" "uuid") TO "trabajo_sin_persona";
GRANT ALL ON FUNCTION "interno"."esta_en_solo_lectura"("p_prestadora" "uuid") TO "copia_de_respaldo";



REVOKE ALL ON FUNCTION "interno"."frenar_si_esta_en_solo_lectura"() FROM PUBLIC;
GRANT ALL ON FUNCTION "interno"."frenar_si_esta_en_solo_lectura"() TO "service_role";
GRANT ALL ON FUNCTION "interno"."frenar_si_esta_en_solo_lectura"() TO "authenticated";
GRANT ALL ON FUNCTION "interno"."frenar_si_esta_en_solo_lectura"() TO "trabajo_sin_persona";
GRANT ALL ON FUNCTION "interno"."frenar_si_esta_en_solo_lectura"() TO "copia_de_respaldo";



REVOKE ALL ON FUNCTION "interno"."tablas_libres_del_solo_lectura"() FROM PUBLIC;
GRANT ALL ON FUNCTION "interno"."tablas_libres_del_solo_lectura"() TO "service_role";

CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."accesos_de_emergencia" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."accesos_intermediacion" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."aclaraciones_reporte" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."alarmas_de_presencia" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."alarmas_tomadas" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."alertas_tempranas_turno_guardia" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."alertas" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."antecedentes_del_cliente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."antecedentes_del_legajo" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."apoderados" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."archivos_por_borrar" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."asignaciones_de_turno_guardia" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."asistente_lugares" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."asistentes" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."ausencias_cambios_de_fecha" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."ausencias" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."autorizaciones_monitoreo_paciente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."avisos_baja_servicio_con_deuda" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."avisos_comerciales_procesados" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."avisos_de_documento_enviados" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."avisos_de_email_cambiado" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."bajas_de_servicio" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."bases_de_datos_inscriptas" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."calificaciones_asistente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."cambios_de_la_decision" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."cargas_sujetas_a_aprobacion" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."certificados" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."cierre_servicio_asistentes" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."cierres_servicio_paciente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."clientes" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."coberturas_de_ausencia" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."cobros_cliente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."cobros_intermediacion" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."codigos_de_presencia" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."conceptos_liquidacion" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."condiciones_comerciales_servicio" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."conexiones_con_software_externo" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."configuracion_ajuste_del_legajo" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."configuracion_alarmas_tomadas" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."configuracion_alertas_ia" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."configuracion_ausencia_automatica" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."configuracion_ausencias" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."configuracion_aviso_cierre_del_servicio" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."configuracion_aviso_turno_guardia_sin_cubrir" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."configuracion_calculo_candidatos" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."configuracion_de_hce" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."configuracion_equipo_paciente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."configuracion_escalada_coordinador" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."configuracion_escalada_relevo" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."configuracion_facturacion_clientes" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."configuracion_funciones_intermediacion" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."configuracion_incidentes_turno_guardia_sin_cubrir" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."configuracion_medicacion" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."configuracion_mensaje_de_texto_prestadora" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."configuracion_notificaciones" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."configuracion_pago_asistentes" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."configuracion_prestadora" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."configuracion_reclutamiento" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."configuracion_referencias_laborales" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."configuracion_respuesta_automatica_whatsapp" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."configuracion_visibilidad_app" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."configuracion_whatsapp_prestadora" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."congelamientos_por_reclamo" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."consentimientos_asistente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."consentimientos_medicacion" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."consentimientos_paciente_solo" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."consentimientos_pagador" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."consultas_de_relevo" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."contactos_emergencia_cliente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."contactos_vistos_intermediacion" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."contenidos_archivos" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."contenidos" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."controles_de_ubicacion_del_turno_guardia" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."conversaciones_intermediacion" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."conversaciones_leidas" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."conversaciones_whatsapp" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."correcciones_factura_cliente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."cronograma_de_guardias" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."datos_bancarios_asistente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."datos_reservados_asistente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."decisiones_de_coordinacion" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."descansos_turno_guardia" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."descuentos_del_servicio" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."documentos_asistente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."documentos_pagador" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."domicilio_asistente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."domicilios_temporales_paciente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."egresos_sin_relevo" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."elecciones_de_horas" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."emergencias_turno_guardia" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."enlaces_consentimiento_pagador" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."entrevistas_postulacion" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."envios_de_correo" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."equipo_servicio" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."escalones_de_alarma_avisados" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."especialidad_que_pide_la_tarea" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."especialidades_asistente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."especialidades" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."estados_de_cuenta_externos" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."etapas_incorporacion_asistente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."excepciones_de_relevo" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."excepciones_por_documentos" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."extensiones_de_turno_guardia" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."facturas_cliente_items" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."facturas_cliente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."finales_turno_guardia_sin_cubrir" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."formas_de_cobro_intermediacion" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."formulario_campos" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."formulario_secciones" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."formularios_declarados" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."frecuencia_pago_asistente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."funciones_contratadas" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."historia_anterior_del_paciente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."hospitalizaciones_paciente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."importaciones_prestadora" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."incidentes_de_seguridad" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."incidentes_relevo" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."incidentes_turno_guardia_sin_cubrir" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."indicaciones_medicacion" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."informacion_de_salud_del_paciente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."informes_obra_social" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."inscripcion_del_responsable_de_las_bases" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."instrucciones_acceso_personas_autorizadas" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."interrupciones_de_cobertura" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."liquidaciones_asistente_items" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."liquidaciones_asistente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."lista_de_comprobacion_baja_servicio" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."lista_precios" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."listas_de_opciones" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."lugares" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."mensajes_asistente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."mensajes_del_sistema" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."mensajes_intermediacion" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."mensajes_whatsapp" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."motivos_aviso_previo_turno_guardia" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."motivos_cierre_servicio" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."motivos_cierre_turno_guardia" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."motivos_reactivacion_servicio" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."motivos_resolucion" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."motivos_sustitucion_turno_guardia" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."motivos_viatico_turno_guardia" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."notificaciones_cierre_servicio" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."opciones_de_lista" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."organismos_por_tipo_documento" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."pacientes_de_incidentes" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."pacientes" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."pagadores_del_servicio" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."pedidos_de_importacion" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."permisos_de_acceso" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."permisos_personas_autorizadas" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."permisos_prestadora" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."personal_emergencia" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."personas_autorizadas" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."personas" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."plantillas_whatsapp" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."plazos_de_ubicacion_avisados" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."postulaciones" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."prestaciones" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."prestadora_modalidades" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."prestadoras" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"('id');



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."propuestas_de_ajuste_del_legajo" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."propuestas_de_ajuste_por_indice" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."prorrogas_de_gracia_documento" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."push_subscriptions" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."rangos_referencia_vitales" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."reactivaciones_de_servicio" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."referencias_laborales_asistente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."reglas_de_los_mensajes" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."relacion_laboral_asistente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."relaciones_laborales" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."remuneraciones_asistente_anteriores" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."remuneraciones_asistente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."reportes" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."resoluciones" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."respuestas_preparadas_whatsapp" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."restricciones_de_cobranza" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."salidas_con_el_paciente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."secretos_de_terceros" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."series_turnos_guardia_pacientes" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."series_turnos_guardia" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."servicios" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."solicitudes_de_derechos" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."tareas_del_servicio" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."tareas_que_alcanza_la_prohibicion" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."tareas_tipo_asistente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."telefonos_de_la_persona" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."textos_autorizacion_signos_vitales" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."textos_consentimiento_medicacion" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."textos_consentimiento_pagador" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."tipos_asistente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."tipos_de_cambio_del_resumen_de_pago" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."tipos_documento_asistente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."tipos_documento_pagador" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."tipos_documento_por_tipo_asistente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."tokens_activacion_cuenta" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."turno_guardia_comprobaciones" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."turno_guardia_guardias" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."turno_guardia_pacientes" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."turnos_guardia_cobertura" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."turnos_guardia_tracking_gps" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."turnos_guardia" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."turnos_sin_cubrir_avisados" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."uso_ia" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."usuario_lugares" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."usuarios" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."valores_acordados_del_servicio" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."valores_de_indice" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."verificaciones_asistente" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."versiones_registro_clinico" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."vias_que_alcanza_la_prohibicion" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."viaticos_de_cobertura" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."zona_lugares" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();



CREATE OR REPLACE TRIGGER "zz_freno_de_solo_lectura" BEFORE INSERT OR DELETE OR UPDATE ON "public"."zonas_cobertura" FOR EACH ROW EXECUTE FUNCTION "interno"."frenar_si_esta_en_solo_lectura"();

-- Control: toda tabla de public con columna de Prestadora tiene el freno o está en la lista libre.
DO $control$
DECLARE
  v_faltan text;
BEGIN
  SELECT string_agg(c.relname, ', ' ORDER BY c.relname) INTO v_faltan
    FROM pg_attribute a
    JOIN pg_class c ON c.oid = a.attrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relispartition
     AND a.attname = 'prestadora_id' AND NOT a.attisdropped
     AND c.relname <> ALL (interno.tablas_libres_del_solo_lectura())
     AND NOT EXISTS (SELECT 1 FROM pg_trigger t
                      WHERE t.tgrelid = c.oid AND t.tgname = 'zz_freno_de_solo_lectura');
  IF v_faltan IS NOT NULL THEN
    RAISE EXCEPTION 'Tablas sin el freno de solo lectura: %', v_faltan;
  END IF;
END
$control$;

COMMIT;

NOTIFY pgrst, 'reload schema';
