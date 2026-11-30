-- Los tiempos del sonido de alarma del Panel pasan a la configuración de cada Prestadora.
--
-- QUÉ SUENA. Mientras una alarma grave sigue abierta y nadie la tomó, el Panel suena. Al principio
-- suena cada tantos segundos, y cuanto más rato pasa sin que nadie la atienda, más seguido suena,
-- hasta llegar al ritmo más rápido. De ahí en más sigue a ese ritmo hasta que alguien la atiende.
--
-- LAS TRES COLUMNAS. Viven en la misma fila que ya guarda la escalada al Coordinador:
--   * cada cuántos segundos suena al principio;
--   * cuántos minutos tarda en llegar al ritmo más rápido;
--   * cada cuántos segundos suena al ritmo más rápido.
-- Nacen con el valor con que el Panel ya sonaba, así que ninguna Prestadora nota el cambio. Cada
-- Prestadora nueva recibe la fila con estos valores al sembrarse su configuración.
--
-- LOS PERMISOS. La tabla tiene permisos de tabla entera, no de columna: las columnas nuevas quedan
-- alcanzadas por los que ya existen, y la protección por fila es la misma.

ALTER TABLE public.configuracion_escalada_coordinador
  ADD COLUMN segundos_entre_sonidos_al_principio integer NOT NULL DEFAULT 30
    CHECK (segundos_entre_sonidos_al_principio > 0),
  ADD COLUMN minutos_hasta_el_sonido_mas_rapido integer NOT NULL DEFAULT 30
    CHECK (minutos_hasta_el_sonido_mas_rapido > 0),
  ADD COLUMN segundos_entre_sonidos_mas_rapido integer NOT NULL DEFAULT 4
    CHECK (segundos_entre_sonidos_mas_rapido > 0);

-- El ritmo más rápido no puede ser más lento que el del principio: la alarma no se calma sola.
ALTER TABLE public.configuracion_escalada_coordinador
  ADD CONSTRAINT sonido_de_alarma_no_se_calma CHECK (
    segundos_entre_sonidos_mas_rapido <= segundos_entre_sonidos_al_principio
  );

COMMENT ON COLUMN public.configuracion_escalada_coordinador.segundos_entre_sonidos_al_principio IS
  'Cada cuántos segundos suena en el Panel una alarma grave recién abierta que nadie tomó.';
COMMENT ON COLUMN public.configuracion_escalada_coordinador.minutos_hasta_el_sonido_mas_rapido IS
  'Cuántos minutos tarda el sonido de alarma en pasar del ritmo del principio al ritmo más rápido.';
COMMENT ON COLUMN public.configuracion_escalada_coordinador.segundos_entre_sonidos_mas_rapido IS
  'Cada cuántos segundos suena en el Panel la alarma grave que ya llegó al ritmo más rápido.';

NOTIFY pgrst, 'reload schema';
