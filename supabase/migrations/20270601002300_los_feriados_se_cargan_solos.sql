-- Los feriados se cargan solos, todos los años, sin que nadie escriba una migración.
--
-- QUÉ HACE
--
--   1. Cada feriado guarda de dónde salió su fecha:
--        - 'oficial': la publicó el gobierno, o la cargó una migración desde una norma publicada.
--        - 'calculado': la calculó el sistema con la ley, porque el calendario oficial de ese año
--          todavía no estaba publicado.
--      Lo que ya estaba cargado queda como 'oficial', salvo los feriados de Argentina de 2027:
--      salieron del cálculo de la Ley 27.399 (migraciones 20270601002100 y 20270601002200) y el
--      calendario oficial de 2027 todavía no se publicó. Quedan como 'calculado' para que, cuando
--      se publique, la carga automática borre la fecha que el gobierno haya movido.
--
--   2. La función `anotar_feriados_del_anio` es lo único que escribe en la tabla fuera de una
--      migración. Sólo la puede llamar la cuenta automática que no es de ninguna Prestadora
--      (backend/src/utils/cargaDeLosFeriados.js, una vez por día). Toca esta tabla y nada más.
--        - Con origen 'calculado' agrega las fechas que falten. No pisa ninguna que ya esté.
--        - Con origen 'oficial' agrega las fechas que falten, marca como oficiales las que ya
--          estaban calculadas, y borra las calculadas de ese año que el calendario oficial no
--          trae: es el feriado trasladable que el gobierno movió a otro día. Nunca borra una
--          fecha oficial.
--      Las dos cosas pasan juntas o no pasa ninguna.

ALTER TABLE public.feriados_por_pais
  ADD COLUMN origen text NOT NULL DEFAULT 'oficial',
  ADD CONSTRAINT feriados_por_pais_origen_conocido CHECK (origen IN ('oficial', 'calculado'));

COMMENT ON TABLE public.feriados_por_pais IS
  'Los feriados de cada país. Es catálogo del producto: lo carga la tarea automática diaria de los feriados, y lo leen todos.';
COMMENT ON COLUMN public.feriados_por_pais.origen IS
  'oficial: la fecha la publicó el gobierno. calculado: la calculó el sistema con la ley mientras el calendario oficial de ese año no estaba publicado.';

UPDATE public.feriados_por_pais
   SET origen = 'calculado'
 WHERE pais = 'AR'
   AND fecha BETWEEN DATE '2027-01-01' AND DATE '2027-12-31';

CREATE FUNCTION public.anotar_feriados_del_anio(p_pais text, p_anio integer, p_fechas date[], p_origen text)
  RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path TO ''
AS $$
DECLARE
  v_desde    date;
  v_hasta    date;
  v_anotados integer := 0;
  v_marcados integer := 0;
  v_borrados integer := 0;
BEGIN
  -- La guarda mira el pase de quien llama, no un dato del pedido.
  IF auth.jwt() ->> 'role' IS DISTINCT FROM 'trabajo_sin_persona'
     OR auth.jwt() ->> 'prestadora_id' IS NOT NULL THEN
    RAISE EXCEPTION 'sin_permiso' USING ERRCODE = '42501';
  END IF;

  IF p_pais IS NULL OR p_pais !~ '^[A-Z]{2}$'
     OR p_anio IS NULL OR p_anio NOT BETWEEN 2000 AND 2200
     OR p_origen IS NULL OR p_origen NOT IN ('oficial', 'calculado')
     OR p_fechas IS NULL OR cardinality(p_fechas) = 0 OR cardinality(p_fechas) > 100
     OR array_position(p_fechas, NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'dato_invalido' USING ERRCODE = 'P0001';
  END IF;

  v_desde := make_date(p_anio, 1, 1);
  v_hasta := make_date(p_anio, 12, 31);

  -- Cada fecha es del año que se carga. Se admite también una del año siguiente, porque el
  -- calendario oficial de un año trae el 1 de enero del que viene. Y al menos una tiene que ser
  -- del año que se carga: un calendario oficial sin fechas de su año borraría todo lo calculado.
  IF EXISTS (SELECT 1 FROM unnest(p_fechas) f WHERE f < v_desde OR f > make_date(p_anio + 1, 12, 31))
     OR NOT EXISTS (SELECT 1 FROM unnest(p_fechas) f WHERE f BETWEEN v_desde AND v_hasta) THEN
    RAISE EXCEPTION 'dato_invalido' USING ERRCODE = 'P0001';
  END IF;

  IF p_origen = 'calculado' THEN
    INSERT INTO public.feriados_por_pais (pais, fecha, origen)
    SELECT DISTINCT p_pais, f, 'calculado' FROM unnest(p_fechas) f
    ON CONFLICT (pais, fecha) DO NOTHING;
    GET DIAGNOSTICS v_anotados = ROW_COUNT;
  ELSE
    -- Las que faltan se agregan como oficiales.
    INSERT INTO public.feriados_por_pais (pais, fecha, origen)
    SELECT DISTINCT p_pais, f, 'oficial' FROM unnest(p_fechas) f
    ON CONFLICT (pais, fecha) DO NOTHING;
    GET DIAGNOSTICS v_anotados = ROW_COUNT;

    -- Las que ya estaban calculadas y el calendario oficial confirma pasan a oficiales.
    UPDATE public.feriados_por_pais
       SET origen = 'oficial'
     WHERE pais = p_pais
       AND origen = 'calculado'
       AND fecha = ANY (p_fechas);
    GET DIAGNOSTICS v_marcados = ROW_COUNT;

    -- Las calculadas de ese año que el calendario oficial no trae se borran.
    DELETE FROM public.feriados_por_pais
     WHERE pais = p_pais
       AND origen = 'calculado'
       AND fecha BETWEEN v_desde AND v_hasta
       AND fecha <> ALL (p_fechas);
    GET DIAGNOSTICS v_borrados = ROW_COUNT;
  END IF;

  RETURN jsonb_build_object('anotados', v_anotados, 'confirmados', v_marcados, 'borrados', v_borrados);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.anotar_feriados_del_anio(text, integer, date[], text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anotar_feriados_del_anio(text, integer, date[], text) TO trabajo_sin_persona;

NOTIFY pgrst, 'reload schema';
