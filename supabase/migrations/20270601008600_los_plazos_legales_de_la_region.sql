-- Los plazos legales de los países de la región, además de Argentina: cuánto hay para responderle
-- a una persona que ejerce un derecho sobre sus datos, cuánto para notificar una brecha y cuánto se
-- conserva el registro de accesos a la historia clínica. Cada renglón cita su norma, y sólo entra
-- el plazo que se leyó en una fuente oficial.
--
-- Rigen desde el 1 de enero de 2026, como las demás reglas de estos países. En Chile cambian solos
-- el 15 de octubre de 2027, cuando empieza a regir la Ley 21.719.
--
-- Donde dos normas dan plazos distintos se carga el más corto: en Panamá, la copia de la historia
-- clínica tiene 30 días corridos en el Decreto Ejecutivo 1458 de 2012 y 10 hábiles en la Ley 81.
-- Donde la norma no dice si los días son hábiles, se cargan corridos, que vencen antes.
--
-- El registro de accesos se conserva tres años en todos, que es el piso general y no supera la
-- historia clínica de ninguno. En Brasil cubre además los seis meses del Marco Civil da Internet,
-- artículo 15, y en Perú los dos años con disponibilidad inmediata.
--
-- No se carga, porque la norma no da un número: la brecha en Chile y en México, la rectificación y
-- la supresión en Brasil, y la copia de la historia clínica en Brasil, Chile, México y Uruguay.
-- No se carga, porque no se pudo confirmar en una fuente oficial: la brecha en Brasil (desde cuándo
-- corre), en Colombia (si sigue vigente) y en Ecuador (la ley se reformó en 2026); el acceso, la
-- rectificación y la copia de la historia clínica en Ecuador, y esa copia en Costa Rica.
--
-- De los feriados sólo están los nacionales de fecha fija de Brasil. Sin feriados cargados se
-- cuentan menos días de descanso, así que el vencimiento cae antes que el legal, nunca después.

INSERT INTO public.plazos_de_respuesta_de_derechos
  (pais, tipo, cantidad, unidad, fuente, vigente_desde, vigente_hasta, dias_de_aviso)
