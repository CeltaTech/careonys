import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale } from '../i18n/LocaleContext';
import { CabeceraDeFacturacionYPagos } from './CabeceraDeFacturacionYPagos';
import { fechaVisible } from '../lib/fechaVisible';
import { traducirValor } from '../i18n/valores';
import { useConfirmarDestructivo } from '../context/ConfirmacionContext';
import { usePermisos } from '../context/PermisosContext';
import { llamarApiCobros } from '../lib/apiCobros';
import { claseBadge } from '../lib/tonos';
import { formatearImporte } from '../lib/dinero';
import { hoyISO } from '../lib/horarios';
import { primerDiaDelMesDe, ultimoDiaDelMesDe } from '../lib/frecuenciaDePago';
import { loQueEstaMalEnElCobro } from '../lib/cobrosDeCliente';
import {
  SENTIDOS_POSIBLES,
  loQueEstaMalEnLaCorreccion,
  loQueEstaMalEnLoFacturado,
} from '../lib/facturacionDeClientes';
import {
  COLUMNAS_QUE_VUELVEN,
  armarArchivo,
  leerArchivo,
} from '../lib/intercambioDeFacturacion';
import { Button } from '../components/ui/Button';
import { Alert } from '../components/ui/Alert';
import { FormField } from '../components/ui/FormField';
import { EstadoLista } from '../components/layout/EstadoLista';
import { mensajeDeError } from '../lib/errores';
import { useModalAccesible } from '../hooks/useModalAccesible';
import { useListaDeOpciones } from '../hooks/useListaDeOpciones';
import { AvisosBajaConDeuda } from './AvisosBajaConDeuda';
import './tarjetas.css';
import { propsDeFilaQueAbre } from '../lib/filaQueAbre';

/* Los saldos de los Clientes: lo facturado, lo que entró y lo que falta.
   ==========================================================================

   LA RESTA NO SE HACE ACÁ. Hasta la etapa anterior esta pantalla mostraba el monto facturado y
   un estado de dos valores que alguien marcaba a mano, así que un Cliente que había pagado la
   mitad se veía igual que una que no había pagado nada. Ahora el saldo sale de la vista
   `saldos_cliente` de la base, que es el único lugar donde vive esa cuenta (regla 12 de
   CLAUDE.md §7). El navegador la pide y la muestra; no la rehace, porque dos cuentas que pueden
   dar distinto es peor que una sola.

   Y SI LA COBRANZA LA LLEVA OTRO SOFTWARE, NO HAY NINGUNA RESTA QUE PEDIR. Con esa configuración
   el que sabe cuánto debe cada Cliente es ese software: esta pantalla muestra el estado de cuenta
   que él avisó —cuánto, en qué moneda, si está atrasada y desde cuándo—, tal como llegó, y lo que
   no informó queda vacío. No se completa con lo que este sistema tenga anotado y no se muestra al
   lado ningún número calculado acá, porque serían dos verdades para lo mismo.

   Y QUIÉN VE CUÁNTO DEBE CADA CLIENTE. Solamente quien tenga habilitada la acción
   `ver_estado_de_cuenta_cliente`, que de fábrica es la administración de la Prestadora. Sin ella
   esta pantalla no muestra saldos ni estados de cuenta ni el detalle de una factura, y tampoco
   los pide: lo que queda a la vista es mandar a facturar, que sí es trabajo de la coordinación.
   Esconder una tabla no protege nada por sí solo —el backend controla lo mismo en cada ruta—, pero
   mostrar un número que después el backend rechaza es peor todavía.

   POR QUÉ EL ESTADO YA NO SE MARCA A MANO. El botón de "marcar como cobrado" desapareció, y no
   por prolijidad: el estado ahora se deduce de la resta y de la fecha de vencimiento, y la base
   lo recalcula sola cada vez que entra o se anula un cobro. Un botón que escribiera el estado
   sería un dato que la base pisa al instante.

   POR DÓNDE PUEDE ENTRAR LA PLATA. Acá se anota lo que se cobró en el mostrador o por
   transferencia, pero no es la única puerta: el backend tiene una entrada para lotes que vienen de
   un archivo importado, del sistema contable de la Prestadora o de una pasarela. Por eso al lado
   de cada saldo se muestra de dónde salió el dato y de cuándo es: un número que puso otro
   sistema tiene que poder distinguirse de uno que cargó una persona.

   Y LA FACTURA TAMPOCO SE ARMA ACÁ. Qué renglones lleva la factura de un período —qué
   prestaciones corren ese mes— es un cálculo sobre plata, y vive en el backend, en
   `utils/facturaDelPeriodo.js`. La pantalla pide el período y la fecha de vencimiento, y muestra cuántas facturas salieron.

   QUIÉN EMITE EL COMPROBANTE Y QUÉ SE ANOTA ACÁ. El producto no emite comprobantes y no va a
   emitirlos: el comprobante lo emite el software de facturación de la Prestadora, con los
   impuestos y el formato de su país. Lo que sí hace esta pantalla es guardar lo que ese software
   informó —cuánto salió, cómo se llama el comprobante y qué número tiene— y medir la cobranza
   contra ese importe. Mientras no se anote nada, se reclama lo que se mandó a facturar.

   Y UNA FACTURA EMITIDA NO SE TOCA. Si salió de más o de menos, quien emitió emite otro
   comprobante por la diferencia y acá se anota como corrección, con su sentido, su monto y su
   motivo. El producto no interpreta cómo se llama ese comprobante: eso cambia de país en país.

   Y ESO MISMO SE PUEDE HACER DE A MUCHAS, CON UN ARCHIVO. Anotar factura por factura sirve
   cuando son pocas; con cien por mes no sirve. Por eso hay dos botones más: uno baja un archivo
   con todo lo que falta facturar del período, para dárselo al software de facturación, y el otro
   sube el archivo que ese software devuelve con lo que emitió. Lo que se anota es lo mismo que
   se anota a mano, por la misma puerta: la única diferencia es cuántas van juntas. Qué columnas
   lleva cada archivo está escrito una sola vez en `lib/intercambioDeFacturacion.js`, y sus
   títulos no se traducen, porque son la forma que el otro software tiene que leer y escribir.

   UNA FACTURA QUE YA TIENE COMPROBANTE NO SE PISA. Al subir el archivo se cuenta aparte y se
   avisa. Así volver a subir el mismo archivo no hace daño, y se respeta que lo emitido no
   cambia: lo que salió mal se arregla con una corrección, que tiene su propio camino.

   LO QUE NO HACE. No decide nada: que un Cliente deba plata no corta ningún Servicio. La
   pantalla avisa; lo demás lo resuelve una persona. */

