-- Las horas que se pagan, las que se informan y las que se cobran.
--
-- Cada Prestadora elige tres cosas por separado:
--   · qué horas se le pagan al Asistente: las programadas, las reales o las programadas con una
--     tolerancia;
--   · qué horas se le informan a la obra social: las programadas, las cubiertas o las programadas
--     con las Horas no cubiertas aparte;
--   · qué horas se le cobran al Cliente: las programadas, las cubiertas o las programadas con las
--     Horas no cubiertas aparte en la factura.
--
-- Cada elección se guarda con el día desde el que rige y no se pisa: la elección nueva es una
-- fila nueva. Así una liquidación, un informe o una factura de un período viejo se vuelve a armar
-- con la elección que regía ese día y da el mismo número que dio entonces.
--
-- Sin ninguna fila rige el valor de fábrica: las horas reales para el pago, y las cubiertas para
-- el informe y para el cobro. El valor de fábrica vive en el backend, en un solo lugar.
--
-- La elige sólo la administración de la Prestadora.

CREATE TABLE public.elecciones_de_horas (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestadora_id       uuid NOT NULL REFERENCES public.prestadoras(id) ON DELETE CASCADE,
  que_se_elige        text NOT NULL,
  opcion              text NOT NULL,
  minutos_tolerancia  integer,
  rige_desde          date NOT NULL,
  elegida_por         uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT elecciones_de_horas_que_se_elige_conocido
    CHECK (que_se_elige IN ('pago_asistente', 'informe_obra_social', 'cobro_cliente')),
  CONSTRAINT elecciones_de_horas_opcion_de_cada_eleccion CHECK (
    (que_se_elige = 'pago_asistente'
       AND opcion IN ('programadas', 'reales', 'programadas_con_tolerancia'))
    OR (que_se_elige IN ('informe_obra_social', 'cobro_cliente')
       AND opcion IN ('programadas', 'cubiertas', 'programadas_con_no_cubiertas_aparte'))
  ),
  -- La tolerancia va sólo con la opción que la usa, y siempre con ella.
  CONSTRAINT elecciones_de_horas_tolerancia_con_su_opcion CHECK (
    (opcion = 'programadas_con_tolerancia') = (minutos_tolerancia IS NOT NULL)
  ),
  CONSTRAINT elecciones_de_horas_tolerancia_en_rango
    CHECK (minutos_tolerancia IS NULL OR minutos_tolerancia BETWEEN 1 AND 240),
  CONSTRAINT una_eleccion_por_dia UNIQUE (prestadora_id, que_se_elige, rige_desde)
);

CREATE INDEX elecciones_de_horas_por_prestadora
  ON public.elecciones_de_horas (prestadora_id, que_se_elige, rige_desde DESC);

-- Una elección que ya empezó a regir no se cambia ni se borra: cambiarla movería los números de
-- lo que ya se liquidó, se informó o se facturó. Se elige otra, desde un día que todavía no llegó.
CREATE FUNCTION interno.la_eleccion_de_horas_rige_desde_manana()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'interno'
AS $$
DECLARE
  hoy date;
BEGIN
  hoy := interno.hoy_de_la_prestadora(COALESCE(NEW.prestadora_id, OLD.prestadora_id));
  -- Falla cerrado: sin saber qué día es en la Prestadora, no se guarda nada.
  IF hoy IS NULL THEN
    RAISE EXCEPTION 'eleccion_de_horas_sin_dia';
  END IF;

  IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.rige_desde <= hoy THEN
    RAISE EXCEPTION 'eleccion_de_horas_ya_rige';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  IF NEW.rige_desde <= hoy THEN
    RAISE EXCEPTION 'eleccion_de_horas_ya_rige';
  END IF;

  IF TG_OP = 'UPDATE' AND (NEW.prestadora_id <> OLD.prestadora_id OR NEW.que_se_elige <> OLD.que_se_elige) THEN
    RAISE EXCEPTION 'eleccion_de_horas_ya_rige';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION interno.la_eleccion_de_horas_rige_desde_manana() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER la_eleccion_de_horas_rige_desde_manana
  BEFORE INSERT OR UPDATE OR DELETE ON public.elecciones_de_horas
  FOR EACH ROW EXECUTE FUNCTION interno.la_eleccion_de_horas_rige_desde_manana();

CREATE TRIGGER trg_auditoria_acceso
  AFTER INSERT OR UPDATE OR DELETE ON public.elecciones_de_horas
  FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria_de_acceso_mutacion();

ALTER TABLE public.elecciones_de_horas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.elecciones_de_horas FORCE ROW LEVEL SECURITY;

-- Leen quienes trabajan en la Prestadora: la liquidación, el informe y la factura la necesitan.
CREATE POLICY personal_lee_elecciones_de_horas ON public.elecciones_de_horas
  FOR SELECT TO authenticated
  USING (prestadora_id = interno.prestadora_actual() AND interno.es_personal_de_la_prestadora());

-- Escribe sólo la administración.
CREATE POLICY administracion_elige_las_horas ON public.elecciones_de_horas
  FOR ALL TO authenticated
  USING (prestadora_id = interno.prestadora_actual()
         AND (interno.es_superadmin() OR interno.es_admin_prestadora()))
  WITH CHECK (prestadora_id = interno.prestadora_actual()
              AND (interno.es_superadmin() OR interno.es_admin_prestadora()));

-- Las tareas programadas que arman facturas leen la elección, de a una Prestadora por vez.
CREATE POLICY trabajo_sin_persona_de_esta_prestadora ON public.elecciones_de_horas
  FOR SELECT TO trabajo_sin_persona
  USING (prestadora_id = interno.prestadora_actual());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.elecciones_de_horas TO authenticated;
GRANT SELECT ON public.elecciones_de_horas TO trabajo_sin_persona;

NOTIFY pgrst, 'reload schema';
