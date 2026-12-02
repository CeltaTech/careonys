/* El puente de la pieza del pago a los Asistentes hacia Careonys.
   ==========================================================================

   Es el único archivo de la pieza que conoce al producto. Todo lo que la pieza toma del producto
   —las piezas de la interfaz, los textos, la sesión, los permisos, el camino hacia el backend y
   los estilos— pasa por acá. El resto de la pieza importa sólo archivos de su carpeta, de modo
   que llevarla a otro software es cambiar este archivo y nada más. */

// Textos e idioma.
export { useLocale } from '../i18n/LocaleContext';
export { T } from '../i18n/translations';
export { traducirValor } from '../i18n/valores';

// Sesión, permisos y confirmaciones.
export { useAuth } from '../context/AuthContext';
export { usePermisos } from '../context/PermisosContext';
export { useConfirmarDestructivo } from '../context/ConfirmacionContext';
export { useAdvertenciaLegal } from '../context/AdvertenciaLegalContext';
export { esAdminOSuperior } from '../lib/roles';

// Datos de la Prestadora y catálogos.
export { useFiltros } from '../hooks/useFiltros';
export { usePrestadoraActual } from '../hooks/usePrestadoraActual';
export { useMonedaActual } from '../hooks/useMonedaActual';
export { useListaDeOpciones } from '../hooks/useListaDeOpciones';
export { useModalAccesible } from '../hooks/useModalAccesible';
export { useCatalogo } from '../hooks/useCatalogo';
export { usePaisDeLaPrestadora } from '../hooks/usePaisDeLaPrestadora';

// El camino hacia el backend y los mensajes.
export { llamadorDe } from '../lib/apiPanel';
export { mensajeDeError } from '../lib/errores';
export { avisar } from '../lib/mensajeEmergente';

// Formatos.
export { claseBadge } from '../lib/tonos';
export { formatearImporte } from '../lib/dinero';
export { fechaVisible } from '../lib/fechaVisible';
export { formatearHoras } from '../lib/formatoDeHoras';
export { propsDeFilaQueAbre, propsDelRenglonQueActua } from '../lib/filaQueAbre';

// Piezas de la interfaz.
export { EstadoLista } from '../components/layout/EstadoLista';
export { Alert } from '../components/ui/Alert';
export { Button } from '../components/ui/Button';
export { FormField } from '../components/ui/FormField';
export { DetalleDeHoras } from '../components/DetalleDeHoras';
export { CabeceraDeFacturacionYPagos } from '../pages/CabeceraDeFacturacionYPagos';
export { Desplegable, errorConTexto, Interruptor, Numero, SIN_GUARDAR } from '../pages/configuracion/Interruptor';

// Estilos que usan las pantallas de la pieza.
import '../styles/molde-paginas.css';
import '../pages/tarjetas.css';
import '../pages/configuracion/configuracion.css';
