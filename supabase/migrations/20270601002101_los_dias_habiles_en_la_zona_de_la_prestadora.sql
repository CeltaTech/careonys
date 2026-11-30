-- Los días hábiles se cuentan en la zona horaria de la Prestadora del plazo.
--
-- Hasta ahora la cuenta tomaba la zona horaria de la Prestadora de quien inició sesión. Sin sesión
-- caía en la hora de Greenwich. Un pedido recibido de noche en Argentina, que en Greenwich ya es
-- el día siguiente, se contaba desde ese día siguiente y vencía un día antes en la hora argentina.
-- Ahora la cuenta recibe la Prestadora y toma de ella el país, para los feriados, y la zona
-- horaria, para saber qué día es. Con sesión o sin ella da lo mismo.
--
-- Cambian los parámetros: la Prestadora reemplaza al país. Por eso se borra la versión anterior
-- y se vuelven a escribir las dos funciones que la usan, iguales salvo esa llamada.

DROP FUNCTION IF EXISTS interno.sumar_dias_habiles(text, timestamp with time zone, integer);

-- Suma días hábiles a un momento: salta sábados, domingos y los feriados del país de la
-- Prestadora. Conserva la hora del día en la zona horaria de la Prestadora. Sin Prestadora
-- conocida no hay cuenta posible y devuelve vacío.
CREATE OR REPLACE FUNCTION interno.sumar_dias_habiles(p_prestadora uuid, p_desde timestamp with time zone, p_dias integer)
RETURNS timestamp with time zone
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
DECLARE
  v_pais   text;
  v_zona   text;
  v_local  timestamp;
  v_dia    date;
  v_cuenta integer := 0;
BEGIN
  IF p_prestadora IS NULL OR p_desde IS NULL OR p_dias IS NULL THEN
    RETURN NULL;
  END IF;
  IF p_dias < 0 OR p_dias > 3650 THEN
    RAISE EXCEPTION 'dato_invalido' USING ERRCODE = '22023';
  END IF;

  SELECT pr.pais INTO v_pais FROM prestadoras pr WHERE pr.id = p_prestadora;
  IF v_pais IS NULL THEN
    RETURN NULL;
  END IF;
  IF p_dias = 0 THEN
    RETURN p_desde;
  END IF;

  v_zona  := interno.zona_horaria_de_la_prestadora(p_prestadora);
  v_local := p_desde AT TIME ZONE v_zona;
  v_dia   := v_local::date;

  WHILE v_cuenta < p_dias LOOP
    v_dia := v_dia + 1;
    IF extract(isodow FROM v_dia) < 6
       AND NOT EXISTS (SELECT 1 FROM feriados_por_pais f WHERE f.pais = v_pais AND f.fecha = v_dia) THEN
      v_cuenta := v_cuenta + 1;
    END IF;
  END LOOP;

  RETURN (v_dia + v_local::time) AT TIME ZONE v_zona;
END;
$$;

