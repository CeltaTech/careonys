import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { llamarApiConfiguracion as llamarApi } from '../../lib/apiConfiguracion';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { mensajeDeError } from '../../lib/errores';
import { Interruptor } from './Interruptor';

/* Si se le factura al Cliente el turno de guardia en el que el Asistente salió sin presentar el
   Reporte Diario.
   ==========================================================================

   Lo decide cada Prestadora. Encendida, que es como viene de fábrica, el turno se factura igual:
   se prestó. Apagada, el turno se factura recién cuando llega el reporte, en la factura del
   período en que llegó si la de su fecha ya estaba hecha. La elección se anota en cada turno de
   guardia en el momento de la salida, así que cambiarla no toca los que ya salieron. Se guarda
   al tocarla. */
export function FacturarSinReporte() {
  const { t } = useLocale();
  const [factura, setFactura] = useState(true);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const datos = await llamarApi('/facturar-turnos-sin-reporte');
      setFactura(datos.factura_turnos_sin_reporte !== false);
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
    await llamarApi('/facturar-turnos-sin-reporte', {
      method: 'PATCH',
      body: JSON.stringify({ factura: valor }),
    });
    setFactura(valor);
  }

  return (
    <section className="config-tarjeta">
      <h2>{t.configuracion.facturar_sin_reporte_titulo}</h2>
      <EstadoLista estado={estado} error={error} recargar={recargar}>
        <Interruptor etiqueta={t.configuracion.facturar_sin_reporte_activa} valor={factura} guardar={guardar} />
      </EstadoLista>
    </section>
  );
}
