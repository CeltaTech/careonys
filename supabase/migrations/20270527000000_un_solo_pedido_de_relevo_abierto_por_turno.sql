-- Un solo pedido de relevo abierto por turno de guardia.
--
-- El pedido lo abren tres caminos: el titular que no llegó, el que avisó que se demora más del
-- margen y el que el sistema no ve en camino. Si dos corren al mismo tiempo sobre el mismo turno,
-- los dos podían abrir su pedido. La base ahora lo impide: mientras un pedido del turno sigue
-- abierto, no se abre otro. Cuando se resuelve, el turno puede volver a tener uno.

CREATE UNIQUE INDEX incidentes_relevo_uno_abierto_por_turno
  ON public.incidentes_relevo (prestadora_id, turno_guardia_entrante_id)
  WHERE resuelto_at IS NULL AND turno_guardia_entrante_id IS NOT NULL;

NOTIFY pgrst, 'reload schema';
