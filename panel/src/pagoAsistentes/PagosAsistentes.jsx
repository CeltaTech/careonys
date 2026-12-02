import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  CabeceraDeFacturacionYPagos,
  DetalleDeHoras,
  EstadoLista,
  FormField,
  claseBadge,
  esAdminOSuperior,
  fechaVisible,
  formatearHoras,
  formatearImporte,
  mensajeDeError,
  propsDeFilaQueAbre,
  propsDelRenglonQueActua,
  traducirValor,
  useAuth,
  useConfirmarDestructivo,
  useFiltros,
  useListaDeOpciones,
  useLocale,
  useModalAccesible,
  useMonedaActual,
  usePermisos,
  usePrestadoraActual,
} from './producto.js';
import { useEscalasLegales } from './useEscalasLegales.js';
import { llamarApiLiquidaciones } from './apiDeLaPieza.js';
import {
  ORIGENES,
  SIGNOS,
  UNIDADES,
  camposDelConcepto,
  conceptoParaGuardar,
  loQueFaltaDelConcepto,
} from './conceptosLiquidacion.js';
import { AvisoEscalasProvisorias } from './AvisoEscalasProvisorias.jsx';

/* Lo que la Prestadora le paga al Asistente, guardado.
   ==========================================================================

   LA CUENTA YA ESTÁ HECHA. La liquidación se calcula una sola vez, con el valor hora que el
   Legajo del Asistente tenga ESE día, queda escrita, y esta pantalla la lee. Hacer la cuenta en el momento,
   cada vez que se abre la pantalla, haría que corregir hoy el valor hora de alguien reescribiera
   lo que se le pagó en marzo, y no dejaría dónde anotar "este mes ya se pagó".

   POR QUÉ NO SE CALCULA NADA ACÁ. La liquidación es una foto: se saca con los valores del día
   y no se vuelve a calcular. Si el navegador rehiciera la cuenta para mostrarla, la foto
   dejaría de serlo — bastaría con abrir la pantalla un mes después para ver otro número. Por
   eso todo lo que se ve son datos guardados, y el único botón que produce algo se los pide al
   backend. Los importes tampoco se suman de nuevo para el total: el total también está guardado.

   LAS DOS SOLAPAS. "Liquidaciones" son los períodos de pago que cierran entre dos fechas: qué se le liquidó a cada uno y qué se pagó.
   "Conceptos" es el catálogo de sumas y restas de la Prestadora, que es lo que hace la cuenta
   distinta de una multiplicación. Van juntas porque una no se entiende sin la otra: cuando un
   número no cierra, lo primero que se mira es qué conceptos estaban activos.

   QUIÉN VE Y QUIÉN TOCA. Los importes son remuneraciones, o sea dato sensible (CLAUDE.md §6):
   se ven con el permiso `ver_pagos_asistente`, que la ruta ya exige. Generar, registrar un
   pago y administrar los conceptos es además de la administración de la Prestadora. Es la
   misma pareja de condiciones que las reglas de acceso de la base aplican a estas tablas, y
   por eso la pantalla no inventa una tercera: la refleja.

   LO QUE NO ES: un comprobante fiscal. El producto no emite facturas ni recibos con validez
   impositiva y no está previsto que lo haga (regla 14). Esto es una cuenta interna. */

const TABS = ['liquidaciones', 'conceptos'];

/**
 * El día de hoy y el primero del mes, en la hora del aparato.
 *
 * Son las dos fechas con que abre la pantalla: de entrada se ve lo que cerró en lo que va del
 * mes. Se arman con la hora local a propósito, porque en hora universal a la noche ya sería
 * mañana.
 */
function hoyEnTexto() {
  const ahora = new Date();
  const dosCifras = (n) => String(n).padStart(2, '0');
  return `${ahora.getFullYear()}-${dosCifras(ahora.getMonth() + 1)}-${dosCifras(ahora.getDate())}`;
}

function primeroDelMesEnTexto() {
  return `${hoyEnTexto().slice(0, 7)}-01`;
}

/**
 * Desde qué día hasta qué día va una liquidación, escrito para leer.
 *
 * Se muestra siempre, y no sólo cuando el período no es el mes: quien cobra por semana ve cinco
 * renglones suyos en el mismo mes, y sin el tramo no habría forma de saber cuál es cuál.
 *
 * La fecha se arma con la hora del aparato a propósito. `new Date('2026-08-01')` se entiende en
 * hora universal, y en un huso al oeste eso se muestra como el 31 de julio.
 */
function tramoDelPeriodo(liquidacion, locale) {
  const desde = liquidacion.periodo_desde ?? liquidacion.periodo;
  const hasta = liquidacion.periodo_hasta;
  if (!desde) return '—';
  const comoTexto = (dia) => new Date(`${dia}T00:00:00`).toLocaleDateString(locale);
  if (!hasta) return comoTexto(desde);
  return `${comoTexto(desde)} – ${comoTexto(hasta)}`;
}

/**
 * Qué se pagó en un renglón que no viene de un concepto: la base o las horas adicionales.
 *
 * El backend deja escrito en el detalle del renglón con qué columna del Legajo se pagó y, cuando
 * el renglón es de un turno de guardia, cuál. De ahí sale la descripción traducida:
 *   - el turno de guardia pagado por hora o por turno, «Turno de guardia», con su fecha al lado;
 *   - los renglones guardados antes de que hubiera uno por turno, que juntan varios, «Turnos de
 *     guardia»;
 *   - el pago por semana o por mes, el suyo.
 */
