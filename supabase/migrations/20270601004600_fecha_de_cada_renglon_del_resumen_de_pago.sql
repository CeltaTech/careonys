-- El resumen de pago al Asistente: la fecha de cada renglón y las frases nuevas.
--
-- QUÉ CAMBIA. El detalle del resumen de pago se lee en tres columnas: fecha, descripción e
-- importe. Cada turno de guardia pagado lleva su propio renglón con la fecha del turno; el pago
-- por suplencia y la deducción por inasistencia, la fecha del turno de guardia que los originó; y
-- el resto (el pago por semana o por mes, las horas adicionales, los bonos y deducciones de la
-- Prestadora) la fecha del cierre del período.
--
-- LOS RENGLONES QUE YA EXISTEN no tienen de dónde sacar la fecha de cada turno: se les pone la del
-- cierre de su período, que es la fecha de los renglones sin fecha propia. Con eso la columna nace
-- obligatoria.
--
-- LAS FRASES que el backend escribe en la descripción viven en los mensajes del sistema y se
-- actualizan en los tres idiomas. El texto visible deja de decir «liquidación».

alter table public.liquidaciones_asistente_items
  add column if not exists fecha date;

update public.liquidaciones_asistente_items as renglon
   set fecha = coalesce(cabecera.periodo_hasta, cabecera.periodo)
  from public.liquidaciones_asistente as cabecera
 where renglon.liquidacion_id = cabecera.id
   and renglon.fecha is null;

alter table public.liquidaciones_asistente_items
  alter column fecha set not null;

comment on column public.liquidaciones_asistente_items.fecha is
  'El día al que corresponde el renglón: el del turno de guardia, o el del cierre del período si el renglón no tiene uno propio.';

update public.mensajes_del_sistema
   set i18n = jsonb_build_object(
         'es-AR', 'Deducción por inasistencia al turno de guardia del {{fecha}}',
         'en', 'Deduction for missing the guard shift of {{fecha}}',
         'pt-BR', 'Dedução por falta ao turno de plantão de {{fecha}}')
 where clave = 'liquidacion.descuento_por_inasistencia_del_titular'
   and prestadora_id is null;

update public.mensajes_del_sistema
   set i18n = jsonb_build_object(
         'es-AR', 'Pago por suplencia en el turno de guardia del {{fecha}}',
         'en', 'Substitute payment for the guard shift of {{fecha}}',
         'pt-BR', 'Pagamento por substituição no turno de plantão de {{fecha}}')
 where clave = 'liquidacion.adicional_por_suplencia'
   and prestadora_id is null;

-- Los turnos de guardia pagados con el valor de suplencia van ahora uno por renglón, con su fecha
-- al lado: la frase ya no cuenta horas ni turnos.
update public.mensajes_del_sistema
   set i18n = jsonb_build_object(
         'es-AR', 'Turno de guardia como suplente',
         'en', 'Guard shift as substitute',
         'pt-BR', 'Turno de plantão como substituto')
 where clave in ('liquidacion.suplencias_por_hora', 'liquidacion.suplencias_por_turno')
   and prestadora_id is null;

update public.mensajes_del_sistema
   set i18n = jsonb_build_object(
         'es-AR', replace(i18n->>'es-AR', 'la liquidación', 'el resumen de pago'),
         'en', replace(replace(i18n->>'en', 'pay statement', 'payment statement'), 'payroll', 'payment statement'),
         'pt-BR', replace(i18n->>'pt-BR', 'a liquidação', 'o resumo de pagamento'))
 where clave in ('liquidacion.suplencia_en_otra_moneda', 'liquidacion.suplencia_sin_valor_del_turno')
   and prestadora_id is null;

notify pgrst, 'reload schema';
