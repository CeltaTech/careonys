import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useLocale } from '../i18n/LocaleContext';
import { useSupabaseTable } from '../hooks/useSupabaseTable';
import { usePrestadoraActual } from '../hooks/usePrestadoraActual';
import { useFiltros } from '../hooks/useFiltros';
import { useZonasCobertura } from '../hooks/useZonasCobertura';
import { useListaDeOpciones } from '../hooks/useListaDeOpciones';
import { useEspecialidades } from '../hooks/useEspecialidades';
import { useEstadosDePostulacion } from '../hooks/useEstadosDePostulacion';
import { EstadoLista } from '../components/layout/EstadoLista';
import { Cabecera } from '../components/ui/Cabecera';
import { MapaDelPadron } from '../components/mapa/MapaDelPadron';
import { usePadronEnElMapa } from '../hooks/usePadronEnElMapa';
import { FiltroDeCatalogo } from '../components/layout/FiltroDeCatalogo';
import { PostulacionDetalle } from './PostulacionDetalle';
import { nombresDe } from '../lib/postulacionCodigos';
import { nombreCompleto } from '../lib/nombreDelPostulante';
import { totalesDePostulaciones } from '../lib/totalesDePostulaciones';
import { filtrarPostulaciones } from '../lib/filtrarPostulaciones';
import { RESOLUCION, resolverSenalado, sinParametro } from '../lib/senaladoEnLaDireccion';
import { formatearImporte } from '../lib/dinero';
import { tonoDeEstado } from '../lib/tonos';
import { propsDeFilaQueAbre } from '../lib/filaQueAbre';
import '../styles/molde-paginas.css';
import './tarjetas.css';
import './postulaciones.css';

const TIPOS_DE_SERVICIO = ['con_retiro', 'sin_retiro'];

const FILTROS_INICIALES = {
  busqueda: '',
  estado: '',
  especialidad: '',
  zona: '',
  disponibilidad: '',
  situacion_fiscal: '',
  urgencias: '',
  tipo_servicio: '',
  honorario_desde: '',
  honorario_hasta: '',
  distancia_desde: '',
};

// La inicial del nombre y la del apellido.
function iniciales(p) {
  return [p.nombre, p.apellido]
    .map((parte) => String(parte ?? '').trim())
    .filter(Boolean)
    .map((parte) => parte[0].toUpperCase())
    .join('');
}

