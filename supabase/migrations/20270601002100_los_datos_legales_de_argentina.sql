-- Los datos legales de Argentina que la base necesita para contar plazos.
--
-- Son datos de catálogo, no código. Cada uno sale de la norma oficial que se cita al lado.
-- Lo que esta migración carga:
--   1. Los plazos para responder los pedidos de una persona sobre sus datos.
--   2. Los feriados nacionales de 2026 y los de fecha fija de 2027.
--   3. El número de emergencias de Argentina.
--
-- Lo que no carga, y por qué:
--   - Plazo para avisar de un incidente de seguridad: Argentina no tiene una ley vigente que
--     obligue a avisar ni que fije plazo. La Resolución 47/2018 de la Agencia de Acceso a la
--     Información Pública sólo recomienda, y la Resolución 126/2024 no fija plazo. Sin plazo
--     cargado, la cuenta regresiva del incidente queda vacía y no se muestra.
--   - Portabilidad y oposición: la Ley 25.326 no les fija plazo de respuesta. Sin plazo
--     cargado, el pedido se guarda y no vence.
--   - Feriados de una sola provincia: la tabla de feriados es por país y no distingue
--     provincias. En 2026 quedan afuera el 10 de noviembre (Córdoba y Ciudad de Buenos Aires)
--     y el 11 de noviembre (Provincia de Buenos Aires), los dos del Decreto 1103/2026.
--   - Feriados de 2027 que dependen de un cálculo: Carnaval, Jueves y Viernes Santo, los
--     trasladables y los días no laborables con fines turísticos. El gobierno todavía no los
--     publicó. Se cargan con otra migración cuando se publiquen.
--   - El 107: la página oficial de emergencias dice que sólo cubre la Ciudad de Buenos Aires y
--     localidades de la Provincia de Buenos Aires. La tabla de teléfonos se consulta por país,
--     así que el 107 quedaría como número de todo el país, y no lo es.

-- --------------------------------------------------------------------------------------
-- 1. Plazos para responder los pedidos de una persona sobre sus datos
-- --------------------------------------------------------------------------------------
--
-- Los cuatro derechos ya están en el catálogo. La actualización de un dato, que la Ley 25.326
-- nombra junto a la rectificación, entra en el pedido de rectificación.
--
-- Días de aviso: cuántos días antes del vencimiento se avisa a la Prestadora. Se cuentan como
-- días corridos, restados al momento del vencimiento.
--   - Acceso, 10 días corridos: aviso 3 días antes.
--   - Rectificación y supresión, 5 días hábiles (una semana corrida, o más con feriados):
--     aviso 2 días antes.
--   - Copia de la historia clínica, 48 horas: aviso 1 día antes, a mitad del plazo.
--
-- Desde cuándo rige cada plazo: la fecha de promulgación de la ley, según Infoleg.
--   - Ley 25.326: promulgada el 30 de octubre de 2000.
--   - Ley 26.529: promulgada de hecho el 19 de noviembre de 2009.
--
-- La copia de la historia clínica se cuenta en horas, como la escriben la ley y el decreto,
-- que no aclaran si son hábiles o corridas: se toman corridas, que es el plazo más corto.
INSERT INTO public.plazos_de_respuesta_de_derechos
  (pais, tipo, cantidad, unidad, fuente, vigente_desde, dias_de_aviso)
VALUES
  ('AR', 'acceso', 10, 'dias_corridos',
   'Ley 25.326, artículo 14. https://servicios.infoleg.gob.ar/infolegInternet/anexos/60000-64999/64790/texact.htm',
   DATE '2000-10-30', 3),
  ('AR', 'rectificacion', 5, 'dias_habiles',
   'Ley 25.326, artículo 16. https://servicios.infoleg.gob.ar/infolegInternet/anexos/60000-64999/64790/texact.htm',
   DATE '2000-10-30', 2),
  ('AR', 'supresion', 5, 'dias_habiles',
   'Ley 25.326, artículo 16. https://servicios.infoleg.gob.ar/infolegInternet/anexos/60000-64999/64790/texact.htm',
   DATE '2000-10-30', 2),
  ('AR', 'copia_de_la_historia_clinica', 48, 'horas',
   'Ley 26.529, artículo 14, y Decreto 1089/2012, Anexo I, artículo 14. https://servicios.infoleg.gob.ar/infolegInternet/anexos/160000-164999/160432/texact.htm https://www.argentina.gob.ar/normativa/nacional/199296/texto',
   DATE '2009-11-19', 1)
ON CONFLICT (pais, tipo, vigente_desde) DO NOTHING;

