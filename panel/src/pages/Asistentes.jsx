import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useLocale } from '../i18n/LocaleContext';
import { useAuth } from '../context/AuthContext';
import { usePermisos } from '../context/PermisosContext';
import { usePuestaEnMarchaAlDia } from '../context/PuestaEnMarchaContext';
import { esAdminDePrestadora, esAdminOSuperior } from '../lib/roles';
import { conDatosAparte } from '../lib/datosAparteDelAsistente';
import { useSupabaseTable } from '../hooks/useSupabaseTable';
import { usePrestadoraActual } from '../hooks/usePrestadoraActual';
import { useVistaRecordada } from '../hooks/useVistaRecordada';
import { useTiposAsistente } from '../hooks/useTiposAsistente';
import { useLugaresDelPadron } from '../hooks/useLugaresDelPadron';
import { Alert } from '../components/ui/Alert';
import { Button } from '../components/ui/Button';
import { Cabecera } from '../components/ui/Cabecera';
import { NuevoAsistenteModal } from './asistentes/NuevoAsistenteModal';
import { PasarAlCatalogoModal } from './asistentes/PasarAlCatalogoModal';
import { ListaDelPadron, BotonIncorporar } from './asistentes/ListaDelPadron';
import { FichaDelAsistente } from './asistentes/FichaDelAsistente';
import { DocumentacionARegularizar } from './asistentes/DocumentacionARegularizar';
import { useDocumentacionARegularizar } from './asistentes/useDocumentacionARegularizar';
import { filtrarPorEstado, peorEstadoPorAsistente } from './asistentes/estadosDeLaDocumentacion';
import { VerCuentaDesactivada } from './UsuariosPanel';
import './listadosMaqueta.css';
import './asistentes/padron.css';

/* Cuánto queda a la vista el aviso de que algo salió bien. */
const DURACION_DEL_AVISO = 4000;

/**
 * El Padrón de Asistentes: la lista a la izquierda y, a la derecha, la ficha del Asistente elegido
 * (`/asistentes/:id`) o, sin ninguno elegido, la documentación a regularizar.
 */