export function Postulaciones() {
  const { t, locale } = useLocale();
  const prestadoraId = usePrestadoraActual();
  const { filas, estado, error, recargar } = useSupabaseTable('postulaciones', {
    filtros: { prestadora_id: prestadoraId },
    requiere: [prestadoraId],
  });
  // Los cuatro estados de cada catálogo van al filtro que alimenta: quien filtra tiene que poder
  // distinguir «todavía no llegó» de «falló» de «esta Prestadora no tiene ninguna».
  const zonasDeCobertura = useZonasCobertura(prestadoraId);
  const zonas = zonasDeCobertura.filas;
  const laDisponibilidad = useListaDeOpciones('disponibilidad');
  const laSituacionFiscal = useListaDeOpciones('situacion_fiscal');
  // Las especialidades son las que cargó esta Prestadora: lo guardado es su identificador.
  const lasEspecialidades = useEspecialidades(prestadoraId);
  // Las columnas del tablero son los estados del catálogo, en el orden en que avanza la postulación.
  const losEstados = useEstadosDePostulacion();
  const claves = losEstados.claves;
  const { f, set, limpiar, hayFiltros } = useFiltros(FILTROS_INICIALES);
  const [seleccionada, setSeleccionada] = useState(null);
  const elMapa = usePadronEnElMapa();

  // Una postulación tocada en el Inicio llega señalada en la dirección y se abre sola. Después se
  // quita, para que cerrarla vuelva al tablero.
  const [parametros, setParametros] = useSearchParams();
  const senalada = parametros.get('postulacion');
  useEffect(() => {
    const { que, fila } = resolverSenalado({ id: senalada, estado, filas });
    if (que === RESOLUCION.ESPERAR) return;
    if (que === RESOLUCION.ABRIR) setSeleccionada(fila);
    setParametros((p) => sinParametro(p, 'postulacion'), { replace: true });
  }, [senalada, estado, filas, setParametros]);

  const filasFiltradas = useMemo(() => filtrarPostulaciones(filas, f), [filas, f]);

  // El total de cada columna se cuenta sobre todas las postulaciones traídas, para que con un
  // filtro puesto se vea cuántas quedaron afuera.
  const totales = useMemo(() => totalesDePostulaciones(filas, claves), [filas, claves]);

  const columnas = useMemo(
    () =>
      claves.filter((clave) => !f.estado || f.estado === clave).map((clave) => ({
        clave,
        filas: filasFiltradas.filter((p) => p.estado === clave),
      })),
    [filasFiltradas, f.estado, claves],
  );

  // La Postulación abierta ocupa la página entera en lugar del tablero.
  if (seleccionada) {
    return (
      <PostulacionDetalle
        postulacion={seleccionada}
        onClose={() => setSeleccionada(null)}
        onActualizada={() => {
          setSeleccionada(null);
          recargar();
        }}
      />
    );
  }

  function abrir(p) {
    setSeleccionada(p);
    window.scrollTo(0, 0);
  }

  return (
    <div>
      <Cabecera titulo={t.postulaciones.titulo_reclutamiento} />

      <div className="molde-pila">
        <div className="panel-filtros postulaciones-filtros">
          <input
            type="text"
            placeholder={t.comun.buscar}
            aria-label={t.comun.buscar}
            value={f.busqueda}
            onChange={(e) => set('busqueda', e.target.value)}
          />
          <FiltroDeCatalogo
            etiqueta={t.comun.filtro_estado}
            valor={f.estado}
            onCambiar={(v) => set('estado', v)}
            opciones={losEstados.estados.map((e) => ({ valor: e.clave, texto: e.texto }))}
            estado={losEstados.estado}
            error={losEstados.error}
            recargar={losEstados.recargar}
          />
          <FiltroDeCatalogo
            etiqueta={t.postulaciones.filtro_especialidad}
            valor={f.especialidad}
            onCambiar={(v) => set('especialidad', v)}
            opciones={lasEspecialidades.filas.map((e) => ({ valor: e.id, texto: e.nombre }))}
            estado={lasEspecialidades.estado}
            error={lasEspecialidades.error}
            recargar={lasEspecialidades.recargar}
          />
          <FiltroDeCatalogo
            etiqueta={t.postulaciones.filtro_zona}
            valor={f.zona}
            onCambiar={(v) => set('zona', v)}
            opciones={zonas.map((z) => ({ valor: z.id, texto: z.nombre }))}
            estado={zonasDeCobertura.estado}
            error={zonasDeCobertura.error}
            recargar={zonasDeCobertura.recargar}
          />
          <FiltroDeCatalogo
            etiqueta={t.postulaciones.filtro_disponibilidad}
            valor={f.disponibilidad}
            onCambiar={(v) => set('disponibilidad', v)}
            opciones={laDisponibilidad.opciones.map((o) => ({ valor: o.clave, texto: o.texto }))}
            estado={laDisponibilidad.estado}
            error={laDisponibilidad.error}
            recargar={laDisponibilidad.recargar}
          />
          <FiltroDeCatalogo
            etiqueta={t.postulaciones.filtro_situacion_fiscal}
            valor={f.situacion_fiscal}
            onCambiar={(v) => set('situacion_fiscal', v)}
            opciones={laSituacionFiscal.opciones.map((o) => ({ valor: o.clave, texto: o.texto }))}
            estado={laSituacionFiscal.estado}
            error={laSituacionFiscal.error}
            recargar={laSituacionFiscal.recargar}
          />
          <select value={f.urgencias} onChange={(e) => set('urgencias', e.target.value)} aria-label={t.postulaciones.filtro_urgencias}>
            <option value="">{t.postulaciones.filtro_urgencias}</option>
            <option value="si">{t.postulaciones.filtro_urgencias_si}</option>
          </select>
          <select value={f.tipo_servicio} onChange={(e) => set('tipo_servicio', e.target.value)} aria-label={t.postulaciones.filtro_tipo_servicio}>
            <option value="">{t.postulaciones.filtro_tipo_servicio}</option>
            {TIPOS_DE_SERVICIO.map((clave) => (
              <option key={clave} value={clave}>{t.postulaciones[`tipo_servicio_${clave}`]}</option>
            ))}
          </select>
          {/* El honorario y la distancia se escriben, no se eligen: son números que dependen de cada
              Prestadora y de cada zona. */}
          <input
            type="number"
            min="0"
            placeholder={t.postulaciones.filtro_honorario_desde}
            aria-label={t.postulaciones.filtro_honorario_desde}
            value={f.honorario_desde}
            onChange={(e) => set('honorario_desde', e.target.value)}
          />
          <input
            type="number"
            min="0"
            placeholder={t.postulaciones.filtro_honorario_hasta}
            aria-label={t.postulaciones.filtro_honorario_hasta}
            value={f.honorario_hasta}
            onChange={(e) => set('honorario_hasta', e.target.value)}
          />
          <input
            type="number"
            min="0"
            placeholder={t.postulaciones.filtro_distancia_desde}
            aria-label={t.postulaciones.filtro_distancia_desde}
            value={f.distancia_desde}
            onChange={(e) => set('distancia_desde', e.target.value)}
          />
        </div>

        {/* El tablero necesita las postulaciones y también el catálogo de estados, que son sus
            columnas: sin uno de los dos no hay nada que dibujar. */}
        <EstadoLista
          estado={estado === 'listo' ? losEstados.estado : estado}
          error={error ?? losEstados.error}
          vacio={estado === 'listo' && losEstados.estado === 'listo' && filasFiltradas.length === 0}
          recargar={estado === 'listo' ? losEstados.recargar : recargar}
          filtrado={hayFiltros}
          onLimpiarFiltros={limpiar}
        >
          <div className="postulaciones-tablero">
            {columnas.map((columna) => (
              <section
                key={columna.clave}
                className="postulaciones-columna"
                aria-label={losEstados.nombreDe(columna.clave)}
              >
                <div className="postulaciones-columna-cabeza">
                  <span className={`postulaciones-punto postulaciones-tono-${tonoDeEstado(columna.clave)}`} aria-hidden="true" />
                  <h2>{losEstados.nombreDe(columna.clave)}</h2>
                  <span className="postulaciones-cuenta">
                    {columna.filas.length}
                    {hayFiltros && columna.filas.length !== totales.porEstado[columna.clave] && (
                      <span className="postulaciones-cuenta-total"> / {totales.porEstado[columna.clave]}</span>
                    )}
                  </span>
                </div>
                <div className="postulaciones-tarjetas">
                  {columna.filas.map((p) => {
                    const fila = propsDeFilaQueAbre(() => abrir(p));
                    const especialidades = nombresDe(p.especialidades, lasEspecialidades.nombres);
                    return (
                      <div key={p.id} {...fila} className={`${fila.className} postulaciones-tarjeta`}>
                        <div className="postulaciones-tarjeta-persona">
                          <span className="postulaciones-iniciales" aria-hidden="true">{iniciales(p)}</span>
                          <div className="postulaciones-tarjeta-texto">
                            <b>{nombreCompleto(p)}</b>
                            {especialidades && <span className="panel-mini">{especialidades}</span>}
                          </div>
                        </div>
                        <div className="postulaciones-tarjeta-pie panel-mini">
                          <span>{new Date(p.creado_en).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                          {p.honorario_pretendido != null && (
                            <span>{formatearImporte(p.honorario_pretendido, p.moneda, locale)}</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </EstadoLista>

        {/* Dónde está repartida hoy la gente que ya trabaja en la Prestadora. */}
        <MapaDelPadron
          datos={elMapa.datos}
          estado={elMapa.estado}
          error={elMapa.error}
          recargar={elMapa.recargar}
        />
      </div>
    </div>
  );
}
