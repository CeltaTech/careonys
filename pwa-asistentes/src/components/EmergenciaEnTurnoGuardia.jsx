import { useRef, useState, useSyncExternalStore } from 'react';
import { api } from '../lib/api';
import { con } from '../lib/textos';
import { mensajeDeError, situacionDelError } from '../lib/errores';
import { horaDelMomento } from '../lib/horarios';
import { agregarACola, nuevoId } from '../lib/colaOffline';
import { sincronizarCola } from '../lib/sincronizarCola';
import {
  alCambiarLoGuardado,
  aQuienLlamar,
  datosDeLaEmergencia,
  emergenciasDe,
  loGuardado,
  nombreDeLaSituacion,
} from '../lib/emergenciasGuardadas';
import { useAuth } from '../context/AuthContext';
import { useTelefonoParaEmergencias } from '../context/PerfilContext';

// Un toque que llega apenas se abre la lista es el segundo de un doble toque sobre el botón que la
// abrió, no una elección.
const DOBLE_TOQUE_MS = 400;

/**
 * El botón de emergencia del turno de guardia en curso.
 *
 * QUÉ RESUELVE. Durante un turno de guardia puede pasar algo que no admite esperar al cierre: una caída,
 * una descompensación, un accidente del propio Asistente. Hasta acá lo único que había era el
 * Reporte Diario, que se escribe al final, y los dos actos de antes de llegar. Quien tenía un
 * problema adentro de la casa se salía del producto y llamaba por teléfono, y de eso no quedaba
 * constancia en ningún lado.
 *
 * SE ELIGE QUÉ PASA CON UN SOLO TOQUE. La lista es la que armó la Prestadora, y tocar una situación
 * la envía. Sólo la que pide detalle abre el texto. Si no hay ninguna para elegir, queda el texto
 * libre. La lista está guardada en el teléfono (`lib/emergenciasGuardadas.js`), así que aparece igual
 * sin señal.
 *
 * QUE NO SALGA SOLO. El botón abre la lista y recién ahí hay algo que envía: en una pantalla que se
 * lleva en el bolsillo, un botón que mandara al primer toque se apretaría solo, y una emergencia
 * falsa gasta exactamente lo que este botón viene a ganar.
 *
 * SIN SEÑAL SE DICE CON TODAS LAS LETRAS. El aviso se guarda en el teléfono y sale solo cuando
 * vuelva la conexión, igual que el check-in, pero acá eso no se muestra con el mismo cartelito
 * gris de «pendiente de enviar»: mientras la cola no salga **no se enteró nadie**, y quien reportó
 * tiene que saberlo para poder llamar por otro medio.
 *
 * Y EL OTRO MEDIO ESTÁ AHÍ MISMO. Haya salido el aviso o no, el cartel lleva el botón que llama al
 * servicio de esa situación: emergencias médicas, bomberos o policía. Una llamada no necesita
 * internet. Si la situación no tiene servicio, o no hay número, llama al teléfono para emergencias de
 * la Prestadora; sin ninguno de los dos no hay botón.
 */
