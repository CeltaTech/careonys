-- Cuánto se conserva la historia clínica en cada país cuyo documento legal ya tiene el plazo.
-- La norma de cada renglón está en docs/legal/, en el documento de ese país.
--
-- Colombia y Perú encadenan dos plazos que la norma suma: se cargan sumados, en un solo tramo.
-- México fija un piso que no autoriza a borrar cuando se cumple, y Uruguay no permite borrar la
-- historia electrónica: los dos conservan.
-- Costa Rica y Ecuador no se cargan: el primero cuenta asiento por asiento, y el plazo del
-- segundo no está verificado.

INSERT INTO public.reglas_de_conservacion
  (jurisdiccion, clase_de_registro, tramo, hecho_de_inicio, plazo_meses, al_vencer, fuente, vigencia_desde)
VALUES
  ('BR', 'historia_clinica', 1, 'ultimo_registro', 240, 'avisar', 'Lei 13.787/2018, art. 6', DATE '2026-01-01'),
  ('CL', 'historia_clinica', 1, 'ultimo_registro', 180, 'avisar', 'Decreto 41/2012, art. 11', DATE '2026-01-01'),
  ('CO', 'historia_clinica', 1, 'ultima_atencion', 180, 'avisar', 'Resolución 1995/1999, modificada por la Resolución 839/2017', DATE '2026-01-01'),
  ('MX', 'historia_clinica', 1, 'ultima_atencion', 60, 'conservar', 'NOM-004-SSA3-2012, num. 5.4', DATE '2026-01-01'),
  ('PA', 'historia_clinica', 1, 'fallecimiento', 240, 'avisar', 'Ley 68 de 2003, art. 49', DATE '2026-01-01'),
  ('PE', 'historia_clinica', 1, 'ultima_atencion', 240, 'avisar', 'NTS 139-MINSA/2018/DGAIN, num. 5.3.1', DATE '2026-01-01'),
  ('UY', 'historia_clinica', 1, 'ultimo_registro', NULL, 'conservar', 'Decreto 242/017, art. 13', DATE '2026-01-01')
ON CONFLICT ON CONSTRAINT reglas_de_conservacion_un_tramo_por_vigencia DO NOTHING;

NOTIFY pgrst, 'reload schema';
