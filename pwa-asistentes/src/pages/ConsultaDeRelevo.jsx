import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useLocale } from '../i18n/LocaleContext';
import { mensajeDeError } from '../lib/errores';
import { obtenerUbicacion } from '../lib/ubicacionDelTelefono';
import {
  cuerpoDeLaRespuesta,
  estadoDeLaConsulta,
  estadoTrasElRechazo,
  fraseDeLaConsulta,
  fraseDeLaRespuesta,
  leerMinutos,
  MINUTOS_MAXIMOS,
} from '../lib/consultaDeRelevo';

// La consulta de relevo: un turno de guardia quedó sin nadie y se le pregunta a esta persona si
// puede cubrirlo y en cuántos minutos llega. Adonde lleva el aviso al teléfono.
//
// Dice fecha, horario y zona, y nada del Paciente: eso lo sabe recién quien queda asignado.
//
// Al contestar que puede se manda también el punto del teléfono, si se consigue, igual que al
// avisar la salida: el backend lo usa para calcular la llegada por GPS sólo si el consentimiento
// de seguimiento está vigente. Si el teléfono no da el punto, la respuesta sale igual.
export default function ConsultaDeRelevo() {
  const { consultaId } = useParams();
  const { t, locale } = useLocale();
  const textos = t.consulta_relevo;

  // `null` mientras carga. Después, la consulta tal como se leyó, o `{}` si no se encontró.
  const [consulta, setConsulta] = useState(null);
  // El estado al que la llevó un rechazo del backend o la propia respuesta, por encima del leído.
  const [estadoForzado, setEstadoForzado] = useState(null);
  const [errorCarga, setErrorCarga] = useState('');
  const [pidiendo, setPidiendo] = useState(false);

  const [eligioPuede, setEligioPuede] = useState(false);
  const [minutos, setMinutos] = useState('');
  const [falta, setFalta] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [errorEnvio, setErrorEnvio] = useState('');
  const refMinutos = useRef(null);

  const cargar = useCallback(() => {
    setErrorCarga('');
    setPidiendo(true);
    return api
      .consultaDeRelevo(consultaId)
      .then(setConsulta)
      .catch((e) => {
        if (estadoTrasElRechazo(e) === 'vacia') setConsulta({});
        else setErrorCarga(mensajeDeError(e, t, 'cargar consulta de relevo'));
      })
      .finally(() => setPidiendo(false));
  }, [consultaId, t]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const estado = estadoForzado ?? (consulta === null ? null : estadoDeLaConsulta(consulta));

  async function contestar(respuesta) {
    let valor;
    if (respuesta === 'disponible') {
      const leido = leerMinutos(minutos);
      if (leido.falta) {
        setFalta(textos[leido.falta]);
        refMinutos.current?.focus();
        return;
      }
      valor = leido.minutos;
    }
    setFalta('');
    setErrorEnvio('');
    setEnviando(true);
    try {
      let punto = null;
      if (respuesta === 'disponible') {
        try {
          punto = await obtenerUbicacion();
        } catch {
          punto = null;
        }
      }
      await api.responderConsultaDeRelevo(consultaId, cuerpoDeLaRespuesta(respuesta, valor, punto));
      setConsulta((antes) => ({ ...antes, respuesta, minutos: valor ?? null }));
      setEstadoForzado('contestada');
    } catch (e) {
      const nuevo = estadoTrasElRechazo(e);
      if (nuevo) {
        // Se vuelve a leer para decir qué había contestado. Si no se puede, el rechazo ya alcanza
        // para saber en qué quedó.
        const leida = await api.consultaDeRelevo(consultaId).catch(() => null);
        if (leida) setConsulta(leida);
        setEstadoForzado(nuevo);
      } else setErrorEnvio(mensajeDeError(e, t, 'responder consulta de relevo'));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div>
      <h1>{textos.titulo}</h1>

      {errorCarga && (
        <div className="alert alert-error" role="alert">
          {errorCarga}
          <button type="button" className="btn btn-secondary" onClick={cargar} disabled={pidiendo}>
            {t.comun.reintentar}
          </button>
        </div>
      )}

      {estado === null && !errorCarga && (
        <div className="estado-cargando" role="status">{t.comun.cargando}</div>
      )}

      {estado === 'vacia' && (
        <div className="estado-vacio" role="status">{textos.resuelta}</div>
      )}

      {estado === 'cerrada' && (
        <div className="alert alert-info" role="status">{textos.cerrada}</div>
      )}

      {estado === 'contestada' && (
        <div className="alert alert-info" role="status">{fraseDeLaRespuesta(consulta, t)}</div>
      )}

      {estado === 'pendiente' && (
        <section className="pwa-card">
          <div className="pwa-card-dato">{fraseDeLaConsulta(consulta, t, locale)}</div>

          {errorEnvio && (
            <div className="alert alert-error" role="alert">{errorEnvio}</div>
          )}

          {!eligioPuede && (
            <div className="botones-en-fila pwa-card-pie">
              <button
                type="button"
                className="btn btn-primary"
                disabled={enviando}
                onClick={() => setEligioPuede(true)}
              >
                {textos.puedo}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={enviando}
                onClick={() => contestar('no_disponible')}
              >
                {enviando ? textos.enviando : textos.no_puedo}
              </button>
            </div>
          )}

          {eligioPuede && (
            <div className="pwa-card-pie">
              <div className="form-field">
                <label htmlFor="minutos-para-llegar">{textos.minutos}</label>
                <input
                  id="minutos-para-llegar"
                  ref={refMinutos}
                  type="number"
                  inputMode="numeric"
                  min="0"
                  max={MINUTOS_MAXIMOS}
                  step="1"
                  required
                  value={minutos}
                  onChange={(e) => {
                    setMinutos(e.target.value);
                    if (e.target.value.trim()) setFalta('');
                  }}
                  aria-invalid={falta ? true : undefined}
                  aria-describedby={falta ? 'minutos-para-llegar-error' : undefined}
                />
                {falta && (
                  <span id="minutos-para-llegar-error" className="form-error" role="alert">{falta}</span>
                )}
              </div>
              <div className="botones-en-fila">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={enviando}
                  onClick={() => contestar('disponible')}
                >
                  {enviando ? textos.enviando : textos.enviar}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={enviando}
                  onClick={() => {
                    setEligioPuede(false);
                    setMinutos('');
                    setFalta('');
                  }}
                >
                  {t.comun.cancelar}
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {estado !== null && estado !== 'pendiente' && (
        <Link to="/inicio" className="btn btn-secondary btn-full">{t.comun.volver}</Link>
      )}
    </div>
  );
}
