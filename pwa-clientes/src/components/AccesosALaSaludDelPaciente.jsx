import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useLocale } from '../i18n/LocaleContext';
import { mensajeDeError } from '../lib/errores';
import { fechaYHoraDelMomento } from '../lib/horarios';
import { categoriasDelAcceso, lugarDelAcceso, quienAccedio } from '../lib/derechosDeLaPersona';

// Quién accedió a la información de salud del Paciente: cuándo, quién, qué información y desde
// dónde, lo último arriba. La lista la contesta la base sólo al titular o a la persona autorizada a
// ver los datos del Paciente.
export default function AccesosALaSaludDelPaciente({ pacienteId }) {
  const { t, locale } = useLocale();
  const textos = t.derechos;
  const lugares = t.derechos.lugares;
  const categorias = t.derechos.categorias;
  const [estado, setEstado] = useState('cargando');
  const [accesos, setAccesos] = useState([]);
  const [error, setError] = useState('');

  const recargar = useCallback(async () => {
    setError('');
    setEstado('cargando');
    try {
      setAccesos((await api.accesosALaSaludDelPaciente(pacienteId)) ?? []);
      setEstado('listo');
    } catch (fallo) {
      setError(mensajeDeError(fallo, t, 'accesos a la información de salud'));
      setEstado('error');
    }
  }, [pacienteId, t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  return (
    <section className="pwa-card">
      <h2>{textos.accesos_titulo}</h2>
      {estado === 'cargando' && <div className="estado-cargando" role="status">{t.comun.cargando}</div>}
      {estado === 'error' && (
        <>
          <div className="alert alert-error" role="alert">{error}</div>
          <div className="pwa-acciones pwa-acciones-sola">
            <button type="button" className="btn" onClick={recargar}>{t.comun.reintentar}</button>
          </div>
        </>
      )}
      {estado === 'listo' && accesos.length === 0 && <p className="tarjeta-detalle">{textos.accesos_vacio}</p>}
      {estado === 'listo' && accesos.length > 0 && (
        <ul className="lista-tareas">
          {accesos.map((acceso, indice) => (
            <li key={`${acceso.momento}-${indice}`}>
              <div className="pwa-card-dato">{quienAccedio(acceso, textos)}</div>
              <div className="mini">{`${fechaYHoraDelMomento(acceso.momento, locale)} · ${lugarDelAcceso(acceso, lugares)}`}</div>
              <div className="mini">{categoriasDelAcceso(acceso, categorias).join(' · ')}</div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