const COLUMNAS_POR_TURNO = new Set(['valor_hora', 'valor_turno_guardia']);

export function etiquetaDelRenglon(item, liquidacion, textos) {
  if (item.unidad !== 'base') return textos.horas_extra;
  const detalle = String(item.descripcion ?? '');
  const primera = detalle.split(' ')[0];
  const columna = primera.startsWith('valor_') ? primera : liquidacion.base_unidad;
  if (COLUMNAS_POR_TURNO.has(columna)) {
    return / turno_guardia \S+$/.test(detalle) ? textos.renglon_turno_guardia : textos.renglon_turnos_guardia;
  }
  return traducirValor(textos, `renglon_${columna}`);
}

/**
 * Un valor que a veces es plata y a veces no.
 *
 * Un porcentaje no lleva moneda —no es plata— y por eso no puede pasar por `formatearImporte`,
 * que sin moneda muestra el número pelado: "11" al lado de un importe se lee como once pesos.
 * Se escribe con el signo del idioma de quien mira, sin ponerlo a mano en ningún lado.
 *
 * Vive acá y no en `lib/dinero.js` porque `dinero.js` es un original con copias idénticas en
 * las dos aplicaciones (regla 12), y esto lo usa una sola pantalla: agregarlo allá obligaría a
 * mover la misma función a tres lugares para que la use uno.
 */
/**
 * Un importe que resta se muestra con signo menos: no hace falta una columna que lo diga.
 * El cero queda sin signo, porque "-$ 0,00" se lee como una deuda que no existe.
 */
export function conSigno(monto, signo) {
  if (monto === null || monto === undefined || monto === '') return monto;
  const numero = Number(monto);
  if (signo !== 'resta' || !Number.isFinite(numero) || numero === 0) return monto;
  return -Math.abs(numero);
}

function formatearValor(valor, unidad, moneda, locale) {
  if (valor === null || valor === undefined || valor === '') return '—';
  if (unidad === 'porcentaje') {
    return (Number(valor) / 100).toLocaleString(locale, { style: 'percent', maximumFractionDigits: 4 });
  }
  return formatearImporte(valor, moneda, locale);
}

