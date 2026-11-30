-- «Familiar» sale de lo guardado. La palabra se retiró del glosario, así que sale también de la
-- base: de la tabla de las casas donde se quedó cuidando alguien que no es personal de la
-- Prestadora, del rol del orden de llamado y del tipo con que se cierra un pedido de relevo.
--
-- QUIÉN SE QUEDA ES EL CLIENTE O UNA PERSONA AUTORIZADA. Cuando no va nadie y se queda alguien de
-- la casa, esa persona es el Cliente —quien contrató o quien paga ese Servicio— o una persona que
-- el Cliente autorizó. La base lo deduce sola de la persona elegida y lo guarda: no se elige. Si la
-- persona no es ninguna de las dos cosas para el Cliente de ese turno de guardia, la base no la
-- guarda. Sigue siendo un defecto grave del servicio que no se pudo solucionar, nunca un turno de
-- guardia cubierto.
--
-- EL ORDEN DE LLAMADO PIERDE EL GRUPO DEL FAMILIAR. Al Cliente no se lo convoca para cubrir un
-- turno de guardia: quedan el personal de emergencia, el franquero y los demás del Padrón.
--
-- Qué se comprobó antes, en la base en vivo: la tabla no tiene ninguna fila; ningún pedido de
-- relevo se cerró con el tipo que se retira; ninguna configuración tiene el grupo que se retira en
-- su orden de llamado; ningún expediente de turno de guardia sin cubrir lo nombra; y la frase de
-- fábrica que se borra no tiene ninguna versión propia de una Prestadora.
--
-- Cómo se vuelve atrás: otra migración adelante que renombre al revés y vuelva a admitir los
-- valores. No hay filas que recuperar.

-- La tabla y su columna.
ALTER TABLE public.excepciones_familiar_relevo RENAME TO excepciones_de_relevo;
ALTER TABLE public.excepciones_de_relevo RENAME COLUMN familiar_persona_id TO persona_id;

-- La tabla está vacía: las dos columnas pasan a ser obligatorias sin tocar ninguna fila.
ALTER TABLE public.excepciones_de_relevo ALTER COLUMN persona_id SET NOT NULL;
ALTER TABLE public.excepciones_de_relevo
  ADD COLUMN quien_cubrio text NOT NULL
    CONSTRAINT excepciones_de_relevo_quien_cubrio_conocido
    CHECK (quien_cubrio IN ('cliente', 'persona_autorizada'));

-- Restricciones.
ALTER TABLE public.excepciones_de_relevo
  RENAME CONSTRAINT excepciones_familiar_de_la_misma_prestadora TO excepciones_de_relevo_persona_de_la_misma_prestadora;
ALTER TABLE public.excepciones_de_relevo
  RENAME CONSTRAINT excepciones_familiar_relevo_autorizado_por_fkey TO excepciones_de_relevo_registrado_por_fkey;
ALTER TABLE public.excepciones_de_relevo
  RENAME CONSTRAINT excepciones_familiar_relevo_incidente_tenant_fk TO excepciones_de_relevo_incidente_tenant_fk;
ALTER TABLE public.excepciones_de_relevo
  RENAME CONSTRAINT excepciones_familiar_relevo_origen_conocido TO excepciones_de_relevo_origen_conocido;
ALTER TABLE public.excepciones_de_relevo
  RENAME CONSTRAINT excepciones_familiar_relevo_pkey TO excepciones_de_relevo_pkey;
ALTER TABLE public.excepciones_de_relevo
  RENAME CONSTRAINT excepciones_familiar_relevo_prestadora_id_fkey TO excepciones_de_relevo_prestadora_id_fkey;
ALTER TABLE public.excepciones_de_relevo
  RENAME CONSTRAINT excepciones_familiar_relevo_termina_despues TO excepciones_de_relevo_termina_despues;
ALTER TABLE public.excepciones_de_relevo
  RENAME CONSTRAINT excepciones_familiar_relevo_turno_guardia_tenant_fk TO excepciones_de_relevo_turno_guardia_tenant_fk;

-- Índices.
ALTER INDEX public.idx_excepciones_familiar_relevo_incidente RENAME TO idx_excepciones_de_relevo_incidente;
ALTER INDEX public.excepciones_familiar_relevo_abiertas RENAME TO excepciones_de_relevo_abiertas;
ALTER INDEX public.excepciones_familiar_relevo_por_turno_guardia RENAME TO excepciones_de_relevo_por_turno_guardia;
ALTER INDEX public.idx_excepciones_familiar_persona RENAME TO idx_excepciones_de_relevo_persona;

-- Políticas. Las otras dos no dicen la palabra y siguen como están.
ALTER POLICY panel_gestiona_excepciones_familiar_relevo ON public.excepciones_de_relevo
  RENAME TO panel_gestiona_excepciones_de_relevo;

