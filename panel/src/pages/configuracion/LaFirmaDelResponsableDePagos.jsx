import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { llamarApiConfiguracion as llamarApi } from '../../lib/apiConfiguracion';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { mensajeDeError } from '../../lib/errores';
import { Interruptor } from './Interruptor';

/* Si un Servicio puede programar guardias sin la firma del Responsable de pagos.
   ==========================================================================

   Lo decide cada Prestadora. Encendida, la base rechaza programar un turno de guardia o una serie en un
   Servicio que no tenga la firma vigente de su Responsable de pagos, y el detalle del Servicio
   lo avisa. Lo que ya estaba programado sigue igual. De fábrica está apagada. Se guarda al tocarla. */
export function LaFirmaDelResponsableDePagos() {
  const { t } = useLocale();
  const [soloConFirma, setSoloConFirma] = useState(false);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const datos = await llamarApi('/turnos-guardia/firma-del-pagador');
      setSoloConFirma(datos.turnos_guardia_solo_con_firma_del_pagador === true);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  async function guardar(valor) {
    await llamarApi('/turnos-guardia/firma-del-pagador', {
      method: 'PATCH',
      body: JSON.stringify({ turnos_guardia_solo_con_firma_del_pagador: valor }),
    });
    setSoloConFirma(valor);
  }

  return (
    <section className="config-tarjeta">
      <h2>{t.configuracion.servicios_firma_pagador_titulo}</h2>
      <EstadoLista estado={estado} error={error} recargar={recargar}>
        <Interruptor etiqueta={t.configuracion.servicios_firma_pagador_activa} valor={soloConFirma} guardar={guardar} />
      </EstadoLista>
    </section>
  );
}
