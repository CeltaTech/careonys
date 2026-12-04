-- Las funciones que cada Prestadora tiene contratadas.
--
-- QUÉ RESUELVE. Hasta acá Careonys no sabía qué compró cada Prestadora: todas veían todo. Ahora:
--   1. El producto declara su lista de funciones, con lo que cada una necesita para andar. Es la
--      lista que se publica a CeltaTech para que arme sus planes (`catalogo_de_funciones`).
--   2. Cada Prestadora guarda lo que CeltaTech le habilitó (`funciones_contratadas`). Lo escribe
--      sólo el alta y los avisos firmados de CeltaTech; nadie de la Prestadora lo puede tocar.
--   3. Una función está encendida si la Prestadora la tiene y también tiene todas las que esa
--      necesita. Lo que no está, está apagado (`interno.funcion_habilitada`).
--   4. Cada aviso de CeltaTech se aplica una sola vez, y uno más viejo que el último aplicado no
--      pisa al nuevo (`avisos_comerciales_procesados`).
--   5. Las dos modalidades se siguen leyendo donde se leían: el cambio de funciones las acomoda.
--   6. Las Prestadoras que ya existen quedan con todo lo que ven hoy.

-- ─────────────────────────────────────────────────────────────────────────────────────────────
-- 1. La lista de funciones del producto.
--
-- Es del producto, no de una Prestadora: por eso no lleva la columna de la Organización, igual que
-- `catalogo_funciones_intermediacion`. Se lee y no se escribe desde ningún lado.
CREATE TABLE public.catalogo_de_funciones (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clave       text NOT NULL UNIQUE CHECK (clave ~ '^careonys(\.[a-z_]+){1,2}$'),
  tipo        text NOT NULL CHECK (tipo IN ('funcion', 'limite')),
  -- Sólo los topes: qué hace el producto cuando se pasa.
  modo        text CHECK (modo IN ('bloquear', 'permitir_y_facturar')),
  unidad      text,
  -- Las otras funciones sin las cuales ésta no anda.
  necesita    text[] NOT NULL DEFAULT '{}',
  descripcion jsonb NOT NULL CHECK (descripcion ?& ARRAY['es-AR', 'en', 'pt-BR']),
  orden       integer NOT NULL,
  CONSTRAINT catalogo_de_funciones_modo_del_tope CHECK ((tipo = 'limite') = (modo IS NOT NULL))
);

ALTER TABLE public.catalogo_de_funciones ENABLE ROW LEVEL SECURITY;
CREATE POLICY todos_leen_el_catalogo_de_funciones ON public.catalogo_de_funciones
  FOR SELECT TO authenticated, trabajo_sin_persona USING (true);
REVOKE ALL ON public.catalogo_de_funciones FROM PUBLIC, anon;
GRANT SELECT ON public.catalogo_de_funciones TO authenticated, trabajo_sin_persona;

