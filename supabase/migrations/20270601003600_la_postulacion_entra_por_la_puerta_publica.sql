-- La postulación entra por la puerta pública de cada Prestadora.
--
-- Cada Prestadora puede tener su sitio y sus campañas de reclutamiento en redes. El sitio pide a
-- Careonys la definición del formulario y le manda la postulación. Para eso:
--   - El formulario de postulación queda declarado en la base, con sus secciones y casilleros.
--   - La postulación guarda el apellido aparte, el documento con su tipo, número y país, el canal
--     y la campaña por la que llegó.
--   - Nacionalidad, especialidades, zonas, horarios, situación fiscal y experiencia clínica son
--     listas: la base rechaza lo que no esté en la lista de esa Prestadora.
--   - Los estados de la postulación salen de un catálogo de la base, no del código.
--   - La foto de la postulación va a un depósito propio, en la carpeta de su Prestadora.
-- La tabla de postulaciones y la de entrevistas están vacías, así que el cambio de tipo de los
-- identificadores no toca ningún dato.

-- ---------------------------------------------------------------------------------------------
-- El identificador de la postulación pasa a uuid, como toda tabla.
-- ---------------------------------------------------------------------------------------------
ALTER TABLE public.entrevistas_postulacion DROP CONSTRAINT entrevistas_postulacion_postulacion_id_fkey;
ALTER TABLE public.postulaciones ALTER COLUMN id DROP IDENTITY IF EXISTS;
ALTER TABLE public.postulaciones ALTER COLUMN id TYPE uuid USING gen_random_uuid();
ALTER TABLE public.postulaciones ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE public.entrevistas_postulacion ALTER COLUMN postulacion_id TYPE uuid USING NULL::uuid;
ALTER TABLE public.entrevistas_postulacion
  ADD CONSTRAINT entrevistas_postulacion_postulacion_id_fkey
  FOREIGN KEY (postulacion_id) REFERENCES public.postulaciones(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Los estados de la postulación salen de la base.
-- ---------------------------------------------------------------------------------------------
CREATE TABLE public.catalogo_estados_de_postulacion (
  clave      text PRIMARY KEY,
  nombre     jsonb NOT NULL CHECK (interno.i18n_completo(nombre)),
  orden      integer NOT NULL,
  inicial    boolean NOT NULL DEFAULT false,
  activo     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX catalogo_estados_de_postulacion_un_solo_inicial
  ON public.catalogo_estados_de_postulacion (inicial) WHERE inicial;

ALTER TABLE public.catalogo_estados_de_postulacion ENABLE ROW LEVEL SECURITY;
CREATE POLICY catalogo_estados_de_postulacion_lo_lee_quien_tiene_sesion
  ON public.catalogo_estados_de_postulacion FOR SELECT TO authenticated USING (true);
CREATE POLICY catalogo_estados_de_postulacion_lo_lee_el_trabajo
  ON public.catalogo_estados_de_postulacion FOR SELECT TO trabajo_sin_persona USING (true);
REVOKE ALL ON public.catalogo_estados_de_postulacion FROM PUBLIC, anon;
GRANT SELECT ON public.catalogo_estados_de_postulacion TO authenticated, trabajo_sin_persona;

INSERT INTO public.catalogo_estados_de_postulacion (clave, nombre, orden, inicial) VALUES
  ('pendiente',   jsonb_build_object('es-AR', 'Pendiente',   'en', 'Pending',      'pt-BR', 'Pendente'),   10, true),
  ('en_revision', jsonb_build_object('es-AR', 'En revisión', 'en', 'Under review', 'pt-BR', 'Em análise'), 20, false),
  ('aprobado',    jsonb_build_object('es-AR', 'Aprobado',    'en', 'Approved',     'pt-BR', 'Aprovado'),   30, false),
  ('rechazado',   jsonb_build_object('es-AR', 'Rechazado',   'en', 'Rejected',     'pt-BR', 'Rejeitado'),  40, false)
ON CONFLICT (clave) DO NOTHING;

-- El control que obliga a cambiar el estado sólo por una resolución se vuelve a crear igual,
-- después de pasar la columna a texto.
DROP TRIGGER el_estado_se_resuelve_no_se_pisa ON public.postulaciones;
ALTER TABLE public.postulaciones ALTER COLUMN estado DROP DEFAULT;
ALTER TABLE public.postulaciones ALTER COLUMN estado TYPE text;
ALTER TABLE public.postulaciones ALTER COLUMN estado SET NOT NULL;
CREATE TRIGGER el_estado_se_resuelve_no_se_pisa
  BEFORE UPDATE ON public.postulaciones
  FOR EACH ROW WHEN (new.estado IS DISTINCT FROM old.estado)
  EXECUTE FUNCTION interno.el_estado_se_resuelve_no_se_pisa();
ALTER TABLE public.postulaciones
  ADD CONSTRAINT postulaciones_estado_fkey
  FOREIGN KEY (estado) REFERENCES public.catalogo_estados_de_postulacion(clave);

-- ---------------------------------------------------------------------------------------------
-- Los datos de la postulación: apellido aparte, documento completo, listas en vez de texto.
-- ---------------------------------------------------------------------------------------------
ALTER TABLE public.postulaciones
  ADD COLUMN apellido text NOT NULL,
  ADD COLUMN documento_tipo text NOT NULL,
  ADD COLUMN documento_numero text NOT NULL,
  ADD COLUMN documento_pais text REFERENCES public.catalogo_paises(codigo),
  ADD COLUMN campana text,
  DROP COLUMN tipo_registro_afip;

ALTER TABLE public.postulaciones ALTER COLUMN nombre TYPE text;
ALTER TABLE public.postulaciones ALTER COLUMN telefono TYPE text;
ALTER TABLE public.postulaciones ALTER COLUMN email TYPE text;
ALTER TABLE public.postulaciones ALTER COLUMN situacion_fiscal TYPE text;
ALTER TABLE public.postulaciones ALTER COLUMN como_conocio TYPE text;
ALTER TABLE public.postulaciones ALTER COLUMN canal TYPE text;
ALTER TABLE public.postulaciones ALTER COLUMN canal SET NOT NULL;
ALTER TABLE public.postulaciones ALTER COLUMN genero SET NOT NULL;
ALTER TABLE public.postulaciones ALTER COLUMN creado_en SET NOT NULL;

ALTER TABLE public.postulaciones ALTER COLUMN especialidades TYPE uuid[] USING '{}'::uuid[];
ALTER TABLE public.postulaciones ALTER COLUMN zonas TYPE uuid[] USING '{}'::uuid[];
ALTER TABLE public.postulaciones ALTER COLUMN disponibilidad TYPE text[] USING '{}'::text[];

ALTER TABLE public.postulaciones
  ADD CONSTRAINT postulaciones_nacionalidad_fkey
    FOREIGN KEY (nacionalidad) REFERENCES public.catalogo_paises(codigo),
  ADD CONSTRAINT postulaciones_con_especialidades CHECK (cardinality(especialidades) >= 1),
  ADD CONSTRAINT postulaciones_con_zonas CHECK (cardinality(zonas) >= 1),
  ADD CONSTRAINT postulaciones_con_disponibilidad CHECK (cardinality(disponibilidad) >= 1),
  ADD CONSTRAINT postulaciones_textos_acotados CHECK (
        char_length(nombre) BETWEEN 1 AND 200
    AND char_length(apellido) BETWEEN 1 AND 200
    AND char_length(email) <= 320
    AND char_length(telefono) <= 50
    AND char_length(canal) <= 100
    AND (campana IS NULL OR char_length(campana) <= 200)
    AND (mensaje IS NULL OR char_length(mensaje) <= 5000));

-- ---------------------------------------------------------------------------------------------
-- La opción de una lista se busca en un solo lugar.
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION interno.es_opcion_de_lista(p_prestadora uuid, p_listas text[], p_clave text)
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = public, interno
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.opciones_de_lista o
      JOIN public.listas_de_opciones l ON l.id = o.lista_id
     WHERE l.clave = ANY (p_listas)
       AND l.activa AND o.activa
       AND (l.prestadora_id IS NULL OR l.prestadora_id = p_prestadora)
       AND (o.prestadora_id IS NULL OR o.prestadora_id = p_prestadora)
       AND o.clave = p_clave);
$$;
REVOKE ALL ON FUNCTION interno.es_opcion_de_lista(uuid, text[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION interno.es_opcion_de_lista(uuid, text[], text) TO authenticated, trabajo_sin_persona;

-- ---------------------------------------------------------------------------------------------
-- La base controla la postulación. La que entra nace en el estado inicial, sin Legajo y sin
-- nota interna, venga de donde venga.
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION interno.la_postulacion_es_valida()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, interno
AS $$
declare
  v record;
  v_inicial text;
begin
  if tg_op = 'INSERT' then
    select clave into v_inicial from public.catalogo_estados_de_postulacion where inicial and activo;
    if v_inicial is null then
      raise exception 'falta_el_estado_inicial';
    end if;
    new.estado := v_inicial;
    new.asistente_id := null;
    new.nota_interna := null;
  end if;

  if new.genero is null or btrim(new.genero) = '' then
    raise exception 'falta_el_genero';
  end if;
  select * into v
    from interno.identidad_validada(new.prestadora_id, 'fisica', new.documento_tipo,
                                    new.documento_numero, new.documento_pais, new.dni, new.genero);
  new.documento_numero := v.numero;
  new.documento_pais := v.pais;
  new.dni := v.dni;
  new.genero := v.genero;

  if exists (select 1 from unnest(new.especialidades) e
              where not exists (select 1 from public.especialidades x
                                 where x.id = e and x.prestadora_id = new.prestadora_id and x.activo)) then
    raise exception 'especialidad_no_valida';
  end if;
  if exists (select 1 from unnest(new.zonas) z
              where not exists (select 1 from public.zonas_cobertura x
                                 where x.id = z and x.prestadora_id = new.prestadora_id and x.activa)) then
    raise exception 'zona_no_valida';
  end if;
  if exists (select 1 from unnest(new.disponibilidad) d
              where not interno.es_opcion_de_lista(new.prestadora_id, array['disponibilidad'], d)) then
    raise exception 'disponibilidad_no_valida';
  end if;
  if not interno.es_opcion_de_lista(new.prestadora_id, array['situacion_fiscal'], new.situacion_fiscal) then
    raise exception 'situacion_fiscal_no_valida';
  end if;
  if exists (select 1 from unnest(new.experiencia_clinica) c
              where not interno.es_opcion_de_lista(new.prestadora_id, array['experiencia_clinica_discapacidades', 'experiencia_clinica_patologias', 'experiencia_clinica_cuidado_directo', 'experiencia_clinica_acompanamiento', 'experiencia_clinica_tareas_domesticas'], c)) then
    raise exception 'experiencia_clinica_no_valida';
  end if;
  return new;
end;
$$;
REVOKE ALL ON FUNCTION interno.la_postulacion_es_valida() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION interno.la_postulacion_es_valida() TO authenticated, trabajo_sin_persona;

CREATE TRIGGER la_postulacion_es_valida
  BEFORE INSERT OR UPDATE OF documento_tipo, documento_numero, documento_pais, dni, genero,
    especialidades, zonas, disponibilidad, situacion_fiscal, experiencia_clinica
  ON public.postulaciones
  FOR EACH ROW EXECUTE FUNCTION interno.la_postulacion_es_valida();

-- ---------------------------------------------------------------------------------------------
-- Situación fiscal: una sola lista, con las opciones que tenía el texto aparte.
-- ---------------------------------------------------------------------------------------------
INSERT INTO public.opciones_de_lista (prestadora_id, lista_id, clave, i18n, orden, activa)
SELECT NULL, l.id, 'monotributo_social', jsonb_build_object('es-AR', 'Monotributo social', 'en', 'Social monotributo', 'pt-BR', 'Monotributo social'), 20, true
  FROM public.listas_de_opciones l
 WHERE l.prestadora_id IS NULL AND l.clave = 'situacion_fiscal'
   AND NOT EXISTS (SELECT 1 FROM public.opciones_de_lista x WHERE x.lista_id = l.id AND x.clave = 'monotributo_social');

INSERT INTO public.opciones_de_lista (prestadora_id, lista_id, clave, i18n, orden, activa)
SELECT NULL, l.id, 'responsable_inscripto', jsonb_build_object('es-AR', 'Responsable inscripto', 'en', 'VAT registered', 'pt-BR', 'Responsável inscrito'), 30, true
  FROM public.listas_de_opciones l
 WHERE l.prestadora_id IS NULL AND l.clave = 'situacion_fiscal'
   AND NOT EXISTS (SELECT 1 FROM public.opciones_de_lista x WHERE x.lista_id = l.id AND x.clave = 'responsable_inscripto');

INSERT INTO public.opciones_de_lista (prestadora_id, lista_id, clave, i18n, orden, activa)
SELECT NULL, l.id, 'no_inscripto', jsonb_build_object('es-AR', 'No inscripto', 'en', 'Not registered', 'pt-BR', 'Não inscrito'), 40, true
  FROM public.listas_de_opciones l
 WHERE l.prestadora_id IS NULL AND l.clave = 'situacion_fiscal'
   AND NOT EXISTS (SELECT 1 FROM public.opciones_de_lista x WHERE x.lista_id = l.id AND x.clave = 'no_inscripto');

INSERT INTO public.opciones_de_lista (prestadora_id, lista_id, clave, i18n, orden, activa)
SELECT NULL, l.id, 'compromiso_de_inscribirse', jsonb_build_object('es-AR', 'Se compromete a inscribirse', 'en', 'Will register', 'pt-BR', 'Compromete-se a se inscrever'), 50, true
  FROM public.listas_de_opciones l
 WHERE l.prestadora_id IS NULL AND l.clave = 'situacion_fiscal'
   AND NOT EXISTS (SELECT 1 FROM public.opciones_de_lista x WHERE x.lista_id = l.id AND x.clave = 'compromiso_de_inscribirse');

-- ---------------------------------------------------------------------------------------------
-- Experiencia clínica: cinco listas de fábrica, que cada Prestadora puede ampliar.
-- ---------------------------------------------------------------------------------------------
INSERT INTO public.listas_de_opciones (prestadora_id, clave, i18n, admite_opciones_propias, orden, activa)
SELECT NULL, 'experiencia_clinica_discapacidades', jsonb_build_object('es-AR', 'Discapacidades con las que el Asistente tiene experiencia', 'en', 'Disabilities the Caregiver has experience with', 'pt-BR', 'Deficiências com as quais o Assistente tem experiência'), true, 0, true
WHERE NOT EXISTS (SELECT 1 FROM public.listas_de_opciones WHERE prestadora_id IS NULL AND clave = 'experiencia_clinica_discapacidades');

INSERT INTO public.opciones_de_lista (prestadora_id, lista_id, clave, i18n, orden, activa)
SELECT NULL, l.id, o.clave, o.i18n, o.orden, true
  FROM public.listas_de_opciones l
 CROSS JOIN (
   SELECT 'visual' AS clave, jsonb_build_object('es-AR', 'Discapacidad visual', 'en', 'Visual disability', 'pt-BR', 'Deficiência visual') AS i18n, 10 AS orden
   UNION ALL SELECT 'auditiva' AS clave, jsonb_build_object('es-AR', 'Discapacidad auditiva', 'en', 'Hearing disability', 'pt-BR', 'Deficiência auditiva') AS i18n, 20 AS orden
   UNION ALL SELECT 'motora' AS clave, jsonb_build_object('es-AR', 'Discapacidad motora', 'en', 'Motor disability', 'pt-BR', 'Deficiência motora') AS i18n, 30 AS orden
   UNION ALL SELECT 'intelectual' AS clave, jsonb_build_object('es-AR', 'Discapacidad intelectual', 'en', 'Intellectual disability', 'pt-BR', 'Deficiência intelectual') AS i18n, 40 AS orden
   UNION ALL SELECT 'visceral' AS clave, jsonb_build_object('es-AR', 'Discapacidad visceral', 'en', 'Visceral disability', 'pt-BR', 'Deficiência visceral') AS i18n, 50 AS orden
 ) o
 WHERE l.prestadora_id IS NULL AND l.clave = 'experiencia_clinica_discapacidades'
   AND NOT EXISTS (SELECT 1 FROM public.opciones_de_lista x WHERE x.lista_id = l.id AND x.clave = o.clave);

INSERT INTO public.listas_de_opciones (prestadora_id, clave, i18n, admite_opciones_propias, orden, activa)
SELECT NULL, 'experiencia_clinica_patologias', jsonb_build_object('es-AR', 'Patologías con las que el Asistente trabaja', 'en', 'Conditions the Caregiver works with', 'pt-BR', 'Patologias com as quais o Assistente trabalha'), true, 0, true
WHERE NOT EXISTS (SELECT 1 FROM public.listas_de_opciones WHERE prestadora_id IS NULL AND clave = 'experiencia_clinica_patologias');

INSERT INTO public.opciones_de_lista (prestadora_id, lista_id, clave, i18n, orden, activa)
SELECT NULL, l.id, o.clave, o.i18n, o.orden, true
  FROM public.listas_de_opciones l
 CROSS JOIN (
   SELECT 'alzheimer' AS clave, jsonb_build_object('es-AR', 'Alzheimer', 'en', 'Alzheimer''s', 'pt-BR', 'Alzheimer') AS i18n, 10 AS orden
   UNION ALL SELECT 'deterioro_cognitivo' AS clave, jsonb_build_object('es-AR', 'Deterioro cognitivo', 'en', 'Cognitive impairment', 'pt-BR', 'Declínio cognitivo') AS i18n, 20 AS orden
   UNION ALL SELECT 'parkinson' AS clave, jsonb_build_object('es-AR', 'Parkinson', 'en', 'Parkinson''s', 'pt-BR', 'Parkinson') AS i18n, 30 AS orden
   UNION ALL SELECT 'acv' AS clave, jsonb_build_object('es-AR', 'ACV', 'en', 'Stroke', 'pt-BR', 'AVC') AS i18n, 40 AS orden
   UNION ALL SELECT 'epilepsia' AS clave, jsonb_build_object('es-AR', 'Epilepsia o convulsiones', 'en', 'Epilepsy or seizures', 'pt-BR', 'Epilepsia ou convulsões') AS i18n, 50 AS orden
   UNION ALL SELECT 'psiquiatricas' AS clave, jsonb_build_object('es-AR', 'Patologías psiquiátricas', 'en', 'Psychiatric conditions', 'pt-BR', 'Patologias psiquiátricas') AS i18n, 60 AS orden
   UNION ALL SELECT 'diabetes' AS clave, jsonb_build_object('es-AR', 'Diabetes', 'en', 'Diabetes', 'pt-BR', 'Diabetes') AS i18n, 70 AS orden
   UNION ALL SELECT 'hipertension' AS clave, jsonb_build_object('es-AR', 'Hipertensión', 'en', 'Hypertension', 'pt-BR', 'Hipertensão') AS i18n, 80 AS orden
   UNION ALL SELECT 'anticoagulados' AS clave, jsonb_build_object('es-AR', 'Pacientes anticoagulados', 'en', 'Patients on anticoagulants', 'pt-BR', 'Pacientes anticoagulados') AS i18n, 90 AS orden
   UNION ALL SELECT 'arritmias' AS clave, jsonb_build_object('es-AR', 'Arritmias', 'en', 'Arrhythmias', 'pt-BR', 'Arritmias') AS i18n, 100 AS orden
   UNION ALL SELECT 'coronarias' AS clave, jsonb_build_object('es-AR', 'Enfermedades coronarias', 'en', 'Coronary heart disease', 'pt-BR', 'Doenças coronarianas') AS i18n, 100 AS orden
   UNION ALL SELECT 'epoc' AS clave, jsonb_build_object('es-AR', 'EPOC', 'en', 'COPD', 'pt-BR', 'DPOC') AS i18n, 100 AS orden
   UNION ALL SELECT 'sincope' AS clave, jsonb_build_object('es-AR', 'Síncope', 'en', 'Syncope', 'pt-BR', 'Síncope') AS i18n, 100 AS orden
   UNION ALL SELECT 'obesidad' AS clave, jsonb_build_object('es-AR', 'Obesidad', 'en', 'Obesity', 'pt-BR', 'Obesidade') AS i18n, 100 AS orden
   UNION ALL SELECT 'ceguera' AS clave, jsonb_build_object('es-AR', 'Ceguera', 'en', 'Blindness', 'pt-BR', 'Cegueira') AS i18n, 100 AS orden
   UNION ALL SELECT 'amputaciones' AS clave, jsonb_build_object('es-AR', 'Amputaciones', 'en', 'Amputations', 'pt-BR', 'Amputações') AS i18n, 100 AS orden
   UNION ALL SELECT 'postrados' AS clave, jsonb_build_object('es-AR', 'Pacientes postrados', 'en', 'Bedbound patients', 'pt-BR', 'Pacientes acamados') AS i18n, 100 AS orden
   UNION ALL SELECT 'paliativos' AS clave, jsonb_build_object('es-AR', 'Cuidados paliativos', 'en', 'Palliative care', 'pt-BR', 'Cuidados paliativos') AS i18n, 100 AS orden
   UNION ALL SELECT 'oncologico' AS clave, jsonb_build_object('es-AR', 'Pacientes oncológicos', 'en', 'Cancer patient', 'pt-BR', 'Pacientes oncológicos') AS i18n, 100 AS orden
 ) o
 WHERE l.prestadora_id IS NULL AND l.clave = 'experiencia_clinica_patologias'
   AND NOT EXISTS (SELECT 1 FROM public.opciones_de_lista x WHERE x.lista_id = l.id AND x.clave = o.clave);

INSERT INTO public.listas_de_opciones (prestadora_id, clave, i18n, admite_opciones_propias, orden, activa)
SELECT NULL, 'experiencia_clinica_cuidado_directo', jsonb_build_object('es-AR', 'Tareas de cuidado que el Asistente realiza', 'en', 'Care tasks the Caregiver performs', 'pt-BR', 'Tarefas de cuidado que o Assistente realiza'), true, 0, true
WHERE NOT EXISTS (SELECT 1 FROM public.listas_de_opciones WHERE prestadora_id IS NULL AND clave = 'experiencia_clinica_cuidado_directo');

INSERT INTO public.opciones_de_lista (prestadora_id, lista_id, clave, i18n, orden, activa)
SELECT NULL, l.id, o.clave, o.i18n, o.orden, true
  FROM public.listas_de_opciones l
 CROSS JOIN (
   SELECT 'higiene' AS clave, jsonb_build_object('es-AR', 'Higiene y confort del paciente', 'en', 'Patient hygiene and comfort', 'pt-BR', 'Higiene e conforto do paciente') AS i18n, 10 AS orden
   UNION ALL SELECT 'signos' AS clave, jsonb_build_object('es-AR', 'Control de signos vitales', 'en', 'Monitoring of vital signs', 'pt-BR', 'Controle de sinais vitais') AS i18n, 20 AS orden
   UNION ALL SELECT 'medicacion' AS clave, jsonb_build_object('es-AR', 'Administración de medicación', 'en', 'Administration of medication', 'pt-BR', 'Administração de medicação') AS i18n, 30 AS orden
   UNION ALL SELECT 'inyecciones' AS clave, jsonb_build_object('es-AR', 'Aplicación de inyecciones y sondas', 'en', 'Giving injections and fitting tubes', 'pt-BR', 'Aplicação de injeções e sondas') AS i18n, 40 AS orden
   UNION ALL SELECT 'cocina' AS clave, jsonb_build_object('es-AR', 'Cocina adaptada al paciente y nutrición', 'en', 'Cooking adapted to the patient, and nutrition', 'pt-BR', 'Cozinha adaptada ao paciente e nutrição') AS i18n, 50 AS orden
   UNION ALL SELECT 'movilizacion' AS clave, jsonb_build_object('es-AR', 'Movilización de paciente sin movilidad', 'en', 'Moving a patient with no mobility', 'pt-BR', 'Mobilização de paciente sem mobilidade') AS i18n, 60 AS orden
   UNION ALL SELECT 'estimulacion_cognitiva' AS clave, jsonb_build_object('es-AR', 'Estimulación cognitiva y juegos de memoria', 'en', 'Cognitive stimulation and memory games', 'pt-BR', 'Estimulação cognitiva e jogos de memória') AS i18n, 70 AS orden
   UNION ALL SELECT 'solo_acompanamiento' AS clave, jsonb_build_object('es-AR', 'Solo acompañamiento, sin tareas de cuidado', 'en', 'Companionship only, no care tasks', 'pt-BR', 'Somente acompanhamento, sem tarefas de cuidado') AS i18n, 80 AS orden
 ) o
 WHERE l.prestadora_id IS NULL AND l.clave = 'experiencia_clinica_cuidado_directo'
   AND NOT EXISTS (SELECT 1 FROM public.opciones_de_lista x WHERE x.lista_id = l.id AND x.clave = o.clave);

INSERT INTO public.listas_de_opciones (prestadora_id, clave, i18n, admite_opciones_propias, orden, activa)
SELECT NULL, 'experiencia_clinica_acompanamiento', jsonb_build_object('es-AR', 'Tareas de acompañamiento que el Asistente realiza', 'en', 'Companionship tasks the Caregiver performs', 'pt-BR', 'Tarefas de acompanhamento que o Assistente realiza'), true, 0, true
WHERE NOT EXISTS (SELECT 1 FROM public.listas_de_opciones WHERE prestadora_id IS NULL AND clave = 'experiencia_clinica_acompanamiento');

INSERT INTO public.opciones_de_lista (prestadora_id, lista_id, clave, i18n, orden, activa)
SELECT NULL, l.id, o.clave, o.i18n, o.orden, true
  FROM public.listas_de_opciones l
 CROSS JOIN (
   SELECT 'paseos' AS clave, jsonb_build_object('es-AR', 'Pasear con el paciente', 'en', 'Going out for walks with the patient', 'pt-BR', 'Passear com o paciente') AS i18n, 10 AS orden
   UNION ALL SELECT 'turnos_medicos' AS clave, jsonb_build_object('es-AR', 'Acompañar a turnos médicos', 'en', 'Accompanying to medical appointments', 'pt-BR', 'Acompanhar em consultas médicas') AS i18n, 20 AS orden
   UNION ALL SELECT 'tramites' AS clave, jsonb_build_object('es-AR', 'Realizar trámites', 'en', 'Running errands and paperwork', 'pt-BR', 'Realizar trâmites') AS i18n, 30 AS orden
   UNION ALL SELECT 'tramites_obra_social' AS clave, jsonb_build_object('es-AR', 'Trámites ante la Obra Social', 'en', 'Paperwork with the health insurance provider', 'pt-BR', 'Trâmites junto ao plano de saúde') AS i18n, 40 AS orden
 ) o
 WHERE l.prestadora_id IS NULL AND l.clave = 'experiencia_clinica_acompanamiento'
   AND NOT EXISTS (SELECT 1 FROM public.opciones_de_lista x WHERE x.lista_id = l.id AND x.clave = o.clave);

INSERT INTO public.listas_de_opciones (prestadora_id, clave, i18n, admite_opciones_propias, orden, activa)
SELECT NULL, 'experiencia_clinica_tareas_domesticas', jsonb_build_object('es-AR', 'Tareas domésticas que el Asistente realiza', 'en', 'Household tasks the Caregiver performs', 'pt-BR', 'Tarefas domésticas que o Assistente realiza'), true, 0, true
WHERE NOT EXISTS (SELECT 1 FROM public.listas_de_opciones WHERE prestadora_id IS NULL AND clave = 'experiencia_clinica_tareas_domesticas');

INSERT INTO public.opciones_de_lista (prestadora_id, lista_id, clave, i18n, orden, activa)
SELECT NULL, l.id, o.clave, o.i18n, o.orden, true
  FROM public.listas_de_opciones l
 CROSS JOIN (
   SELECT 'limpieza' AS clave, jsonb_build_object('es-AR', 'Limpieza del hogar', 'en', 'Cleaning the home', 'pt-BR', 'Limpeza da casa') AS i18n, 10 AS orden
   UNION ALL SELECT 'tendido_cama' AS clave, jsonb_build_object('es-AR', 'Tendido de cama', 'en', 'Making the beds', 'pt-BR', 'Arrumação das camas') AS i18n, 20 AS orden
   UNION ALL SELECT 'lavado' AS clave, jsonb_build_object('es-AR', 'Lavado de ropa', 'en', 'Washing clothes', 'pt-BR', 'Lavagem de roupa') AS i18n, 30 AS orden
   UNION ALL SELECT 'planchado' AS clave, jsonb_build_object('es-AR', 'Planchado de ropa', 'en', 'Ironing clothes', 'pt-BR', 'Passar roupa') AS i18n, 40 AS orden
   UNION ALL SELECT 'cocina_hogar' AS clave, jsonb_build_object('es-AR', 'Cocina para el hogar', 'en', 'Cooking for the household', 'pt-BR', 'Cozinhar para a casa') AS i18n, 50 AS orden
   UNION ALL SELECT 'compras' AS clave, jsonb_build_object('es-AR', 'Compras para el hogar', 'en', 'Shopping for the household', 'pt-BR', 'Compras para a casa') AS i18n, 60 AS orden
 ) o
 WHERE l.prestadora_id IS NULL AND l.clave = 'experiencia_clinica_tareas_domesticas'
   AND NOT EXISTS (SELECT 1 FROM public.opciones_de_lista x WHERE x.lista_id = l.id AND x.clave = o.clave);

-- ---------------------------------------------------------------------------------------------
-- Las opciones de postulación cargadas a mano dejan de existir: las especialidades salen de la
-- tabla de especialidades de la Prestadora. La tabla está vacía.
-- ---------------------------------------------------------------------------------------------
DROP TABLE public.opciones_postulacion;

-- ---------------------------------------------------------------------------------------------
-- La puerta pública lee lo que el formulario necesita, de su Prestadora y de fábrica.
-- ---------------------------------------------------------------------------------------------
CREATE POLICY trabajo_sin_persona_de_esta_prestadora ON public.especialidades
  FOR SELECT TO trabajo_sin_persona USING (prestadora_id = interno.prestadora_actual());
CREATE POLICY trabajo_sin_persona_lee_las_listas ON public.listas_de_opciones
  FOR SELECT TO trabajo_sin_persona
  USING (prestadora_id IS NULL OR prestadora_id = interno.prestadora_actual());
CREATE POLICY trabajo_sin_persona_lee_las_opciones ON public.opciones_de_lista
  FOR SELECT TO trabajo_sin_persona
  USING (prestadora_id IS NULL OR prestadora_id = interno.prestadora_actual());
CREATE POLICY catalogo_paises_lo_lee_el_trabajo ON public.catalogo_paises
  FOR SELECT TO trabajo_sin_persona USING (true);

GRANT SELECT ON public.especialidades, public.listas_de_opciones, public.opciones_de_lista,
  public.formularios_declarados, public.formulario_secciones, public.formulario_campos,
  public.catalogo_paises, public.catalogo_generos, public.catalogo_documentos_de_identidad
  TO trabajo_sin_persona;

-- ---------------------------------------------------------------------------------------------
-- La foto de la postulación: depósito privado, carpeta de la Prestadora.
-- La sube la puerta pública; la ve quien ve las postulaciones; al incorporar se copia al Legajo.
-- ---------------------------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('fotos-de-postulaciones', 'fotos-de-postulaciones', false, 5242880,
        ARRAY['image/jpeg', 'image/png'])
ON CONFLICT (id) DO NOTHING;

CREATE POLICY fotos_de_postulaciones_las_sube_la_puerta_publica
  ON storage.objects FOR INSERT TO trabajo_sin_persona
  WITH CHECK (bucket_id = 'fotos-de-postulaciones'
              AND (storage.foldername(name))[1] = interno.prestadora_actual()::text);

CREATE POLICY fotos_de_postulaciones_las_ve_quien_ve_las_postulaciones
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'fotos-de-postulaciones'
         AND (storage.foldername(name))[1] = interno.prestadora_actual()::text
         AND (interno.es_superadmin()
              OR EXISTS (SELECT 1 FROM public.usuarios u
                          WHERE u.id = auth.uid()
                            AND u.rol = ANY (ARRAY['admin_prestadora', 'coordinador']))));

-- ---------------------------------------------------------------------------------------------
-- El formulario de postulación, declarado de fábrica. Cada Prestadora puede declarar el suyo.
-- ---------------------------------------------------------------------------------------------
INSERT INTO public.formularios_declarados (prestadora_id, clave, ambito, titulo, orden)
SELECT NULL, 'postulacion_asistente', 'asistente',
       jsonb_build_object('es-AR', 'Postulación', 'en', 'Application', 'pt-BR', 'Candidatura'), 10
WHERE NOT EXISTS (SELECT 1 FROM public.formularios_declarados
                   WHERE prestadora_id IS NULL AND clave = 'postulacion_asistente');

INSERT INTO public.formulario_secciones (formulario_id, prestadora_id, clave, titulo, repetible, maximo_repeticiones, orden)
SELECT f.id, NULL, 'datos_personales', '{"es-AR": "Datos personales", "en": "Personal details", "pt-BR": "Dados pessoais"}'::jsonb, false, NULL, 10
  FROM public.formularios_declarados f
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_secciones s WHERE s.formulario_id = f.id AND s.clave = 'datos_personales');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'nombre', 'texto', '{"es-AR": "Nombre", "en": "First name", "pt-BR": "Nome"}'::jsonb, true, NULL, NULL, 10
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'datos_personales'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'nombre');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'apellido', 'texto', '{"es-AR": "Apellido", "en": "Last name", "pt-BR": "Sobrenome"}'::jsonb, true, NULL, NULL, 20
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'datos_personales'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'apellido');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'documento_tipo', 'lista', '{"es-AR": "Tipo de documento", "en": "Document type", "pt-BR": "Tipo de documento"}'::jsonb, true, 'documentos_de_identidad', NULL, 30
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'datos_personales'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'documento_tipo');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'documento_numero', 'texto', '{"es-AR": "Número de documento", "en": "Document number", "pt-BR": "Número do documento"}'::jsonb, true, NULL, NULL, 40
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'datos_personales'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'documento_numero');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'documento_pais', 'lista', '{"es-AR": "País del documento", "en": "Issuing country", "pt-BR": "País do documento"}'::jsonb, false, 'paises', NULL, 50
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'datos_personales'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'documento_pais');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'dni', 'texto', '{"es-AR": "DNI", "en": "National ID number", "pt-BR": "Número de identidade"}'::jsonb, false, NULL, NULL, 60
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'datos_personales'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'dni');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'genero', 'lista', '{"es-AR": "Género", "en": "Gender", "pt-BR": "Gênero"}'::jsonb, true, 'generos', NULL, 70
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'datos_personales'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'genero');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'fecha_nacimiento', 'fecha', '{"es-AR": "Fecha de nacimiento", "en": "Date of birth", "pt-BR": "Data de nascimento"}'::jsonb, true, NULL, NULL, 80
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'datos_personales'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'fecha_nacimiento');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'nacionalidad', 'lista', '{"es-AR": "Nacionalidad", "en": "Nationality", "pt-BR": "Nacionalidade"}'::jsonb, true, 'paises', NULL, 90
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'datos_personales'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'nacionalidad');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'telefono', 'telefono', '{"es-AR": "Teléfono", "en": "Phone", "pt-BR": "Telefone"}'::jsonb, true, NULL, NULL, 100
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'datos_personales'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'telefono');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'email', 'texto', '{"es-AR": "Correo electrónico", "en": "Email", "pt-BR": "E-mail"}'::jsonb, true, NULL, NULL, 110
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'datos_personales'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'email');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'domicilio', 'texto', '{"es-AR": "Domicilio", "en": "Address", "pt-BR": "Endereço"}'::jsonb, true, NULL, NULL, 120
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'datos_personales'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'domicilio');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'localidad', 'texto', '{"es-AR": "Localidad", "en": "City", "pt-BR": "Cidade"}'::jsonb, true, NULL, NULL, 130
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'datos_personales'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'localidad');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'cuil', 'texto', '{"es-AR": "CUIL", "en": "Tax ID", "pt-BR": "CPF"}'::jsonb, false, NULL, NULL, 140
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'datos_personales'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'cuil');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'foto', 'archivo', '{"es-AR": "Foto", "en": "Photo", "pt-BR": "Foto"}'::jsonb, false, NULL, ARRAY['jpg', 'jpeg', 'png'], 150
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'datos_personales'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'foto');

