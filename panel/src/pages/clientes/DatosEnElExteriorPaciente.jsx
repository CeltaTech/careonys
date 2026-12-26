import { llamadorDe } from '../../lib/apiPanel';
import { BotonDatosEnElExterior, useSeExigeLaAutorizacion } from '../../components/autorizaciones/DatosEnElExterior';

const llamarApi = llamadorDe('/datos-en-el-exterior');

export const useSeExigeDatosEnElExterior = () => useSeExigeLaAutorizacion(llamarApi);

/** La autorización que firma el Contratante, vista desde la Ficha del Cliente. */
export function DatosEnElExteriorPaciente({ paciente }) {
  return <BotonDatosEnElExterior persona={paciente} llamarApi={llamarApi} />;
}