-- Los comentarios.
COMMENT ON TABLE public.excepciones_de_relevo IS
  'Se quedó cuidando el Cliente o una persona autorizada porque la Prestadora no mandó a nadie. Es un defecto grave del servicio que no se pudo solucionar, nunca un turno de guardia cubierto: no cierra el turno de guardia ni lo cuenta como prestado.';
COMMENT ON COLUMN public.excepciones_de_relevo.registrado_por IS
  'Quién de la Prestadora dejó escrito el hecho. No lo autorizó: al Cliente no se le pide que se quede.';
COMMENT ON COLUMN public.excepciones_de_relevo.persona_id IS
  'Quién se quedó cuidando: una persona física de Contactos que es el Cliente del Servicio de ese turno de guardia o una persona autorizada de ese Cliente.';
COMMENT ON COLUMN public.excepciones_de_relevo.quien_cubrio IS
  'Si la persona que se quedó es el Cliente o una persona autorizada. Lo deduce la base de la persona elegida.';

-- El disparador que exige a la persona y deduce quién es.
DROP TRIGGER exigir_familiar_del_relevo ON public.excepciones_de_relevo;
DROP FUNCTION interno.exigir_familiar_del_relevo();

-- Corre con los permisos de su dueño porque tiene que leer quién contrató, quién paga y quién está
-- autorizado aunque la persona que registra no vea esas filas. Todo lo que lee está atado a la
-- Prestadora de la fila, y la fila ya la decidió la protección por fila de la tabla.
CREATE FUNCTION interno.deducir_quien_cubrio_el_relevo()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_clase text;
  v_servicio uuid;
  v_cliente uuid;
BEGIN
  IF NEW.persona_id IS NULL THEN
    RAISE EXCEPTION 'falta_quien_se_quedo' USING ERRCODE = 'P0001';
  END IF;

  SELECT pe.clase INTO v_clase
    FROM public.personas pe
   WHERE pe.id = NEW.persona_id
     AND pe.prestadora_id = NEW.prestadora_id;

  -- Falla cerrado: sin persona de esta Prestadora, o con una que no es persona física, no se guarda.
  IF v_clase IS DISTINCT FROM 'fisica' THEN
    RAISE EXCEPTION 'quien_se_quedo_no_es_persona_fisica' USING ERRCODE = 'P0001';
  END IF;

  SELECT s.id, s.cliente_id INTO v_servicio, v_cliente
    FROM public.turnos_guardia g
    JOIN public.servicios s ON s.id = g.servicio_id AND s.prestadora_id = g.prestadora_id
   WHERE g.id = NEW.turno_guardia_id
     AND g.prestadora_id = NEW.prestadora_id;

  IF v_cliente IS NOT NULL AND (
       EXISTS (SELECT 1 FROM public.clientes c
                WHERE c.id = v_cliente
                  AND c.prestadora_id = NEW.prestadora_id
                  AND c.contratante_persona_id = NEW.persona_id)
    OR EXISTS (SELECT 1 FROM public.pagadores_del_servicio ps
                WHERE ps.servicio_id = v_servicio
                  AND ps.prestadora_id = NEW.prestadora_id
                  AND ps.pagador_persona_id = NEW.persona_id)
  ) THEN
    NEW.quien_cubrio := 'cliente';
  ELSIF v_cliente IS NOT NULL AND EXISTS (
       SELECT 1 FROM public.personas_autorizadas pa
        WHERE pa.cliente_id = v_cliente
          AND pa.prestadora_id = NEW.prestadora_id
          AND pa.persona_id = NEW.persona_id
  ) THEN
    NEW.quien_cubrio := 'persona_autorizada';
  ELSE
    -- Falla cerrado: un turno de guardia sin Servicio, o una persona que no es el Cliente ni una
    -- persona autorizada de ese Cliente, no se guarda.
    RAISE EXCEPTION 'quien_se_quedo_no_es_cliente_ni_persona_autorizada' USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION interno.deducir_quien_cubrio_el_relevo() FROM PUBLIC, anon, authenticated;

-- También corre si alguien intenta escribir quién cubrió a mano: el valor lo pone siempre la base.
CREATE TRIGGER deducir_quien_cubrio_el_relevo
  BEFORE INSERT OR UPDATE OF persona_id, quien_cubrio ON public.excepciones_de_relevo
  FOR EACH ROW EXECUTE FUNCTION interno.deducir_quien_cubrio_el_relevo();

-- El control del documento de la persona, con la columna nueva.
DROP TRIGGER la_persona_del_rol_tiene_documento_familiar ON public.excepciones_de_relevo;
CREATE TRIGGER la_persona_del_rol_tiene_documento_quien_se_quedo
  BEFORE INSERT OR UPDATE OF persona_id ON public.excepciones_de_relevo
  FOR EACH ROW EXECUTE FUNCTION interno.la_persona_del_rol_tiene_documento('persona_id');