INSERT INTO public.formulario_secciones (formulario_id, prestadora_id, clave, titulo, repetible, maximo_repeticiones, orden)
SELECT f.id, NULL, 'situacion_fiscal', '{"es-AR": "Situación fiscal", "en": "Tax status", "pt-BR": "Situação fiscal"}'::jsonb, false, NULL, 20
  FROM public.formularios_declarados f
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_secciones s WHERE s.formulario_id = f.id AND s.clave = 'situacion_fiscal');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'situacion_fiscal', 'lista', '{"es-AR": "Situación fiscal", "en": "Tax status", "pt-BR": "Situação fiscal"}'::jsonb, true, 'situacion_fiscal', NULL, 10
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'situacion_fiscal'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'situacion_fiscal');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'obra_social', 'texto', '{"es-AR": "Obra social", "en": "Health insurance", "pt-BR": "Plano de saúde"}'::jsonb, false, NULL, NULL, 20
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'situacion_fiscal'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'obra_social');

INSERT INTO public.formulario_secciones (formulario_id, prestadora_id, clave, titulo, repetible, maximo_repeticiones, orden)
SELECT f.id, NULL, 'formacion', '{"es-AR": "Formación", "en": "Training", "pt-BR": "Formação"}'::jsonb, false, NULL, 30
  FROM public.formularios_declarados f
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_secciones s WHERE s.formulario_id = f.id AND s.clave = 'formacion');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'especialidades', 'lista_multiple', '{"es-AR": "Especialidades", "en": "Specialties", "pt-BR": "Especialidades"}'::jsonb, true, 'especialidades', NULL, 10
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'formacion'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'especialidades');

