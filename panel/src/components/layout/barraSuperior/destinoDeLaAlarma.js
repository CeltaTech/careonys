import { TIPOS_DE_ALARMA } from '../../../lib/alarmasTomadas';
import { destinoDeLaDecision } from '../../../lib/decisionDelRelevo';

/* Adónde lleva cada alarma: a Guardias, con su turno de guardia abierto a la derecha. La
   emergencia abre además la vista de emergencias. Sin turno conocido, la vista de continuidad,
   que es donde se ven las alarmas de la operación. La alarma de relevo que espera decidir quién se
   queda lleva a continuidad, con esa alarma señalada: la decisión se toma ahí. */
export function destinoDeLaAlarma(alarma) {
  if (alarma.tipo === TIPOS_DE_ALARMA.INCIDENTE_RELEVO && alarma.esperaLaDecision) {
    return destinoDeLaDecision(alarma.id);
  }
  const turno = alarma.turno ? `turno=${encodeURIComponent(alarma.turno)}` : '';
  if (alarma.tipo === TIPOS_DE_ALARMA.EMERGENCIA) {
    return `/turnos-guardia?vista=emergencias${turno ? `&${turno}` : ''}`;
  }
  return turno ? `/turnos-guardia?${turno}` : '/turnos-guardia?vista=continuidad';
}