INSERT INTO public.catalogo_de_funciones (orden, clave, tipo, modo, unidad, necesita, descripcion) VALUES
  -- Las dos modalidades.
  (10, 'careonys.directa.habilitado', 'funcion', NULL, NULL, '{}',
   '{"es-AR":"Prestación directa: Servicios, cronograma de guardias, aceptación del turno y Reporte","en":"Direct care: Services, shift schedule, shift acceptance and Report","pt-BR":"Prestação direta: Serviços, escala de plantões, aceite do turno e Relatório"}'),
  (20, 'careonys.intermediacion.habilitado', 'funcion', NULL, NULL, '{}',
   '{"es-AR":"Intermediación: búsqueda de Asistentes y perfil","en":"Intermediation: caregiver search and profile","pt-BR":"Intermediação: busca de Assistentes e perfil"}'),

  -- Comunes a las dos modalidades.
  (100, 'careonys.reclutamiento.habilitado', 'funcion', NULL, NULL, '{}',
   '{"es-AR":"Reclutamiento de Asistentes","en":"Caregiver recruitment","pt-BR":"Recrutamento de Assistentes"}'),
  (110, 'careonys.reclutamiento.entrevista_por_videollamada', 'funcion', NULL, NULL, '{careonys.reclutamiento.habilitado}',
   '{"es-AR":"Entrevista por videollamada","en":"Video call interview","pt-BR":"Entrevista por videochamada"}'),
  (120, 'careonys.asistentes.verificacion_de_identidad', 'funcion', NULL, NULL, '{}',
   '{"es-AR":"Verificación de identidad del Asistente","en":"Caregiver identity verification","pt-BR":"Verificação de identidade do Assistente"}'),
  (130, 'careonys.asistentes.documentos', 'funcion', NULL, NULL, '{}',
   '{"es-AR":"Documentos del Asistente","en":"Caregiver documents","pt-BR":"Documentos do Assistente"}'),
  (140, 'careonys.asistentes.vencimientos', 'funcion', NULL, NULL, '{}',
   '{"es-AR":"Avisos de vencimientos","en":"Expiration notices","pt-BR":"Avisos de vencimentos"}'),
  (150, 'careonys.whatsapp.habilitado', 'funcion', NULL, NULL, '{}',
   '{"es-AR":"WhatsApp","en":"WhatsApp","pt-BR":"WhatsApp"}'),
  (160, 'careonys.whatsapp.respuesta_con_ia', 'funcion', NULL, NULL, '{careonys.whatsapp.habilitado}',
   '{"es-AR":"Respuesta con IA por WhatsApp","en":"AI replies on WhatsApp","pt-BR":"Resposta com IA pelo WhatsApp"}'),
  (170, 'careonys.whatsapp.plantillas_con_ia', 'funcion', NULL, NULL, '{careonys.whatsapp.habilitado}',
   '{"es-AR":"Plantillas de WhatsApp con IA","en":"AI WhatsApp templates","pt-BR":"Modelos de WhatsApp com IA"}'),
  (180, 'careonys.contenidos.habilitado', 'funcion', NULL, NULL, '{}',
   '{"es-AR":"Contenidos","en":"Content","pt-BR":"Conteúdos"}'),
  (190, 'careonys.calificaciones.habilitado', 'funcion', NULL, NULL, '{}',
   '{"es-AR":"Calificaciones","en":"Ratings","pt-BR":"Avaliações"}'),
  (200, 'careonys.importacion.con_ia', 'funcion', NULL, NULL, '{}',
   '{"es-AR":"Importación de planillas con IA","en":"AI spreadsheet import","pt-BR":"Importação de planilhas com IA"}'),

  -- Prestación directa.
  (300, 'careonys.directa.check_in', 'funcion', NULL, NULL, '{careonys.directa.habilitado}',
   '{"es-AR":"Check-in y check-out con código QR","en":"Check-in and check-out with QR code","pt-BR":"Check-in e check-out com código QR"}'),
  (310, 'careonys.directa.candidatos', 'funcion', NULL, NULL, '{careonys.directa.habilitado}',
   '{"es-AR":"Candidatos para cubrir un turno de guardia","en":"Candidates to cover a shift","pt-BR":"Candidatos para cobrir um turno de plantão"}'),
  (320, 'careonys.directa.relevo_automatico', 'funcion', NULL, NULL, '{careonys.directa.habilitado,careonys.directa.candidatos}',
   '{"es-AR":"Relevo automático","en":"Automatic replacement","pt-BR":"Substituição automática"}'),
  (330, 'careonys.directa.ausencias', 'funcion', NULL, NULL, '{careonys.directa.habilitado}',
   '{"es-AR":"Ausencias avisadas","en":"Reported absences","pt-BR":"Ausências avisadas"}'),
  (340, 'careonys.directa.ausente_sin_relevo', 'funcion', NULL, NULL, '{careonys.directa.habilitado,careonys.directa.check_in,careonys.directa.ausencias}',
   '{"es-AR":"Ausente sin relevo previo","en":"No-show without prior caregiver","pt-BR":"Ausente sem substituição prévia"}'),
  (350, 'careonys.directa.ubicacion', 'funcion', NULL, NULL, '{careonys.directa.habilitado,careonys.directa.check_in}',
   '{"es-AR":"Ubicación del Asistente en el turno de guardia","en":"Caregiver location during the shift","pt-BR":"Localização do Assistente no turno de plantão"}'),
  (360, 'careonys.directa.mapa', 'funcion', NULL, NULL, '{careonys.directa.habilitado,careonys.directa.ubicacion}',
   '{"es-AR":"Mapa","en":"Map","pt-BR":"Mapa"}'),
  (370, 'careonys.directa.llegada_estimada', 'funcion', NULL, NULL, '{careonys.directa.habilitado,careonys.directa.ubicacion}',
   '{"es-AR":"Llegada estimada","en":"Estimated arrival","pt-BR":"Chegada estimada"}'),
  (380, 'careonys.directa.salida_con_el_paciente', 'funcion', NULL, NULL, '{careonys.directa.habilitado,careonys.directa.ubicacion}',
   '{"es-AR":"Salida con el Paciente","en":"Outing with the Patient","pt-BR":"Saída com o Paciente"}'),
  (390, 'careonys.directa.medicacion', 'funcion', NULL, NULL, '{careonys.directa.habilitado}',
   '{"es-AR":"Medicación","en":"Medication","pt-BR":"Medicação"}'),
  (400, 'careonys.directa.pedido_de_medicacion', 'funcion', NULL, NULL, '{careonys.directa.habilitado,careonys.directa.medicacion}',
   '{"es-AR":"Pedido de medicación por la familia","en":"Medication request by the family","pt-BR":"Pedido de medicação pela família"}'),
  (410, 'careonys.directa.doble_control', 'funcion', NULL, NULL, '{careonys.directa.habilitado}',
   '{"es-AR":"Doble control","en":"Double check","pt-BR":"Dupla verificação"}'),
  (420, 'careonys.directa.facturacion', 'funcion', NULL, NULL, '{careonys.directa.habilitado}',
   '{"es-AR":"Facturación al Cliente","en":"Client billing","pt-BR":"Faturamento ao Cliente"}'),
  (430, 'careonys.directa.facturas_para_la_familia', 'funcion', NULL, NULL, '{careonys.directa.habilitado,careonys.directa.facturacion}',
   '{"es-AR":"Facturas a la vista de la familia","en":"Invoices visible to the family","pt-BR":"Faturas visíveis para a família"}'),
  (440, 'careonys.directa.liquidacion', 'funcion', NULL, NULL, '{careonys.directa.habilitado}',
   '{"es-AR":"Liquidación","en":"Settlement","pt-BR":"Liquidação"}'),
  (450, 'careonys.directa.reporte_por_voz', 'funcion', NULL, NULL, '{careonys.directa.habilitado}',
   '{"es-AR":"Reporte por voz con IA","en":"AI voice Report","pt-BR":"Relatório por voz com IA"}'),
  (460, 'careonys.directa.reporte_con_foto', 'funcion', NULL, NULL, '{careonys.directa.habilitado}',
   '{"es-AR":"Foto en el Reporte","en":"Photo in the Report","pt-BR":"Foto no Relatório"}'),
  (470, 'careonys.directa.signos_vitales', 'funcion', NULL, NULL, '{careonys.directa.habilitado}',
   '{"es-AR":"Signos vitales","en":"Vital signs","pt-BR":"Sinais vitais"}'),
  (480, 'careonys.directa.alertas_de_la_ia', 'funcion', NULL, NULL, '{careonys.directa.habilitado}',
   '{"es-AR":"Alertas de la IA","en":"AI alerts","pt-BR":"Alertas da IA"}'),
  (490, 'careonys.directa.informes_para_obra_social', 'funcion', NULL, NULL, '{careonys.directa.habilitado}',
   '{"es-AR":"Informes para la obra social","en":"Reports for the health insurer","pt-BR":"Relatórios para o plano de saúde"}'),

  -- Intermediación.
  (600, 'careonys.intermediacion.conversacion', 'funcion', NULL, NULL, '{careonys.intermediacion.habilitado}',
   '{"es-AR":"Conversación","en":"Chat","pt-BR":"Conversa"}'),
  (610, 'careonys.intermediacion.videollamada', 'funcion', NULL, NULL, '{careonys.intermediacion.habilitado}',
   '{"es-AR":"Videollamada","en":"Video call","pt-BR":"Videochamada"}'),
  (620, 'careonys.intermediacion.formas_de_cobro', 'funcion', NULL, NULL, '{careonys.intermediacion.habilitado}',
   '{"es-AR":"Formas de cobro","en":"Payment methods","pt-BR":"Formas de cobrança"}'),
  (630, 'careonys.intermediacion.apertura_de_contacto_pagada', 'funcion', NULL, NULL, '{careonys.intermediacion.habilitado,careonys.intermediacion.formas_de_cobro,careonys.intermediacion.conversacion}',
   '{"es-AR":"Apertura de contacto pagada","en":"Paid contact unlock","pt-BR":"Abertura de contato paga"}'),
  (640, 'careonys.intermediacion.ranking_plataforma', 'funcion', NULL, NULL, '{careonys.intermediacion.habilitado}',
   '{"es-AR":"Orden de Asistentes por puntaje","en":"Caregiver ranking","pt-BR":"Ordenação de Assistentes por pontuação"}'),
  (650, 'careonys.intermediacion.consecuencia_automatica_calificacion', 'funcion', NULL, NULL, '{careonys.intermediacion.habilitado}',
   '{"es-AR":"Consecuencia automática de la calificación","en":"Automatic consequence of ratings","pt-BR":"Consequência automática da avaliação"}'),

  -- Topes.
  (800, 'careonys.pacientes.activos_max', 'limite', 'permitir_y_facturar', 'pacientes', '{}',
   '{"es-AR":"Pacientes activos","en":"Active Patients","pt-BR":"Pacientes ativos"}'),
  (810, 'careonys.usuarios_del_panel.max', 'limite', 'bloquear', 'usuarios', '{}',
   '{"es-AR":"Usuarios del Panel","en":"Panel users","pt-BR":"Usuários do Painel"}'),

  -- Sólo lectura: la historia clínica y todo lo cargado se ve, y no se carga nada nuevo.
  (900, 'careonys.modo_lectura', 'funcion', NULL, NULL, '{}',
   '{"es-AR":"Sólo lectura","en":"Read only","pt-BR":"Somente leitura"}');

