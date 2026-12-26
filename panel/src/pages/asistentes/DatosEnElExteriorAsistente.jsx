import { useAuth } from '../../context/AuthContext';
import { esAdminDePrestadora } from '../../lib/roles';
import { llamadorDe } from '../../lib/apiPanel';
import { BotonDatosEnElExterior, useSeExigeLaAutorizacion } from '../../components/autorizaciones/DatosEnElExterior';

const llamarApi = llamadorDe('/datos-en-el-exterior-del-asistente');

/** La autorización que firma el Asistente por sus propios datos, vista desde su Legajo.
    La revoca sólo el Administrador. */
export function DatosEnElExteriorAsistente({ asistente }) {
  const { usuario } = useAuth();
  const seExige = useSeExigeLaAutorizacion(llamarApi);
  if (!seExige) return null;
  return (
    <div className="padron-ficha-acciones">
      <BotonDatosEnElExterior persona={asistente} llamarApi={llamarApi} puedeRevocar={esAdminDePrestadora(usuario?.rol)} />
    </div>
  );
}
