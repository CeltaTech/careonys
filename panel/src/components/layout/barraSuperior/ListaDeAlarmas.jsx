import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useLocale } from '../../../i18n/LocaleContext';
import { useAuth } from '../../../context/AuthContext';
import { useAlarmasQueSuenan } from '../../../context/AlarmasQueSuenanContext';
import { horaDelMomento } from '../../../lib/horarios';
import { con } from '../../../lib/textos';
import { plazoDeLaAlarma, ordenarPorPlazo } from '../../../lib/plazoDeLaAlarma';
import { PERSONA_EN_LA_PUERTA } from '../../../lib/sonidoDeAlarma';
import { EstadoDeLaLista } from './EstadoDeLaLista';
import { destinoDeLaAlarma } from './destinoDeLaAlarma';
import { nombreDeLaAlarma, textoDelPlazo } from './textosDeLaBarra';

/* EL DESPLEGABLE DE ALARMAS: todas las alarmas en pie, tomadas o no, la que vence primero arriba.
   El renglón entero se toca: la del Asistente en la puerta se atiende ahí mismo, y las demás se
   abren en Guardias con su turno de guardia a la vista. Tocarla la toma. El color del plazo va
   sólo en el borde del renglón. */
export function ListaDeAlarmas({ ahora, onAtender, onCerrar }) {
  const { t, locale } = useLocale();
  const tb = t.barra_superior;
  const { usuario } = useAuth();
  const { enPie, estado, escalada, situaciones, tomaDe, tomas, recargar } = useAlarmasQueSuenan();

  const alarmas = useMemo(
    () =>
      ordenarPorPlazo(
        enPie.map((alarma) => {
          const toma = alarma.seToma ? tomaDe(alarma.tipo, alarma.id, ahora) : null;
          return { ...alarma, toma, plazo: plazoDeLaAlarma(alarma, { escalada, situaciones, toma, ahora, regla: tomas.regla }) };
        }),
      ),
    [enPie, tomaDe, escalada, situaciones, ahora, tomas.regla],
  );

  const vacio = (
    <EstadoDeLaLista
      estado={alarmas.length > 0 ? 'listo' : estado}
      vacia={alarmas.length === 0}
      onReintentar={recargar}
    />
  );
  if (alarmas.length === 0) return vacio;

  // Tocar la alarma la abre y, si nadie la tenía, la toma a nombre de quien la tocó: los demás
  // dejan de recibir el aviso. No hay botones aparte para tomarla, soltarla ni abrirla.
  const alTocar = (a) => {
    if (a.seToma && !a.toma) tomas.tomarAlActuar(a.tipo, a.id);
    if (a.tipo === PERSONA_EN_LA_PUERTA) onAtender(a.pedido);
    else onCerrar?.();
  };

  return (
    <ul className="barra-sup-lista">
      {alarmas.map((a) => {
        const mia = a.toma && a.toma.tomada_por === usuario?.id;
        const texto = (
          <>
            <strong>{nombreDeLaAlarma(a.tipo, t, a.pedido)}</strong>
            {a.tipo === PERSONA_EN_LA_PUERTA && a.pedido?.asistente && <span>{a.pedido.asistente}</span>}
            <small>
              {con(tb.desde_las, { hora: horaDelMomento(a.desde, locale) || '—' })} · {textoDelPlazo(a.plazo, t)}
            </small>
            {a.toma && !mia && (
              <small>{con(tb.la_esta_atendiendo, { nombre: a.toma.tomada_por_nombre || '—' })}</small>
            )}
          </>
        );
        return (
          <li key={`${a.tipo}:${a.id}`} className={`barra-sup-alarma barra-sup-tono-${a.plazo.tono}`}>
            {a.tipo === PERSONA_EN_LA_PUERTA ? (
              <button type="button" className="barra-sup-alarma-texto barra-sup-alarma-abre" onClick={() => alTocar(a)}>
                {texto}
              </button>
            ) : (
              <Link className="barra-sup-alarma-texto barra-sup-alarma-abre" to={destinoDeLaAlarma(a)} onClick={() => alTocar(a)}>
                {texto}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}