-- Qué personas de Contactos ve el Coordinador: la última rama lee la tabla y la columna nuevas.
-- Todo lo demás queda igual. Reemplazarla conserva sus permisos.
CREATE OR REPLACE FUNCTION interno.la_persona_tiene_un_rol_que_el_coordinador_ve(p_persona uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'interno'
AS $function$
  SELECT p_persona IS NOT NULL AND interno.es_coordinador() AND (
       EXISTS (SELECT 1 FROM clientes c
                WHERE c.contratante_persona_id = p_persona
                  AND c.prestadora_id = interno.prestadora_actual()
                  AND interno.coordinador_ve_al_cliente(c.id))
    OR ((interno.tiene_permiso('editar_condiciones_comerciales_servicio')
         OR interno.tiene_permiso('registrar_consentimiento_pagador'))
        AND (EXISTS (SELECT 1 FROM condiciones_comerciales_servicio cc
                      JOIN servicios s ON s.id = cc.servicio_id AND s.prestadora_id = cc.prestadora_id
                     WHERE cc.contratante_persona_id = p_persona
                       AND cc.prestadora_id = interno.prestadora_actual()
                       AND interno.coordinador_ve_al_cliente(s.cliente_id))
          OR EXISTS (SELECT 1 FROM pagadores_del_servicio ps
                      JOIN servicios s ON s.id = ps.servicio_id AND s.prestadora_id = ps.prestadora_id
                     WHERE ps.pagador_persona_id = p_persona
                       AND ps.prestadora_id = interno.prestadora_actual()
                       AND interno.coordinador_ve_al_cliente(s.cliente_id))))
    OR EXISTS (SELECT 1 FROM apoderados a
                WHERE a.persona_id = p_persona
                  AND a.prestadora_id = interno.prestadora_actual()
                  AND interno.coordinador_ve_al_cliente(a.cliente_id))
    OR (interno.tiene_permiso('registrar_consentimiento_pagador')
        AND EXISTS (SELECT 1 FROM consentimientos_pagador cp
                    WHERE (cp.pagador_persona_id = p_persona OR cp.firmante_persona_id = p_persona)
                      AND cp.prestadora_id = interno.prestadora_actual()
                      AND interno.coordinador_ve_al_cliente(cp.cliente_id)))
    OR EXISTS (SELECT 1 FROM personas_autorizadas pa
                WHERE pa.persona_id = p_persona
                  AND interno.coordinador_ve_al_cliente(pa.cliente_id))
    OR EXISTS (SELECT 1 FROM pacientes pac
                WHERE (pac.persona_id = p_persona OR pac.obra_social_persona_id = p_persona)
                  AND pac.prestadora_id = interno.prestadora_actual()
                  AND interno.coordinador_ve_al_paciente(pac.id))
    OR EXISTS (SELECT 1 FROM consentimientos_medicacion cm
                 JOIN indicaciones_medicacion im ON im.id = cm.indicacion_id
                WHERE cm.firmante_persona_id = p_persona
                  AND cm.prestadora_id = interno.prestadora_actual()
                  AND interno.coordinador_ve_al_paciente(im.paciente_id))
    OR EXISTS (SELECT 1 FROM excepciones_de_relevo e
                WHERE e.persona_id = p_persona
                  AND e.prestadora_id = interno.prestadora_actual()
                  AND interno.coordinador_ve_el_turno_guardia(e.turno_guardia_id))
  );
$function$;

-- Con qué tipo se cierra un pedido de relevo: el Cliente o una persona autorizada, en vez del
-- tipo retirado. Ningún pedido lo usaba.
ALTER TABLE public.incidentes_relevo DROP CONSTRAINT incidentes_relevo_resuelto_por_tipo_check;
ALTER TABLE public.incidentes_relevo
  ADD CONSTRAINT incidentes_relevo_resuelto_por_tipo_check
  CHECK (resuelto_por_tipo = ANY (ARRAY['suplente', 'franquero', 'emergencia', 'titular', 'coordinador',
                                        'cliente', 'persona_autorizada', 'paciente_solo', 'nadie']));

-- El orden de llamado, sin el grupo retirado. Ninguna configuración lo tenía.
ALTER TABLE public.configuracion_escalada_coordinador DROP CONSTRAINT configuracion_escalada_coordinador_orden_de_llamado_check;
ALTER TABLE public.configuracion_escalada_coordinador
  ADD CONSTRAINT configuracion_escalada_coordinador_orden_de_llamado_check
  CHECK (orden_de_llamado <@ ARRAY['emergencia', 'franquero', 'padron'] AND cardinality(orden_de_llamado) > 0);

-- La frase de fábrica que nombraba el grupo retirado ya no la usa nadie.
DELETE FROM public.mensajes_del_sistema
 WHERE clave = 'incidente_relevo_fase_automatica.queda_el_familiar';

NOTIFY pgrst, 'reload schema';
