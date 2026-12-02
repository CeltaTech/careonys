-- Los viáticos al cubrir un turno de guardia.
--
-- Cuando un Asistente cubre el turno de guardia de otro, a veces la Prestadora le paga además lo
-- que gastó para llegar o para comer. Eso es un viático: un importe con su moneda y su motivo. Al
-- cubrir un turno se cargan los que hagan falta, y cada uno sale como un renglón propio en el
-- resumen de pago del Asistente que cubrió.
--
-- Reemplaza al «costo adicional por turno de guardia», que era un número suelto sin motivo y que
-- ningún resumen de pago usaba. No quedó ninguno cargado: las dos columnas se borran.
--
--   1. El catálogo de motivos de cada Prestadora, igual que el de las causas de sustitución. Todas
--      arrancan con Traslado y Comida, y cada una agrega, apaga o borra los suyos.
--   2. Los viáticos de cada cobertura. Los de la cobertura de una ausencia valen para cada turno
--      de guardia que cubre, y se copian a cada uno al cubrirlo.
--   3. La función que cubre un turno de guardia recibe los viáticos en vez del costo adicional.
--   4. Las columnas viejas se borran.
--   5. Los textos: el nombre de los motivos de fábrica y el renglón del resumen de pago.


-- 1. El catálogo de motivos ---------------------------------------------------------------------

CREATE TABLE public.motivos_viatico_turno_guardia (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestadora_id  uuid NOT NULL REFERENCES public.prestadoras(id) ON DELETE CASCADE,
  -- Los de fábrica llevan clave y su nombre sale de los textos del sistema, en cada idioma. Los
  -- que agrega la Prestadora llevan el nombre que ella escribió.
  clave          text NULL,
  nombre         text NULL,
  activo         boolean NOT NULL DEFAULT true,
  orden          integer NOT NULL DEFAULT 100,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT motivos_viatico_turno_guardia_id_prestadora_id_key UNIQUE (id, prestadora_id),
  CONSTRAINT motivos_viatico_turno_guardia_nombre_segun_nivel
    CHECK ((clave IS NOT NULL AND nombre IS NULL) OR (clave IS NULL AND nombre IS NOT NULL))
);

CREATE UNIQUE INDEX motivos_viatico_turno_guardia_clave_unica
  ON public.motivos_viatico_turno_guardia (prestadora_id, clave) WHERE clave IS NOT NULL;
CREATE UNIQUE INDEX motivos_viatico_turno_guardia_nombre_unico
  ON public.motivos_viatico_turno_guardia (prestadora_id, lower(nombre)) WHERE nombre IS NOT NULL;
CREATE INDEX motivos_viatico_turno_guardia_activos
  ON public.motivos_viatico_turno_guardia (prestadora_id, orden) WHERE activo;

ALTER TABLE public.motivos_viatico_turno_guardia ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.motivos_viatico_turno_guardia FORCE ROW LEVEL SECURITY;

-- Las mismas puertas que las causas de sustitución: la administración gestiona la lista, quien
-- coordina la lee para elegir, y el trabajo sin persona la lee para controlar.
CREATE POLICY admin_prestadora_gestiona_motivos_viatico ON public.motivos_viatico_turno_guardia
  FOR ALL TO authenticated
  USING ((interno.es_superadmin() AND prestadora_id = interno.prestadora_actual())
         OR (prestadora_id = interno.prestadora_actual()
             AND EXISTS (SELECT 1 FROM public.usuarios u WHERE u.id = auth.uid() AND u.rol = 'admin_prestadora')))
  WITH CHECK ((interno.es_superadmin() AND prestadora_id = interno.prestadora_actual())
         OR (prestadora_id = interno.prestadora_actual()
             AND EXISTS (SELECT 1 FROM public.usuarios u WHERE u.id = auth.uid() AND u.rol = 'admin_prestadora')));

CREATE POLICY coordinador_lee_motivos_viatico ON public.motivos_viatico_turno_guardia
  FOR SELECT TO authenticated
  USING (prestadora_id = interno.prestadora_actual()
         AND EXISTS (SELECT 1 FROM public.usuarios u WHERE u.id = auth.uid() AND u.rol = 'coordinador'));

CREATE POLICY trabajo_sin_persona_de_esta_prestadora ON public.motivos_viatico_turno_guardia
  FOR SELECT TO trabajo_sin_persona
  USING (prestadora_id = interno.prestadora_actual());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.motivos_viatico_turno_guardia TO authenticated;
GRANT SELECT ON public.motivos_viatico_turno_guardia TO trabajo_sin_persona;