-- Lo que una función necesita tiene que existir en la lista, y la lista no puede dar vueltas.
DO $$
DECLARE
  v_falta text;
  v_vuelta text;
BEGIN
  SELECT n INTO v_falta
    FROM catalogo_de_funciones c, unnest(c.necesita) n
   WHERE n NOT IN (SELECT clave FROM catalogo_de_funciones) LIMIT 1;
  IF v_falta IS NOT NULL THEN
    RAISE EXCEPTION 'La función % no está en la lista', v_falta;
  END IF;

  WITH RECURSIVE camino(origen, actual, profundidad) AS (
    SELECT clave, unnest(necesita), 1 FROM catalogo_de_funciones
    UNION ALL
    SELECT c.origen, unnest(f.necesita), c.profundidad + 1
      FROM camino c JOIN catalogo_de_funciones f ON f.clave = c.actual
     WHERE c.profundidad < 20
  )
  SELECT origen INTO v_vuelta FROM camino WHERE origen = actual LIMIT 1;
  IF v_vuelta IS NOT NULL THEN
    RAISE EXCEPTION 'La función % se necesita a sí misma', v_vuelta;
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────────────────────
-- 2. Lo que cada Prestadora tiene contratado.
CREATE TABLE public.funciones_contratadas (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestadora_id uuid NOT NULL REFERENCES public.prestadoras(id) ON DELETE CASCADE,
  clave         text NOT NULL REFERENCES public.catalogo_de_funciones(clave),
  -- Verdadero o falso en una función; un número en un tope, y -1 es sin tope.
  valor         jsonb NOT NULL,
  recibida_en   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT funciones_contratadas_una_por_clave UNIQUE (prestadora_id, clave)
);

