import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useLocale } from '../i18n/LocaleContext';
import { mensajeDeError } from '../lib/errores';
import { avisar } from '../lib/mensajeEmergente';
import { fechaYHoraDelMomento } from '../lib/horarios';
import {
  NOMBRE_DEL_ARCHIVO_DE_DATOS,
  archivoDeDatos,
  conLaSolicitudNueva,
  cuerpoDelPedido,
  estadoDeLaSolicitud,
  guardarEnElAparato,
  nombreDeLaPersona,
  personaPorOmision,
} from '../lib/derechosDeLaPersona';

// LOS DERECHOS SOBRE LOS DATOS, en Perfil. Bajarse los datos es un solo toque: el archivo se guarda
// directo, sin pantalla intermedia. Pedir un derecho es elegirlo y enviar; la persona viene elegida
// —quien usa la aplicación— y la lista para cambiarla aparece sólo cuando hay más de una, que es
// el caso del titular con Pacientes. Debajo, lo pedido con su estado y su vencimiento.
export default function DerechosSobreLosDatos() {
  const { t, locale } = useLocale();
  const textos = t.derechos;
  const [estado, setEstado] = useState('cargando');
  const [tipos, setTipos] = useState([]);
  const [personas, setPersonas] = useState([]);
  const [solicitudes, setSolicitudes] = useState([]);
  const [tipo, setTipo] = useState('');
  const [personaId, setPersonaId] = useState('');
  const [descargando, setDescargando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');

  const recargar = useCallback(async () => {
    setError('');
    setEstado('cargando');
    try {
      const [derechos, pedidas] = await Promise.all([
        api.derechosQueSePuedenPedir(locale),
        api.solicitudesDeDerechos(locale),
      ]);
      setTipos(derechos ?? []);
      setPersonas(pedidas?.personas ?? []);
      setSolicitudes(pedidas?.solicitudes ?? []);
      setTipo((actual) => actual || derechos?.[0]?.clave || '');
      setPersonaId((actual) => actual || personaPorOmision(pedidas?.personas));
      setEstado('listo');
    } catch (fallo) {
      setError(mensajeDeError(fallo, t, 'derechos sobre los datos'));
      setEstado('error');
    }
  }, [locale, t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  async function descargar() {
    setDescargando(true);
    setError('');
    try {
      guardarEnElAparato(archivoDeDatos(await api.misDatos()), NOMBRE_DEL_ARCHIVO_DE_DATOS);
      avisar(textos.descargados);
    } catch (fallo) {
      setError(mensajeDeError(fallo, t, 'descargar los datos'));
    } finally {
      setDescargando(false);
    }
  }

  async function enviar(evento) {
    evento.preventDefault();
    if (!tipo) return;
    setEnviando(true);
    setError('');
    try {
      const nueva = await api.pedirDerecho(cuerpoDelPedido(tipo, personaId, personas), locale);
      setSolicitudes((actuales) => conLaSolicitudNueva(actuales, nueva));
      avisar(textos.enviada);
    } catch (fallo) {
      setError(mensajeDeError(fallo, t, 'pedir un derecho'));
    } finally {
      setEnviando(false);
    }
  }

  const nombreDe = (id) => nombreDeLaPersona(personas.find((p) => p.id === id), textos);

  return (
    <section className="pwa-card">
      <h2>{textos.titulo}</h2>
      <div className="pwa-acciones pwa-acciones-sola">
        <button type="button" className="btn" onClick={descargar} disabled={descargando}>
          {textos.descargar}
        </button>
      </div>

      {estado === 'cargando' && <div className="estado-cargando" role="status">{t.comun.cargando}</div>}
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {estado === 'error' && (
        <div className="pwa-acciones pwa-acciones-sola">
          <button type="button" className="btn" onClick={recargar}>{t.comun.reintentar}</button>
        </div>
      )}

      {estado === 'listo' && (
        <>
          {tipos.length > 0 && personas.length > 0 && (
            <form onSubmit={enviar} noValidate>
              <div className="form-field">
                <label htmlFor="derecho-tipo">{textos.derecho}</label>
                <select id="derecho-tipo" value={tipo} onChange={(e) => setTipo(e.target.value)} disabled={enviando}>
                  {tipos.map((d) => (
                    <option key={d.clave} value={d.clave}>{d.nombre}</option>
                  ))}
                </select>
              </div>
              {personas.length > 1 && (
                <div className="form-field">
                  <label htmlFor="derecho-persona">{textos.persona}</label>
                  <select id="derecho-persona" value={personaId} onChange={(e) => setPersonaId(e.target.value)} disabled={enviando}>
                    {personas.map((p) => (
                      <option key={p.id} value={p.id}>{nombreDeLaPersona(p, textos)}</option>
                    ))}
                  </select>
                </div>
              )}
              <div className="pwa-acciones pwa-acciones-sola">
                <button type="submit" className="btn btn-primary" disabled={enviando || !tipo}>
                  {textos.enviar}
                </button>
              </div>
            </form>
          )}

          <h3 className="pwa-card-dato">{textos.solicitudes}</h3>
          {solicitudes.length === 0 ? (
            <p className="tarjeta-detalle">{textos.solicitudes_vacio}</p>
          ) : (
            <ul className="lista-tareas">
              {solicitudes.map((s) => (
                <li key={s.id}>
                  <div className="pwa-card-dato">{s.nombre}</div>
                  {personas.length > 1 && <div className="mini">{nombreDe(s.persona_id)}</div>}
                  <div className="mini">
                    <span className="badge">{estadoDeLaSolicitud(s.estado, textos)}</span>{' '}
                    {s.estado === 'respondida' && s.respondida_en
                      ? `${textos.respondida_el} ${fechaYHoraDelMomento(s.respondida_en, locale)}`
                      : s.vence_en
                      ? `${textos.vence_el} ${fechaYHoraDelMomento(s.vence_en, locale)}`
                      : null}
                  </div>
                  <div className="mini">{`${textos.recibida_el} ${fechaYHoraDelMomento(s.recibida_en, locale)}`}</div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