-- Todas las Prestadoras que ya existen arrancan con los dos de fábrica.
INSERT INTO public.motivos_viatico_turno_guardia (prestadora_id, clave, orden)
SELECT p.id, m.clave, m.orden
  FROM public.prestadoras p
 CROSS JOIN (VALUES ('traslado', 10), ('comida', 20)) AS m(clave, orden)
ON CONFLICT DO NOTHING;


-- 2. Los viáticos de cada cobertura -------------------------------------------------------------

CREATE TABLE public.viaticos_de_cobertura (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestadora_id               uuid NOT NULL REFERENCES public.prestadoras(id) ON DELETE CASCADE,
  -- Es de la cobertura de una ausencia, y vale para cada turno de guardia que cubre; o es de un
  -- turno de guardia cubierto. Nunca de los dos.
  cobertura_de_ausencia_id    uuid NULL REFERENCES public.coberturas_de_ausencia(id) ON DELETE CASCADE,
  turno_guardia_cobertura_id  uuid NULL REFERENCES public.turnos_guardia_cobertura(id) ON DELETE CASCADE,
  -- Se guarda el motivo, no la fila del catálogo: si la Prestadora lo borra, el viático conserva
  -- por qué se pagó. Es la clave del motivo de fábrica o el nombre del que agregó la Prestadora.
  motivo                      text NOT NULL,
  importe                     numeric(14,2) NOT NULL,
  moneda                      public.moneda_iso NOT NULL,
  created_at                  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT viaticos_de_cobertura_de_una_sola_cobertura
    CHECK (num_nonnulls(cobertura_de_ausencia_id, turno_guardia_cobertura_id) = 1),
  CONSTRAINT viaticos_de_cobertura_importe_positivo CHECK (importe > 0),
  CONSTRAINT viaticos_de_cobertura_motivo_cargado CHECK (btrim(motivo) <> '')
);

CREATE INDEX viaticos_de_cobertura_por_prestadora ON public.viaticos_de_cobertura (prestadora_id);
CREATE INDEX viaticos_de_cobertura_por_cobertura_de_ausencia
  ON public.viaticos_de_cobertura (cobertura_de_ausencia_id) WHERE cobertura_de_ausencia_id IS NOT NULL;
CREATE INDEX viaticos_de_cobertura_por_turno_cubierto
  ON public.viaticos_de_cobertura (turno_guardia_cobertura_id) WHERE turno_guardia_cobertura_id IS NOT NULL;

-- Sin moneda, la de la Prestadora: el mismo disparador que en cada importe.
CREATE TRIGGER trg_completar_moneda
  BEFORE INSERT ON public.viaticos_de_cobertura
  FOR EACH ROW EXECUTE FUNCTION public.fn_completar_moneda();

CREATE TRIGGER trg_auditoria_acceso
  AFTER INSERT OR UPDATE OR DELETE ON public.viaticos_de_cobertura
  FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria_de_acceso_mutacion();

-- El motivo tiene que estar en el catálogo de esa Prestadora, y encendido.
CREATE FUNCTION interno.exigir_motivo_de_viatico_del_catalogo()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'interno'
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM motivos_viatico_turno_guardia m
     WHERE m.prestadora_id = NEW.prestadora_id
       AND m.activo
       AND coalesce(m.clave, m.nombre) = NEW.motivo
  ) THEN
    RAISE EXCEPTION 'motivo_de_viatico_inexistente:%', NEW.motivo;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION interno.exigir_motivo_de_viatico_del_catalogo() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION interno.exigir_motivo_de_viatico_del_catalogo() TO authenticated, trabajo_sin_persona;

CREATE TRIGGER validar_motivo_viaticos_de_cobertura
  BEFORE INSERT OR UPDATE ON public.viaticos_de_cobertura
  FOR EACH ROW EXECUTE FUNCTION interno.exigir_motivo_de_viatico_del_catalogo();

ALTER TABLE public.viaticos_de_cobertura ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.viaticos_de_cobertura FORCE ROW LEVEL SECURITY;

