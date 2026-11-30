-- La inscripción de las bases de datos personales ante el organismo de control de cada país.
--
-- En Argentina, quien guarda datos personales de otras personas inscribe primero al responsable y
-- después cada base, ante la Agencia de Acceso a la Información Pública (Ley 25.326, artículo 21).
-- El trámite es por internet y gratuito (Resolución 132/2018 de la Agencia, artículo 4).
--
-- NO HAY VENCIMIENTO. La inscripción no se renueva cada año. Cuando cambia algo de lo inscripto se
-- hace el trámite de modificación, y ninguna norma fija un plazo en días para hacerlo
-- (Resolución 132/2018, artículo 7). Por eso esta migración no guarda ni calcula vencimientos:
-- guarda la fecha de inscripción y la de la última modificación.
--
-- Lo que crea:
--   1. Un catálogo por país con el enlace oficial del trámite y la norma de la que sale. El paso
--      de la configuración inicial aparece sólo si el país de la Prestadora tiene fila acá: sin
--      documento del país no hay paso.
--   2. Los datos del responsable de cada Prestadora: el código que entrega la Agencia y la fecha.
--   3. Las bases inscriptas de cada Prestadora, una fila por base.
--
-- Lo cargan y lo ven sólo la administración de la Prestadora y la cuenta de CeltaTech con permiso
-- de acceso abierto. El trabajo sin persona lo lee para contestar si el paso está hecho.

-- --------------------------------------------------------------------------------------
-- 1. El catálogo por país
-- --------------------------------------------------------------------------------------
CREATE TABLE public.inscripcion_de_bases_de_datos_por_pais (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pais               text NOT NULL UNIQUE CHECK (pais ~ '^[A-Z]{2}$'),
  enlace_del_tramite text NOT NULL CHECK (enlace_del_tramite ~ '^https://'),
  fuente             text NOT NULL CHECK (length(btrim(fuente)) > 0)
);

COMMENT ON TABLE public.inscripcion_de_bases_de_datos_por_pais IS
  'Países donde la ley pide inscribir las bases de datos personales, con el enlace oficial del trámite y la norma de la que sale.';

ALTER TABLE public.inscripcion_de_bases_de_datos_por_pais ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.inscripcion_de_bases_de_datos_por_pais FROM PUBLIC, anon, authenticated, trabajo_sin_persona;
GRANT SELECT ON public.inscripcion_de_bases_de_datos_por_pais TO authenticated, trabajo_sin_persona;

CREATE POLICY inscripcion_por_pais_la_lee_quien_tiene_sesion ON public.inscripcion_de_bases_de_datos_por_pais
  FOR SELECT TO authenticated, trabajo_sin_persona
  USING (true);

INSERT INTO public.inscripcion_de_bases_de_datos_por_pais (pais, enlace_del_tramite, fuente)
VALUES (
  'AR',
  'https://www.argentina.gob.ar/servicio/inscribir-un-responsable-de-bases-de-datos-personales-privadas',
  'Ley 25.326, artículo 21 (https://servicios.infoleg.gob.ar/infolegInternet/anexos/60000-64999/64790/texact.htm). '
  'Resolución 132/2018 de la Agencia de Acceso a la Información Pública, artículos 4 y 7. '
  'Trámites: https://www.argentina.gob.ar/aaip/datospersonales/tramites'
)
ON CONFLICT (pais) DO NOTHING;

-- --------------------------------------------------------------------------------------
-- 2. El responsable inscripto de cada Prestadora
-- --------------------------------------------------------------------------------------
CREATE TABLE public.inscripcion_del_responsable_de_las_bases (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestadora_id          uuid NOT NULL UNIQUE REFERENCES public.prestadoras(id) ON DELETE CASCADE,
  codigo_de_responsable  text NOT NULL CHECK (length(btrim(codigo_de_responsable)) > 0),
  inscripto_el           date NOT NULL,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  actualizado_por        uuid REFERENCES public.usuarios(id) ON DELETE SET NULL
);

COMMENT ON TABLE public.inscripcion_del_responsable_de_las_bases IS
  'El código de responsable que entregó el organismo de control y la fecha de inscripción. Una fila por Prestadora.';

