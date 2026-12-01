import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { useVistaRecordada } from '../../hooks/useVistaRecordada';
import { claseBadge } from '../../lib/tonos';
import { fechaVisible } from '../../lib/fechaVisible';
import { propsDeFilaQueAbre } from '../../lib/filaQueAbre';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { FILTRO_INICIAL, FILTROS, filtrarPorEstado } from './estadosDeLaDocumentacion';

/**
 * La tabla de documentación a regularizar, con su filtro. Cada renglón abre la ficha del Asistente.
 * La usan la página propia y el Padrón, con los datos de `useDocumentacionARegularizar`.
 *
 * @param datos  lo que devuelve `useDocumentacionARegularizar`.
 * @param conTitulo  el título dentro de la tarjeta, para cuando no está en la cabecera de la página.
 */
export function DocumentacionARegularizar({ datos, conTitulo = false }) {
  const { t, locale } = useLocale();
  const navigate = useNavigate();
  const { filas, estado, error, recargar } = datos;
  // Abre filtrada a vencidos y por vencer: ese es el valor de arranque, y dejarlo así no cuenta
  // como filtro puesto.
  const { f, set, limpiar, hayFiltros } = useVistaRecordada('documentacion_a_regularizar', { filtro: FILTRO_INICIAL });
  const filasFiltradas = useMemo(() => filtrarPorEstado(filas, f.filtro), [filas, f.filtro]);
  const td = t.documentacion;

  return (
    <section className="panel-tarjeta">
      <div className="panel-tarjeta-titulo">
        {conTitulo ? <h2>{td.titulo}</h2> : <span />}
        {estado === 'listo' && <span className="badge badge-neutro">{filasFiltradas.length}</span>}
      </div>
      <div className="panel-filtros">
        <select value={f.filtro} onChange={(e) => set('filtro', e.target.value)} aria-label={t.comun.filtro_estado}>
          {FILTROS.map((filtro) => (
            <option key={filtro} value={filtro}>
              {filtro === 'todos'
                ? t.comun.todos
                : filtro === FILTRO_INICIAL
                  ? td.filtro_vencido_o_por_vencer
                  : td[`estado_${filtro}`]}
            </option>
          ))}
        </select>
      </div>

      <EstadoLista
        estado={estado}
        error={error}
        vacio={estado === 'listo' && filasFiltradas.length === 0}
        recargar={recargar}
        filtrado={hayFiltros}
        onLimpiarFiltros={limpiar}
        mensajeVacio={td.vacio}
      >
        <table className="panel-tabla">
          <thead>
            <tr>
              <th>{td.col_asistente}</th>
              <th>{td.col_documento}</th>
              <th>{td.col_vencimiento}</th>
              <th>{td.col_estado}</th>
            </tr>
          </thead>
          <tbody>
            {filasFiltradas.map((d) => (
              <tr key={d.id} {...propsDeFilaQueAbre(() => navigate(`/asistentes/${d.asistente_id}`))}>
                <td><b>{d.asistente_nombre}</b></td>
                <td>{d.tipo_nombre}</td>
                <td>{fechaVisible(d.fecha_vencimiento, locale)}</td>
                <td>
                  <span className={claseBadge(d.estado_documento)}>{td[`estado_${d.estado_documento}`]}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </EstadoLista>
    </section>
  );
}