-- Ve y carga los viáticos quien ve la cobertura a la que pertenecen: la base le aplica a esa
-- cobertura sus propias puertas.
CREATE POLICY quien_ve_la_cobertura_ve_sus_viaticos ON public.viaticos_de_cobertura
  FOR ALL TO authenticated
  USING (prestadora_id = interno.prestadora_actual()
         AND (EXISTS (SELECT 1 FROM public.coberturas_de_ausencia c
                       WHERE c.id = viaticos_de_cobertura.cobertura_de_ausencia_id)
              OR EXISTS (SELECT 1 FROM public.turnos_guardia_cobertura t
                          WHERE t.id = viaticos_de_cobertura.turno_guardia_cobertura_id)))
  WITH CHECK (prestadora_id = interno.prestadora_actual()
         AND (EXISTS (SELECT 1 FROM public.coberturas_de_ausencia c
                       WHERE c.id = viaticos_de_cobertura.cobertura_de_ausencia_id)
              OR EXISTS (SELECT 1 FROM public.turnos_guardia_cobertura t
                          WHERE t.id = viaticos_de_cobertura.turno_guardia_cobertura_id)));

CREATE POLICY trabajo_sin_persona_de_esta_prestadora ON public.viaticos_de_cobertura
  FOR ALL TO trabajo_sin_persona
  USING (prestadora_id = interno.prestadora_actual())
  WITH CHECK (prestadora_id = interno.prestadora_actual());

GRANT SELECT, INSERT, DELETE ON public.viaticos_de_cobertura TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.viaticos_de_cobertura TO trabajo_sin_persona;


-- 3. Cubrir un turno de guardia, con sus viáticos -----------------------------------------------

DROP FUNCTION public.cubrir_turno_guardia_con_sustituto(uuid, uuid, uuid, uuid, text, text, numeric);

