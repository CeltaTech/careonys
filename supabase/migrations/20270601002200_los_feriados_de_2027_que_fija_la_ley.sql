-- Los feriados de Argentina de 2027 que dependen de un cálculo y que fija la propia ley.
--
-- La Ley 27.399 alcanza para fijarlos sin esperar otra norma:
--   - Carnaval cae 48 y 47 días antes de la Pascua. La Pascua de 2027 es el domingo 28 de marzo.
--   - Jueves Santo y Viernes Santo son el 25 y el 26 de marzo. El Jueves Santo es día no
--     laborable; se carga igual porque el calendario oficial de días inhábiles lo incluye, como
--     en 2026.
--   - Los trasladables siguen el artículo 6: el que cae martes o miércoles pasa al lunes
--     anterior, y el que cae jueves o viernes pasa al lunes siguiente. El que cae sábado o
--     domingo queda en su fecha.
-- Ley 27.399: https://www.argentina.gob.ar/normativa/nacional/ley-27399-281835/texto
--
-- Lo que no carga: los días no laborables con fines turísticos de 2027 (artículo 7 de la misma
-- ley). El gobierno todavía no los fijó. Se cargan con otra migración cuando salga la norma.

INSERT INTO public.feriados_por_pais (pais, fecha)
VALUES
  ('AR', DATE '2027-02-08'),  -- Carnaval
  ('AR', DATE '2027-02-09'),  -- Carnaval
  ('AR', DATE '2027-03-25'),  -- Jueves Santo
  ('AR', DATE '2027-03-26'),  -- Viernes Santo
  ('AR', DATE '2027-06-21'),  -- Paso a la Inmortalidad del General Güemes, trasladado del jueves 17 de junio
  ('AR', DATE '2027-08-16'),  -- Paso a la Inmortalidad del General San Martín, trasladado del martes 17 de agosto
  ('AR', DATE '2027-10-11'),  -- Día del Respeto a la Diversidad Cultural, trasladado del martes 12 de octubre
  ('AR', DATE '2027-11-20')   -- Día de la Soberanía Nacional, cae sábado y queda en su fecha
ON CONFLICT (pais, fecha) DO NOTHING;

NOTIFY pgrst, 'reload schema';