-- --------------------------------------------------------------------------------------
-- 2. Feriados nacionales
-- --------------------------------------------------------------------------------------
--
-- La tabla guarda sólo el país y la fecha: un día que no es hábil. Los días no laborables con
-- fines turísticos se cargan porque el calendario oficial de días inhábiles los incluye.
--
-- 2026. Fuentes: Ley 27.399; calendario de días inhábiles 2026 del Tribunal Fiscal de la Nación
-- (https://www.argentina.gob.ar/tribunalfiscal/calendario); Resolución 164/2025 de la Jefatura
-- de Gabinete (días turísticos); Decreto de Necesidad y Urgencia 1103/2026, artículo 2 (visita
-- del Papa).
INSERT INTO public.feriados_por_pais (pais, fecha)
VALUES
  ('AR', DATE '2026-01-01'),  -- Año Nuevo
  ('AR', DATE '2026-02-16'),  -- Carnaval
  ('AR', DATE '2026-02-17'),  -- Carnaval
  ('AR', DATE '2026-03-23'),  -- Día no laborable con fines turísticos
  ('AR', DATE '2026-03-24'),  -- Día Nacional de la Memoria por la Verdad y la Justicia
  ('AR', DATE '2026-04-02'),  -- Día del Veterano y de los Caídos en la Guerra de Malvinas, y Jueves Santo
  ('AR', DATE '2026-04-03'),  -- Viernes Santo
  ('AR', DATE '2026-05-01'),  -- Día del Trabajo
  ('AR', DATE '2026-05-25'),  -- Día de la Revolución de Mayo
  ('AR', DATE '2026-06-15'),  -- Paso a la Inmortalidad del General Güemes, trasladado del 17 de junio
  ('AR', DATE '2026-06-20'),  -- Paso a la Inmortalidad del General Belgrano
  ('AR', DATE '2026-07-09'),  -- Día de la Independencia
  ('AR', DATE '2026-07-10'),  -- Día no laborable con fines turísticos
  ('AR', DATE '2026-08-17'),  -- Paso a la Inmortalidad del General San Martín
  ('AR', DATE '2026-10-12'),  -- Día del Respeto a la Diversidad Cultural
  ('AR', DATE '2026-11-09'),  -- Visita oficial del Papa León XIV (Decreto 1103/2026, artículo 2)
  ('AR', DATE '2026-11-23'),  -- Día de la Soberanía Nacional, trasladado del 20 de noviembre
  ('AR', DATE '2026-12-07'),  -- Día no laborable con fines turísticos
  ('AR', DATE '2026-12-08'),  -- Inmaculada Concepción de María
  ('AR', DATE '2026-12-25')   -- Navidad
ON CONFLICT (pais, fecha) DO NOTHING;

-- 2027. Sólo los inamovibles de fecha fija de la Ley 27.399, artículo 1
-- (https://servicios.infoleg.gob.ar/infolegInternet/anexos/280000-284999/281835/norma.htm).
INSERT INTO public.feriados_por_pais (pais, fecha)
VALUES
  ('AR', DATE '2027-01-01'),  -- Año Nuevo
  ('AR', DATE '2027-03-24'),  -- Día Nacional de la Memoria por la Verdad y la Justicia
  ('AR', DATE '2027-04-02'),  -- Día del Veterano y de los Caídos en la Guerra de Malvinas
  ('AR', DATE '2027-05-01'),  -- Día del Trabajo
  ('AR', DATE '2027-05-25'),  -- Día de la Revolución de Mayo
  ('AR', DATE '2027-06-20'),  -- Paso a la Inmortalidad del General Belgrano
  ('AR', DATE '2027-07-09'),  -- Día de la Independencia
  ('AR', DATE '2027-12-08'),  -- Inmaculada Concepción de María
  ('AR', DATE '2027-12-25')   -- Navidad
ON CONFLICT (pais, fecha) DO NOTHING;

-- --------------------------------------------------------------------------------------
-- 3. Número de emergencias
-- --------------------------------------------------------------------------------------
--
-- 911, Central de Emergencias Nacional. Fuente: https://www.argentina.gob.ar/tema/emergencias
-- La tabla admite un solo número activo por jurisdicción: si ya hay uno, no se toca.
INSERT INTO public.telefonos_de_emergencia (jurisdiccion, telefono)
SELECT 'AR', '911'
 WHERE NOT EXISTS (
   SELECT 1 FROM public.telefonos_de_emergencia t WHERE t.jurisdiccion = 'AR' AND t.activo);

NOTIFY pgrst, 'reload schema';
