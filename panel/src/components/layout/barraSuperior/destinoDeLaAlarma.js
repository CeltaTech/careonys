import { TIPOS_DE_ALARMA } from '../../../lib/alarmasTomadas';
import { destinoDeLaDecision } from '../../../lib/decisionDelRelevo';
import { destinoDelPedido } from '../../../lib/destinoDelPedido';
import { PERSONA_EN_LA_PUERTA } from '../../../lib/sonidoDeAlarma';

/* Adónde lleva cada alarma: a Guardias, con su turno de guardia abierto a la derecha. La
   emergencia abre además la vista de emergencias, con esa emergencia señalada, y la persona que
   espera en la puerta, la ventana de su pedido. Sin turno conocido, la vista de continuidad,
   que es donde se ven las alarmas de la operación. La alarma de relevo que espera decidir quién se
   queda lleva a continuidad, con esa alarma señalada: la decisión se toma ahí. La emergencia que
   llegó por WhatsApp abre su conversación. */
export function destinoDeLaAlarma(alarma) {
  if (alarma.tipo === TIPOS_DE_ALARMA.INCIDENTE_RELEVO && alarma.esperaLaDecision) {
    return destinoDeLaDecision(alarma.id);
  }
  if (alarma.tipo === PERSONA_EN_LA_PUERTA && alarma.pedido) {
    return destinoDelPedido(alarma.pedido);
  }
  if (alarma.tipo === TIPOS_DE_ALARMA.EMERGENCIA_POR_WHATSAPP) {
    return `/comunicacion?conversacion=${encodeURIComponent(`whatsapp:${alarma.conversacion}`)}`;
  }
  const turno = alarma.turno ? `turno=${encodeURIComponent(alarma.turno)}` : '';
  if (alarma.tipo === TIPOS_DE_ALARMA.EMERGENCIA) {
    const senalada = alarma.id ? `&alarma=${encodeURIComponent(alarma.id)}` : '';
    return `/turnos-guardia?vista=emergencias${turno ? `&${turno}` : ''}${senalada}`;
  }
  return turno ? `/turnos-guardia?${turno}` : '/turnos-guardia?vista=continuidad';
}
