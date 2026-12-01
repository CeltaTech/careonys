import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useLocale } from '../../../i18n/LocaleContext';
import { useAuth } from '../../../context/AuthContext';
import { useAlarmasQueSuenan } from '../../../context/AlarmasQueSuenanContext';
import { horaDelMomento } from '../../../lib/horarios';
import { con } from '../../../lib/textos';
import { plazoDeLaAlarma, ordenarPorPlazo } from '../../../lib/plazoDeLaAlarma';
import { PERSONA_EN_LA_PUERTA } from '../../../lib/sonidoDeAlarma';
import { Button } from '../../ui/Button';
import { EstadoDeLaLista } from './EstadoDeLaLista';
import { destinoDeLaAlarma } from './destinoDeLaAlarma';
import { nombreDeLaAlarma, textoDelPlazo } from './textosDeLaBarra';

/* EL DESPLEGABLE DE ALARMAS: todas las alarmas en pie, tomadas o no, la que vence primero arriba.
   Cada una se toma o se suelta ahí mismo. La del Asistente en la puerta se atiende ahí mismo; las
   demás se abren con un clic en Guardias, con su turno de guardia abierto. El color del plazo va
   sólo en el borde del renglón. */
export function ListaDeAlarmas({ ahora, onAtender, onCerrar }) {
  const { t, locale } = useLocale();
  const tb = t.barra_superior;
  const { usuario } = useAuth();
  const { enPie, estado, escalada, tomaDe, tomas, recargar } = useAlarmasQueSuenan();

  const alarmas = useMemo(
    () =>
      ordenarPorPlazo(
        enPie.map((alarma) => {
          const toma = alarma.seToma ? tomaDe(alarma.tipo, alarma.id, ahora) : null;
          return { ...alarma, toma, plazo: plazoDeLaAlarma(alarma, { escalada, toma, ahora, regla: tomas.regla }) };
        }),
      ),
    [enPie, tomaDe, escalada, ahora, tomas.regla],
  );

  const vacio = (
    <EstadoDeLaLista
      estado={alarmas.length > 0 ? 'listo' : estado}
      vacia={alarmas.length === 0}
      textoVacio={tb.sin_alarmas}
      onReintentar={recargar}
    />
  );
  if (alarmas.length === 0) return vacio;

  const soltar = async (toma) => {
    try {
      await tomas.soltar(toma);
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <ul className="barra-sup-lista">
      {alarmas.map((a) => {
        const ocupado = tomas.trabajando === a.id;
        const mia = a.toma && a.toma.tomada_por === usuario?.id;
        return (
          <li key={`${a.tipo}:${a.id}`} className={`barra-sup-alarma barra-sup-tono-${a.plazo.tono}`}>
            <div className="barra-sup-alarma-texto">
              <strong>{nombreDeLaAlarma(a.tipo, t)}</strong>
              {a.tipo === PERSONA_EN_LA_PUERTA && a.pedido?.asistente && <span>{a.pedido.asistente}</span>}
              <small>
                {con(tb.desde_las, { hora: horaDelMomento(a.desde, locale) || '—' })} · {textoDelPlazo(a.plazo, t)}
              </small>
              {a.toma && !mia && (
                <small>{con(tb.la_esta_atendiendo, { nombre: a.toma.tomada_por_nombre || '—' })}</small>
              )}
            </div>
            <div className="barra-sup-alarma-acciones">
              {a.seToma && !a.toma && (
                <Button variant="secondary" disabled={ocupado} onClick={() => tomas.tomar(a.tipo, a.id, usuario?.id)}>
                  {tb.la_tomo_yo}
                </Button>
              )}
              {mia && (
                <Button variant="secondary" disabled={ocupado} onClick={() => soltar(a.toma)}>
                  {tb.ya_no_la_atiendo}
                </Button>
              )}
              {a.tipo === PERSONA_EN_LA_PUERTA ? (
                <Button onClick={() => onAtender(a.pedido)}>{tb.atender}</Button>
              ) : (
                <Link className="btn btn-primary" to={destinoDeLaAlarma(a)} onClick={onCerrar}>
                  {tb.abrir}
                </Link>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