ALTER TABLE public.funciones_contratadas ENABLE ROW LEVEL SECURITY;
-- Se lee adentro de la propia Prestadora. Escribir no puede nadie: sólo las dos funciones de
-- abajo, que corren con el alta y con los avisos firmados.
CREATE POLICY cada_prestadora_lee_sus_funciones ON public.funciones_contratadas
  FOR SELECT TO authenticated, trabajo_sin_persona
  USING (prestadora_id = interno.prestadora_actual());
REVOKE ALL ON public.funciones_contratadas FROM PUBLIC, anon;
GRANT SELECT ON public.funciones_contratadas TO authenticated, trabajo_sin_persona;

-- ─────────────────────────────────────────────────────────────────────────────────────────────
-- 3. Los avisos ya aplicados. Sin políticas a propósito: lo lee y lo escribe sólo la función que
-- aplica los avisos, que corre como dueña.
CREATE TABLE public.avisos_comerciales_procesados (
  id            uuid PRIMARY KEY,
  prestadora_id uuid NOT NULL REFERENCES public.prestadoras(id) ON DELETE CASCADE,
  tipo          text NOT NULL,
  emitido_en    timestamptz NOT NULL,
  aplicado      boolean NOT NULL,
  procesado_en  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX avisos_comerciales_procesados_por_prestadora
  ON public.avisos_comerciales_procesados (prestadora_id, emitido_en DESC);
ALTER TABLE public.avisos_comerciales_procesados ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.avisos_comerciales_procesados FROM PUBLIC, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────────────────────────────────
-- 4. Si una función está encendida en la Prestadora de la sesión: la tiene, y tiene todo lo que
-- necesita. Una clave que no está, o que no es verdadera, está apagada.
CREATE FUNCTION interno.funcion_habilitada(p_clave text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  WITH RECURSIVE necesarias(clave, profundidad) AS (
    SELECT p_clave, 0
    UNION
    SELECT unnest(c.necesita), n.profundidad + 1
      FROM necesarias n JOIN public.catalogo_de_funciones c ON c.clave = n.clave
     WHERE n.profundidad < 20
  )
  SELECT interno.prestadora_actual() IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.catalogo_de_funciones WHERE clave = p_clave)
     AND NOT EXISTS (
       SELECT 1 FROM necesarias n
        WHERE NOT EXISTS (
          SELECT 1 FROM public.funciones_contratadas f
           WHERE f.prestadora_id = interno.prestadora_actual()
             AND f.clave = n.clave
             AND f.valor = 'true'::jsonb))
$$;
REVOKE ALL ON FUNCTION interno.funcion_habilitada(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION interno.funcion_habilitada(text) TO authenticated, trabajo_sin_persona;

-- Todo lo encendido de la Prestadora de la sesión, de una vez: las funciones encendidas con
-- `true` y cada tope con su número. Un tope cuya función necesaria está apagada no aparece. Es lo
-- que leen el backend, el Panel y las dos aplicaciones.
CREATE FUNCTION public.funciones_habilitadas()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT COALESCE(jsonb_object_agg(f.clave, f.valor), '{}'::jsonb)
    FROM public.funciones_contratadas f
    JOIN public.catalogo_de_funciones c ON c.clave = f.clave
   WHERE f.prestadora_id = interno.prestadora_actual()
     AND (c.tipo = 'limite' OR f.valor = 'true'::jsonb)
     AND NOT EXISTS (SELECT 1 FROM unnest(c.necesita) n WHERE NOT interno.funcion_habilitada(n))
$$;
REVOKE ALL ON FUNCTION public.funciones_habilitadas() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.funciones_habilitadas() TO authenticated, trabajo_sin_persona;

-- La constancia de cada cambio: la deja el sistema, con las funciones que se encendieron y las
-- que se apagaron.
INSERT INTO public.catalogo_acciones_registradas (accion, grupo, orden, la_hace_el_sistema)
SELECT 'funciones_contratadas_cambiadas', 'modificacion_critica',
       (SELECT max(orden) FROM public.catalogo_acciones_registradas) + 1, true;

INSERT INTO public.catalogo_datos_del_registro (clave, orden)
SELECT v.clave, (SELECT COALESCE(max(orden), 0) FROM public.catalogo_datos_del_registro) + v.n
  FROM (VALUES ('funciones_encendidas', 1), ('funciones_apagadas', 2), ('topes_cambiados', 3)) AS v(clave, n);

-- ─────────────────────────────────────────────────────────────────────────────────────────────
-- 5. Guardar el juego entero que mandó CeltaTech. Reemplaza al anterior: lo que no vino queda
-- apagado. Las claves que el producto no conoce se ignoran. Acomoda las dos modalidades y deja
-- constancia de qué se encendió y qué se apagó. No la llama nadie de afuera.
CREATE FUNCTION interno.guardar_funciones_contratadas(p_prestadora uuid, p_funciones jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_antes   jsonb;
  v_despues jsonb;
  v_modalidad text;
BEGIN
  IF p_funciones IS NULL OR jsonb_typeof(p_funciones) <> 'object' THEN
    RAISE EXCEPTION 'funciones_ilegibles';
  END IF;

  -- Un valor que no corresponde a su tipo no se adivina: se rechaza el juego entero.
  IF EXISTS (
    SELECT 1 FROM jsonb_each(p_funciones) e
      JOIN public.catalogo_de_funciones c ON c.clave = e.key
     WHERE (c.tipo = 'funcion' AND jsonb_typeof(e.value) <> 'boolean')
        OR (c.tipo = 'limite' AND (jsonb_typeof(e.value) <> 'number'
                                   OR (e.value #>> '{}')::numeric < -1
                                   OR (e.value #>> '{}')::numeric <> trunc((e.value #>> '{}')::numeric)))
  ) THEN
    RAISE EXCEPTION 'funciones_ilegibles';
  END IF;

  SELECT COALESCE(jsonb_object_agg(clave, valor), '{}'::jsonb) INTO v_antes
    FROM public.funciones_contratadas WHERE prestadora_id = p_prestadora;

  DELETE FROM public.funciones_contratadas WHERE prestadora_id = p_prestadora;
  INSERT INTO public.funciones_contratadas (prestadora_id, clave, valor)
  SELECT p_prestadora, e.key, e.value
    FROM jsonb_each(p_funciones) e
    JOIN public.catalogo_de_funciones c ON c.clave = e.key;

  SELECT COALESCE(jsonb_object_agg(clave, valor), '{}'::jsonb) INTO v_despues
    FROM public.funciones_contratadas WHERE prestadora_id = p_prestadora;

  -- Las dos modalidades siguen donde se leían, y quedan como dice el juego nuevo.
  FOREACH v_modalidad IN ARRAY ARRAY['directa', 'intermediacion'] LOOP
    INSERT INTO public.prestadora_modalidades (prestadora_id, modalidad, activa, activada_en)
    VALUES (p_prestadora, v_modalidad,
            COALESCE(v_despues -> ('careonys.' || v_modalidad || '.habilitado') = 'true'::jsonb, false),
            now())
    ON CONFLICT (prestadora_id, modalidad) DO UPDATE
       SET activa = EXCLUDED.activa,
           activada_en    = CASE WHEN EXCLUDED.activa AND NOT prestadora_modalidades.activa THEN now() ELSE prestadora_modalidades.activada_en END,
           desactivada_en = CASE WHEN NOT EXCLUDED.activa AND prestadora_modalidades.activa THEN now() ELSE prestadora_modalidades.desactivada_en END;
  END LOOP;

  IF v_antes IS DISTINCT FROM v_despues THEN
    INSERT INTO public.registro_actividad (prestadora_id, usuario_id, accion, tabla_afectada, registro_id, detalle)
    VALUES (p_prestadora, NULL, 'funciones_contratadas_cambiadas', 'funciones_contratadas', p_prestadora,
            jsonb_build_object(
              'funciones_encendidas', (SELECT COALESCE(jsonb_agg(d.key ORDER BY d.key), '[]'::jsonb)
                                         FROM jsonb_each(v_despues) d
                                        WHERE d.value = 'true'::jsonb
                                          AND v_antes -> d.key IS DISTINCT FROM 'true'::jsonb),
              'funciones_apagadas',   (SELECT COALESCE(jsonb_agg(a.key ORDER BY a.key), '[]'::jsonb)
                                         FROM jsonb_each(v_antes) a
                                        WHERE a.value = 'true'::jsonb
                                          AND v_despues -> a.key IS DISTINCT FROM 'true'::jsonb),
              'topes_cambiados',      (SELECT COALESCE(jsonb_object_agg(d.key, d.value), '{}'::jsonb)
                                         FROM jsonb_each(v_despues) d
                                        WHERE jsonb_typeof(d.value) = 'number'
                                          AND v_antes -> d.key IS DISTINCT FROM d.value)));
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION interno.guardar_funciones_contratadas(uuid, jsonb) FROM PUBLIC, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────────────────────────────────
-- 6. Aplicar un aviso firmado de CeltaTech. La llama el backend con la cuenta del trabajo de la
-- Prestadora del aviso, después de comprobar la firma.
--
--   - El aviso tiene que ser de esta Prestadora: la referencia de CeltaTech tiene que coincidir.
--   - El mismo aviso dos veces se aplica una sola.
--   - Un aviso más viejo que el último aplicado se anota y no se aplica.
--   - Si trae funciones, reemplazan a las que había. La orden de apagar no espera a nada.
--   - Suspendida o cancelada: sólo lectura. Activada, reactivada o en mora: se carga normal.
CREATE FUNCTION public.aplicar_aviso_comercial(
  p_aviso uuid, p_tipo text, p_emitido_en timestamptz, p_suscripcion text, p_funciones jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_pase       jsonb := COALESCE(auth.jwt(), '{}'::jsonb);
  v_prestadora uuid  := interno.prestadora_actual();
  v_ultimo     timestamptz;
  v_juego      jsonb;
  v_lectura    boolean;
BEGIN
  IF v_pase ->> 'role' IS DISTINCT FROM 'trabajo_sin_persona'
     OR v_pase ->> 'trabajo' IS NOT NULL
     OR v_prestadora IS NULL THEN
    RAISE EXCEPTION 'sin_permiso';
  END IF;

  IF p_aviso IS NULL OR p_tipo IS NULL OR p_emitido_en IS NULL THEN
    RAISE EXCEPTION 'faltan_datos';
  END IF;

  IF p_tipo NOT IN ('suscripcion.activada', 'suscripcion.actualizada', 'suscripcion.en_mora',
                    'suscripcion.suspendida', 'suscripcion.reactivada', 'suscripcion.cancelada',
                    'entitlements.actualizados') THEN
    RAISE EXCEPTION 'tipo_desconocido';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.prestadoras
                  WHERE id = v_prestadora AND referencia_celtatech IS NOT DISTINCT FROM p_suscripcion
                    AND p_suscripcion IS NOT NULL) THEN
    RAISE EXCEPTION 'aviso_ajeno';
  END IF;

  -- Dos avisos de la misma Prestadora no se aplican a la vez.
  PERFORM 1 FROM public.prestadoras WHERE id = v_prestadora FOR UPDATE;

  IF EXISTS (SELECT 1 FROM public.avisos_comerciales_procesados WHERE id = p_aviso) THEN
    RETURN jsonb_build_object('aplicado', false, 'repetido', true);
  END IF;

  SELECT max(emitido_en) INTO v_ultimo
    FROM public.avisos_comerciales_procesados
   WHERE prestadora_id = v_prestadora AND aplicado;

  IF v_ultimo IS NOT NULL AND p_emitido_en < v_ultimo THEN
    INSERT INTO public.avisos_comerciales_procesados (id, prestadora_id, tipo, emitido_en, aplicado)
    VALUES (p_aviso, v_prestadora, p_tipo, p_emitido_en, false);
    RETURN jsonb_build_object('aplicado', false, 'repetido', false);
  END IF;

  IF p_funciones IS NOT NULL THEN
    v_juego := p_funciones;
  ELSE
    SELECT COALESCE(jsonb_object_agg(clave, valor), '{}'::jsonb) INTO v_juego
      FROM public.funciones_contratadas WHERE prestadora_id = v_prestadora;
  END IF;

  v_lectura := CASE
    WHEN p_tipo IN ('suscripcion.suspendida', 'suscripcion.cancelada') THEN true
    WHEN p_tipo IN ('suscripcion.activada', 'suscripcion.reactivada', 'suscripcion.en_mora') THEN false
    ELSE NULL
  END;
  -- Un aviso que no habla del estado conserva el que había.
  IF v_lectura IS NULL THEN
    SELECT valor = 'true'::jsonb INTO v_lectura
      FROM public.funciones_contratadas
     WHERE prestadora_id = v_prestadora AND clave = 'careonys.modo_lectura';
  END IF;
  v_juego := v_juego || jsonb_build_object('careonys.modo_lectura', COALESCE(v_lectura, false));

  PERFORM interno.guardar_funciones_contratadas(v_prestadora, v_juego);

  INSERT INTO public.avisos_comerciales_procesados (id, prestadora_id, tipo, emitido_en, aplicado)
  VALUES (p_aviso, v_prestadora, p_tipo, p_emitido_en, true);

  RETURN jsonb_build_object('aplicado', true, 'repetido', false);
END;
$$;
REVOKE ALL ON FUNCTION public.aplicar_aviso_comercial(uuid, text, timestamptz, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.aplicar_aviso_comercial(uuid, text, timestamptz, text, jsonb) TO trabajo_sin_persona;

-- ─────────────────────────────────────────────────────────────────────────────────────────────
-- 7. El alta guarda, en la misma operación, lo que la Prestadora compró.
DROP FUNCTION public.dar_de_alta_la_prestadora(text, text, text, text, text, text, text, text, text, text, text, text);

CREATE FUNCTION public.dar_de_alta_la_prestadora(p_referencia text, p_razon_social text, p_identificacion_fiscal text, p_pais text, p_nombre_fantasia text, p_codigo text, p_casilla_envio text, p_email_respuestas text, p_regla_reenvio text, p_admin_nombre text, p_admin_email text, p_admin_telefono text, p_funciones jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'interno'
AS $function$
DECLARE
  v_pase         jsonb := COALESCE(auth.jwt(), '{}'::jsonb);
  v_pase_crudo   text  := current_setting('request.jwt.claims', true);
  v_id           uuid;
  v_admin        uuid;
  v_email        text  := lower(btrim(COALESCE(p_admin_email, '')));
  v_restriccion  text;
  v_mensaje      text;
BEGIN
  -- Sólo la cuenta automática sin Prestadora. Una cuenta de una Prestadora, aunque sea del
  -- trabajo sin persona, no da de alta otra.
  IF v_pase ->> 'role' IS DISTINCT FROM 'trabajo_sin_persona'
     OR COALESCE(v_pase ->> 'prestadora_id', '') <> ''
     OR v_pase ->> 'trabajo' IS NOT NULL THEN
    RAISE EXCEPTION 'sin_permiso';
  END IF;

  IF NULLIF(btrim(COALESCE(p_referencia, '')), '') IS NULL
     OR NULLIF(btrim(COALESCE(p_razon_social, '')), '') IS NULL
     OR NULLIF(btrim(COALESCE(p_pais, '')), '') IS NULL
     OR NULLIF(btrim(COALESCE(p_nombre_fantasia, '')), '') IS NULL
     OR NULLIF(btrim(COALESCE(p_codigo, '')), '') IS NULL
     OR NULLIF(btrim(COALESCE(p_admin_nombre, '')), '') IS NULL
     OR v_email = ''
     OR p_funciones IS NULL OR jsonb_typeof(p_funciones) <> 'object' THEN
    RAISE EXCEPTION 'faltan_datos';
  END IF;

  -- El alta repetida devuelve la misma Prestadora, sin tocar lo que tiene: lo que cambió desde
  -- entonces llegó por los avisos.
  SELECT id INTO v_id FROM prestadoras WHERE referencia_celtatech = p_referencia;
  IF FOUND THEN
    RETURN jsonb_build_object('prestadora_id', v_id, 'creada', false);
  END IF;

  v_id := gen_random_uuid();

  BEGIN
    -- La sesión apunta a la Prestadora nueva, y a ninguna otra, mientras dura esta operación.
    -- Es lo que piden los disparadores que siembran su configuración.
    PERFORM set_config('request.jwt.claims',
                       (v_pase || jsonb_build_object('prestadora_id', v_id))::text, true);

    INSERT INTO prestadoras (id, razon_social, identificacion_fiscal, pais, nombre_fantasia,
                             casilla_envio, regla_reenvio, referencia_celtatech)
    VALUES (v_id, btrim(p_razon_social), NULLIF(btrim(COALESCE(p_identificacion_fiscal, '')), ''),
            upper(btrim(p_pais)), btrim(p_nombre_fantasia), NULLIF(btrim(COALESCE(p_casilla_envio, '')), ''),
            NULLIF(btrim(COALESCE(p_regla_reenvio, '')), ''), p_referencia);

    -- El código y el correo que recibe las respuestas viven en la configuración, que el
    -- disparador de la Prestadora ya sembró.
    UPDATE configuracion_prestadora
       SET dominio = p_codigo,
           email   = NULLIF(lower(btrim(COALESCE(p_email_respuestas, ''))), ''),
           updated_at = now()
     WHERE prestadora_id = v_id;

    -- La cuenta del Administrador. Entra con su correo. La contraseña nace al azar y nadie la
    -- conoce: la que va a usar se la da CeltaTech.
    v_admin := gen_random_uuid();

    INSERT INTO auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      email_change_token_current, phone_change, phone_change_token, reauthentication_token
    ) VALUES (
      '00000000-0000-0000-0000-000000000000', v_admin, 'authenticated', 'authenticated', v_email,
      extensions.crypt(encode(extensions.gen_random_bytes(32), 'hex'), extensions.gen_salt('bf', 10)),
      now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now(),
      '', '', '', '', '', '', '', ''
    );

    INSERT INTO auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    VALUES (v_admin::text, v_admin,
            jsonb_build_object('sub', v_admin::text, 'email', v_email, 'email_verified', true),
            'email', NULL, now(), now());

    INSERT INTO usuarios (id, rol, nombre, telefono, email, prestadora_id, nombre_de_usuario)
    VALUES (v_admin, 'admin_prestadora', btrim(p_admin_nombre),
            NULLIF(btrim(COALESCE(p_admin_telefono, '')), ''), v_email, v_id, NULL);

    INSERT INTO registro_actividad (prestadora_id, usuario_id, accion, tabla_afectada, registro_id, detalle)
    VALUES (v_id, NULL, 'alta_de_la_prestadora', 'prestadoras', v_id,
            jsonb_build_object('rol_nuevo', 'admin_prestadora'));

    -- Lo que compró. Lo que no vino, no lo tiene.
    PERFORM interno.guardar_funciones_contratadas(v_id, p_funciones);

    PERFORM set_config('request.jwt.claims', COALESCE(v_pase_crudo, ''), true);

  EXCEPTION
    WHEN unique_violation THEN
      GET STACKED DIAGNOSTICS v_restriccion = CONSTRAINT_NAME;
      PERFORM set_config('request.jwt.claims', COALESCE(v_pase_crudo, ''), true);

      -- Dos altas iguales a la vez: la otra ganó, y se devuelve la suya.
      IF v_restriccion = 'prestadoras_referencia_celtatech_unica' THEN
        SELECT id INTO v_id FROM prestadoras WHERE referencia_celtatech = p_referencia;
        RETURN jsonb_build_object('prestadora_id', v_id, 'creada', false);
      END IF;

      RAISE EXCEPTION '%', CASE
        WHEN v_restriccion IN ('configuracion_prestadora_dominio_key', 'configuracion_prestadora_dominio_unico') THEN 'codigo_en_uso'
        WHEN v_restriccion = 'prestadoras_casilla_envio_unica' THEN 'casilla_en_uso'
        WHEN v_restriccion = 'prestadoras_nombre_fantasia_unico' THEN 'nombre_en_uso'
        WHEN v_restriccion LIKE 'users_%' OR v_restriccion LIKE 'identities_%' THEN 'correo_de_administracion_en_uso'
        ELSE 'dato_en_uso'
      END;

    WHEN raise_exception THEN
      GET STACKED DIAGNOSTICS v_mensaje = MESSAGE_TEXT;
      PERFORM set_config('request.jwt.claims', COALESCE(v_pase_crudo, ''), true);

      RAISE EXCEPTION '%', CASE
        WHEN v_mensaje = 'la_direccion_de_la_prestadora_no_tiene_forma' THEN 'codigo_mal_escrito'
        WHEN v_mensaje LIKE 'No se sabe en qué moneda trabaja%' THEN 'pais_sin_moneda'
        WHEN v_mensaje = 'funciones_ilegibles' THEN 'funciones_ilegibles'
        ELSE 'alta_rechazada'
      END;
  END;

  RETURN jsonb_build_object('prestadora_id', v_id, 'creada', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.dar_de_alta_la_prestadora(text, text, text, text, text, text, text, text, text, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dar_de_alta_la_prestadora(text, text, text, text, text, text, text, text, text, text, text, text, jsonb) TO trabajo_sin_persona;

-- ─────────────────────────────────────────────────────────────────────────────────────────────
-- 8. Las Prestadoras que ya existen quedan con lo que ven hoy: todas las funciones de las
-- modalidades que tienen encendidas, las comunes, y sin topes.
INSERT INTO public.funciones_contratadas (prestadora_id, clave, valor)
SELECT p.id, c.clave,
       CASE
         WHEN c.tipo = 'limite' THEN '-1'::jsonb
         WHEN c.clave = 'careonys.modo_lectura' THEN 'false'::jsonb
         ELSE 'true'::jsonb
       END
  FROM public.prestadoras p
  CROSS JOIN public.catalogo_de_funciones c
 WHERE (c.clave NOT LIKE 'careonys.directa.%' AND c.clave NOT LIKE 'careonys.intermediacion.%')
    OR (c.clave LIKE 'careonys.directa.%' AND EXISTS (
          SELECT 1 FROM public.prestadora_modalidades m
           WHERE m.prestadora_id = p.id AND m.modalidad = 'directa' AND m.activa))
    OR (c.clave LIKE 'careonys.intermediacion.%' AND EXISTS (
          SELECT 1 FROM public.prestadora_modalidades m
           WHERE m.prestadora_id = p.id AND m.modalidad = 'intermediacion' AND m.activa));

-- Una Prestadora sin ninguna modalidad cargada trabajaba en directa: la sigue teniendo.
INSERT INTO public.funciones_contratadas (prestadora_id, clave, valor)
SELECT p.id, c.clave, 'true'::jsonb
  FROM public.prestadoras p
  CROSS JOIN public.catalogo_de_funciones c
 WHERE c.clave LIKE 'careonys.directa.%'
   AND NOT EXISTS (SELECT 1 FROM public.prestadora_modalidades m WHERE m.prestadora_id = p.id)
ON CONFLICT (prestadora_id, clave) DO NOTHING;

NOTIFY pgrst, 'reload schema';