INSERT INTO public.formulario_secciones (formulario_id, prestadora_id, clave, titulo, repetible, maximo_repeticiones, orden)
SELECT f.id, NULL, 'estudios', '{"es-AR": "Estudios", "en": "Education", "pt-BR": "Estudos"}'::jsonb, true, 20, 40
  FROM public.formularios_declarados f
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_secciones s WHERE s.formulario_id = f.id AND s.clave = 'estudios');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'institucion', 'texto', '{"es-AR": "Institución", "en": "Institution", "pt-BR": "Instituição"}'::jsonb, true, NULL, NULL, 10
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'estudios'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'institucion');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'titulo', 'texto', '{"es-AR": "Título", "en": "Degree", "pt-BR": "Título"}'::jsonb, true, NULL, NULL, 20
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'estudios'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'titulo');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'anio', 'anio', '{"es-AR": "Año", "en": "Year", "pt-BR": "Ano"}'::jsonb, false, NULL, NULL, 30
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'estudios'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'anio');

INSERT INTO public.formulario_secciones (formulario_id, prestadora_id, clave, titulo, repetible, maximo_repeticiones, orden)
SELECT f.id, NULL, 'experiencia_laboral', '{"es-AR": "Experiencia laboral", "en": "Work experience", "pt-BR": "Experiência profissional"}'::jsonb, true, 20, 50
  FROM public.formularios_declarados f
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_secciones s WHERE s.formulario_id = f.id AND s.clave = 'experiencia_laboral');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'puesto', 'texto', '{"es-AR": "Puesto", "en": "Position", "pt-BR": "Cargo"}'::jsonb, true, NULL, NULL, 10
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'experiencia_laboral'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'puesto');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'lugar', 'texto', '{"es-AR": "Lugar", "en": "Workplace", "pt-BR": "Local"}'::jsonb, true, NULL, NULL, 20
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'experiencia_laboral'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'lugar');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'desde', 'mes_anio', '{"es-AR": "Desde", "en": "From", "pt-BR": "Desde"}'::jsonb, true, NULL, NULL, 30
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'experiencia_laboral'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'desde');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'hasta', 'mes_anio', '{"es-AR": "Hasta", "en": "To", "pt-BR": "Até"}'::jsonb, false, NULL, NULL, 40
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'experiencia_laboral'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'hasta');