export function PagosAsistentes() {
  const { t } = useLocale();
  const { usuario } = useAuth();
  const { puede, cargado } = usePermisos();
  const [tab, setTab] = useState('liquidaciones');

  const esAdmin = esAdminOSuperior(usuario?.rol);
  // El catálogo de conceptos es trabajo de la administración de punta a punta —no hay nada
  // para mirar sin poder tocarlo—, así que para el resto la solapa directamente no está.
  const tabsVisibles = esAdmin ? TABS : ['liquidaciones'];

  // La ruta ya exige el permiso antes de montar la pantalla. Esto es el segundo cerrojo: el
  // día que alguien mueva esta pantalla a otra ruta, los importes no quedan a la vista solos.
  if (cargado && !esAdmin && !puede('ver_pagos_asistente')) {
    return <Alert variant="error">{t.errores.sin_permiso}</Alert>;
  }

  return (
    <div>
      <CabeceraDeFacturacionYPagos />

      <section className="panel-tarjeta tarjeta-desplazable">
        {tabsVisibles.length > 1 && (
          <div className="panel-tabs">
            {tabsVisibles.map((tabId) => (
              <button
                key={tabId}
                type="button"
                className={`panel-tab ${tab === tabId ? 'panel-tab-activo' : ''}`}
                onClick={() => setTab(tabId)}
              >
                {t.pagos_asistentes.tabs[tabId]}
              </button>
            ))}
          </div>
        )}

        <div className="panel-tab-contenido">
          {tab === 'liquidaciones' && <LiquidacionesTab esAdmin={esAdmin} />}
          {tab === 'conceptos' && esAdmin && <ConceptosTab />}
        </div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------------------
// Solapa 1 — las liquidaciones de los períodos que cierran entre dos fechas
// ---------------------------------------------------------------------------------------

function LiquidacionesTab({ esAdmin }) {
  const { t, locale } = useLocale();
  const confirmarDestructivo = useConfirmarDestructivo();

  // Las dos fechas eligen qué períodos de pago se miran y se generan: los que cierran entre
  // ellas. Cada Asistente cobra con su propia frecuencia —por día, por semana, por quincena o
  // por mes—, y así un mismo tramo de fechas le da a cada uno sus períodos cerrados.
  const [desde, setDesde] = useState(primeroDelMesEnTexto());
  const [hasta, setHasta] = useState(hoyEnTexto());
  const tramoValido = Boolean(desde) && Boolean(hasta) && desde <= hasta;
  const [liquidaciones, setLiquidaciones] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [generando, setGenerando] = useState(false);
  const [resultado, setResultado] = useState(null);
  const [abiertaId, setAbiertaId] = useState(null);
  const [horasDeId, setHorasDeId] = useState(null);
  const { f, set, limpiar, hayFiltros } = useFiltros({ busqueda: '', estado: 'todos' });

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      if (!tramoValido) {
        setLiquidaciones([]);
        setEstado('listo');
        return;
      }
      const datos = await llamarApiLiquidaciones(`/?desde=${desde}&hasta=${hasta}`);
      setLiquidaciones(Array.isArray(datos) ? datos : []);
      setEstado('listo');
    } catch (e) {
      setError(mensajeDeError(e, t, 'liquidaciones'));
      setEstado('error');
    }
  }, [desde, hasta, tramoValido, t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  // Rehacer un período borra y vuelve a escribir lo que ya estaba, así que se pregunta antes
  // (regla 4). Lo que ya figura pagado no se toca, y eso lo garantiza el backend, no la advertencia.
  async function generar() {
    if (!(await confirmarDestructivo(t.pagos_asistentes.confirmar_generar))) return;
    setGenerando(true);
    setError(null);
    setResultado(null);
    try {
      setResultado(await llamarApiLiquidaciones('/generar', { method: 'POST', body: JSON.stringify({ periodo: { desde, hasta } }) }));
      await recargar();
    } catch (e) {
      setError(mensajeDeError(e, t, 'generar liquidaciones'));
    } finally {
      setGenerando(false);
    }
  }

  const filtradas = useMemo(() => {
    const buscado = f.busqueda.trim().toLowerCase();
    return liquidaciones.filter((l) => {
      if (f.estado !== 'todos' && l.estado !== f.estado) return false;
      if (!buscado) return true;
      return (l.asistente_nombre ?? '').toLowerCase().includes(buscado);
    });
  }, [liquidaciones, f]);

  return (
    <div>
      <div className="panel-tarjeta-titulo">
        <h2>{t.pagos_asistentes.tabs.liquidaciones}</h2>
        {esAdmin && (
          <Button onClick={generar} disabled={generando || estado === 'cargando' || !tramoValido}>
            {generando ? t.pagos_asistentes.generando : t.pagos_asistentes.generar}
          </Button>
        )}
      </div>
      {estado !== 'error' && error && <Alert variant="error">{error}</Alert>}
      {resultado && (
        <ResultadoGeneracion
          resultado={resultado}
          esAdmin={esAdmin}
          onTipoDeCambio={async (nuevo) => {
            setResultado(nuevo);
            await recargar();
          }}
        />
      )}

      <div className="panel-filtros">
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          {t.pagos_asistentes.filtro_desde}
          <input type="date" value={desde} max={hasta || undefined} onChange={(e) => setDesde(e.target.value)} />
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          {t.pagos_asistentes.filtro_hasta}
          <input type="date" value={hasta} min={desde || undefined} onChange={(e) => setHasta(e.target.value)} />
        </label>
        <input
          type="text"
          placeholder={t.pagos_asistentes.buscar}
          aria-label={t.pagos_asistentes.buscar}
          value={f.busqueda}
          onChange={(e) => set('busqueda', e.target.value)}
        />
        <select value={f.estado} onChange={(e) => set('estado', e.target.value)} aria-label={t.pagos_asistentes.col_estado}>
          <option value="todos">{t.pagos_asistentes.filtro_todos}</option>
          <option value="pendiente">{t.pagos_asistentes.estado_pendiente}</option>
          <option value="pagada">{t.pagos_asistentes.estado_pagada}</option>
        </select>
      </div>

      <EstadoLista
        estado={estado}
        error={error}
        vacio={estado === 'listo' && filtradas.length === 0}
        recargar={recargar}
        filtrado={hayFiltros}
        onLimpiarFiltros={limpiar}
        mensajeVacio={t.pagos_asistentes.vacio_texto}
      >
        <table className="panel-tabla">
          <thead>
            <tr>
              <th>{t.pagos_asistentes.col_asistente}</th>
              <th>{t.pagos_asistentes.col_tramo}</th>
              <th>{t.pagos_asistentes.col_relacion_laboral}</th>
              <th>{t.pagos_asistentes.col_horas}</th>
              <th>{t.pagos_asistentes.col_total}</th>
              <th>{t.pagos_asistentes.col_moneda}</th>
              <th>{t.pagos_asistentes.col_estado}</th>
            </tr>
          </thead>
          <tbody>
            {filtradas.map((l) => (
              <tr key={l.id} {...propsDeFilaQueAbre(() => setAbiertaId(l.id))}>
                <td>
                  <b>{l.asistente_nombre || '—'}</b>
                </td>
                <td>{tramoDelPeriodo(l, locale)}</td>
                <td>{l.relacion_laboral || '—'}</td>
                <td>
                  <button
                    type="button"
                    className="panel-enlace"
                    aria-label={`${t.pagos_asistentes.detalle_horas_ver}: ${l.asistente_nombre || ''}`}
                    onClick={() => setHorasDeId(l.id)}
                  >
                    {formatearHoras(l.horas, locale)}
                  </button>
                </td>
                <td>{formatearImporte(l.neto, l.moneda, locale)}</td>
                {/* La moneda va también en su propia columna, escrita como se guarda. El
                    símbolo del importe se repite entre países —el peso argentino y el uruguayo
                    usan el mismo— y ahí un total se lee mal sin decir nada raro (regla 14). */}
                <td>{l.moneda}</td>
                <td>
                  <span className={claseBadge(l.estado)}>{traducirValor(t.pagos_asistentes, `estado_${l.estado}`)}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </EstadoLista>

      {horasDeId && <HorasDeLaLiquidacion id={horasDeId} onCerrar={() => setHorasDeId(null)} />}

      {abiertaId && (
        <DetalleLiquidacion
          id={abiertaId}
          esAdmin={esAdmin}
          onCerrar={() => setAbiertaId(null)}
          onCambio={() => {
            setAbiertaId(null);
            recargar();
          }}
        />
      )}
    </div>
  );
}

/**
 * Qué pasó al generar.
 *
 * Un "listo" solo no sirve: lo que hace falta saber es a quién le quedó liquidación y a quién
 * no, y por qué. Las cuatro cosas que pueden haber quedado afuera se dicen con nombre y
 * apellido, porque cada una tiene un arreglo distinto —cargar el valor en el Legajo del Asistente, cargar la
 * escala— y sin el nombre hay que salir a buscarlo.
 */
function ResultadoGeneracion({ resultado, esAdmin, onTipoDeCambio }) {
  const { t, locale } = useLocale();
  const lista = (valor) => (Array.isArray(valor) ? valor : []);
  const conNombres = [
    { texto: t.pagos_asistentes.resultado_ya_pagadas, nombres: lista(resultado.omitidas_ya_pagadas) },
    { texto: t.pagos_asistentes.resultado_sin_dato_base, nombres: lista(resultado.sin_dato_base) },
    // El backend explica cada salteo en una línea que empieza con el nombre del concepto. Acá se
    // muestra el nombre y el porqué lo pone la frase traducida: la explicación del backend está
    // escrita en un solo idioma y nombra unidades internas, así que no se le pasa a nadie.
    {
      texto: t.pagos_asistentes.resultado_sin_escala,
      nombres: lista(resultado.sin_escala).map((detalle) => String(detalle).split(':')[0]),
    },
    { texto: t.pagos_asistentes.resultado_turnos_sin_marca, nombres: lista(resultado.turnos_sin_marca) },
  ];
  // Cada aviso de suplencia llega del backend como una frase entera, ya traducida, que nombra al
  // Asistente y el dato que falta. Por eso va una por renglón y no unida a las demás.
  const suplenciasSinAplicar = lista(resultado.suplencias_sin_aplicar);
  // Un resumen de pago en otra moneda queda pendiente aparte. Si la Prestadora decide un tipo de
  // cambio, se carga acá mismo y el período se vuelve a generar: el importe pasa convertido al
  // resumen de pago principal. Ninguno de los dos queda pagado por eso.
  const enOtraMoneda = lista(resultado.resumenes_en_otra_moneda);

  return (
    <Alert variant="info">
      <p>{t.pagos_asistentes.resultado_generadas.replace('{n}', String(resultado.generadas ?? 0))}</p>
      {Number(resultado.rehechas ?? 0) > 0 && (
        <p>{t.pagos_asistentes.resultado_rehechas.replace('{n}', String(resultado.rehechas))}</p>
      )}
      {conNombres.map(({ texto, nombres }) =>
        nombres.length === 0 ? null : (
          <p key={texto}>
            {texto.replace('{n}', String(nombres.length))} {nombres.join(' · ')}
          </p>
        )
      )}
      {suplenciasSinAplicar.length > 0 && (
        <>
          <p>
            {t.pagos_asistentes.resultado_suplencias_sin_aplicar.replace('{n}', String(suplenciasSinAplicar.length))}
          </p>
          <ul>
            {suplenciasSinAplicar.map((frase) => (
              <li key={frase}>{frase}</li>
            ))}
          </ul>
        </>
      )}
      {enOtraMoneda.length > 0 && (
        <>
          <p>{t.pagos_asistentes.resultado_otra_moneda.replace('{n}', String(enOtraMoneda.length))}</p>
          <ul>
            {enOtraMoneda.map((resumen) => (
              <li key={resumen.id}>
                {resumen.asistente_nombre || '—'} · {tramoDelPeriodo(resumen, locale)} ·{' '}
                {formatearImporte(resumen.neto, resumen.moneda, locale)}
                {esAdmin && resumen.moneda_del_resumen_principal && (
                  <CasilleroTipoDeCambio resumen={resumen} onGuardado={onTipoDeCambio} />
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </Alert>
  );
}

/**
 * El tipo de cambio de un resumen de pago en otra moneda.
 *
 * Un solo casillero, que se guarda al apretar Enter o al salir de él. Vacío, no se manda nada y
 * el resumen de pago en la otra moneda sigue aparte. Guardado, el backend convierte el importe,
 * lo suma al resumen de pago principal y devuelve cómo quedó el período.
 */
function CasilleroTipoDeCambio({ resumen, onGuardado }) {
  const { t } = useLocale();
  const [valor, setValor] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);

  async function guardar() {
    const numero = Number(String(valor).replace(',', '.'));
    if (guardando || String(valor).trim() === '') return;
    if (!Number.isFinite(numero) || numero <= 0) {
      setError(t.pagos_asistentes.tipo_de_cambio_invalido);
      return;
    }
    setGuardando(true);
    setError(null);
    try {
      const nuevo = await llamarApiLiquidaciones(`/${resumen.id}/tipo-de-cambio`, {
        method: 'POST',
        body: JSON.stringify({ tipo_de_cambio: numero }),
      });
      await onGuardado(nuevo);
    } catch (e) {
      setError(mensajeDeError(e, t, 'tipo de cambio'));
      setGuardando(false);
    }
  }

  return (
    <FormField
      label={t.pagos_asistentes.tipo_de_cambio}
      name={`tipo_de_cambio_${resumen.id}`}
      type="number"
      inputMode="decimal"
      step="any"
      min="0"
      value={valor}
      disabled={guardando}
      unidad={t.pagos_asistentes.tipo_de_cambio_unidad
        .replace('{destino}', resumen.moneda_del_resumen_principal)
        .replace('{origen}', resumen.moneda)}
      error={error}
      onChange={(e) => {
        setValor(e.target.value);
        setError(null);
      }}
      onBlur={guardar}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          guardar();
        }
      }}
    />
  );
}

/**
 * Las horas de una liquidación, abiertas desde la columna de horas del listado.
 *
 * Se piden a la liquidación guardada, que trae el detalle tal como se escribió al generarla.
 */
function HorasDeLaLiquidacion({ id, onCerrar }) {
  const modal = useModalAccesible(onCerrar);
  const { t, locale } = useLocale();
  const [liquidacion, setLiquidacion] = useState(null);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      setLiquidacion(await llamarApiLiquidaciones(`/${id}`));
      setEstado('listo');
    } catch (e) {
      setError(mensajeDeError(e, t, 'detalle de horas'));
      setEstado('error');
    }
  }, [id, t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  return (
    <div className="panel-modal-fondo" onClick={onCerrar}>
      <div className="panel-modal" onClick={(e) => e.stopPropagation()} {...modal.props}>
        <h2 id={modal.idTitulo}>{t.pagos_asistentes.detalle_horas_titulo}</h2>
        <EstadoLista estado={estado} error={error} vacio={false} recargar={recargar}>
          {liquidacion && (
            <>
              <dl className="panel-detalle-lista">
                <dt>{t.pagos_asistentes.col_asistente}</dt>
                <dd>{liquidacion.asistente?.nombre || '—'}</dd>
                <dt>{t.pagos_asistentes.col_tramo}</dt>
                <dd>{tramoDelPeriodo(liquidacion, locale)}</dd>
                <dt>{t.pagos_asistentes.col_horas}</dt>
                <dd>{formatearHoras(liquidacion.horas, locale)}</dd>
                <dt>{t.pagos_asistentes.horas_extra}</dt>
                <dd>{formatearHoras(liquidacion.horas_extra, locale)}</dd>
              </dl>
              <DetalleDeHoras detalle={liquidacion.detalle_horas} />
            </>
          )}
        </EstadoLista>
        <div className="panel-modal-acciones">
          <Button variant="secondary" onClick={onCerrar}>
            {t.comun.cerrar}
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * Una liquidación abierta: de dónde salió cada número y qué se hace con ella.
 *
 * Los renglones se muestran tal como se guardaron, con el nombre y el valor que tenía el
 * concepto ese día. El único renglón que no se muestra copiado es el de la base: el backend lo
 * guarda con el detalle de la cuenta para poder explicarlo años después, y la etiqueta que se
 * lee sale de `base_unidad`, que sí está en los tres idiomas.
 */
function DetalleLiquidacion({ id, esAdmin, onCerrar, onCambio }) {
  const modal = useModalAccesible(onCerrar);
  const { t, locale } = useLocale();
  const confirmarDestructivo = useConfirmarDestructivo();

  const [liquidacion, setLiquidacion] = useState(null);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  // Con qué se le pagó al Asistente sale de la base, de la lista `medios_de_pago_al_asistente`,
  // que no es la del cobro del Cliente: a una persona no se le paga con tarjeta ni con débito
  // automático. Antes era texto libre, y lo escrito a mano no se podía contar.
  const mediosDePago = useListaDeOpciones('medios_de_pago_al_asistente');
  const [pago, setPago] = useState({ fecha_pago: '', forma_pago: '', referencia_pago: '' });
  const [ocupado, setOcupado] = useState(false);
  const [verHoras, setVerHoras] = useState(false);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      setLiquidacion(await llamarApiLiquidaciones(`/${id}`));
      setEstado('listo');
    } catch (e) {
      setError(mensajeDeError(e, t, 'detalle de liquidación'));
      setEstado('error');
    }
  }, [id, t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  async function registrarPago() {
    setOcupado(true);
    setError(null);
    try {
      await llamarApiLiquidaciones(`/${id}/pagar`, { method: 'POST', body: JSON.stringify(pago) });
      onCambio();
    } catch (e) {
      setError(mensajeDeError(e, t, 'registrar pago'));
      setOcupado(false);
    }
  }

  async function borrar() {
    if (!(await confirmarDestructivo(t.pagos_asistentes.confirmar_borrar))) return;
    setOcupado(true);
    setError(null);
    try {
      await llamarApiLiquidaciones(`/${id}`, { method: 'DELETE' });
      onCambio();
    } catch (e) {
      setError(mensajeDeError(e, t, 'borrar liquidación'));
      setOcupado(false);
    }
  }

  const pendiente = liquidacion?.estado === 'pendiente';
  const items = liquidacion?.items ?? [];

  return (
    <div className="panel-modal-fondo" onClick={onCerrar}>
      <div className="panel-modal" onClick={(e) => e.stopPropagation()} {...modal.props}>
        <h2 id={modal.idTitulo}>{t.pagos_asistentes.detalle_titulo}</h2>
        {estado !== 'error' && error && <Alert variant="error">{error}</Alert>}

        <EstadoLista estado={estado} error={error} vacio={false} recargar={recargar}>
          {liquidacion && (
            <>
              <dl className="panel-detalle-lista">
                <dt>{t.pagos_asistentes.col_asistente}</dt>
                <dd>{liquidacion.asistente?.nombre || '—'}</dd>
                <dt>{t.pagos_asistentes.col_tramo}</dt>
                <dd>{tramoDelPeriodo(liquidacion, locale)}</dd>
                <dt>{t.pagos_asistentes.col_relacion_laboral}</dt>
                <dd>{liquidacion.relacion_laboral || '—'}</dd>
                <dt>{t.pagos_asistentes.detalle_base}</dt>
                <dd>
                  {formatearImporte(liquidacion.base_valor, liquidacion.moneda, locale)}{' '}
                  {traducirValor(t.pagos_asistentes, `base_${liquidacion.base_unidad}`)}
                </dd>
                <dt>{t.pagos_asistentes.col_horas}</dt>
                <dd>
                  <button
                    type="button"
                    className="panel-enlace"
                    aria-expanded={verHoras}
                    aria-label={t.pagos_asistentes.detalle_horas_ver}
                    onClick={() => setVerHoras((antes) => !antes)}
                  >
                    {formatearHoras(liquidacion.horas, locale)}
                  </button>
                </dd>
                <dt>{t.pagos_asistentes.col_turnos_guardia}</dt>
                <dd>{liquidacion.turnos_guardia_contados}</dd>
                <dt>{t.pagos_asistentes.horas_extra}</dt>
                <dd>{formatearHoras(liquidacion.horas_extra, locale)}</dd>
                <dt>{t.pagos_asistentes.col_estado}</dt>
                <dd>
                  <span className={claseBadge(liquidacion.estado)}>
                    {traducirValor(t.pagos_asistentes, `estado_${liquidacion.estado}`)}
                  </span>
                </dd>
              </dl>

              {verHoras && <DetalleDeHoras detalle={liquidacion.detalle_horas} />}

              {pendiente && esAdmin && liquidacion.moneda_del_resumen_principal && (
                <CasilleroTipoDeCambio resumen={liquidacion} onGuardado={onCambio} />
              )}

              {/* Horas anotadas que no se pagaron porque el Legajo del Asistente no tiene cargado cuánto vale
                  la hora extra. Sin esta advertencia, el recibo sale más chico de lo que corresponde y
                  nadie tiene por dónde enterarse. */}
              {liquidacion.horas_extra > 0 && liquidacion.valor_hora_extra === null && (
                <Alert variant="warning">{t.pagos_asistentes.horas_extra_sin_valor}</Alert>
              )}

              <table className="panel-tabla">
                <thead>
                  <tr>
                    <th>{t.pagos_asistentes.col_fecha}</th>
                    <th>{t.pagos_asistentes.col_descripcion}</th>
                    <th>{t.pagos_asistentes.col_importe}</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id}>
                      <td>{item.fecha ? fechaVisible(item.fecha, locale) : '—'}</td>
                      <td>
                        {item.unidad === 'base' || item.unidad === 'horas_extra'
                          ? etiquetaDelRenglon(item, liquidacion, t.pagos_asistentes)
                          : item.descripcion}
                        {item.tipo_de_cambio != null && item.moneda_original && (
                          <div className="panel-explicacion">
                            {t.pagos_asistentes.renglon_convertido
                              .replace('{importe}', formatearImporte(conSigno(item.importe_original, item.signo), item.moneda_original, locale))
                              .replace('{tipo}', Number(item.tipo_de_cambio).toLocaleString(locale, { maximumFractionDigits: 6 }))}
                          </div>
                        )}
                      </td>
                      <td>{formatearImporte(conSigno(item.monto, item.signo), item.moneda, locale)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={2}>
                      <strong>{t.pagos_asistentes.total_neto}</strong>
                    </td>
                    <td>
                      <strong>{formatearImporte(liquidacion.neto, liquidacion.moneda, locale)}</strong>
                    </td>
                  </tr>
                </tfoot>
              </table>

              {/* Una liquidación pagada es el registro de una plata que ya salió: se lee y no
                  se toca. Ni el formulario de pago ni el botón de borrar existen para ella. */}
              {!pendiente && (
                <p className="panel-explicacion">
                  {t.pagos_asistentes.pagada_el.replace('{fecha}', fechaVisible(liquidacion.fecha_pago, locale))}
                  {liquidacion.forma_pago
                    ? ` · ${t.pagos_asistentes.pagar_forma}: ${
                        mediosDePago.textos[liquidacion.forma_pago] ?? liquidacion.forma_pago
                      }`
                    : ''}
                  {liquidacion.referencia_pago
                    ? ` · ${t.pagos_asistentes.pagar_referencia}: ${liquidacion.referencia_pago}`
                    : ''}
                </p>
              )}

              {pendiente && esAdmin && (
                <div>
                  <h3>{t.pagos_asistentes.pagar_titulo}</h3>
                  <div className="molde-formgrid">
                    <FormField
                      label={t.pagos_asistentes.pagar_fecha}
                      name="liquidacion_fecha_pago"
                      type="date"
                      value={pago.fecha_pago}
                      onChange={(e) => setPago({ ...pago, fecha_pago: e.target.value })}
                      required
                    />
                    <FormField
                      label={t.pagos_asistentes.pagar_forma}
                      name="liquidacion_forma_pago"
                      type="select"
                      value={pago.forma_pago}
                      onChange={(e) => setPago({ ...pago, forma_pago: e.target.value })}
                    >
                      <option value="">{t.pagos_asistentes.pagar_forma_sin_elegir}</option>
                      {mediosDePago.opciones.map((opcion) => (
                        <option key={opcion.id} value={opcion.clave}>
                          {opcion.texto}
                        </option>
                      ))}
                    </FormField>
                    <FormField
                      label={t.pagos_asistentes.pagar_referencia}
                      name="liquidacion_referencia_pago"
                      value={pago.referencia_pago}
                      onChange={(e) => setPago({ ...pago, referencia_pago: e.target.value })}
                    />
                  </div>
                </div>
              )}
            </>
          )}
        </EstadoLista>

        <div className="panel-modal-acciones">
          <Button variant="secondary" onClick={onCerrar} disabled={ocupado}>
            {t.comun.cerrar}
          </Button>
          {pendiente && esAdmin && (
            <>
              <Button variant="secondary" onClick={borrar} disabled={ocupado}>
                {t.comun.borrar}
              </Button>
              {/* Sin fecha, "pagada" no dice nada: la fecha es la mitad del dato, y la base
                  tampoco la acepta sin ella. */}
              <Button onClick={registrarPago} disabled={ocupado || !pago.fecha_pago}>
                {ocupado ? t.comun.guardando : t.pagos_asistentes.pagar}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------
// Solapa 2 — el catálogo de conceptos de la Prestadora
// ---------------------------------------------------------------------------------------

function ConceptosTab() {
  const { t, locale } = useLocale();
  const confirmarDestructivo = useConfirmarDestructivo();

  const [conceptos, setConceptos] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [ocupadoId, setOcupadoId] = useState(null);
  const [editando, setEditando] = useState(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const datos = await llamarApiLiquidaciones('/conceptos');
      setConceptos(Array.isArray(datos) ? datos : []);
      setEstado('listo');
    } catch (e) {
      setError(mensajeDeError(e, t, 'conceptos de liquidación'));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  /* Un concepto no se borra nunca: dar de baja es dejarlo inactivo. Borrarlo dejaría a los
     renglones ya liquidados apuntando al vacío, y esos renglones son la explicación de un pago
     que ya se hizo. Reactivar no necesita advertencia; dar de baja sí, porque cambia lo que se va a
     liquidar de acá en adelante (regla 4). */
  async function alternarActivo(concepto) {
    if (concepto.activo && !(await confirmarDestructivo(t.pagos_asistentes.confirmar_baja))) return;
    setOcupadoId(concepto.id);
    setError(null);
    try {
      await llamarApiLiquidaciones(`/conceptos/${concepto.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ activo: !concepto.activo }),
      });
      await recargar();
    } catch (e) {
      setError(mensajeDeError(e, t, 'baja de concepto'));
    } finally {
      setOcupadoId(null);
    }
  }

  return (
    <div>
      <div className="panel-tarjeta-titulo">
        <h2>{t.pagos_asistentes.conceptos_titulo}</h2>
        <Button onClick={() => setEditando({})}>{t.pagos_asistentes.conceptos_nuevo}</Button>
      </div>
      {estado !== 'error' && error && <Alert variant="error">{error}</Alert>}

      <EstadoLista
        estado={estado}
        error={error}
        vacio={estado === 'listo' && conceptos.length === 0}
        recargar={recargar}
        mensajeVacio={t.pagos_asistentes.conceptos_vacio}
      >
        <table className="panel-tabla">
          <thead>
            <tr>
              <th>{t.pagos_asistentes.conceptos_col_nombre}</th>
              <th>{t.pagos_asistentes.col_signo}</th>
              <th>{t.pagos_asistentes.col_unidad}</th>
              <th>{t.pagos_asistentes.conceptos_col_valor}</th>
              <th>{t.pagos_asistentes.conceptos_col_activo}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {conceptos.map((c) => (
              <tr key={c.id} {...propsDelRenglonQueActua(ocupadoId === c.id ? null : () => setEditando(c))}>
                <td>
                  <b>{c.nombre}</b>
                </td>
                <td>{traducirValor(t.pagos_asistentes, `signo_${c.signo}`)}</td>
                <td>{traducirValor(t.pagos_asistentes, `unidad_${c.unidad}`)}</td>
                <td>
                  {c.origen_valor === 'escala_legal'
                    ? `${t.pagos_asistentes.origen_escala_legal} · ${c.escala_tipo}`
                    : formatearValor(c.valor, c.unidad, c.moneda, locale)}
                </td>
                <td>
                  <span className={claseBadge(c.activo ? 'activo' : 'inactivo')}>
                    {c.activo ? t.comun.si : t.comun.no}
                  </span>
                </td>
                <td>
                  <Button variant="secondary" onClick={() => alternarActivo(c)} disabled={ocupadoId === c.id}>
                    {c.activo ? t.pagos_asistentes.dar_de_baja : t.pagos_asistentes.reactivar}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </EstadoLista>

      {editando && (
        <ConceptoModal
          concepto={editando}
          onCerrar={() => setEditando(null)}
          onGuardado={() => {
            setEditando(null);
            recargar();
          }}
        />
      )}
    </div>
  );
}

/**
 * El alta y la edición de un concepto.
 *
 * Los campos que se ven cambian con lo que se va eligiendo, y esa decisión no está escrita acá:
 * la toma `conceptosLiquidacion.js`, que es la misma regla que tiene la base escrita como
 * restricción. La idea es que la combinación imposible —un porcentaje con moneda, una escala
 * legal con valor propio— no llegue a existir, en vez de que la rechacen después de completar
 * el formulario entero con un error que no dice cuál de los datos sobraba.
 */
function ConceptoModal({ concepto, onCerrar, onGuardado }) {
  const modal = useModalAccesible(onCerrar);
  const { t } = useLocale();
  const prestadoraId = usePrestadoraActual();
  const moneda = useMonedaActual();
  const { filas: escalas } = useEscalasLegales(prestadoraId);

  const [datos, setDatos] = useState({
    nombre: concepto.nombre ?? '',
    signo: concepto.signo ?? 'suma',
    unidad: concepto.unidad ?? 'monto_fijo_mensual',
    origen_valor: concepto.origen_valor ?? 'propio',
    valor: concepto.valor ?? '',
    escala_tipo: concepto.escala_tipo ?? '',
    orden: concepto.orden ?? 100,
  });
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);

  const cambiar = (campo, valor) => setDatos((previo) => ({ ...previo, [campo]: valor }));

  // La moneda no se elige: es la de la Prestadora, la misma en la que se liquida. Se muestra
  // igual, porque un valor sin moneda a la vista no se puede leer (regla 14).
  const paraGuardar = { ...datos, moneda };
  const campos = camposDelConcepto(datos);
  const falta = loQueFaltaDelConcepto(paraGuardar);

  // Un tipo de escala no se escribe a mano: se elige de las que CeltaTech tiene cargadas para
  // el país de la Prestadora. Escrito a mano, un error de tipeo hace un concepto que nunca va a
  // encontrar su escala y que se saltea en silencio todos los meses.
  const tiposDeEscala = useMemo(() => [...new Set(escalas.map((e) => e.tipo))].sort(), [escalas]);

  async function guardar() {
    setGuardando(true);
    setError(null);
    try {
      const cuerpo = JSON.stringify(conceptoParaGuardar(paraGuardar));
      if (concepto.id) await llamarApiLiquidaciones(`/conceptos/${concepto.id}`, { method: 'PATCH', body: cuerpo });
      else await llamarApiLiquidaciones('/conceptos', { method: 'POST', body: cuerpo });
      onGuardado();
    } catch (e) {
      setError(mensajeDeError(e, t, 'guardar concepto'));
      setGuardando(false);
    }
  }

  return (
    <div className="panel-modal-fondo" onClick={onCerrar}>
      <div className="panel-modal" onClick={(e) => e.stopPropagation()} {...modal.props}>
        <h2 id={modal.idTitulo}>{concepto.id ? t.comun.editar : t.pagos_asistentes.conceptos_nuevo}</h2>
        {error && <Alert variant="error">{error}</Alert>}

        <div className="molde-formgrid">
          <FormField
            label={t.pagos_asistentes.concepto_nombre}
            name="concepto_nombre"
            value={datos.nombre}
            onChange={(e) => cambiar('nombre', e.target.value)}
            required
          />

          <FormField
            label={t.pagos_asistentes.col_signo}
            name="concepto_signo"
            type="select"
            value={datos.signo}
            onChange={(e) => cambiar('signo', e.target.value)}
          >
            {SIGNOS.map((signo) => (
              <option key={signo} value={signo}>
                {traducirValor(t.pagos_asistentes, `signo_${signo}`)}
              </option>
            ))}
          </FormField>

          <FormField
            label={t.pagos_asistentes.col_unidad}
            name="concepto_unidad"
            type="select"
            value={datos.unidad}
            onChange={(e) => cambiar('unidad', e.target.value)}
          >
            {UNIDADES.map((unidad) => (
              <option key={unidad} value={unidad}>
                {traducirValor(t.pagos_asistentes, `unidad_${unidad}`)}
              </option>
            ))}
          </FormField>

          <FormField
            label={t.pagos_asistentes.concepto_origen}
            name="concepto_origen"
            type="select"
            value={datos.origen_valor}
            onChange={(e) => cambiar('origen_valor', e.target.value)}
          >
            {ORIGENES.map((origen) => (
              <option key={origen} value={origen}>
                {traducirValor(t.pagos_asistentes, `origen_${origen}`)}
              </option>
            ))}
          </FormField>

          {campos.valor && (
            <FormField
              label={t.pagos_asistentes.concepto_valor}
              name="concepto_valor"
              type="number"
              step="0.0001"
              value={datos.valor}
              onChange={(e) => cambiar('valor', e.target.value)}
              required
            />
          )}

          {campos.moneda && (
            <FormField
              label={t.pagos_asistentes.concepto_moneda}
              name="concepto_moneda"
              value={moneda ?? ''}
              readOnly
              disabled
            />
          )}

          {campos.escala_tipo && (
            <>
              <FormField
                label={t.pagos_asistentes.concepto_escala}
                name="concepto_escala"
                type="select"
                value={datos.escala_tipo}
                onChange={(e) => cambiar('escala_tipo', e.target.value)}
                required
              >
                <option value="">{t.comun.seleccionar}</option>
                {tiposDeEscala.map((tipo) => (
                  <option key={tipo} value={tipo}>
                    {tipo}
                  </option>
                ))}
              </FormField>
              {/* El concepto va a tomar su valor de una de estas escalas todos los meses: si
                  todavía son provisorias, se dice en el momento de elegirla y no después. */}
              <div className="molde-ancho">
                <AvisoEscalasProvisorias escalas={escalas} />
              </div>
            </>
          )}

          <FormField
            label={t.pagos_asistentes.concepto_orden}
            name="concepto_orden"
            type="number"
            value={datos.orden}
            onChange={(e) => cambiar('orden', e.target.value)}
          />
        </div>

        <div className="panel-modal-acciones">
          <Button variant="secondary" onClick={onCerrar} disabled={guardando}>
            {t.comun.cancelar}
          </Button>
          <Button onClick={guardar} disabled={guardando || falta.length > 0}>
            {guardando ? t.comun.guardando : t.comun.guardar}
          </Button>
        </div>
      </div>
    </div>
  );
}