export function Asistentes() {
  const { t } = useLocale();
  const navigate = useNavigate();
  const { id: seleccionadoId } = useParams();
  const { usuario } = useAuth();
  const prestadoraId = usePrestadoraActual();
  const esAdmin = esAdminOSuperior(usuario?.rol);
  const { puede } = usePermisos();
  const puedeAltaManual = esAdmin || puede('gestionar_asistentes');
  // Sin la configuración inicial completa no se carga gente: el botón se ve, apagado.
  const { cargaDeGenteBloqueada } = usePuestaEnMarchaAlDia();
  // Los Asistentes desactivados los ve sólo el Administrador, y la elección no se recuerda: cada
  // vez que se abre el Padrón, se abre en los activos.
  const veDesactivados = esAdminDePrestadora(usuario?.rol);
  const [vista, setVista] = useState('activos');
  const desactivados = veDesactivados && vista === 'desactivados';
  const [abierto, setAbierto] = useState(null);
  const location = useLocation();
  const [aviso, setAviso] = useState(location.state?.aviso ?? null);
  useEffect(() => {
    if (!aviso) return undefined;
    const reloj = setTimeout(() => setAviso(null), DURACION_DEL_AVISO);
    return () => clearTimeout(reloj);
  }, [aviso]);
  // El Coordinador consulta la vista restringida, sin los datos que la Prestadora reserva. Esa vista no trae
  // las modalidades del Asistente, así que para él quedan sin dato, y tampoco trae a los
  // desactivados. La tabla sí los trae, así que para la administración se filtra siempre, y por la
  // Prestadora actual.
  const { filas, estado, error, recargar } = useSupabaseTable(
    esAdmin ? 'asistentes' : 'asistentes_coordinador',
    {
      orderBy: 'created_at',
      select: '*',
      filtros: esAdmin ? { prestadora_id: prestadoraId, cuenta_desactivada: desactivados } : null,
      requiere: [prestadoraId],
    },
  );
  // Los filtros de la lista se recuerdan por persona; activos o desactivados, no (arriba).
  const filtros = useVistaRecordada('asistentes', { busqueda: '', estado: '', tipo: '', zona: '' });
  const { f } = filtros;
  const { paraElegir: tiposAsistente, porId: tiposPorId } = useTiposAsistente();
  // Dónde acepta trabajar cada una. Vive en su propia tabla y llega aparte; sólo alimenta el filtro.
  const lugaresDelPadron = useLugaresDelPadron(filas.map((a) => a.id));
  const documentacion = useDocumentacionARegularizar();
  const documentacionPorAsistente = useMemo(
    () => peorEstadoPorAsistente(filtrarPorEstado(documentacion.filas, 'vencido_o_por_vencer')),
    [documentacion.filas],
  );

  const [mostrarNuevo, setMostrarNuevo] = useState(false);
  const [mostrarPasarAlCatalogo, setMostrarPasarAlCatalogo] = useState(false);

  const conLugares = useCallback(
    (a) => ({ ...conDatosAparte(a), lugares: lugaresDelPadron.lugaresDe(a.id) }),
    [lugaresDelPadron],
  );

  const filasFiltradas = useMemo(() => {
    const b = f.busqueda.toLowerCase();
    return filas.map(conLugares).filter((a) => {
      const coincideBusqueda =
        !b || a.nombre?.toLowerCase().includes(b) || a.email?.toLowerCase().includes(b);
      return (
        coincideBusqueda &&
        (!f.estado || a.estado === f.estado) &&
        (!f.tipo || a.tipo_asistente_id === f.tipo) &&
        (!f.zona || a.lugares.includes(f.zona))
      );
    });
  }, [filas, f, conLugares]);

  // El filtro de lugar ofrece los lugares que el Padrón tiene cargados, no el catálogo entero.
  const lugares = useMemo(() => {
    const puestos = new Set(filas.flatMap((a) => lugaresDelPadron.lugaresDe(a.id)));
    return lugaresDelPadron.catalogo
      .filter((lugar) => puestos.has(lugar.id))
      .map((lugar) => ({ id: lugar.id, nombre: lugar.nombre }));
  }, [filas, lugaresDelPadron]);

  // Los que todavía no tienen tipo del catálogo. Mientras haya uno se ofrece pasarlos.
  const sinTipo = useMemo(() => filas.filter((a) => !a.tipo_asistente_id), [filas]);

  const abrirAlta = () => setMostrarNuevo(true);
  // Una cuenta desactivada se abre en su ventana, para reactivarla; sin usuario no tiene nada que
  // mostrar y su renglón no abre.
  const onAbrir = (a) =>
    desactivados ? (a.usuario_id ? () => setAbierto(a) : null) : () => navigate(`/asistentes/${a.id}`);

  return (
    <div className={`listado-maqueta ${seleccionadoId ? 'padron-con-ficha' : ''}`}>
      <Cabecera titulo={t.asistentes.titulo}>
        {puedeAltaManual && <BotonIncorporar onClick={abrirAlta} disabled={cargaDeGenteBloqueada} />}
      </Cabecera>
      {aviso && <Alert variant="success">{aviso}</Alert>}

      {abierto && (
        <VerCuentaDesactivada
          cuenta={{ id: abierto.usuario_id, nombre: abierto.nombre }}
          rol="asistente"
          onClose={() => setAbierto(null)}
          onReactivada={() => {
            setAbierto(null);
            setAviso(t.usuarios_panel.reactivada);
            recargar();
          }}
        />
      )}

      {puedeAltaManual && !desactivados && sinTipo.length > 0 && (
        <Alert variant="info">
          {sinTipo.length === 1
            ? t.asistentes.pasar_al_catalogo.aviso_uno
            : t.asistentes.pasar_al_catalogo.aviso.replace('{{cantidad}}', sinTipo.length)}{' '}
          <Button variant="secondary" onClick={() => setMostrarPasarAlCatalogo(true)}>
            {t.asistentes.pasar_al_catalogo.abrir}
          </Button>
        </Alert>
      )}

      {mostrarPasarAlCatalogo && (
        <PasarAlCatalogoModal
          asistentes={sinTipo}
          onClose={() => setMostrarPasarAlCatalogo(false)}
          onGuardado={() => {
            setMostrarPasarAlCatalogo(false);
            recargar();
          }}
        />
      )}

      {mostrarNuevo && (
        <NuevoAsistenteModal
          onClose={() => setMostrarNuevo(false)}
          onCreado={() => {
            setMostrarNuevo(false);
            recargar();
          }}
        />
      )}

      <div className="padron">
        <ListaDelPadron
          carga={{ estado, error, recargar }}
          filas={filasFiltradas}
          totalSinFiltrar={filas.length}
          filtros={filtros}
          vista={{ veDesactivados, valor: vista, cambiar: setVista }}
          catalogos={{ tipos: tiposAsistente, tiposPorId, lugares }}
          esAdmin={esAdmin}
          seleccionadoId={seleccionadoId}
          documentacionPorAsistente={documentacionPorAsistente}
          onAbrir={onAbrir}
          accionVacio={puedeAltaManual ? <BotonIncorporar onClick={abrirAlta} disabled={cargaDeGenteBloqueada} /> : undefined}
        />

        {seleccionadoId ? (
          <FichaDelAsistente
            key={seleccionadoId}
            id={seleccionadoId}
            tiposPorId={tiposPorId}
            estadoDeDocumentacion={documentacionPorAsistente.get(seleccionadoId)}
            onDesactivado={() => {
              setAviso(t.asistentes.cuenta.desactivado);
              recargar();
              navigate('/asistentes');
            }}
          />
        ) : (
          <DocumentacionARegularizar datos={documentacion} conTitulo />
        )}
      </div>
    </div>
  );
}
