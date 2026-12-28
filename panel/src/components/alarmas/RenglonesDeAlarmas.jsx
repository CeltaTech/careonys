import { Link } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { useEmergenciasSinAtender } from '../../context/EmergenciasSinAtenderContext';
import { useAlarmasQueSuenan } from '../../context/AlarmasQueSuenanContext';
import { TIPOS_DE_ALARMA } from '../../lib/alarmasTomadas';
import { PERSONA_EN_LA_PUERTA } from '../../lib/sonidoDeAlarma';
import { nombreDeLaAlarma } from '../layout/barraSuperior/textosDeLaBarra';
import { horaDelMomento } from '../../lib/horarios';
import { con } from '../../lib/textos';
import { destinoDeLaAlarma } from '../layout/barraSuperior/destinoDeLaAlarma';
import { claseBadgeTono, TONO } from '../../lib/tonos';

/* UN RENGLÓN POR CADA ALARMA EN PIE, todas iguales.
   ==========================================================================

   Lo usan Situación operativa y Comunicación, arriba de todo. Son las emergencias sin atender y
   todo lo que hace sonar el Panel, sacado de la misma lista que el sonido: si suena, acá se ve.

   Cada renglón dice qué alarma es, quién la está atendiendo y desde qué hora, y lleva a Guardias
   con su turno de guardia abierto. Quién la tomó sale del mismo lugar que el botón «La tomo yo», con la misma regla
   de vencimiento: una toma vencida se dibuja como que nadie la está atendiendo. */

/**
 * Las alarmas en pie, de la más vieja a la más nueva: las emergencias sin atender, tomadas o no, y
 * todas las demás que hacen sonar el Panel.
 */
export function useAlarmasEnPie() {
  const { emergencias } = useEmergenciasSinAtender();
  const { suenan } = useAlarmasQueSuenan();
  const deLasEmergencias = emergencias.map((e) => ({ tipo: TIPOS_DE_ALARMA.EMERGENCIA, id: e.id, desde: e.reportado_at, turno: e.turno_guardia_id ?? undefined }));
  const lasDemas = suenan.filter((a) => a.tipo !== TIPOS_DE_ALARMA.EMERGENCIA);
  return [...deLasEmergencias, ...lasDemas].sort((a, b) => String(a.desde ?? '').localeCompare(String(b.desde ?? '')));
}

export function RenglonesDeAlarmas() {
  const { t, locale } = useLocale();
  const { tomaDe, ahora } = useAlarmasQueSuenan();
  const alarmas = useAlarmasEnPie();

  return alarmas.map((alarma) => {
    const toma = tomaDe(alarma.tipo, alarma.id, ahora);
    return (
      <Link key={`${alarma.tipo}-${alarma.id}`} className="panel-fila-alerta" to={destinoDeLaAlarma(alarma)}>
        <div>
          <b>{nombreDeLaAlarma(alarma.tipo, t, alarma.pedido)}</b>
          {alarma.tipo === PERSONA_EN_LA_PUERTA && alarma.pedido?.asistente && <span className="panel-mini">{alarma.pedido.asistente}</span>}
          <span className="panel-mini">
            {toma
              ? con(t.continuidad.la_esta_atendiendo, { nombre: toma.tomada_por_nombre || '—' })
              : t.emergencias.nadie_la_atiende}
          </span>
        </div>
        <span className={claseBadgeTono(TONO.CRITICO)}>{alarma.desde ? horaDelMomento(alarma.desde, locale) : '—'}</span>
      </Link>
    );
  });
}