export default function EmergenciaEnTurnoGuardia({ t, locale, turnoGuardiaId, alRegistrar }) {
  const tr = t.emergencia;
  const [abriendo, setAbriendo] = useState(false);
  // La situación tocada que pide detalle: con ella elegida se muestra el texto.
  const [elegida, setElegida] = useState(null);
  const [detalle, setDetalle] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');
  // Lo que pasó con este aviso, en este teléfono: o salió y a qué hora, o quedó esperando señal.
  const [reportado, setReportado] = useState(null);
  // Qué situación tenía el último aviso que se intentó, salga o no: decide a quién se llama.
  const [intentada, setIntentada] = useState(null);
  const abiertaEn = useRef(0);
  const { session } = useAuth();
  const { telefonos, situaciones } = emergenciasDe(
    useSyncExternalStore(alCambiarLoGuardado, loGuardado),
    session?.user?.id
  );
  const telefonoDeLaPrestadora = useTelefonoParaEmergencias();
  const llamado = (reportado || error) && aQuienLlamar({ situacion: intentada, telefonos, telefonoDeLaPrestadora });

  function abrir() {
    abiertaEn.current = Date.now();
    setAbriendo(true);
  }

  function cerrar() {
    setAbriendo(false);
    setElegida(null);
    setDetalle('');
  }

  function alElegir(situacion) {
    if (Date.now() - abiertaEn.current < DOBLE_TOQUE_MS) return;
    setElegida(situacion);
    if (!situacion.pide_detalle) enviar(situacion);
  }

  async function enviar(situacion) {
    setError('');
    setEnviando(true);
    setIntentada(situacion);
    // El momento en que pasó viaja con el aviso. Si esto queda media hora en la cola, esa media
    // hora es justamente el dato que no se puede perder.
    // El identificador del envío se pone antes del primer intento, para que un reenvío no
    // anote la misma emergencia dos veces.
    const clienteUuid = nuevoId();
    const datos = datosDeLaEmergencia({ situacion, detalle, ocurridoAt: new Date().toISOString(), clienteUuid });
    try {
      const resultado = await api.avisarEmergencia(turnoGuardiaId, datos);
      setReportado({ at: resultado.reportadoAt, enviado: true });
      cerrar();
      alRegistrar?.();
    } catch (e) {
      // Sin señal o con el servidor caído, el aviso no llegó a nadie y se guarda para reintentar.
      // Un rechazo con motivo —un dato mal cargado, la sesión vencida— se muestra y no se guarda.
      if (!(e instanceof TypeError) && situacionDelError(e) !== 'falla_del_sistema') {
        setError(mensajeDeError(e, t, 'reportar la emergencia'));
        return;
      }
      await agregarACola({ id: clienteUuid, tipo: 'emergencia', turnoGuardiaId, payload: datos });
      setReportado({ at: datos.ocurrido_at, enviado: false });
      cerrar();
      alRegistrar?.();
      sincronizarCola();
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="pwa-card-bloque">
      {error && <div className="alert alert-error" role="alert">{error}</div>}

      {/* Salió: se dice la hora y que el Coordinador ya lo tiene. Quedó en la cola: se dice que
          no hay conexión y que avise por otro medio. Son dos situaciones
          distintas y no se cuentan con el mismo cartel. */}
      {reportado && (
        <div className={reportado.enviado ? 'alert alert-info' : 'alert alert-error'} role="alert">
          {reportado.enviado
            ? con(tr.reportada, { hora: horaDelMomento(reportado.at, locale) })
            : tr.sin_conexion}
        </div>
      )}
      {llamado && (
        <a className="btn btn-primary btn-full" href={`tel:${llamado.telefono.replace(/[^\d+]/g, '')}`}>
          {llamado.servicio ? tr[`llamar_${llamado.servicio}`] : tr.llamar_a_la_prestadora}
        </a>
      )}

      {!abriendo && (
        <button className={`btn btn-secondary btn-full${llamado ? ' pwa-card-pie' : ''}`} onClick={abrir}>
          {reportado ? tr.reportar_otra : tr.boton}
        </button>
      )}

      {abriendo && (
        <div>
          <h2>{tr.titulo}</h2>
          <p className="tarjeta-detalle">{tr.explicacion}</p>

          {situaciones.map((situacion) => (
            <button
              key={situacion.id}
              type="button"
              className="btn btn-secondary btn-full pwa-card-pie emergencia-situacion"
              aria-pressed={situacion.pide_detalle ? elegida?.id === situacion.id : undefined}
              onClick={() => alElegir(situacion)}
              disabled={enviando}
            >
              {enviando && elegida?.id === situacion.id && !situacion.pide_detalle
                ? tr.enviando
                : nombreDeLaSituacion(situacion, locale)}
            </button>
          ))}

          {(elegida?.pide_detalle || situaciones.length === 0) && (
            <>
              <div className="form-field pwa-card-pie">
                <label htmlFor="emergencia-detalle">{tr.detalle}</label>
                <textarea
                  id="emergencia-detalle"
                  rows={4}
                  maxLength={2000}
                  value={detalle}
                  placeholder={tr.detalle_placeholder}
                  onChange={(e) => setDetalle(e.target.value)}
                  disabled={enviando}
                />
              </div>

              <button
                className="btn btn-primary btn-full"
                onClick={() => enviar(elegida)}
                disabled={enviando || !detalle.trim()}
              >
                {enviando ? tr.enviando : tr.confirmar}
              </button>
            </>
          )}
          <button
            className="btn btn-secondary btn-full pwa-card-pie"
            onClick={() => {
              setAbriendo(false);
              setError('');
            }}
            disabled={enviando}
          >
            {t.comun.cancelar}
          </button>
        </div>
      )}
    </div>
  );
}
