-- Un resumen de pago por moneda.
--
-- Hasta ahora, un importe en otra moneda quedaba afuera del resumen de pago del Asistente: el
-- viático en otra moneda, la suplencia de suma fija en otra moneda, el porcentaje sobre un valor del
-- Legajo en otra moneda, y el período entero cuando el Legajo cambiaba de moneda adentro de él.
-- Desde ahora ningún importe queda afuera:
--
--   - Por defecto, cada moneda tiene su propio resumen de pago, del mismo Asistente y del mismo
--     período, con sus renglones y su total. Nace sin pagar, como cualquier otro: generar un
--     resumen de pago no es pagarlo. Pagado queda sólo cuando se registra el pago.
--   - Si la Prestadora carga un tipo de cambio para esa operación, el resumen en la otra moneda se
--     convierte y se suma al resumen de pago de la moneda principal. Cada renglón convertido guarda
--     el importe original, su moneda y el tipo de cambio, para que volver a generarlo dé siempre el
--     mismo número.
--
--   1. La unicidad pasa a ser por Asistente, período y moneda.
--   2. Cada resumen en otra moneda sabe a qué resumen principal se puede sumar.
--   3. Cada renglón convertido guarda el importe original, la moneda original y el tipo de cambio.
--   4. Los tipos de cambio que carga la Prestadora, uno por Asistente, período y par de monedas.
--   5. Un período cuenta como pagado para el Asistente sólo cuando todos sus resúmenes de pago están
--      pagados.
--   6. Los avisos de importe que no se aplicaba por estar en otra moneda se borran.


-- 1. Un resumen de pago por Asistente, período y moneda ------------------------------------------

ALTER TABLE public.liquidaciones_asistente DROP CONSTRAINT liquidaciones_asistente_una_por_periodo;
DROP INDEX IF EXISTS public.liquidaciones_asistente_una_por_periodo;

ALTER TABLE public.liquidaciones_asistente
  ADD CONSTRAINT liquidaciones_asistente_una_por_periodo_y_moneda UNIQUE (asistente_id, periodo_desde, moneda);


-- 2. El resumen principal de un resumen en otra moneda --------------------------------------------

-- La moneda del resumen de pago al que se puede sumar éste con un tipo de cambio. Vacía cuando éste
-- es el principal, o cuando el principal ya está pagado y no se le puede sumar nada.
ALTER TABLE public.liquidaciones_asistente
  ADD COLUMN moneda_del_resumen_principal text NULL,
  ADD CONSTRAINT liquidaciones_asistente_principal_en_otra_moneda
    CHECK (moneda_del_resumen_principal IS NULL OR moneda_del_resumen_principal <> moneda);


-- 3. Los renglones convertidos --------------------------------------------------------------------

ALTER TABLE public.liquidaciones_asistente_items
  ADD COLUMN importe_original numeric NULL,
  ADD COLUMN moneda_original  text    NULL,
  ADD COLUMN tipo_de_cambio   numeric NULL,
  ADD CONSTRAINT liquidaciones_asistente_items_conversion_completa
    CHECK ((importe_original IS NULL AND moneda_original IS NULL AND tipo_de_cambio IS NULL)
        OR (importe_original IS NOT NULL AND moneda_original IS NOT NULL AND tipo_de_cambio > 0));


-- 4. Los tipos de cambio que carga la Prestadora --------------------------------------------------

CREATE TABLE public.tipos_de_cambio_del_resumen_de_pago (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestadora_id   uuid NOT NULL DEFAULT interno.prestadora_actual() REFERENCES public.prestadoras(id) ON DELETE CASCADE,
  asistente_id    uuid NOT NULL REFERENCES public.asistentes(id),
  periodo_desde   date NOT NULL,
  moneda_origen   text NOT NULL,
  moneda_destino  text NOT NULL,
  tipo_de_cambio  numeric NOT NULL CHECK (tipo_de_cambio > 0),
  cargado_por     uuid NULL REFERENCES public.usuarios(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tipos_de_cambio_del_resumen_de_pago_monedas_distintas CHECK (moneda_origen <> moneda_destino),
  CONSTRAINT tipos_de_cambio_del_resumen_de_pago_uno_por_operacion
    UNIQUE (prestadora_id, asistente_id, periodo_desde, moneda_origen, moneda_destino)
);

ALTER TABLE public.tipos_de_cambio_del_resumen_de_pago ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tipos_de_cambio_del_resumen_de_pago FORCE ROW LEVEL SECURITY;

-- Las mismas puertas que los resúmenes de pago: la administración los carga, y los lee quien tiene
-- el permiso de ver los pagos de los Asistentes.
CREATE POLICY gestiona_tipos_de_cambio_solo_la_administracion ON public.tipos_de_cambio_del_resumen_de_pago
  FOR ALL TO authenticated
  USING (prestadora_id = interno.prestadora_actual() AND (interno.es_superadmin() OR interno.es_admin_prestadora()))
  WITH CHECK (prestadora_id = interno.prestadora_actual() AND (interno.es_superadmin() OR interno.es_admin_prestadora()));

CREATE POLICY lee_tipos_de_cambio_quien_tiene_el_permiso ON public.tipos_de_cambio_del_resumen_de_pago
  FOR SELECT TO authenticated
  USING (prestadora_id = interno.prestadora_actual() AND interno.tiene_permiso('ver_pagos_asistente'));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.tipos_de_cambio_del_resumen_de_pago TO authenticated;

CREATE TRIGGER trg_auditoria_acceso
  AFTER INSERT OR DELETE OR UPDATE ON public.tipos_de_cambio_del_resumen_de_pago
  FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria_de_acceso_mutacion();


-- 5. Los períodos pagados que ve el Asistente -----------------------------------------------------

-- Un período cuenta como pagado sólo cuando no le queda ningún resumen de pago sin pagar. Si el
-- Asistente tiene un resumen pagado en una moneda y otro pendiente en otra, el período todavía no
-- está pagado. Conserva la forma y los permisos de antes: fechas, sin importes.
CREATE OR REPLACE FUNCTION public.periodos_pagados_de_la_sesion()
 RETURNS TABLE(desde date, hasta date)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'interno'
AS $function$
  SELECT DISTINCT l.periodo_desde, l.periodo_hasta
    FROM public.liquidaciones_asistente l
   WHERE l.estado = 'pagada'
     AND l.prestadora_id = interno.prestadora_actual()
     AND l.asistente_id = interno.asistente_de_la_sesion()
     AND NOT EXISTS (
       SELECT 1
         FROM public.liquidaciones_asistente otra
        WHERE otra.prestadora_id = l.prestadora_id
          AND otra.asistente_id = l.asistente_id
          AND otra.periodo_desde = l.periodo_desde
          AND otra.estado <> 'pagada');
$function$;


-- 6. Los avisos que ya no corresponden ------------------------------------------------------------

DELETE FROM public.mensajes_del_sistema
 WHERE clave IN ('liquidacion.viatico_en_otra_moneda', 'liquidacion.suplencia_en_otra_moneda');


NOTIFY pgrst, 'reload schema';
