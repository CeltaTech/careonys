import { llamadorDe } from '../../lib/apiPanel';
import { BotonDatosEnElExterior, useSeExigeLaAutorizacion } from '../../components/autorizaciones/DatosEnElExterior';

const llamarApi = llamadorDe('/datos-en-el-exterior-del-asistente');

/** La autorización que firma el Asistente por sus propios datos, vista desde su Legajo. */
export function DatosEnElExteriorAsistente({ asistente }) {
  const seExige = useSeExigeLaAutorizacion(llamarApi);
  if (!seExige) return null;
  return (
    <div className="padron-ficha-acciones">
      <BotonDatosEnElExterior persona={asistente} llamarApi={llamarApi} />
    </div>
  );
}
