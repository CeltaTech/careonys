import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { con } from '../../lib/textos';
import { claseBadgeTono, TONO } from '../../lib/tonos';
import { ESTADOS_CRITICOS } from '../../lib/situacionOperativa';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { Cuando } from './Cuando';

/** Cuántos casos entran en el detalle. El resto está a un clic, en «Ver las N». */
const CASOS_A_LA_VISTA = 6;

function Detalle({ renglon, hoy, tx, onCerrar }) {
  const visibles = renglon.casos.slice(0, CASOS_A_LA_VISTA);
  return (
    <div className="inicio-detalle" id={`inicio-detalle-${renglon.id}`}>
      <div className="inicio-detalle-cabecera">
        <div>
          <h3>{tx[`renglon_${renglon.id}`]}</h3>
          <p>{tx[`subtitulo_${renglon.id}`]}</p>
        </div>
        <div className="inicio-detalle-acciones">
          {renglon.cantidad > 0 && (
            <Link className="panel-enlace" to={renglon.destino.a} state={renglon.destino.estado}>
              {con(tx.ver_las, { n: renglon.cantidad })}
            </Link>
          )}
          <button type="button" className="panel-enlace" onClick={onCerrar}>
            {tx.cerrar_detalle} ×
          </button>
        </div>
      </div>
      {visibles.length === 0 ? (
        <p className="inicio-mensaje" role="status">
          {tx.sin_casos}
        </p>
      ) : (
        <ul className="inicio-casos">
          {visibles.map((caso) => (
            <li key={caso.clave}>
              <Link className="inicio-caso" to={caso.a}>
                <span className="inicio-caso-cuando">
                  <Cuando momento={caso.momento} hoy={hoy} soloDia={caso.soloDia} />
                </span>
                <span className="inicio-caso-texto">
                  <span className="inicio-caso-titulo">
                    {[caso.titulo, ...(caso.pacientes ?? [])].filter(Boolean).join(' · ') || '—'}
                  </span>
                  {caso.detalle && <span className="inicio-caso-detalle">{caso.detalle}</span>}
                </span>
                <span className={claseBadgeTono(ESTADOS_CRITICOS.has(caso.estado) ? TONO.CRITICO : TONO.ATENCION)}>
                  {tx[`estado_${caso.estado}`] ?? caso.estado}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * «Requiere atención ahora»: un mosaico por renglón de la Situación operativa. El mosaico abre su
 * detalle debajo; el detalle lleva a cada caso y a la lista filtrada. Un mosaico lleva la línea
 * fina sólo cuando su renglón pasó el límite que fija la configuración.
 */
export function Tablero({ estado, error, recargar, renglones, hoy }) {
  const { t } = useLocale();
  const tx = t.inicio;
  const [abierto, setAbierto] = useState(null);
  const total = (renglones ?? []).reduce((s, r) => s + r.cantidad, 0);
  const renglonAbierto = (renglones ?? []).find((r) => r.id === abierto);

  return (
    <section className="inicio-bloque inicio-tablero" aria-labelledby="inicio-tablero-titulo">
      <div className="inicio-bloque-titulo">
        <h2 id="inicio-tablero-titulo">{tx.tablero_titulo}</h2>
        {estado === 'listo' && (
          <span className={claseBadgeTono(total > 0 ? TONO.CRITICO : TONO.NEUTRO)}>{total}</span>
        )}
      </div>
      <EstadoLista estado={estado} error={error} recargar={recargar} vacio={false}>
        <div className="inicio-mosaicos">
          {(renglones ?? []).map((r) => {
            const clases = ['inicio-mosaico'];
            if (r.marcado) clases.push('inicio-mosaico-marcado');
            if (r.id === abierto) clases.push('inicio-mosaico-activo');
            if (r.cantidad === 0) clases.push('inicio-mosaico-en-cero');
            return (
              <button
                key={r.id}
                type="button"
                className={clases.join(' ')}
                aria-expanded={r.id === abierto}
                aria-controls={r.id === abierto ? `inicio-detalle-${r.id}` : undefined}
                onClick={() => setAbierto((actual) => (actual === r.id ? null : r.id))}
              >
                <span className="inicio-mosaico-numero">{r.cantidad}</span>
                <span className="inicio-mosaico-titulo">{tx[`renglon_${r.id}`]}</span>
                {r.comparacion && (
                  <span className="inicio-mosaico-comparacion">
                    {con(tx.comparacion, { este: r.comparacion.este, anterior: r.comparacion.anterior })}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {renglonAbierto && <Detalle renglon={renglonAbierto} hoy={hoy} tx={tx} onCerrar={() => setAbierto(null)} />}
      </EstadoLista>
    </section>
  );
}