-- --------------------------------------------------------------------------------------
-- 3. Las bases inscriptas de cada Prestadora
-- --------------------------------------------------------------------------------------
CREATE TABLE public.bases_de_datos_inscriptas (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestadora_id           uuid NOT NULL REFERENCES public.prestadoras(id) ON DELETE CASCADE,
  nombre                  text NOT NULL CHECK (length(btrim(nombre)) > 0),
  numero_de_inscripcion   text CHECK (numero_de_inscripcion IS NULL OR length(btrim(numero_de_inscripcion)) > 0),
  inscripta_el            date NOT NULL,
  ultima_modificacion_el  date CHECK (ultima_modificacion_el IS NULL OR ultima_modificacion_el >= inscripta_el),
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  actualizado_por         uuid REFERENCES public.usuarios(id) ON DELETE SET NULL
);

COMMENT ON TABLE public.bases_de_datos_inscriptas IS
  'Cada base de datos personales que la Prestadora inscribió ante el organismo de control, con la fecha de inscripción y la de la última modificación. No vence.';

CREATE INDEX bases_de_datos_inscriptas_por_prestadora ON public.bases_de_datos_inscriptas (prestadora_id);

-- --------------------------------------------------------------------------------------
-- Acceso de las dos tablas de la Prestadora
-- --------------------------------------------------------------------------------------
-- Cada acción hecha con un permiso de acceso queda auditada, como en toda tabla de la Prestadora.
CREATE TRIGGER trg_auditoria_acceso
  AFTER INSERT OR UPDATE OR DELETE ON public.inscripcion_del_responsable_de_las_bases
  FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria_de_acceso_mutacion();

CREATE TRIGGER trg_auditoria_acceso
  AFTER INSERT OR UPDATE OR DELETE ON public.bases_de_datos_inscriptas
  FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria_de_acceso_mutacion();

ALTER TABLE public.inscripcion_del_responsable_de_las_bases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inscripcion_del_responsable_de_las_bases FORCE ROW LEVEL SECURITY;
ALTER TABLE public.bases_de_datos_inscriptas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bases_de_datos_inscriptas FORCE ROW LEVEL SECURITY;

-- Carga y lee sólo la administración de la Prestadora de la sesión.
CREATE POLICY administracion_inscribe_al_responsable ON public.inscripcion_del_responsable_de_las_bases
  FOR ALL TO authenticated
  USING (prestadora_id = interno.prestadora_actual()
         AND (interno.es_superadmin() OR interno.es_admin_prestadora()))
  WITH CHECK (prestadora_id = interno.prestadora_actual()
              AND (interno.es_superadmin() OR interno.es_admin_prestadora()));

CREATE POLICY administracion_inscribe_las_bases ON public.bases_de_datos_inscriptas
  FOR ALL TO authenticated
  USING (prestadora_id = interno.prestadora_actual()
         AND (interno.es_superadmin() OR interno.es_admin_prestadora()))
  WITH CHECK (prestadora_id = interno.prestadora_actual()
              AND (interno.es_superadmin() OR interno.es_admin_prestadora()));

-- La guía de primeros pasos pregunta si la inscripción está hecha con el trabajo de la Prestadora,
-- de a una Prestadora por vez. Sólo lee.
CREATE POLICY trabajo_sin_persona_de_esta_prestadora ON public.inscripcion_del_responsable_de_las_bases
  FOR SELECT TO trabajo_sin_persona
  USING (prestadora_id = interno.prestadora_actual());

CREATE POLICY trabajo_sin_persona_de_esta_prestadora ON public.bases_de_datos_inscriptas
  FOR SELECT TO trabajo_sin_persona
  USING (prestadora_id = interno.prestadora_actual());

REVOKE ALL ON public.inscripcion_del_responsable_de_las_bases FROM PUBLIC, anon, authenticated, trabajo_sin_persona;
REVOKE ALL ON public.bases_de_datos_inscriptas FROM PUBLIC, anon, authenticated, trabajo_sin_persona;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.inscripcion_del_responsable_de_las_bases TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.bases_de_datos_inscriptas TO authenticated;
GRANT SELECT ON public.inscripcion_del_responsable_de_las_bases TO trabajo_sin_persona;
GRANT SELECT ON public.bases_de_datos_inscriptas TO trabajo_sin_persona;

NOTIFY pgrst, 'reload schema';