VALUES
  ('BR', 'acceso', 15, 'dias_corridos', 'Lei 13.709/2018, artículo 19, II. https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm', DATE '2026-01-01', NULL, 5),
  ('CL', 'acceso', 2, 'dias_habiles', 'Ley 19.628, artículo 16. https://www.leychile.cl/Consulta/obtxml?opt=7&idNorma=141599', DATE '2026-01-01', DATE '2027-10-14', 1),
  ('CL', 'rectificacion', 2, 'dias_habiles', 'Ley 19.628, artículo 16. https://www.leychile.cl/Consulta/obtxml?opt=7&idNorma=141599', DATE '2026-01-01', DATE '2027-10-14', 1),
  ('CL', 'supresion', 2, 'dias_habiles', 'Ley 19.628, artículo 16. https://www.leychile.cl/Consulta/obtxml?opt=7&idNorma=141599', DATE '2026-01-01', DATE '2027-10-14', 1),
  ('CL', 'acceso', 30, 'dias_corridos', 'Ley 19.628, artículo 11, según la Ley 21.719. https://www.leychile.cl/Consulta/obtxml?opt=7&idNorma=1209272', DATE '2027-10-15', NULL, 5),
  ('CL', 'rectificacion', 30, 'dias_corridos', 'Ley 19.628, artículo 11, según la Ley 21.719. https://www.leychile.cl/Consulta/obtxml?opt=7&idNorma=1209272', DATE '2027-10-15', NULL, 5),
  ('CL', 'supresion', 30, 'dias_corridos', 'Ley 19.628, artículo 11, según la Ley 21.719. https://www.leychile.cl/Consulta/obtxml?opt=7&idNorma=1209272', DATE '2027-10-15', NULL, 5),
  ('CL', 'oposicion', 30, 'dias_corridos', 'Ley 19.628, artículo 11, según la Ley 21.719. https://www.leychile.cl/Consulta/obtxml?opt=7&idNorma=1209272', DATE '2027-10-15', NULL, 5),
  ('CO', 'acceso', 10, 'dias_habiles', 'Ley 1581 de 2012, artículo 14. https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=49981', DATE '2026-01-01', NULL, 3),
  ('CO', 'rectificacion', 15, 'dias_habiles', 'Ley 1581 de 2012, artículo 15. https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=49981', DATE '2026-01-01', NULL, 5),
  ('CO', 'supresion', 15, 'dias_habiles', 'Ley 1581 de 2012, artículo 15. https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=49981', DATE '2026-01-01', NULL, 5),
  ('CO', 'copia_de_la_historia_clinica', 5, 'dias_corridos', 'Decreto 2106 de 2019, artículo 102. https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=103352', DATE '2026-01-01', NULL, 2),
  ('CR', 'acceso', 5, 'dias_habiles', 'Ley 8968, artículo 7. https://micitt.go.cr/sites/default/files/marco_juridico_legal/08.%20Ley%20n.%C2%B0%208968%20Ley%20de%20Protecci%C3%B3n%20de%20la%20Persona%20frente%20al%20tratamiento%20de%20sus%20datos%20personales..pdf', DATE '2026-01-01', NULL, 2),
  ('CR', 'rectificacion', 5, 'dias_habiles', 'Ley 8968, artículo 7. https://micitt.go.cr/sites/default/files/marco_juridico_legal/08.%20Ley%20n.%C2%B0%208968%20Ley%20de%20Protecci%C3%B3n%20de%20la%20Persona%20frente%20al%20tratamiento%20de%20sus%20datos%20personales..pdf', DATE '2026-01-01', NULL, 2),
  ('CR', 'supresion', 5, 'dias_habiles', 'Ley 8968, artículo 7. https://micitt.go.cr/sites/default/files/marco_juridico_legal/08.%20Ley%20n.%C2%B0%208968%20Ley%20de%20Protecci%C3%B3n%20de%20la%20Persona%20frente%20al%20tratamiento%20de%20sus%20datos%20personales..pdf', DATE '2026-01-01', NULL, 2),
  ('EC', 'supresion', 15, 'dias_corridos', 'Ley Orgánica de Protección de Datos Personales, artículo 15. https://www.sri.gob.ec/en/derechos-de-proteccion-de-datos-personales', DATE '2026-01-01', NULL, 5),
  ('MX', 'acceso', 20, 'dias_habiles', 'Ley Federal de Protección de Datos Personales en Posesión de los Particulares, artículo 31. https://www.dof.gob.mx/nota_detalle.php?codigo=5752569&fecha=20/03/2025', DATE '2026-01-01', NULL, 5),
  ('MX', 'rectificacion', 20, 'dias_habiles', 'Ley Federal de Protección de Datos Personales en Posesión de los Particulares, artículo 31. https://www.dof.gob.mx/nota_detalle.php?codigo=5752569&fecha=20/03/2025', DATE '2026-01-01', NULL, 5),
  ('MX', 'supresion', 20, 'dias_habiles', 'Ley Federal de Protección de Datos Personales en Posesión de los Particulares, artículo 31. https://www.dof.gob.mx/nota_detalle.php?codigo=5752569&fecha=20/03/2025', DATE '2026-01-01', NULL, 5),
  ('PA', 'acceso', 10, 'dias_habiles', 'Ley 81 de 2019, artículo 16. https://www.sinaproc.gob.pa/wp-content/uploads/2026/08/Ley-81-de-26-de-marzo-de-2019.pdf', DATE '2026-01-01', NULL, 3),
  ('PA', 'copia_de_la_historia_clinica', 10, 'dias_habiles', 'Ley 81 de 2019, artículo 16. https://www.sinaproc.gob.pa/wp-content/uploads/2026/08/Ley-81-de-26-de-marzo-de-2019.pdf', DATE '2026-01-01', NULL, 3),
  ('PA', 'rectificacion', 5, 'dias_habiles', 'Ley 81 de 2019, artículo 17. https://www.sinaproc.gob.pa/wp-content/uploads/2026/08/Ley-81-de-26-de-marzo-de-2019.pdf', DATE '2026-01-01', NULL, 2),
  ('PA', 'supresion', 5, 'dias_habiles', 'Guía de la ANTAI para el sector privado. https://www.antai.gob.pa/wp-content/uploads/2024/01/GUIA-SECTOR-PRIVADO-1.pdf', DATE '2026-01-01', NULL, 2),
  ('PE', 'acceso', 20, 'dias_habiles', 'Decreto Supremo 016-2024-JUS, artículo 69.2. https://www.smv.gob.pe/Uploads/DS016_2024_JUS.pdf', DATE '2026-01-01', NULL, 5),
  ('PE', 'rectificacion', 10, 'dias_habiles', 'Decreto Supremo 016-2024-JUS, artículo 69.3. https://www.smv.gob.pe/Uploads/DS016_2024_JUS.pdf', DATE '2026-01-01', NULL, 3),
  ('PE', 'supresion', 10, 'dias_habiles', 'Decreto Supremo 016-2024-JUS, artículo 69.3. https://www.smv.gob.pe/Uploads/DS016_2024_JUS.pdf', DATE '2026-01-01', NULL, 3),
  ('PE', 'copia_de_la_historia_clinica', 5, 'dias_habiles', 'Decreto Supremo 027-2015-SA, artículo 25. https://www.defensoria.gob.pe/modules/Downloads/buen_gobierno/2015/Reglamento-de-Ley-N-29414-De-Derechos-al-Servicios-de-Salud.pdf', DATE '2026-01-01', NULL, 2),
  ('UY', 'acceso', 5, 'dias_habiles', 'Ley 18.331, artículo 14. https://www.impo.com.uy/bases/leyes/18331-2008', DATE '2026-01-01', NULL, 2),
  ('UY', 'rectificacion', 5, 'dias_habiles', 'Ley 18.331, artículo 15. https://www.impo.com.uy/bases/leyes/18331-2008', DATE '2026-01-01', NULL, 2),
  ('UY', 'supresion', 5, 'dias_habiles', 'Ley 18.331, artículo 15. https://www.impo.com.uy/bases/leyes/18331-2008', DATE '2026-01-01', NULL, 2)