/* El tramo con el que abre la pantalla: el mes en curso, del primero al último día. Con cobro
   mensual es lo mismo que elegía el casillero del mes; con otra frecuencia, en el tramo entran los
   períodos que empiezan entre esas dos fechas. */
function tramoDelMesActual() {
  const hoy = hoyISO();
  return { desde: primerDiaDelMesDe(hoy), hasta: ultimoDiaDelMesDe(hoy) };
}

/** Si las dos fechas están y en orden. Con un tramo al revés no se pide nada. */
function esTramoValido({ desde, hasta }) {
  return Boolean(desde && hasta && desde <= hasta);
}

/** El tramo como lo pide el backend, en la dirección. */
function tramoEnLaDireccion({ desde, hasta }) {
  return `desde=${encodeURIComponent(desde)}&hasta=${encodeURIComponent(hasta)}`;
}

/* Lo que la generación dejó aparte, además de lo que ya decía la frase de siempre. Sale sólo lo que
   pasó: un contador en cero no se nombra. */
const APARTE_DE_LA_GENERACION = [
  ['sinTerminar', 'sin_terminar'],
  ['turnosGuardiaSinAsignar', 'turnos_guardia_sin_asignar'],
  ['turnosGuardiaAmbiguos', 'turnos_guardia_ambiguos'],
  ['sinPrecio', 'sin_precio'],
  ['monedasMezcladas', 'monedas_mezcladas'],
];

/** De dónde salieron los cobros de un saldo, en palabras. */
function textoDeOrigenes(origenes, t) {
  if (!origenes || origenes.length === 0) return t.facturacion.nunca_cobrado;
  return origenes.map((o) => traducirValor(t.facturacion, `origen_${o}`)).join(', ');
}

/* Cómo se llama el comprobante que se emitió, con su número si lo tiene. El nombre lo puso quien
   emitió y acá se muestra tal cual: cambia de país en país y el producto no lo interpreta. */
function textoDeComprobante(saldo) {
  if (!saldo.comprobante_tipo) return '—';
  return saldo.comprobante_numero ? `${saldo.comprobante_tipo} ${saldo.comprobante_numero}` : saldo.comprobante_tipo;
}


/* Deja un texto en la carpeta de descargas de quien está mirando. Se hace acá y no en
   `intercambioDeFacturacion.js` porque ese archivo también corre en el backend, donde no hay
   navegador. */
function bajarComoArchivo(nombre, texto) {
  const direccion = URL.createObjectURL(new Blob([texto], { type: 'text/csv;charset=utf-8' }));
  const enlace = document.createElement('a');
  enlace.href = direccion;
  enlace.download = nombre;
  document.body.appendChild(enlace);
  enlace.click();
  document.body.removeChild(enlace);
  URL.revokeObjectURL(direccion);
}

