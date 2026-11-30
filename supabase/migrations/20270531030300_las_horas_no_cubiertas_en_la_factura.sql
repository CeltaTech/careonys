-- Las Horas no cubiertas en la factura.
--
-- La Prestadora que eligió cobrarle al Cliente el horario programado con las Horas no cubiertas
-- aparte recibe en la factura un renglón propio para esas horas, al lado del renglón de las horas
-- cubiertas. Cada renglón guarda de dónde sale, así que la lista de orígenes conocidos suma uno.

ALTER TABLE public.facturas_cliente_items
  DROP CONSTRAINT facturas_cliente_items_concepto_conocido;

ALTER TABLE public.facturas_cliente_items
  ADD CONSTRAINT facturas_cliente_items_concepto_conocido CHECK (
    concepto IS NULL OR concepto IN (
      'pactado',
      'medido',
      'adicional',
      'no_prestado',
      'cancelado_por_el_cliente',
      'descuento',
      'no_cubierto'
    )
  );

NOTIFY pgrst, 'reload schema';