INSERT INTO public.formulario_secciones (formulario_id, prestadora_id, clave, titulo, repetible, maximo_repeticiones, orden)
SELECT f.id, NULL, 'referencias', '{"es-AR": "Referencias laborales", "en": "Work references", "pt-BR": "Referências profissionais"}'::jsonb, true, 5, 60
  FROM public.formularios_declarados f
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_secciones s WHERE s.formulario_id = f.id AND s.clave = 'referencias');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'nombre', 'texto', '{"es-AR": "Nombre", "en": "Name", "pt-BR": "Nome"}'::jsonb, true, NULL, NULL, 10
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'referencias'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'nombre');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'telefono', 'telefono', '{"es-AR": "Teléfono", "en": "Phone", "pt-BR": "Telefone"}'::jsonb, true, NULL, NULL, 20
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'referencias'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'telefono');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'vinculo', 'texto', '{"es-AR": "Vínculo", "en": "Relationship", "pt-BR": "Vínculo"}'::jsonb, false, NULL, NULL, 30
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'referencias'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'vinculo');

INSERT INTO public.formulario_secciones (formulario_id, prestadora_id, clave, titulo, repetible, maximo_repeticiones, orden)
SELECT f.id, NULL, 'experiencia_clinica', '{"es-AR": "Experiencia clínica", "en": "Clinical experience", "pt-BR": "Experiência clínica"}'::jsonb, false, NULL, 70
  FROM public.formularios_declarados f
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_secciones s WHERE s.formulario_id = f.id AND s.clave = 'experiencia_clinica');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'experiencia_clinica_discapacidades', 'lista_multiple', '{"en": "Disabilities the Caregiver has experience with", "es-AR": "Discapacidades con las que el Asistente tiene experiencia", "pt-BR": "Deficiências com as quais o Assistente tem experiência"}'::jsonb, false, 'experiencia_clinica_discapacidades', NULL, 10
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'experiencia_clinica'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'experiencia_clinica_discapacidades');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'experiencia_clinica_patologias', 'lista_multiple', '{"en": "Conditions the Caregiver works with", "es-AR": "Patologías con las que el Asistente trabaja", "pt-BR": "Patologias com as quais o Assistente trabalha"}'::jsonb, false, 'experiencia_clinica_patologias', NULL, 20
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'experiencia_clinica'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'experiencia_clinica_patologias');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'experiencia_clinica_cuidado_directo', 'lista_multiple', '{"en": "Care tasks the Caregiver performs", "es-AR": "Tareas de cuidado que el Asistente realiza", "pt-BR": "Tarefas de cuidado que o Assistente realiza"}'::jsonb, false, 'experiencia_clinica_cuidado_directo', NULL, 30
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'experiencia_clinica'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'experiencia_clinica_cuidado_directo');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'experiencia_clinica_acompanamiento', 'lista_multiple', '{"en": "Companionship tasks the Caregiver performs", "es-AR": "Tareas de acompañamiento que el Asistente realiza", "pt-BR": "Tarefas de acompanhamento que o Assistente realiza"}'::jsonb, false, 'experiencia_clinica_acompanamiento', NULL, 40
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'experiencia_clinica'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'experiencia_clinica_acompanamiento');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'experiencia_clinica_tareas_domesticas', 'lista_multiple', '{"en": "Household tasks the Caregiver performs", "es-AR": "Tareas domésticas que el Asistente realiza", "pt-BR": "Tarefas domésticas que o Assistente realiza"}'::jsonb, false, 'experiencia_clinica_tareas_domesticas', NULL, 50
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'experiencia_clinica'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'experiencia_clinica_tareas_domesticas');