export function Facturacion() {
  const { t, locale } = useLocale();
  const confirmarDestructivo = useConfirmarDestructivo();
  // Cuánto debe cada Cliente y si está atrasada lo ve solamente quien tenga habilitada esa
  // acción, que de fábrica es la administración. Quien no la tiene sigue pudiendo mandar a
  // facturar, que es lo otro que se hace en esta pantalla. El backend controla lo mismo: esconder
  // una tabla no protege nada por sí solo.
  const { puede, cargado: permisosCargados } = usePermisos();
  const veElEstadoDeCuenta = puede('ver_estado_de_cuenta_cliente');
  // Generar, bajar y subir lo facturado, y abrir el detalle de una factura, es de quien ve la
  // facturación. Quien sólo ve el estado de cuenta mira los saldos y nada más.
  const veLaFacturacion = puede('ver_facturacion_cliente');

  const [tramo, setTramo] = useState(tramoDelMesActual);
  const [vencimiento, setVencimiento] = useState('');
  const [saldos, setSaldos] = useState([]);
  // Si la Prestadora configuró que de la cobranza se ocupa otro software, esta pantalla no muestra
  // saldos ni genera reclamos: muestra las restricciones que ese software avisó. Arranca en
  // encendido porque es lo que hace la mayoría, y la respuesta lo corrige enseguida.
  const [sigue, setSigue] = useState(true);
  const [restricciones, setRestricciones] = useState([]);
  // Cómo está la cuenta de cada Cliente según el software que lleva la cobranza. Llega hecho y se
  // muestra tal cual: acá no se resta nada.
  const [estadosDeCuenta, setEstadosDeCuenta] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [generando, setGenerando] = useState(false);
  const [mensajeGeneracion, setMensajeGeneracion] = useState(null);
  const [detalleId, setDetalleId] = useState(null);
  // El ida y vuelta por archivo. El campo de archivo va escondido y lo abre el botón, para que
  // los tres botones de la fila se vean iguales.
  const [intercambiando, setIntercambiando] = useState(false);
  const [mensajeIntercambio, setMensajeIntercambio] = useState(null);
  // Qué renglones del archivo no se pudieron anotar y por qué. Se muestran con el número de
  // renglón del archivo, para que quien lo subió los encuentre sin contar.
  const [rechazos, setRechazos] = useState([]);
  const campoDeArchivo = useRef(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const { sigue_la_cobranza: sigueLaCobranza } = await llamarApiCobros('/configuracion');
      setSigue(sigueLaCobranza !== false);
      // Lo que no se va a mostrar tampoco se pide: pedirlo devolvería el rechazo del backend y la
      // pantalla mostraría un error donde en realidad no hay ninguno.
      if (sigueLaCobranza === false) {
        const avisadas = await llamarApiCobros('/restricciones');
        setRestricciones(avisadas);
        setEstadosDeCuenta(veElEstadoDeCuenta ? await llamarApiCobros('/estados-de-cuenta') : []);
      } else {
        setSaldos(
          veElEstadoDeCuenta && esTramoValido(tramo) ? await llamarApiCobros(`/saldos?${tramoEnLaDireccion(tramo)}`) : []
        );
      }
      setEstado('listo');
    } catch (e) {
      setError(mensajeDeError(e, t, 'saldos de clientes'));
      setEstado('error');
    }
  }, [tramo, t, veElEstadoDeCuenta]);

  // Se espera a saber qué tiene habilitado quien está mirando. Sin eso, la primera carga pediría
  // lo que todavía no sabe si puede ver.
  useEffect(() => {
    if (!permisosCargados) return;
    recargar();
  }, [recargar, permisosCargados]);

  // Un saldo sin fecha de vencimiento no se puede reclamar ni mostrar como vencido, y esa fecha
  // no la decide el sistema: sale del plazo acordado con cada Cliente, o se escribe acá para
  // toda la tanda y entonces pisa lo acordado. El Cliente que no tiene ninguna de las dos cosas
  // no se factura, y el mensaje dice cuántas quedaron así.
  async function handleGenerar() {
    const confirmado = await confirmarDestructivo(t.facturacion.confirmar_generar);
    if (!confirmado) return;

    setGenerando(true);
    setMensajeGeneracion(null);
    setError(null);

    try {
      const pedido = { desde: tramo.desde, hasta: tramo.hasta };
      if (vencimiento) pedido.fecha_vencimiento = vencimiento;
      const resultado = await llamarApiCobros('/facturas/generar', {
        method: 'POST',
        body: JSON.stringify(pedido),
      });
      const frases = [
        t.facturacion.resultado_generacion
          .replace('{generadas}', resultado.generadas)
          .replace('{sinPrestaciones}', resultado.sinPrestaciones)
          .replace('{sinVencimiento}', resultado.sinVencimiento),
        ...APARTE_DE_LA_GENERACION.filter(([campo]) => Number(resultado[campo]) > 0).map(([campo, clave]) =>
          t.facturacion.resultado_generacion_aparte[clave].replace('{cantidad}', resultado[campo])
        ),
      ];
      setMensajeGeneracion(frases.join(' '));
      recargar();
    } catch (e) {
      setError(mensajeDeError(e, t, 'generación de facturas'));
    } finally {
      setGenerando(false);
    }
  }

  /* Baja lo que falta facturar del período, en un archivo que abre cualquier planilla de cálculo.
     Va lo que todavía no tiene comprobante anotado: si una factura ya se facturó, no tiene por
     qué volver a salir. */
  async function handleBajarParaFacturar() {
    setIntercambiando(true);
    setMensajeIntercambio(null);
    setError(null);

    try {
      const filas = await llamarApiCobros(`/para-facturar?${tramoEnLaDireccion(tramo)}`);
      if (filas.length === 0) {
        setMensajeIntercambio(t.facturacion.exportar_vacio);
        return;
      }
      bajarComoArchivo(`para-facturar-${tramo.desde}_${tramo.hasta}.csv`, armarArchivo(filas));
      setMensajeIntercambio(filas.length === 1 ? t.facturacion.exportar_listo_uno : t.facturacion.exportar_listo.replace('{cantidad}', filas.length));
    } catch (e) {
      setError(mensajeDeError(e, t, 'archivo para facturar'));
    } finally {
      setIntercambiando(false);
    }
  }

  /* Sube el archivo que devolvió el software de facturación. El archivo se lee acá y al backend le
     van las filas ya separadas; quién se guarda y quién se rechaza lo decide el backend, que es el
     único que puede comprobar que cada factura sea de esta Prestadora. */
  async function handleSubirFacturado(evento) {
    const archivo = evento.target.files?.[0];
    evento.target.value = '';
    if (!archivo) return;

    setIntercambiando(true);
    setMensajeIntercambio(null);
    setRechazos([]);
    setError(null);

    try {
      const { columnas, filas } = leerArchivo(await archivo.text());
      const faltan = COLUMNAS_QUE_VUELVEN.filter(
        (c) => c !== 'fecha_vencimiento' && !columnas.includes(c)
      );
      if (faltan.length > 0) {
        setError(t.facturacion.importar_faltan_columnas.replace('{columnas}', faltan.join(', ')));
        return;
      }
      if (filas.length === 0) {
        setError(t.facturacion.importar_sin_filas);
        return;
      }

      const resultado = await llamarApiCobros('/facturado/importar', {
        method: 'POST',
        body: JSON.stringify({ filas }),
      });
      setMensajeIntercambio(
        t.facturacion.resultado_importacion
          .replace('{anotadas}', resultado.anotadas)
          .replace('{yaFacturadas}', resultado.ya_facturadas)
          .replace('{rechazadas}', resultado.rechazadas)
      );
      setRechazos(
        (resultado.resultados || [])
          .filter((r) => r.resultado === 'rechazado')
          .map((r) => ({ renglon: r.indice + 2, motivo: r.motivo }))
      );
      recargar();
    } catch (e) {
      setError(mensajeDeError(e, t, 'importación de lo facturado'));
    } finally {
      setIntercambiando(false);
    }
  }

  return (
    <div className="panel-grilla">
      <CabeceraDeFacturacionYPagos>
        {sigue && veLaFacturacion && (
          <Button onClick={handleGenerar} disabled={generando || !esTramoValido(tramo)}>
            {generando ? t.facturacion.generando : t.facturacion.generar}
          </Button>
        )}
      </CabeceraDeFacturacionYPagos>

      {error && estado !== 'error' && <Alert variant="error">{error}</Alert>}
      {mensajeGeneracion && <Alert variant="info">{mensajeGeneracion}</Alert>}

      {permisosCargados && veElEstadoDeCuenta && <AvisosBajaConDeuda />}

      {!sigue && (
        <>

          {veElEstadoDeCuenta && (
            <>
          <section className="panel-tarjeta">
          <h2 className="panel-tarjeta-titulo">{t.facturacion.estados_de_cuenta_titulo}</h2>
          <EstadoLista
            estado={estado}
            error={error}
            vacio={estado === 'listo' && estadosDeCuenta.length === 0}
            mensajeVacio={t.facturacion.estados_de_cuenta_vacio}
            recargar={recargar}
          >
            <div className="tarjeta-desplazable"><table className="panel-tabla">
              <thead>
                <tr>
                  <th>{t.facturacion.col_cliente}</th>
                  <th>{t.facturacion.col_saldo}</th>
                  <th>{t.facturacion.col_atrasado}</th>
                  <th>{t.facturacion.col_dias_de_atraso}</th>
                  <th>{t.facturacion.col_vencimiento_mas_antiguo}</th>
                  <th>{t.facturacion.col_fecha_del_estado}</th>
                  <th>{t.facturacion.col_informado}</th>
                </tr>
              </thead>
              <tbody>
                {estadosDeCuenta.map((e) => (
                  <tr key={e.cliente_id}>
                    <td>{e.cliente_nombre || '—'}</td>
                    <td>{formatearImporte(e.saldo, e.moneda, locale)}</td>
                    <td>{e.atrasado ? t.facturacion.atrasado_si : t.facturacion.atrasado_no}</td>
                    {/* Lo que no se informó queda vacío: no se deduce de ninguna otra fecha. */}
                    <td>{e.dias_de_atraso ?? '—'}</td>
                    <td>{fechaVisible(e.vencimiento_mas_antiguo, locale)}</td>
                    <td>{fechaVisible(e.fecha_del_estado, locale)}</td>
                    <td>{fechaVisible(e.informado_at, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </EstadoLista>
          </section>
            </>
          )}

          <section className="panel-tarjeta">
          <h2 className="panel-tarjeta-titulo">{t.facturacion.restricciones_titulo}</h2>
          <EstadoLista
            estado={estado}
            error={error}
            vacio={estado === 'listo' && restricciones.length === 0}
            mensajeVacio={t.facturacion.restricciones_vacio}
            recargar={recargar}
          >
            <div className="tarjeta-desplazable"><table className="panel-tabla">
              <thead>
                <tr>
                  <th>{t.facturacion.col_cliente}</th>
                  <th>{t.facturacion.col_motivo}</th>
                  <th>{t.facturacion.col_aviso_fecha}</th>
                </tr>
              </thead>
              <tbody>
                {restricciones.map((r) => (
                  <tr key={r.id}>
                    <td>{r.cliente_nombre || '—'}</td>
                    <td>{r.motivo || '—'}</td>
                    <td>{fechaVisible(r.created_at, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </EstadoLista>
          </section>
        </>
      )}

      {sigue && (
        <>
      <section className="panel-tarjeta">
      <div className="panel-filtros">
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          {t.facturacion.periodo_desde}
          <input
            type="date"
            value={tramo.desde}
            onChange={(e) => setTramo((anterior) => ({ ...anterior, desde: e.target.value }))}
          />
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          {t.facturacion.periodo_hasta}
          <input
            type="date"
            value={tramo.hasta}
            onChange={(e) => setTramo((anterior) => ({ ...anterior, hasta: e.target.value }))}
          />
        </label>
        {veLaFacturacion && (
          <>
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          {t.facturacion.col_vencimiento}
          <input type="date" value={vencimiento} onChange={(e) => setVencimiento(e.target.value)} />
        </label>
        <Button variant="secondary" onClick={handleBajarParaFacturar} disabled={intercambiando || !esTramoValido(tramo)}>
          {t.facturacion.exportar}
        </Button>
        <Button
          variant="secondary"
          onClick={() => campoDeArchivo.current?.click()}
          disabled={intercambiando}
        >
          {t.facturacion.importar}
        </Button>
        <input
          ref={campoDeArchivo}
          type="file"
          accept=".csv,.txt,text/csv,text/plain"
          onChange={handleSubirFacturado}
          style={{ display: 'none' }}
        />
          </>
        )}
      </div>
      {mensajeIntercambio && <Alert variant="info">{mensajeIntercambio}</Alert>}

      {rechazos.length > 0 && (
        <Alert variant="error">
          <strong>{t.facturacion.importar_rechazos_titulo}.</strong>{' '}
          {rechazos
            .map((r) =>
              t.facturacion.importar_rechazo
                .replace('{renglon}', r.renglon)
                .replace('{motivo}', traducirValor(t.facturacion, `motivo_${r.motivo}`))
            )
            .join(' ')}
        </Alert>
      )}
      </section>


      {veElEstadoDeCuenta && (
      <section className="panel-tarjeta">
      <h2 className="panel-tarjeta-titulo">{t.facturacion.titulo}</h2>
      <EstadoLista
        estado={estado}
        error={error}
        vacio={estado === 'listo' && saldos.length === 0}
        mensajeVacio={t.facturacion.vacio_texto}
        recargar={recargar}
      >
        <div className="tarjeta-desplazable"><table className="panel-tabla">
          <thead>
            <tr>
              <th>{t.facturacion.col_cliente}</th>
              <th>{t.facturacion.col_a_cobrar}</th>
              <th>{t.facturacion.col_comprobante}</th>
              <th>{t.facturacion.col_cobrado}</th>
              <th>{t.facturacion.col_saldo}</th>
              <th>{t.facturacion.col_estado}</th>
              <th>{t.facturacion.col_emision}</th>
              <th>{t.facturacion.col_vencimiento}</th>
              <th>{t.facturacion.col_origen}</th>
              <th>{t.facturacion.col_actualizado}</th>
            </tr>
          </thead>
          <tbody>
            {saldos.map((s) => (
              <tr key={s.factura_id} {...(veLaFacturacion ? propsDeFilaQueAbre(() => setDetalleId(s.factura_id)) : {})}>
                <td>{s.cliente_nombre || '—'}</td>
                <td>{formatearImporte(s.monto_a_cobrar, s.moneda, locale)}</td>
                <td>{textoDeComprobante(s)}</td>
                <td>{formatearImporte(s.cobrado, s.moneda, locale)}</td>
                <td>{formatearImporte(s.saldo, s.moneda, locale)}</td>
                <td>
                  <span className={claseBadge(s.estado)}>{traducirValor(t.facturacion, `estado_${s.estado}`)}</span>
                </td>
                <td>{fechaVisible(s.fecha_emision, locale)}</td>
                <td>{fechaVisible(s.fecha_vencimiento, locale)}</td>
                <td>{textoDeOrigenes(s.origenes, t)}</td>
                <td>{fechaVisible(s.actualizado_en, locale)}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </EstadoLista>
      </section>
      )}
        </>
      )}

      {detalleId && veLaFacturacion && (
        <DetalleDeSaldo facturaId={detalleId} onCerrar={() => setDetalleId(null)} onCambio={recargar} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------
// El detalle de un saldo: qué se facturó y todos los cobros que lo fueron bajando
// ---------------------------------------------------------------------------------------

/* Los cobros anulados se muestran igual que los vigentes, tachados en su estado pero presentes.
   Anular no es borrar: una plata que desaparece sin rastro es indistinguible de una que nunca
   existió, y con plata de un tercero eso es justo lo que no puede pasar. */
/* Los ítems de la factura: primero los del servicio, después el subtotal, cada descuento como un
   ítem propio en negativo, y el total. Sin impuestos: los pone el software de facturación. Sólo el
   precio unitario de los ítems adicionales se puede cambiar, y sólo mientras la factura no se
   emitió. */
function ItemsDeLaFactura({ items, moneda, editable, preciosEscritos, avisosDePrecio, onEscribir, onGuardar, procesando }) {
  const { t, locale } = useLocale();
  if (items.length === 0) return null;

  const delServicio = items.filter((i) => i.concepto !== 'descuento');
  const descuentos = items.filter((i) => i.concepto === 'descuento');
  const subtotal = delServicio.reduce((suma, i) => suma + Number(i.monto), 0);
  const total = items.reduce((suma, i) => suma + Number(i.monto), 0);
  const importe = (valor) => formatearImporte(valor, moneda, locale);
  const cantidad = (valor) =>
    valor === null || valor === undefined ? '—' : Number(valor).toLocaleString(locale, { maximumFractionDigits: 2 });

  const textoDelItem = (i) => {
    const concepto = i.concepto ? t.facturacion[`item_concepto_${i.concepto}`] : null;
    return concepto ? `${concepto} — ${i.descripcion}` : i.descripcion;
  };
  const textoDelDescuento = (i) => {
    if (!i.descuento) return t.facturacion.item_descuento;
    const valor =
      i.descuento.clase === 'porcentaje'
        ? `${Number(i.descuento.valor).toLocaleString(locale, { maximumFractionDigits: 2 })} %`
        : formatearImporte(i.descuento.valor, i.descuento.moneda ?? moneda, locale);
    return `${t.facturacion.item_descuento} (${valor})`;
  };

  return (
    <table className="panel-tabla">
      <thead>
        <tr>
          <th>{t.facturacion.items_col_descripcion}</th>
          <th>{t.facturacion.items_col_cantidad}</th>
          <th>{t.facturacion.items_col_precio_unitario}</th>
          <th>{t.facturacion.items_col_total}</th>
        </tr>
      </thead>
      <tbody>
        {delServicio.map((i) => (
          <tr key={i.id}>
            <td>{textoDelItem(i)}</td>
            <td>{cantidad(i.cantidad)}</td>
            <td>
              {editable && i.concepto === 'adicional' ? (
                <div className="form-field">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    aria-label={t.facturacion.items_col_precio_unitario}
                    aria-invalid={avisosDePrecio[i.id] ? 'true' : undefined}
                    aria-describedby={avisosDePrecio[i.id] ? `precio-${i.id}-error` : undefined}
                    value={preciosEscritos[i.id] ?? (i.precio_unitario ?? '')}
                    onChange={(e) => onEscribir(i.id, e.target.value)}
                  />
                  {avisosDePrecio[i.id] && (
                    <span className="form-error" id={`precio-${i.id}-error`}>{avisosDePrecio[i.id]}</span>
                  )}
                  <Button
                    variant="secondary"
                    onClick={() => onGuardar(i)}
                    disabled={procesando || preciosEscritos[i.id] === undefined}
                  >
                    {t.comun.guardar}
                  </Button>
                </div>
              ) : i.precio_unitario === null ? (
                '—'
              ) : (
                importe(i.precio_unitario)
              )}
            </td>
            <td>{importe(i.monto)}</td>
          </tr>
        ))}
        <tr>
          <td colSpan={3}><b>{t.facturacion.items_subtotal}</b></td>
          <td><b>{importe(subtotal)}</b></td>
        </tr>
        {descuentos.map((i) => (
          <tr key={i.id}>
            <td colSpan={3}>{textoDelDescuento(i)}</td>
            <td>{importe(i.monto)}</td>
          </tr>
        ))}
        <tr>
          <td colSpan={3}><b>{t.facturacion.items_total}</b></td>
          <td><b>{importe(total)}</b></td>
        </tr>
      </tbody>
    </table>
  );
}

function DetalleDeSaldo({ facturaId, onCerrar, onCambio }) {
  const modal = useModalAccesible(onCerrar);
  const { t, locale } = useLocale();
  const confirmarDestructivo = useConfirmarDestructivo();
  const { puede } = usePermisos();

  const [detalle, setDetalle] = useState(null);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [procesando, setProcesando] = useState(false);
  // Qué formulario está abierto abajo del detalle. Es uno solo por vez y siempre hay uno: el de
  // anotar un cobro es el que queda cuando no se pidió ningún otro, porque es lo que se hace
  // todos los días. Los otros tres se abren desde su propio botón.
  const [formulario, setFormulario] = useState('cobro');
  const [aAnular, setAAnular] = useState(null);
  const [motivo, setMotivo] = useState('');
  // El mensaje de que falta el motivo aparece recién cuando alguien escribió y borró, no apenas
  // se abre el formulario: un campo en rojo antes de tocarlo se lee como un error propio.
  const [motivoTocado, setMotivoTocado] = useState(false);
  // Con qué pagó el Cliente sale de la base, de la lista `medios_de_pago_del_cliente`: las que
  // trae el producto y las que agregó esta Prestadora. El pago al Asistente elige de otra lista,
  // porque no son los mismos medios.
  const mediosDePago = useListaDeOpciones('medios_de_pago_del_cliente');
  const [cobro, setCobro] = useState({
    monto: '',
    fecha_cobro: hoyISO(),
    medio: '',
    referencia_externa: '',
    observaciones: '',
  });
  const [facturado, setFacturado] = useState({
    monto_facturado: '',
    comprobante_tipo: '',
    comprobante_numero: '',
    fecha_vencimiento: '',
  });
  // El comprobante que va a bajar el Cliente. Se sube desde acá porque un software de facturación
  // comprado no siempre puede empujarlo solo, y hay Prestadoras que facturan sin ninguno
  // conectado.
  const campoDelComprobante = useRef(null);
  const [correccion, setCorreccion] = useState({
    sentido: SENTIDOS_POSIBLES[0],
    monto: '',
    comprobante_tipo: '',
    comprobante_numero: '',
    motivo: '',
  });

  // El precio unitario que se está escribiendo en cada ítem adicional, por id del ítem. Vacío,
  // el casillero muestra el precio guardado.
  const [preciosEscritos, setPreciosEscritos] = useState({});
  const [avisosDePrecio, setAvisosDePrecio] = useState({});

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      setDetalle(await llamarApiCobros(`/facturas/${facturaId}`));
      setPreciosEscritos({});
      setAvisosDePrecio({});
      setEstado('listo');
    } catch (e) {
      setError(mensajeDeError(e, t, 'detalle del saldo'));
      setEstado('error');
    }
  }, [facturaId, t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  // La misma comprobación que hace el backend antes de escribir, leída del archivo compartido:
  // así el botón no ofrece guardar algo que después se rechaza (regla 12, §7).
  const loQueFalta = loQueEstaMalEnElCobro(
    cobro,
    mediosDePago.opciones.map((opcion) => opcion.clave),
  );
  const loQueFaltaEnLoFacturado = loQueEstaMalEnLoFacturado({
    ...facturado,
    fecha_vencimiento: facturado.fecha_vencimiento || null,
  });
  const loQueFaltaEnLaCorreccion = loQueEstaMalEnLaCorreccion(correccion);

  /* Cambia el precio unitario de un ítem adicional. El backend vuelve a calcular los descuentos y
     el total, y la base guarda todo junto. */
  async function guardarPrecioDelItem(item) {
    const escrito = preciosEscritos[item.id];
    const precio = Number(escrito);
    if (escrito === undefined || String(escrito).trim() === '' || !Number.isFinite(precio) || precio < 0) {
      setAvisosDePrecio({ ...avisosDePrecio, [item.id]: t.prestaciones.precio_invalido });
      return;
    }
    setProcesando(true);
    setError(null);
    try {
      await llamarApiCobros(`/facturas/${facturaId}/items/${item.id}/precio`, {
        method: 'PUT',
        body: JSON.stringify({ precio }),
      });
      await recargar();
      await onCambio();
    } catch (e) {
      setError(mensajeDeError(e, t, 'cambiar el precio de un ítem adicional'));
    }
    setProcesando(false);
  }

  async function anotarLoFacturado() {
    setProcesando(true);
    setError(null);
    try {
      await llamarApiCobros(`/facturas/${facturaId}/facturado`, {
        method: 'PUT',
        body: JSON.stringify({
          monto_facturado: Number(facturado.monto_facturado),
          comprobante_tipo: facturado.comprobante_tipo.trim(),
          comprobante_numero: facturado.comprobante_numero.trim() || null,
          ...(facturado.fecha_vencimiento ? { fecha_vencimiento: facturado.fecha_vencimiento } : {}),
        }),
      });
      setFormulario('cobro');
      await recargar();
      await onCambio();
    } catch (e) {
      setError(mensajeDeError(e, t, 'anotar lo que se emitió'));
    }
    setProcesando(false);
  }

  /* Sube el comprobante y lo deja disponible para el Cliente. El archivo viaja crudo, tal cual
     salió del facturador: es un solo archivo y no lo acompaña ningún otro dato. Que sea un PDF de
     verdad lo comprueba el backend mirando los bytes, no lo que diga el nombre. */
  async function subirElComprobante(evento) {
    const archivo = evento.target.files?.[0];
    evento.target.value = '';
    if (!archivo) return;

    setProcesando(true);
    setError(null);
    try {
      await llamarApiCobros(`/facturas/${facturaId}/comprobante`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/pdf' },
        body: await archivo.arrayBuffer(),
      });
      await recargar();
    } catch (e) {
      setError(mensajeDeError(e, t, 'subir el comprobante'));
    }
    setProcesando(false);
  }

  async function anotarLaCorreccion() {
    setProcesando(true);
    setError(null);
    try {
      await llamarApiCobros(`/facturas/${facturaId}/correcciones`, {
        method: 'POST',
        body: JSON.stringify({
          sentido: correccion.sentido,
          monto: Number(correccion.monto),
          comprobante_tipo: correccion.comprobante_tipo.trim(),
          comprobante_numero: correccion.comprobante_numero.trim() || null,
          motivo: correccion.motivo.trim(),
        }),
      });
      setCorreccion({ ...correccion, monto: '', comprobante_numero: '', motivo: '' });
      setFormulario('cobro');
      await recargar();
      await onCambio();
    } catch (e) {
      setError(mensajeDeError(e, t, 'anotar una corrección'));
    }
    setProcesando(false);
  }

  async function registrarCobro() {
    setProcesando(true);
    setError(null);
    try {
      await llamarApiCobros(`/facturas/${facturaId}/cobros`, {
        method: 'POST',
        body: JSON.stringify({
          monto: Number(cobro.monto),
          fecha_cobro: cobro.fecha_cobro,
          medio: cobro.medio,
          referencia_externa: cobro.referencia_externa.trim() || null,
          observaciones: cobro.observaciones.trim() || null,
        }),
      });
      setCobro({ ...cobro, monto: '', referencia_externa: '', observaciones: '' });
      await recargar();
      await onCambio();
    } catch (e) {
      setError(mensajeDeError(e, t, 'anotar un cobro'));
    }
    setProcesando(false);
  }

  async function anularCobro() {
    if (!(await confirmarDestructivo(t.facturacion.confirmar_anular))) return;

    setProcesando(true);
    setError(null);
    try {
      await llamarApiCobros(`/cobros/${aAnular.id}/anular`, {
        method: 'POST',
        body: JSON.stringify({ motivo: motivo.trim() }),
      });
      setAAnular(null);
      setMotivo('');
      setFormulario('cobro');
      await recargar();
      await onCambio();
    } catch (e) {
      setError(mensajeDeError(e, t, 'anular un cobro'));
    }
    setProcesando(false);
  }

  return (
    <div className="panel-modal-fondo" onClick={onCerrar}>
      <div className="panel-modal" onClick={(e) => e.stopPropagation()} {...modal.props}>
        <h2 id={modal.idTitulo}>{t.facturacion.detalle_titulo}</h2>

        {error && estado !== 'error' && <Alert variant="error">{error}</Alert>}

        <EstadoLista estado={estado} error={error} vacio={false} recargar={recargar}>
          {detalle && (
            <>
              <dl className="panel-detalle-lista">
                <dt>{t.facturacion.col_cliente}</dt>
                <dd>{detalle.cliente_nombre || '—'}</dd>
                <dt>{t.facturacion.col_a_facturar}</dt>
                <dd>{formatearImporte(detalle.monto_total, detalle.moneda, locale)}</dd>
                <dt>{t.facturacion.col_facturado}</dt>
                <dd>
                  {detalle.monto_facturado === null
                    ? '—'
                    : formatearImporte(detalle.monto_facturado, detalle.moneda, locale)}
                </dd>
                <dt>{t.facturacion.col_comprobante}</dt>
                <dd>{textoDeComprobante(detalle)}</dd>
                {detalle.correcciones_contadas > 0 && (
                  <>
                    <dt>{t.facturacion.correcciones_titulo}</dt>
                    <dd>{formatearImporte(detalle.correcciones_neto, detalle.moneda, locale)}</dd>
                  </>
                )}
                <dt>{t.facturacion.col_a_cobrar}</dt>
                <dd>{formatearImporte(detalle.monto_a_cobrar, detalle.moneda, locale)}</dd>
                <dt>{t.facturacion.col_cobrado}</dt>
                <dd>{formatearImporte(detalle.cobrado, detalle.moneda, locale)}</dd>
                <dt>{t.facturacion.col_saldo}</dt>
                <dd>{formatearImporte(detalle.saldo, detalle.moneda, locale)}</dd>
                <dt>{t.facturacion.col_estado}</dt>
                <dd>
                  <span className={claseBadge(detalle.estado)}>
                    {traducirValor(t.facturacion, `estado_${detalle.estado}`)}
                  </span>
                </dd>
                <dt>{t.facturacion.col_vencimiento}</dt>
                <dd>{fechaVisible(detalle.fecha_vencimiento, locale)}</dd>
                <dt>{t.facturacion.col_origen}</dt>
                <dd>
                  {detalle.ultimo_cobro_fecha
                    ? t.facturacion.ultimo_cobro.replace('{fecha}', fechaVisible(detalle.ultimo_cobro_fecha, locale))
                    : t.facturacion.nunca_cobrado}
                </dd>
              </dl>

              <ItemsDeLaFactura
                items={detalle.items || []}
                moneda={detalle.moneda}
                editable={
                  detalle.monto_facturado === null &&
                  !detalle.comprobante_subido_at &&
                  puede('editar_condiciones_comerciales_servicio')
                }
                preciosEscritos={preciosEscritos}
                avisosDePrecio={avisosDePrecio}
                onEscribir={(id, valor) => {
                  setPreciosEscritos({ ...preciosEscritos, [id]: valor });
                  if (avisosDePrecio[id]) setAvisosDePrecio({ ...avisosDePrecio, [id]: undefined });
                }}
                onGuardar={guardarPrecioDelItem}
                procesando={procesando}
              />

              {detalle.cobros.length === 0 ? (
                <p className="panel-dato-vacio">{t.facturacion.sin_cobros}</p>
              ) : (
                <table className="panel-tabla">
                  <thead>
                    <tr>
                      <th>{t.facturacion.col_fecha_cobro}</th>
                      <th>{t.facturacion.col_importe}</th>
                      <th>{t.facturacion.col_medio}</th>
                      <th>{t.facturacion.col_referencia}</th>
                      <th>{t.facturacion.col_origen}</th>
                      <th>{t.facturacion.col_estado}</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {detalle.cobros.map((c) => (
                      <tr key={c.id}>
                        <td>{fechaVisible(c.fecha_cobro, locale)}</td>
                        <td>{formatearImporte(c.monto, c.moneda, locale)}</td>
                        <td>{mediosDePago.textos[c.medio] ?? c.medio}</td>
                        <td>{c.referencia_externa || '—'}</td>
                        <td>{traducirValor(t.facturacion, `origen_${c.origen}`)}</td>
                        <td>
                          <span className={claseBadge(c.estado)}>
                            {c.estado === 'anulado'
                              ? t.facturacion.cobro_estado_anulado
                              : t.facturacion.cobro_estado_registrado}
                          </span>
                          {c.estado === 'anulado' && c.motivo_anulacion && (
                            <small className="form-ayuda">
                              {t.facturacion.anulado_motivo.replace('{motivo}', c.motivo_anulacion)}
                            </small>
                          )}
                        </td>
                        <td>
                          {c.estado !== 'anulado' && (
                            <Button
                              variant="secondary"
                              onClick={() => {
                                setAAnular(c);
                                setMotivo('');
                                setMotivoTocado(false);
                                setFormulario('anular');
                              }}
                              disabled={procesando}
                            >
                              {t.facturacion.anular}
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {/* Las correcciones van en su propia tabla y no mezcladas con los cobros. Un cobro
                  es plata que entró; una corrección es plata que se dejó de deber o que se pasó a
                  deber, y quien mira la cobranza necesita distinguirlas de un vistazo. */}
              <h3>{t.facturacion.correcciones_titulo}</h3>
              {detalle.correcciones.length === 0 ? (
                <p className="panel-dato-vacio">{t.facturacion.sin_correcciones}</p>
              ) : (
                <table className="panel-tabla">
                  <thead>
                    <tr>
                      <th>{t.facturacion.col_fecha}</th>
                      <th>{t.facturacion.col_sentido}</th>
                      <th>{t.facturacion.col_importe}</th>
                      <th>{t.facturacion.col_comprobante}</th>
                      <th>{t.facturacion.col_motivo}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detalle.correcciones.map((c) => (
                      <tr key={c.id}>
                        <td>{fechaVisible(c.fecha, locale)}</td>
                        <td>
                          {c.sentido === 'resta' ? t.facturacion.sentido_resta : t.facturacion.sentido_suma}
                        </td>
                        <td>{formatearImporte(c.monto, c.moneda, locale)}</td>
                        <td>{textoDeComprobante(c)}</td>
                        <td>{c.motivo}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {detalle.monto_facturado === null && (
                <Alert variant="info">{t.facturacion.sin_facturar}</Alert>
              )}

              <div className="panel-modal-acciones">
                <Button variant="secondary" onClick={() => setFormulario('facturado')} disabled={procesando}>
                  {t.facturacion.anotar_facturado}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => setFormulario('correccion')}
                  disabled={procesando || detalle.monto_facturado === null}
                >
                  {t.facturacion.anotar_correccion}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => campoDelComprobante.current?.click()}
                  disabled={procesando}
                >
                  {detalle.comprobante_subido_at
                    ? t.facturacion.comprobante_reemplazar
                    : t.facturacion.comprobante_subir}
                </Button>
                <input
                  ref={campoDelComprobante}
                  type="file"
                  accept="application/pdf,.pdf"
                  onChange={subirElComprobante}
                  style={{ display: 'none' }}
                />
              </div>

              {/* Anular pide por qué, y el motivo queda guardado. Se pregunta acá adentro y no en
                  otra ventana encima de esta, que taparía justamente la fila que se está por
                  anular. */}
              {formulario === 'anular' ? (
                <>
                  <h3>{t.facturacion.anular_titulo}</h3>
                  <dl className="panel-detalle-lista">
                    <dt>{t.facturacion.col_fecha_cobro}</dt>
                    <dd>{fechaVisible(aAnular.fecha_cobro, locale)}</dd>
                    <dt>{t.facturacion.col_importe}</dt>
                    <dd>{formatearImporte(aAnular.monto, aAnular.moneda, locale)}</dd>
                  </dl>
                  <FormField
                    label={t.facturacion.anular_motivo}
                    name="motivo_anulacion"
                    type="textarea"
                    required
                    rows={2}
                    value={motivo}
                    error={motivoTocado && motivo.trim() === '' ? t.facturacion.falta_motivo : undefined}
                    onChange={(e) => {
                      setMotivo(e.target.value);
                      setMotivoTocado(true);
                    }}
                  />
                  <div className="panel-modal-acciones">
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setAAnular(null);
                        setFormulario('cobro');
                      }}
                      disabled={procesando}
                    >
                      {t.comun.cancelar}
                    </Button>
                    <Button onClick={anularCobro} disabled={procesando || motivo.trim() === ''}>
                      {procesando ? t.comun.guardando : t.facturacion.anular}
                    </Button>
                  </div>
                </>
              ) : formulario === 'facturado' ? (
                <>
                  <h3>{t.facturacion.facturado_titulo}</h3>
                  <FormField
                    label={t.facturacion.campo_monto_facturado}
                    name="monto_facturado"
                    type="number"
                    required
                    min="0"
                    step="0.01"
                    value={facturado.monto_facturado}
                    error={
                      facturado.monto_facturado !== '' && loQueFaltaEnLoFacturado === 'monto_facturado'
                        ? t.facturacion.monto_invalido
                        : undefined
                    }
                    onChange={(e) => setFacturado({ ...facturado, monto_facturado: e.target.value })}
                  />
                  <FormField
                    label={t.facturacion.campo_comprobante_tipo}
                    name="comprobante_tipo"
                    required
                    value={facturado.comprobante_tipo}
                    onChange={(e) => setFacturado({ ...facturado, comprobante_tipo: e.target.value })}
                  />
                  <FormField
                    label={t.facturacion.campo_comprobante_numero}
                    name="comprobante_numero"
                    value={facturado.comprobante_numero}
                    onChange={(e) => setFacturado({ ...facturado, comprobante_numero: e.target.value })}
                  />
                  <FormField
                    label={t.facturacion.col_vencimiento}
                    name="fecha_vencimiento_facturado"
                    type="date"
                    value={facturado.fecha_vencimiento}
                    onChange={(e) => setFacturado({ ...facturado, fecha_vencimiento: e.target.value })}
                  />
                  <div className="panel-modal-acciones">
                    <Button variant="secondary" onClick={() => setFormulario('cobro')} disabled={procesando}>
                      {t.comun.cancelar}
                    </Button>
                    <Button onClick={anotarLoFacturado} disabled={procesando || loQueFaltaEnLoFacturado !== null}>
                      {procesando ? t.comun.guardando : t.facturacion.guardar_facturado}
                    </Button>
                  </div>
                </>
              ) : formulario === 'correccion' ? (
                <>
                  <h3>{t.facturacion.correccion_titulo}</h3>
                  <FormField
                    label={t.facturacion.campo_sentido}
                    name="sentido"
                    type="select"
                    required
                    value={correccion.sentido}
                    onChange={(e) => setCorreccion({ ...correccion, sentido: e.target.value })}
                  >
                    {SENTIDOS_POSIBLES.map((s) => (
                      <option key={s} value={s}>
                        {s === 'resta' ? t.facturacion.sentido_resta : t.facturacion.sentido_suma}
                      </option>
                    ))}
                  </FormField>
                  <FormField
                    label={t.facturacion.campo_correccion_monto}
                    name="correccion_monto"
                    type="number"
                    required
                    min="0"
                    step="0.01"
                    value={correccion.monto}
                    error={
                      correccion.monto !== '' && loQueFaltaEnLaCorreccion === 'monto'
                        ? t.facturacion.monto_invalido
                        : undefined
                    }
                    onChange={(e) => setCorreccion({ ...correccion, monto: e.target.value })}
                  />
                  <FormField
                    label={t.facturacion.campo_comprobante_tipo}
                    name="correccion_comprobante_tipo"
                    required
                    value={correccion.comprobante_tipo}
                    onChange={(e) => setCorreccion({ ...correccion, comprobante_tipo: e.target.value })}
                  />
                  <FormField
                    label={t.facturacion.campo_comprobante_numero}
                    name="correccion_comprobante_numero"
                    value={correccion.comprobante_numero}
                    onChange={(e) => setCorreccion({ ...correccion, comprobante_numero: e.target.value })}
                  />
                  <FormField
                    label={t.facturacion.campo_correccion_motivo}
                    name="correccion_motivo"
                    type="textarea"
                    required
                    rows={2}
                    value={correccion.motivo}
                    onChange={(e) => setCorreccion({ ...correccion, motivo: e.target.value })}
                  />
                  <div className="panel-modal-acciones">
                    <Button variant="secondary" onClick={() => setFormulario('cobro')} disabled={procesando}>
                      {t.comun.cancelar}
                    </Button>
                    <Button onClick={anotarLaCorreccion} disabled={procesando || loQueFaltaEnLaCorreccion !== null}>
                      {procesando ? t.comun.guardando : t.facturacion.guardar_correccion}
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <h3>{t.facturacion.cobro_titulo}</h3>
                  <FormField
                    label={t.facturacion.campo_monto}
                    name="monto"
                    type="number"
                    required
                    min="0"
                    step="0.01"
                    value={cobro.monto}
                    error={cobro.monto !== '' && loQueFalta ? t.facturacion.monto_invalido : undefined}
                    onChange={(e) => setCobro({ ...cobro, monto: e.target.value })}
                  />
                  <FormField
                    label={t.facturacion.campo_fecha}
                    name="fecha_cobro"
                    type="date"
                    required
                    value={cobro.fecha_cobro}
                    onChange={(e) => setCobro({ ...cobro, fecha_cobro: e.target.value })}
                  />
                  <FormField
                    label={t.facturacion.campo_medio}
                    name="medio"
                    type="select"
                    required
                    value={cobro.medio}
                    onChange={(e) => setCobro({ ...cobro, medio: e.target.value })}
                  >
                    <option value="">{t.facturacion.medio_sin_elegir}</option>
                    {mediosDePago.opciones.map((opcion) => (
                      <option key={opcion.id} value={opcion.clave}>
                        {opcion.texto}
                      </option>
                    ))}
                  </FormField>
                  <FormField
                    label={t.facturacion.campo_referencia}
                    name="referencia_externa"
                    value={cobro.referencia_externa}
                    onChange={(e) => setCobro({ ...cobro, referencia_externa: e.target.value })}
                  />
                  <FormField
                    label={t.facturacion.campo_observaciones}
                    name="observaciones"
                    type="textarea"
                    rows={2}
                    value={cobro.observaciones}
                    onChange={(e) => setCobro({ ...cobro, observaciones: e.target.value })}
                  />
                  <div className="panel-modal-acciones">
                    <Button variant="secondary" onClick={onCerrar} disabled={procesando}>
                      {t.comun.cerrar}
                    </Button>
                    <Button onClick={registrarCobro} disabled={procesando || loQueFalta !== null}>
                      {procesando ? t.comun.guardando : t.facturacion.guardar_cobro}
                    </Button>
                  </div>
                </>
              )}
            </>
          )}
        </EstadoLista>
      </div>
    </div>
  );
}