ALTER FUNCTION interno.sumar_dias_habiles(uuid, timestamp with time zone, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION interno.sumar_dias_habiles(uuid, timestamp with time zone, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION interno.sumar_dias_habiles(uuid, timestamp with time zone, integer) FROM anon;
GRANT ALL ON FUNCTION interno.sumar_dias_habiles(uuid, timestamp with time zone, integer) TO service_role;
GRANT ALL ON FUNCTION interno.sumar_dias_habiles(uuid, timestamp with time zone, integer) TO authenticated;
GRANT ALL ON FUNCTION interno.sumar_dias_habiles(uuid, timestamp with time zone, integer) TO trabajo_sin_persona;

CREATE OR REPLACE FUNCTION "interno"."vencimiento_de_la_solicitud"("p_prestadora" "uuid", "p_tipo" "text", "p_recibida" timestamp with time zone) RETURNS TABLE("plazo_id" "uuid", "vence_en" timestamp with time zone)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
  WITH lugar AS (
    SELECT pr.pais, interno.zona_horaria_de_la_prestadora(pr.id) AS zona
      FROM prestadoras pr
     WHERE pr.id = p_prestadora
  )
  SELECT pz.id,
         CASE pz.unidad
           WHEN 'horas' THEN p_recibida + make_interval(hours => pz.cantidad)
           WHEN 'dias_corridos' THEN p_recibida + make_interval(days => pz.cantidad)
           ELSE interno.sumar_dias_habiles(p_prestadora, p_recibida, pz.cantidad)
         END
    FROM lugar l
    JOIN plazos_de_respuesta_de_derechos pz
      ON pz.pais = l.pais
     AND pz.tipo = p_tipo
     AND pz.vigente_desde <= (p_recibida AT TIME ZONE l.zona)::date
     AND (pz.vigente_hasta IS NULL OR pz.vigente_hasta >= (p_recibida AT TIME ZONE l.zona)::date)
   ORDER BY pz.vigente_desde DESC
   LIMIT 1
$$;



CREATE OR REPLACE FUNCTION "public"."cuenta_regresiva_del_incidente"("p_incidente" "uuid") RETURNS TABLE("destinatario" "text", "organismo" "text", "cantidad" integer, "unidad" "text", "cuenta_desde" "text", "desde_at" timestamp with time zone, "vence_at" timestamp with time zone, "notificado_at" timestamp with time zone, "vencido" boolean, "manda" boolean, "fuente" "text")
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
#variable_conflict use_column
DECLARE
  v_incidente public.incidentes_de_seguridad%ROWTYPE;
  v_pais      text;
BEGIN
  IF NOT (interno.es_superadmin() OR interno.es_admin_prestadora()) THEN
    RETURN;
  END IF;

  SELECT i.* INTO v_incidente
    FROM public.incidentes_de_seguridad i
   WHERE i.id = p_incidente
     AND i.prestadora_id = interno.prestadora_actual();
  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT p.pais INTO v_pais FROM public.prestadoras p WHERE p.id = v_incidente.prestadora_id;
  IF v_pais IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH plazos AS (
    SELECT pl.destinatario, pl.organismo, pl.cantidad, pl.unidad, pl.cuenta_desde, pl.fuente,
           CASE pl.cuenta_desde
             WHEN 'ocurrido' THEN v_incidente.ocurrido_at
             ELSE v_incidente.conocido_at
           END AS desde_at,
           CASE pl.destinatario
             WHEN 'autoridad' THEN v_incidente.autoridad_notificada_at
             WHEN 'titular' THEN v_incidente.titulares_notificados_at
             ELSE v_incidente.responsable_notificado_at
           END AS notificado_at
      FROM public.plazos_de_notificacion_de_brechas pl
     WHERE pl.jurisdiccion = v_pais
       AND pl.vigencia_desde <= v_incidente.ocurrido_at::date
       AND (pl.vigencia_hasta IS NULL OR pl.vigencia_hasta >= v_incidente.ocurrido_at::date)
  ),
  con_vencimiento AS (
    SELECT pz.*,
           CASE pz.unidad
             WHEN 'horas' THEN pz.desde_at + make_interval(hours => pz.cantidad)
             WHEN 'dias_corridos' THEN pz.desde_at + make_interval(days => pz.cantidad)
             ELSE interno.sumar_dias_habiles(v_incidente.prestadora_id, pz.desde_at, pz.cantidad)
           END AS vence_at
      FROM plazos pz
  ),
  el_que_manda AS (
    SELECT cv.destinatario
      FROM con_vencimiento cv
     ORDER BY (cv.notificado_at IS NOT NULL), cv.vence_at, cv.destinatario
     LIMIT 1
  )
  SELECT cv.destinatario, cv.organismo, cv.cantidad, cv.unidad, cv.cuenta_desde,
         cv.desde_at, cv.vence_at, cv.notificado_at,
         (cv.notificado_at IS NULL AND cv.vence_at < now()) AS vencido,
         (cv.destinatario = (SELECT m.destinatario FROM el_que_manda m)) AS manda,
         cv.fuente
    FROM con_vencimiento cv
   ORDER BY cv.vence_at, cv.destinatario;
END;
$$;



NOTIFY pgrst, 'reload schema';