INSERT INTO public.formulario_secciones (formulario_id, prestadora_id, clave, titulo, repetible, maximo_repeticiones, orden)
SELECT f.id, NULL, 'zonas', '{"es-AR": "Zonas de trabajo", "en": "Work areas", "pt-BR": "Áreas de trabalho"}'::jsonb, false, NULL, 80
  FROM public.formularios_declarados f
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_secciones s WHERE s.formulario_id = f.id AND s.clave = 'zonas');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'zonas', 'lista_multiple', '{"es-AR": "Zonas", "en": "Areas", "pt-BR": "Áreas"}'::jsonb, true, 'zonas', NULL, 10
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'zonas'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'zonas');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'distancia_maxima_km', 'texto', '{"es-AR": "Distancia máxima en kilómetros", "en": "Maximum distance in kilometers", "pt-BR": "Distância máxima em quilômetros"}'::jsonb, false, NULL, NULL, 20
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'zonas'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'distancia_maxima_km');

INSERT INTO public.formulario_secciones (formulario_id, prestadora_id, clave, titulo, repetible, maximo_repeticiones, orden)
SELECT f.id, NULL, 'disponibilidad', '{"es-AR": "Disponibilidad", "en": "Availability", "pt-BR": "Disponibilidade"}'::jsonb, false, NULL, 90
  FROM public.formularios_declarados f
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_secciones s WHERE s.formulario_id = f.id AND s.clave = 'disponibilidad');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'disponibilidad', 'lista_multiple', '{"es-AR": "Horarios", "en": "Time slots", "pt-BR": "Horários"}'::jsonb, true, 'disponibilidad', NULL, 10
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'disponibilidad'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'disponibilidad');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'disponible_urgencias', 'casilla', '{"es-AR": "Urgencias", "en": "Emergencies", "pt-BR": "Urgências"}'::jsonb, false, NULL, NULL, 20
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'disponibilidad'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'disponible_urgencias');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'disponible_con_retiro', 'casilla', '{"es-AR": "Con retiro", "en": "Live-out", "pt-BR": "Sem pernoite"}'::jsonb, false, NULL, NULL, 30
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'disponibilidad'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'disponible_con_retiro');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'disponible_sin_retiro', 'casilla', '{"es-AR": "Sin retiro", "en": "Live-in", "pt-BR": "Com pernoite"}'::jsonb, false, NULL, NULL, 40
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'disponibilidad'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'disponible_sin_retiro');

