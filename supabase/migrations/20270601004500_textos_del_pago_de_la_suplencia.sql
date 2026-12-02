-- El pago de las suplencias en la liquidación de cada Asistente.
--
-- Cuando un titular falta y otro Asistente cubre su turno de guardia, la liquidación puede llevar
-- tres renglones nuevos: el descuento al titular, el adicional al suplente y el turno cubierto
-- pagado con el valor de suplencia del Legajo. Esta migración trae las frases de esos renglones y
-- de los avisos de lo que no se pudo aplicar, en los tres idiomas.
--
-- Además, el renglón de importe fijo por turno de guardia necesita su propia unidad: la regla de la
-- tabla de renglones la suma a las que ya admitía.

ALTER TABLE public.liquidaciones_asistente_items
  DROP CONSTRAINT liquidaciones_asistente_items_unidad_check;
ALTER TABLE public.liquidaciones_asistente_items
  ADD CONSTRAINT liquidaciones_asistente_items_unidad_check
  CHECK (unidad IN ('monto_fijo_mensual', 'porcentaje', 'monto_por_hora', 'monto_por_turno_guardia', 'base', 'horas_extra'));

INSERT INTO public.mensajes_del_sistema (clave, i18n, admite_texto_propio, activo) VALUES
  ('liquidacion.descuento_por_inasistencia_del_titular', '{"es-AR": "Descuento por inasistencia al turno de guardia del {{fecha}}", "en": "Deduction for missing the guard shift of {{fecha}}", "pt-BR": "Desconto por falta ao turno de plantão de {{fecha}}"}'::jsonb, true, true),
  ('liquidacion.adicional_por_suplencia', '{"es-AR": "Adicional por suplencia en el turno de guardia del {{fecha}}", "en": "Substitute bonus for the guard shift of {{fecha}}", "pt-BR": "Adicional por substituição no turno de plantão de {{fecha}}"}'::jsonb, true, true),
  ('liquidacion.suplencias_por_hora', '{"es-AR": "Suplencias: {{horas}} horas al valor de suplencia", "en": "Substitutions: {{horas}} hours at the substitute rate", "pt-BR": "Substituições: {{horas}} horas pelo valor de substituição"}'::jsonb, true, true),
  ('liquidacion.suplencias_por_turno', '{"es-AR": "Suplencias: {{turnos}} turnos de guardia al valor de suplencia", "en": "Substitutions: {{turnos}} guard shifts at the substitute rate", "pt-BR": "Substituições: {{turnos}} turnos de plantão pelo valor de substituição"}'::jsonb, true, true),
  ('liquidacion.suplencia_en_otra_moneda', '{"es-AR": "{{nombre}}: el importe fijo de la suplencia está en otra moneda que la liquidación y no se aplicó. Revise la configuración.", "en": "{{nombre}}: the fixed substitution amount is in a different currency from the pay statement and was not applied. Review the settings.", "pt-BR": "{{nombre}}: o valor fixo da substituição está em outra moeda que a liquidação e não foi aplicado. Revise a configuração."}'::jsonb, true, true),
  ('liquidacion.suplencia_sin_valor_del_turno', '{"es-AR": "{{nombre}}: el Legajo no tiene valor por turno de guardia ni valor por hora para el {{fecha}}, y el porcentaje de la suplencia no se aplicó. Cargue el valor en el Legajo.", "en": "{{nombre}}: the record has no guard shift rate or hourly rate for {{fecha}}, so the substitution percentage was not applied. Enter the rate in the record.", "pt-BR": "{{nombre}}: o Legajo não tem valor por turno de plantão nem valor por hora para {{fecha}}, e a porcentagem da substituição não foi aplicada. Cadastre o valor no Legajo."}'::jsonb, true, true);

NOTIFY pgrst, 'reload schema';
