import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { useAlarmasQueSuenan } from '../../context/AlarmasQueSuenanContext';
import { usePedidosDeAutorizacion } from '../../context/PedidosDeAutorizacionContext';
import { useMensajesSinLeer } from '../../hooks/useMensajesSinLeer';
import { useAvisosDeLaBarra } from '../../hooks/useAvisosDeLaBarra';
import { SolicitudDeIngresoModal } from '../../pages/turnos_guardia/SolicitudDeIngresoModal';
import { useDesplegable, useReloj } from './barraSuperior/useDesplegable';
import { IconoDeLaBarra } from './barraSuperior/iconos';
import { ListaDeAlarmas } from './barraSuperior/ListaDeAlarmas';
import { ListaDeAvisos } from './barraSuperior/ListaDeAvisos';
import { ListaDeMensajes } from './barraSuperior/ListaDeMensajes';
import { HistorialDeAvisos } from './barraSuperior/HistorialDeAvisos';
import './barraSuperior.css';

/* LA BARRA DE ARRIBA DEL PANEL: Alarmas, Avisos y Mensajes con su contador, y la campana con el
   historial de los avisos de la escalada, que no lleva contador.

   Un desplegable por vez. Se cierra al tocar afuera o con Escape. La ventana del Asistente en la
   puerta se dibuja afuera de la barra, directo en la página, porque el encabezado no deja que nada
   suyo quede por encima del menú lateral. Mientras está abierta, el desplegable no se cierra por
   tocar afuera. */

function BotonDeLaBarra({ nombre, etiqueta, cantidad, abierto, onClick }) {
  return (
    <button
      type="button"
      className="barra-sup-boton"
      aria-label={cantidad ? `${etiqueta}: ${cantidad}` : etiqueta}
      title={etiqueta}
      aria-expanded={abierto}
      aria-haspopup="true"
      onClick={onClick}
    >
      <IconoDeLaBarra nombre={nombre} />
      {cantidad > 0 && <span className="barra-sup-contador">{cantidad > 99 ? '99+' : cantidad}</span>}
    </button>
  );
}

export function BarraSuperior() {
  const { t } = useLocale();
  const tb = t.barra_superior;
  const { enPie, recargar: recargarAlarmas } = useAlarmasQueSuenan();
  const { recargar: recargarPedidos } = usePedidosDeAutorizacion();
  const mensajes = useMensajesSinLeer();
  const avisos = useAvisosDeLaBarra();
  const [pedidoAbierto, setPedidoAbierto] = useState(null);
  const { abierto, alternar, cerrar, raizRef } = useDesplegable({ bloqueado: Boolean(pedidoAbierto) });
  const ahora = useReloj(abierto === 'alarmas');

  const desplegables = [
    { clave: 'alarmas', icono: 'alarma', etiqueta: tb.alarmas, cantidad: enPie.length },
    { clave: 'avisos', icono: 'aviso', etiqueta: tb.avisos, cantidad: avisos.total },
    { clave: 'mensajes', icono: 'mensaje', etiqueta: tb.mensajes, cantidad: mensajes.cantidad },
    { clave: 'historial', icono: 'campana', etiqueta: tb.historial, cantidad: 0 },
  ];

  const contenido = {
    alarmas: <ListaDeAlarmas ahora={ahora} onAtender={setPedidoAbierto} onCerrar={cerrar} />,
    avisos: (
      <ListaDeAvisos
        avisos={avisos.avisos}
        estado={avisos.estado}
        error={avisos.error}
        recargar={avisos.recargar}
        onCerrar={cerrar}
      />
    ),
    mensajes: (
      <ListaDeMensajes
        porConversacion={mensajes.porConversacion}
        estado={mensajes.estado}
        error={mensajes.error}
        recargar={mensajes.recargar}
        onCerrar={cerrar}
      />
    ),
    historial: <HistorialDeAvisos />,
  };

  const alAutorizar = () => {
    recargarPedidos();
    recargarAlarmas();
    setPedidoAbierto(null);
  };

  return (
    <div className="barra-sup" ref={raizRef}>
      {desplegables.map((d) => (
        <div key={d.clave} className="barra-sup-grupo">
          <BotonDeLaBarra
            nombre={d.icono}
            etiqueta={d.etiqueta}
            cantidad={d.cantidad}
            abierto={abierto === d.clave}
            onClick={() => alternar(d.clave)}
          />
          {abierto === d.clave && (
            <div className="barra-sup-desplegable" role="dialog" aria-label={d.etiqueta}>
              <h2 className="barra-sup-titulo">{d.etiqueta}</h2>
              {contenido[d.clave]}
            </div>
          )}
        </div>
      ))}
      {pedidoAbierto &&
        createPortal(
          <SolicitudDeIngresoModal
            pedido={pedidoAbierto}
            onClose={() => setPedidoAbierto(null)}
            onAutorizado={alAutorizar}
          />,
          document.body,
        )}
    </div>
  );
}
