import { useLocale } from '../../i18n/LocaleContext';
import { claseBadge, claseBadgeTono, TONO } from '../../lib/tonos';
import { nombreTipo } from '../../lib/tiposAsistente';
import { MODALIDAD, modalidadesDelAsistente } from '../../lib/modalidades';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { Button } from '../../components/ui/Button';
import './padron.css';

export const ESTADOS_DEL_ASISTENTE = ['activo', 'inactivo', 'cesado'];

// El cartel de cada modalidad: la directa en verde y la de Match en violeta, como en la maqueta.
const CLASE_MODALIDAD = {
  [MODALIDAD.DIRECTA]: claseBadgeTono(TONO.EXITO),
  [MODALIDAD.INTERMEDIACION]: 'badge listado-badge-violeta',
};

/**
 * La lista del Padrón, a la izquierda: los filtros arriba y un renglón por Asistente.
 *
 * @param carga  `{ estado, error, recargar }` de la consulta del Padrón.
 * @param filas  los Asistentes ya filtrados.
 * @param totalSinFiltrar  cuántos hay antes de filtrar, para distinguir «no hay» de «el filtro los tapó».
 * @param filtros  `{ f, set, limpiar, hayFiltros }` de `useFiltros`.
 * @param vista  `{ veDesactivados, valor, cambiar }`: activos o desactivados, sólo para la administración.
 * @param catalogos  `{ tipos, tiposPorId, lugares }` para los desplegables y los nombres.
 * @param seleccionadoId  el Asistente abierto a la derecha.
 * @param documentacionPorAsistente  Map id → peor estado de su documentación.
 * @param onAbrir  qué hace un renglón al tocarlo, o null si ese renglón no abre.
 * @param accionVacio  el botón de alta cuando el Padrón está vacío.
 */
export function ListaDelPadron({
  carga,
  filas,
  totalSinFiltrar,
  filtros,
  vista,
  catalogos,
  esAdmin,
  seleccionadoId,
  documentacionPorAsistente,
  onAbrir,
  accionVacio,
}) {
  const { t } = useLocale();
  const { f, set, limpiar, hayFiltros } = filtros;
  const desactivados = vista.veDesactivados && vista.valor === 'desactivados';

  return (
    <section className="panel-tarjeta molde-lista padron-lista">
      <div className="panel-filtros padron-filtros">
        {vista.veDesactivados && (
          <select value={vista.valor} onChange={(e) => vista.cambiar(e.target.value)} aria-label={t.usuarios_panel.filtro_cuentas}>
            <option value="activos">{t.asistentes.cuenta.activos}</option>
            <option value="desactivados">{t.asistentes.cuenta.desactivados}</option>
          </select>
        )}
        <input
          type="text"
          placeholder={t.asistentes.buscar}
          aria-label={t.asistentes.buscar}
          value={f.busqueda}
          onChange={(e) => set('busqueda', e.target.value)}
        />
        <select value={f.estado} onChange={(e) => set('estado', e.target.value)} aria-label={t.comun.filtro_estado}>
          <option value="">{t.comun.todos}</option>
          {ESTADOS_DEL_ASISTENTE.map((e) => (
            <option key={e} value={e}>{t.asistentes[`estado_${e}`]}</option>
          ))}
        </select>
        <select value={f.tipo} onChange={(e) => set('tipo', e.target.value)} aria-label={t.comun.filtro_tipo}>
          <option value="">{t.asistentes.filtro_tipo_todos}</option>
          {catalogos.tipos.map((tipo) => (
            <option key={tipo.id} value={tipo.id}>{nombreTipo(tipo, t)}</option>
          ))}
        </select>
        {/* Aparece sólo si hay algo que filtrar: una sola opción no es una pregunta. */}
        {catalogos.lugares.length > 1 && (
          <select value={f.zona} onChange={(e) => set('zona', e.target.value)} aria-label={t.asistentes.col_zonas}>
            <option value="">{t.asistentes.filtro_zona_todas}</option>
            {catalogos.lugares.map((lugar) => (
              <option key={lugar.id} value={lugar.id}>{lugar.nombre}</option>
            ))}
          </select>
        )}
      </div>

      <EstadoLista
        estado={carga.estado}
        error={carga.error}
        vacio={carga.estado === 'listo' && filas.length === 0}
        recargar={carga.recargar}
        filtrado={hayFiltros}
        onLimpiarFiltros={limpiar}
        mensajeVacio={
          totalSinFiltrar === 0 ? (desactivados ? t.asistentes.cuenta.sin_desactivados : t.asistentes.vacio_texto) : undefined
        }
        accionVacio={totalSinFiltrar === 0 && !desactivados ? accionVacio : undefined}
      >
        <nav className="padron-renglones" aria-label={t.asistentes.titulo}>
          {filas.map((a) => {
            const abrir = onAbrir(a);
            const modalidades = esAdmin ? modalidadesDelAsistente(a) : [];
            const documentacion = documentacionPorAsistente?.get(a.id);
            const seleccionado = a.id === seleccionadoId;
            const tipo = a.tipo_asistente_id
              ? nombreTipo(catalogos.tiposPorId.get(a.tipo_asistente_id), t)
              : t.asistentes.tipo_sin_asignar;
            return (
              <button
                key={a.id}
                type="button"
                className={`molde-renglon padron-renglon ${seleccionado ? 'molde-renglon-activo' : ''}`}
                aria-current={seleccionado ? 'true' : undefined}
                disabled={!abrir}
                onClick={abrir ?? undefined}
              >
                <b>
                  <span>{a.nombre}</span>
                  {documentacion && (
                    <span
                      className={`padron-punto padron-punto-${documentacion}`}
                      title={t.documentacion[`estado_${documentacion}`]}
                      aria-label={t.documentacion[`estado_${documentacion}`]}
                      role="img"
                    />
                  )}
                </b>
                <span className="panel-mini">
                  {[a.numero_legajo, tipo].filter(Boolean).join(' · ')}
                </span>
                <span className="padron-renglon-carteles">
                  <span className={claseBadge(a.estado)}>{t.asistentes[`estado_${a.estado}`]}</span>
                  {modalidades.map((m) => (
                    <span key={m} className={CLASE_MODALIDAD[m] ?? claseBadgeTono(TONO.NEUTRO)}>
                      {t.modalidades[m] ?? m}
                    </span>
                  ))}
                </span>
              </button>
            );
          })}
        </nav>
      </EstadoLista>
    </section>
  );
}

/** El botón de alta, igual arriba y en el Padrón vacío. */
export function BotonIncorporar({ onClick, disabled }) {
  const { t } = useLocale();
  return <Button onClick={onClick} disabled={disabled}>{t.asistentes.listado.incorporar}</Button>;
}
