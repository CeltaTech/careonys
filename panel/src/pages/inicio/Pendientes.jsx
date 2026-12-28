import { Link } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { con } from '../../lib/textos';
import { textoDelMotivoDelPedido } from '../../lib/textoDelMotivoDelPedido';
import { claseBadgeTono, TONO } from '../../lib/tonos';
import { GRUPO, TIPO_DE_PENDIENTE } from '../../lib/pendientesDeLaPersona';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { Cuando } from './Cuando';

/* El tono de la insignia de cada grupo: lo vencido es grave, lo de hoy pide atención, lo demás
   es dato. */
const TONO_DEL_GRUPO = {
  [GRUPO.VENCIDAS]: TONO.CRITICO,
  [GRUPO.HOY]: TONO.ATENCION,
  [GRUPO.MANANA]: TONO.NEUTRO,
  [GRUPO.MAS_ADELANTE]: TONO.NEUTRO,
};

/* Los pendientes que vencen por fecha muestran sólo el día; los que esperan desde un momento,
   el día y la hora. */
const SOLO_DIA = new Set([TIPO_DE_PENDIENTE.DOCUMENTO]);

function TextoDelTipo({ elemento, tx }) {
  if (elemento.tipo === TIPO_DE_PENDIENTE.DOCUMENTO_DE_CLIENTE) {
    return con(tx.tipo_documento_de_cliente, { n: elemento.cantidad ?? 0 });
  }
  if (elemento.tipo === TIPO_DE_PENDIENTE.PEDIDO && elemento.esSalida) return tx.tipo_pedido_salida;
  return tx[`tipo_${elemento.tipo}`] ?? elemento.tipo;
}

function Tarea({ elemento, hoy, tono, t }) {
  const tx = t.inicio;
  const detalle = elemento.detalle ?? textoDelMotivoDelPedido(elemento.motivo, t);
  return (
    <Link className="inicio-tarea" to={elemento.a} state={elemento.estado}>
      <div className="inicio-tarea-titulo">{elemento.titulo || <TextoDelTipo elemento={elemento} tx={tx} />}</div>
      {detalle && <div className="inicio-tarea-detalle">{detalle}</div>}
      <div className="inicio-tarea-pie">
        <span className={claseBadgeTono(tono)}>
          <TextoDelTipo elemento={elemento} tx={tx} />
        </span>
        <span className="inicio-tarea-cuando">
          <Cuando momento={elemento.momento ?? elemento.dia} hoy={hoy} soloDia={SOLO_DIA.has(elemento.tipo)} />
        </span>
      </div>
    </Link>
  );
}

/**
 * Lo que tiene que resolver la persona que entró, agrupado por cuándo vence. Cada tarea lleva a la
 * cosa abierta.
 */
export function Pendientes({ estado, error, recargar, grupos, hoy }) {
  const { t } = useLocale();
  const tx = t.inicio;
  const total = (grupos ?? []).reduce((s, g) => s + g.elementos.length, 0);

  return (
    <section className="inicio-bloque" aria-labelledby="inicio-pendientes-titulo">
      <div className="inicio-bloque-titulo">
        <h2 id="inicio-pendientes-titulo">{tx.pendientes_titulo}</h2>
        {estado === 'listo' && total > 0 && <span className={claseBadgeTono(TONO.NEUTRO)}>{total}</span>}
      </div>
      <EstadoLista
        estado={estado}
        error={error}
        recargar={recargar}
        vacio={estado === 'listo' && total === 0}
      >
        <div className="inicio-grupos">
          {(grupos ?? []).map((grupo) => (
            <div key={grupo.id} className={`inicio-grupo inicio-grupo-${grupo.id}`}>
              <div className="inicio-grupo-titulo">
                <h3>{tx[`grupo_${grupo.id}`]}</h3>
                <span className={claseBadgeTono(TONO_DEL_GRUPO[grupo.id])}>{grupo.elementos.length}</span>
              </div>
              <div className="inicio-tareas">
                {grupo.elementos.map((e) => (
                  <Tarea key={e.clave} elemento={e} hoy={hoy} tono={TONO_DEL_GRUPO[grupo.id]} t={t} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </EstadoLista>
    </section>
  );
}
