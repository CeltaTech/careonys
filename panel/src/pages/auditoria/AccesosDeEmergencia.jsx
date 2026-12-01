import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { mensajeDeError } from '../../lib/errores';
import { fechaYHoraDelMomento } from '../../lib/horarios';
import { traerAccesosDeEmergencia } from '../../lib/accesoDeEmergencia';
import '../administracion.css';

/* LOS ACCESOS DE EMERGENCIA QUE SE ABRIERON: quién, a qué Paciente, por qué y cuánto duró. La
   administración los revisa como se revisa el «break the glass» de Epic. Ver la lista queda
   anotado en el registro de actividad, porque el motivo puede describir la salud del Paciente. */
export function AccesosDeEmergencia() {
  const { t, locale } = useLocale();
  const textos = t.auditoria;
  const [accesos, setAccesos] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      setAccesos(await traerAccesosDeEmergencia());
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => { recargar(); }, [recargar]);

  return (
    <section className="panel-tarjeta tarjeta-desplazable">
      <div className="panel-tarjeta-titulo">
        <h2>{textos.pestania_accesos_de_emergencia}</h2>
        {estado === 'listo' && <span className="panel-mini">{accesos.length}</span>}
      </div>
      <EstadoLista estado={estado} error={error} recargar={recargar} vacio={estado === 'listo' && accesos.length === 0}>
        <table className="panel-tabla adm-tabla">
          <thead>
            <tr>
              <th>{t.clientes.accesos_salud.col_persona}</th>
              <th>{t.clientes.accesos_salud.col_paciente}</th>
              <th>{t.comun.motivo}</th>
              <th>{t.reportes.desde}</th>
              <th>{t.reportes.hasta}</th>
            </tr>
          </thead>
          <tbody>
            {accesos.map((a) => (
              <tr key={a.id}>
                <td><b>{a.persona ?? '—'}</b></td>
                <td>{a.paciente ?? '—'}</td>
                <td>{a.motivo}</td>
                <td className="panel-mini">{fechaYHoraDelMomento(a.desde, locale)}</td>
                <td className="panel-mini">{fechaYHoraDelMomento(a.hasta, locale)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </EstadoLista>
    </section>
  );
}
