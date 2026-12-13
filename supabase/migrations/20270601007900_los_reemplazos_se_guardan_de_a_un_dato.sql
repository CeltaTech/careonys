-- Los reemplazos se guardan de a un dato, sin botón para confirmar.
--
-- La sección de Configuración donde cada empresa elige cómo se busca el reemplazo de un Asistente
-- que falta se guarda igual que «Datos generales»: cada dato se graba al cargarlo, y los
-- casilleros arrancan vacíos. Ya no existe un momento de «confirmar»: la configuración está lista
-- cuando tiene cargado todo lo obligatorio, y eso se calcula en vivo cada vez que se pregunta.
-- Mientras falte algo, la base no deja asignar turnos de guardia.
--
-- Los tres tiempos del sonido de alarma dejan de tener valor de fábrica: los elige cada empresa, y
-- son obligatorios sólo si el sonido está encendido.

BEGIN;

ALTER TABLE configuracion_escalada_coordinador
  DROP CONSTRAINT IF EXISTS configuracion_relevo_confirmada_completa;

ALTER TABLE configuracion_escalada_coordinador
  ALTER COLUMN segundos_entre_sonidos_al_principio DROP DEFAULT,
  ALTER COLUMN segundos_entre_sonidos_al_principio DROP NOT NULL,
  ALTER COLUMN minutos_hasta_el_sonido_mas_rapido DROP DEFAULT,
  ALTER COLUMN minutos_hasta_el_sonido_mas_rapido DROP NOT NULL,
  ALTER COLUMN segundos_entre_sonidos_mas_rapido DROP DEFAULT,
  ALTER COLUMN segundos_entre_sonidos_mas_rapido DROP NOT NULL;

-- Lista para asignar turnos de guardia: todo lo obligatorio cargado, y al menos un escalón con
-- minutos de espera, que es el margen que se le da al titular que avisó que llega tarde.
CREATE OR REPLACE FUNCTION interno.relevo_configurado(p_prestadora uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT COALESCE((
    SELECT c.coordinador_backup_id IS NOT NULL
       AND c.minutos_antes_backup IS NOT NULL
       AND c.convocatoria_modo IS NOT NULL
       AND c.orden_de_llamado IS NOT NULL
       AND (c.convocatoria_modo <> 'de_a_uno' OR c.convocatoria_minutos_por_persona IS NOT NULL)
       AND (NOT c.fase_automatica_activa OR c.convocatoria_arranque IS NOT NULL)
       AND (NOT c.fase_automatica_activa
            OR c.convocatoria_arranque IS DISTINCT FROM 'si_no_actua'
            OR c.minutos_antes_fase_automatica IS NOT NULL)
       AND c.minutos_confirmacion_previa IS NOT NULL
       AND c.minutos_aviso_cliente_no_vino IS NOT NULL
       AND c.minutos_aviso_cliente_se_fue IS NOT NULL
       AND (NOT c.sonido_de_alarma_activo
            OR (c.segundos_entre_sonidos_al_principio IS NOT NULL
                AND c.minutos_hasta_el_sonido_mas_rapido IS NOT NULL
                AND c.segundos_entre_sonidos_mas_rapido IS NOT NULL))
      FROM configuracion_escalada_coordinador c
     WHERE c.prestadora_id = p_prestadora
  ), false)
  AND EXISTS (
    SELECT 1
      FROM configuracion_escalada_relevo
     WHERE prestadora_id = p_prestadora
       AND minutos_demora > 0
  );
$$;

-- Los permisos quedan como estaban: la usan el disparador de la asignación y el trabajo sin
-- persona, nunca quien no inició sesión.
REVOKE ALL ON FUNCTION interno.relevo_configurado(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION interno.relevo_configurado(uuid) TO authenticated, trabajo_sin_persona;

ALTER TABLE configuracion_escalada_coordinador
  DROP COLUMN IF EXISTS relevo_confirmado_at,
  DROP COLUMN IF EXISTS relevo_confirmado_por;

NOTIFY pgrst, 'reload schema';

COMMIT;