ON CONFLICT (pais, tipo, vigente_desde) DO NOTHING;

INSERT INTO public.plazos_de_notificacion_de_brechas
  (jurisdiccion, destinatario, organismo, cantidad, unidad, cuenta_desde, fuente, vigencia_desde)
VALUES
  ('PE', 'autoridad', 'Autoridad Nacional de Protección de Datos Personales', 48, 'horas', 'conocido', 'Decreto Supremo 016-2024-JUS, artículo 34.1. https://www.smv.gob.pe/Uploads/DS016_2024_JUS.pdf', DATE '2026-01-01'),
  ('PE', 'titular', NULL, 48, 'horas', 'conocido', 'Decreto Supremo 016-2024-JUS, artículo 34.3. https://www.smv.gob.pe/Uploads/DS016_2024_JUS.pdf', DATE '2026-01-01'),
  ('UY', 'autoridad', 'URCDP', 72, 'horas', 'conocido', 'Decreto 64/020, artículo 4. https://www.impo.com.uy/bases/decretos/64-2020', DATE '2026-01-01')
ON CONFLICT (jurisdiccion, destinatario, vigencia_desde) DO NOTHING;

INSERT INTO public.reglas_de_conservacion
  (jurisdiccion, clase_de_registro, tramo, hecho_de_inicio, plazo_meses, al_vencer,
   dias_de_preaviso, dias_de_notificacion, fuente, vigencia_desde)
SELECT p.pais, 'consultas_a_hce', 1, 'cada_registro', 36, 'borrar', 60, 30,
       'Piso de tres años del registro de accesos (EHDS, art. 9), por debajo del plazo de la historia clínica de ese país',
       DATE '2026-01-01'
  FROM unnest(ARRAY['BR', 'CL', 'CO', 'MX', 'PA', 'PE', 'UY']) AS p(pais)
ON CONFLICT ON CONSTRAINT reglas_de_conservacion_un_tramo_por_vigencia DO NOTHING;

-- Lei 662/1949, artículo 1; Lei 6.802/1980; Lei 14.759/2023.
INSERT INTO public.feriados_por_pais (pais, fecha, origen)
SELECT 'BR', make_date(a.anio, d.mes, d.dia), 'oficial'
  FROM unnest(ARRAY[2026, 2027]) AS a(anio)
 CROSS JOIN (VALUES (1, 1), (4, 21), (5, 1), (9, 7), (10, 12), (11, 2), (11, 15), (11, 20), (12, 25)) AS d(mes, dia)
ON CONFLICT DO NOTHING;

NOTIFY pgrst, 'reload schema';