INSERT INTO public.formulario_campos (seccion_id, prestadora_id, clave, tipo, etiqueta, obligatorio, lista_de_opciones, formatos, orden)
SELECT s.id, NULL, 'mensaje', 'texto_largo', '{"es-AR": "Mensaje", "en": "Message", "pt-BR": "Mensagem"}'::jsonb, false, NULL, NULL, 50
  FROM public.formulario_secciones s
  JOIN public.formularios_declarados f ON f.id = s.formulario_id
 WHERE f.prestadora_id IS NULL AND f.clave = 'postulacion_asistente' AND s.clave = 'disponibilidad'
   AND NOT EXISTS (SELECT 1 FROM public.formulario_campos c WHERE c.seccion_id = s.id AND c.clave = 'mensaje');

-- ---------------------------------------------------------------------------------------------
-- El Legajo recibe todo lo que el Asistente cargó al postularse.
-- ---------------------------------------------------------------------------------------------
ALTER TABLE public.asistentes
  ADD COLUMN fecha_nacimiento date,
  ADD COLUMN nacionalidad text REFERENCES public.catalogo_paises(codigo),
  ADD COLUMN obra_social text,
  ADD COLUMN situacion_fiscal text,
  ADD COLUMN experiencia_clinica text[] NOT NULL DEFAULT '{}',
  ADD COLUMN estudios jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN experiencia_laboral jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN distancia_maxima_km numeric,
  ADD COLUMN disponible_urgencias boolean NOT NULL DEFAULT false,
  ADD COLUMN disponible_con_retiro boolean NOT NULL DEFAULT false,
  ADD COLUMN disponible_sin_retiro boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT asistentes_listas_son_listas
    CHECK (jsonb_typeof(estudios) = 'array' AND jsonb_typeof(experiencia_laboral) = 'array'),
  ADD CONSTRAINT asistentes_distancia_positiva
    CHECK (distancia_maxima_km IS NULL OR distancia_maxima_km > 0);

NOTIFY pgrst, 'reload schema';
