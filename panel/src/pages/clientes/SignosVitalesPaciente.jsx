import { useLocale } from '../../i18n/LocaleContext';
import { llamadorDe } from '../../lib/apiPanel';
import { ApoderadoDelCliente } from './ApoderadoDelCliente';
import { AutorizacionDelPaciente } from './AutorizacionDelPaciente';

const llamarApi = llamadorDe('/vitales-autorizacion');

/* La autorización del Cliente para que un Asistente le tome los signos vitales al Paciente. */
export function SignosVitalesPaciente({ paciente, clienteId, puedeRegistrar, esAdmin, onClose }) {
  const { t } = useLocale();
  return (
    <AutorizacionDelPaciente
      paciente={paciente}
      llamarApi={llamarApi}
      textos={{ titulo: t.vitales_autorizacion.titulo }}
      tituloDelDocumento={(textos) => textos.vitales_autorizacion.titulo_texto}
      onClose={onClose}
    >
      <ApoderadoDelCliente clienteId={clienteId} funcion="signos_vitales" puedeRegistrar={puedeRegistrar} esAdmin={esAdmin} embebido />
    </AutorizacionDelPaciente>
  );
}