-- `p_viaticos` es una lista de {motivo, importe, moneda}. Sin lista, el turno de guardia que se
-- cubre por la cobertura de una ausencia lleva los viáticos de esa cobertura.
CREATE FUNCTION public.cubrir_turno_guardia_con_sustituto(
  p_turno_guardia uuid,
  p_asistente_sustituto uuid,
  p_ausencia uuid DEFAULT NULL::uuid,
  p_cobertura_de_ausencia uuid DEFAULT NULL::uuid,
  p_motivo text DEFAULT NULL::text,
  p_motivo_detalle text DEFAULT NULL::text,
  p_viaticos jsonb DEFAULT NULL::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'interno'
AS $function$
DECLARE
  v_prest      uuid := interno.prestadora_actual();
  v_turno      turnos_guardia;
  v_constancia uuid;
BEGIN
  IF v_prest IS NULL THEN
    RAISE EXCEPTION 'turno_guardia_no_encontrado';
  END IF;

  SELECT * INTO v_turno FROM turnos_guardia t
   WHERE t.id = p_turno_guardia AND t.prestadora_id = v_prest
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'turno_guardia_no_encontrado';
  END IF;

  IF coalesce(auth.jwt() ->> 'role', '') <> 'trabajo_sin_persona'
     AND NOT interno.puede_gestionar_la_cobertura(v_turno.servicio_id) THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;

  IF p_asistente_sustituto IS NULL
     OR NOT EXISTS (SELECT 1 FROM asistentes a WHERE a.id = p_asistente_sustituto AND a.prestadora_id = v_prest) THEN
    RAISE EXCEPTION 'asistente_no_encontrado';
  END IF;
  IF p_asistente_sustituto IS NOT DISTINCT FROM v_turno.asistente_id THEN
    RAISE EXCEPTION 'dato_invalido' USING ERRCODE = 'P0001';
  END IF;
  IF p_viaticos IS NOT NULL AND jsonb_typeof(p_viaticos) <> 'array' THEN
    RAISE EXCEPTION 'dato_invalido' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO turnos_guardia_cobertura (
    prestadora_id, ausencia_id, cobertura_de_ausencia_id, turno_guardia_original_id,
    asistente_titular_id, asistente_sustituto_id, motivo, motivo_detalle)
  VALUES (
    v_prest, p_ausencia, p_cobertura_de_ausencia, v_turno.id,
    v_turno.asistente_id, p_asistente_sustituto, p_motivo, p_motivo_detalle)
  RETURNING id INTO v_constancia;

  IF p_viaticos IS NOT NULL THEN
    INSERT INTO viaticos_de_cobertura (prestadora_id, turno_guardia_cobertura_id, motivo, importe, moneda)
    SELECT v_prest, v_constancia, x.motivo, x.importe, nullif(btrim(x.moneda), '')
      FROM jsonb_to_recordset(p_viaticos) AS x(motivo text, importe numeric, moneda text);
  ELSIF p_cobertura_de_ausencia IS NOT NULL THEN
    INSERT INTO viaticos_de_cobertura (prestadora_id, turno_guardia_cobertura_id, motivo, importe, moneda)
    SELECT v_prest, v_constancia, v.motivo, v.importe, v.moneda
      FROM viaticos_de_cobertura v
     WHERE v.cobertura_de_ausencia_id = p_cobertura_de_ausencia
       AND v.prestadora_id = v_prest
     ORDER BY v.created_at;
  END IF;

  UPDATE turnos_guardia t SET asistente_id = p_asistente_sustituto
   WHERE t.id = v_turno.id AND t.prestadora_id = v_prest;

  RETURN v_constancia;
END;
$function$;

REVOKE ALL ON FUNCTION public.cubrir_turno_guardia_con_sustituto(uuid, uuid, uuid, uuid, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cubrir_turno_guardia_con_sustituto(uuid, uuid, uuid, uuid, text, text, jsonb)
  TO authenticated, trabajo_sin_persona;


-- 4. Las columnas viejas ------------------------------------------------------------------------

DROP TRIGGER trg_completar_moneda ON public.turnos_guardia_cobertura;
DROP TRIGGER trg_completar_moneda ON public.coberturas_de_ausencia;

ALTER TABLE public.turnos_guardia_cobertura DROP COLUMN costo_adicional, DROP COLUMN moneda;
ALTER TABLE public.coberturas_de_ausencia DROP COLUMN costo_adicional, DROP COLUMN moneda;

CREATE OR REPLACE FUNCTION interno.columnas_que_decide(p_tabla text)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
AS $function$
  SELECT CASE p_tabla
    WHEN 'servicios' THEN ARRAY['etiqueta', 'estado', 'vigente_desde', 'vigente_hasta']
    WHEN 'prestaciones' THEN ARRAY['paciente_id', 'servicio_id', 'tipo_servicio', 'configuracion',
      'precio_lista_id', 'precio_lista_snapshot', 'tipo_descuento', 'valor_descuento', 'precio_final',
      'nota', 'estado', 'moneda', 'vigente_desde', 'vigente_hasta', 'forma_de_precio',
      'sentido_del_ajuste', 'prestacion_anterior_id', 'precio_turno_guardia_adicional',
      'precio_hora_adicional']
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
$function$;


-- Y cada Prestadora nueva arranca con los dos motivos de fábrica. Todo lo demás de la función
-- queda igual.
CREATE OR REPLACE FUNCTION public.sembrar_configuracion_prestadora(p_prestadora_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tabla TEXT;
BEGIN
  IF NOT interno.le_corresponde(p_prestadora_id) THEN
    RAISE EXCEPTION 'sembrar_configuracion_prestadora: esa Prestadora no es la de quien llama';
  END IF;

  -- La fila de los datos de contacto, que ya no lleva el nombre: el de la Prestadora vive en
  -- `prestadoras.nombre_fantasia`, y uno solo.
  INSERT INTO configuracion_prestadora (prestadora_id)
  VALUES (p_prestadora_id)
  ON CONFLICT (prestadora_id) DO NOTHING;

  FOR v_tabla IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_constraint pk ON pk.conrelid = c.oid AND pk.contype = 'p'
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = pk.conkey[1]
    WHERE n.nspname = 'public'
      AND c.relkind = 'r'
      AND c.relname LIKE 'configuracion\_%'
      AND c.relname <> 'configuracion_prestadora'
      AND array_length(pk.conkey, 1) = 1
      AND a.attname = 'prestadora_id'
    ORDER BY c.relname
  LOOP
    BEGIN
      EXECUTE format(
        'INSERT INTO public.%I (prestadora_id) VALUES ($1) ON CONFLICT DO NOTHING',
        v_tabla
      ) USING p_prestadora_id;
    EXCEPTION WHEN not_null_violation THEN
      RAISE EXCEPTION
        'No se puede sembrar la configuración de la Prestadora: la tabla % tiene una columna obligatoria sin valor de arranque. Póngale un DEFAULT a esa columna, o sáquele la forma de una fila por Prestadora.',
        v_tabla;
    END;
  END LOOP;

  -- Los motivos de cierre con los que arranca. De acá en adelante la lista es de ella: los
  -- puede sacar, apagar, y agregar los suyos.
  INSERT INTO motivos_cierre_servicio (prestadora_id, clave, pide_detalle, orden)
  VALUES
    (p_prestadora_id, 'fin_demanda',           false, 10),
    (p_prestadora_id, 'fallecimiento',         false, 20),
    (p_prestadora_id, 'internacion',           false, 30),
    (p_prestadora_id, 'corte_de_pago',         false, 50),
    (p_prestadora_id, 'mudanza_fuera_de_zona', false, 60),
    (p_prestadora_id, 'otro',                  true,  99)
  ON CONFLICT DO NOTHING;

  -- Y las causas de sustitución, con el mismo criterio.
  INSERT INTO motivos_sustitucion_turno_guardia (prestadora_id, clave, pide_detalle, orden)
  VALUES
    (p_prestadora_id, 'emergencia', false, 10),
    (p_prestadora_id, 'otro',       true,  99)
  ON CONFLICT DO NOTHING;

  -- Y los motivos de los viáticos al cubrir un turno de guardia, con el mismo criterio.
  INSERT INTO motivos_viatico_turno_guardia (prestadora_id, clave, orden)
  VALUES
    (p_prestadora_id, 'traslado', 10),
    (p_prestadora_id, 'comida',   20)
  ON CONFLICT DO NOTHING;

  -- Y cómo puede terminar un turno que quedó sin nadie. Los dos primeros los escribe el motor
  -- cuando la base ya lo dice; los demás los elige quien coordina.
  INSERT INTO finales_turno_guardia_sin_cubrir
    (prestadora_id, clave, es_defecto_grave, pide_detalle, lo_escribe_el_sistema, orden)
  VALUES
    (p_prestadora_id, 'llego_un_relevo',               false, false, true,  10),
    (p_prestadora_id, 'ya_no_hacia_falta',             false, false, true,  20),
    (p_prestadora_id, 'lo_cubrio_la_coordinadora',     false, false, false, 30),
    (p_prestadora_id, 'se_extendio_el_turno_guardia',          false, false, false, 40),
    (p_prestadora_id, 'quedo_solo_con_consentimiento', true,  false, false, 50),
    (p_prestadora_id, 'no_fue_nadie',                  true,  false, false, 60),
    (p_prestadora_id, 'se_resolvio_de_otra_manera',    false, true,  false, 99)
  ON CONFLICT DO NOTHING;

  -- Y por qué se cierra un turno de guardia desde el Panel. El del Paciente solo lo escribe la
  -- base cuando se da ese permiso; los demás los elige quien cierra.
  INSERT INTO motivos_cierre_turno_guardia
    (prestadora_id, clave, pide_detalle, lo_escribe_el_sistema, orden)
  VALUES
    (p_prestadora_id, 'fallo_el_telefono_del_asistente',  false, false, 10),
    (p_prestadora_id, 'fallo_la_ubicacion_del_asistente', false, false, 20),
    (p_prestadora_id, 'lo_cubrio_el_coordinador',         false, false, 30),
    (p_prestadora_id, 'se_olvido_de_marcar_la_salida',    false, false, 40),
    (p_prestadora_id, 'paciente_solo_con_permiso',        false, true,  50),
    (p_prestadora_id, 'otro',                             true,  false, 99)
  ON CONFLICT DO NOTHING;

  -- Y los motivos con los que se resuelve una postulación o una Guardia. La lista la arma
  -- `sembrar_motivos_resolucion`, que sigue siendo el punto único: acá se la llama, no se la copia.
  PERFORM sembrar_motivos_resolucion(p_prestadora_id);
END;
$function$;


-- 5. Los textos -------------------------------------------------------------------------------

INSERT INTO public.mensajes_del_sistema (clave, i18n, admite_texto_propio, activo) VALUES
  ('viatico.motivo_traslado',
   '{"es-AR": "Traslado", "en": "Transportation", "pt-BR": "Transporte"}'::jsonb, true, true),
  ('viatico.motivo_comida',
   '{"es-AR": "Comida", "en": "Meals", "pt-BR": "Alimentação"}'::jsonb, true, true),
  ('liquidacion.viatico',
   '{"es-AR": "Viático por {{motivo}} en el turno de guardia del {{fecha}}", "en": "Allowance for {{motivo}} on the guard shift of {{fecha}}", "pt-BR": "Diária de {{motivo}} no turno de plantão de {{fecha}}"}'::jsonb,
   true, true),
  ('liquidacion.viatico_en_otra_moneda',
   '{"es-AR": "{{nombre}}: un viático está en otra moneda que el resumen de pago y no se aplicó. Revise la cobertura del turno de guardia del {{fecha}}.", "en": "{{nombre}}: an allowance is in a different currency from the payment statement and was not applied. Review the coverage of the guard shift of {{fecha}}.", "pt-BR": "{{nombre}}: uma diária está em outra moeda que o resumo de pagamento e não foi aplicada. Revise a cobertura do turno de plantão de {{fecha}}."}'::jsonb,
   true, true);

NOTIFY pgrst, 'reload schema';
