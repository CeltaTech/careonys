import { useSearchParams } from 'react-router-dom';
import { useLocale } from '../i18n/LocaleContext';
import { Cabecera } from '../components/ui/Cabecera';
import { Reportes } from './Reportes';
import { Medicacion } from './Medicacion';
import { Alertas } from './Alertas';
import { IndicadoresDeSalud } from './saludDelPaciente/IndicadoresDeSalud';

// Las tres vistas, en el orden de las pestañas. La primera es la que se abre sin `?vista=`.
const VISTAS = ['reportes', 'medicacion', 'estado'];

// El nombre de cada pestaña es el título de la página que muestra: un solo texto para las dos.
const NOMBRE_DE_LA_VISTA = {
  reportes: (t) => t.reportes.titulo,
  medicacion: (t) => t.medicacion.titulo,
  estado: (t) => t.alertas.titulo,
};

/** Salud del Paciente: Reportes, Medicación y Estado del Paciente en una sola página. */
export function SaludDelPaciente() {
  const { t } = useLocale();
  const [parametros, setParametros] = useSearchParams();
  const pedida = parametros.get('vista');
  const vista = VISTAS.includes(pedida) ? pedida : VISTAS[0];

  function elegir(id) {
    const nuevos = new URLSearchParams(parametros);
    if (id === VISTAS[0]) nuevos.delete('vista');
    else nuevos.set('vista', id);
    setParametros(nuevos, { replace: true });
  }

  return (
    <div>
      <Cabecera titulo={t.salud_del_paciente.titulo} />
      <div className="panel-tabs" role="tablist">
        {VISTAS.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={vista === id}
            className={`panel-tab ${vista === id ? 'panel-tab-activo' : ''}`}
            onClick={() => elegir(id)}
          >
            {NOMBRE_DE_LA_VISTA[id](t)}
          </button>
        ))}
      </div>

      <div role="tabpanel">
        {vista === 'reportes' && (
          <>
            <IndicadoresDeSalud />
            <Reportes sinCabecera />
          </>
        )}
        {vista === 'medicacion' && <Medicacion sinCabecera />}
        {vista === 'estado' && <Alertas sinCabecera />}
      </div>
    </div>
  );
}

export default SaludDelPaciente;
