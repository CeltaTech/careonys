/**
 * Los datos de la postulación en el Legajo del Asistente.
 *
 *   npx vitest run src/pages/asistentes/__tests__/datosDeLaPostulacion.test.jsx
 *
 * Qué daría con el sistema roto: si la obra social o cualquiera de los otros datos apareciera para el
 * Coordinador, falla la segunda; si dejara de verlos la administración, falla la primera.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { T } from '../../../i18n/translations.js';

const t = T['es-AR'];
let rol = 'admin_prestadora';
const lista = (textos) => ({ estado: 'listo', error: null, recargar: () => {}, textos, opciones: [] });

vi.mock('../../../i18n/LocaleContext', () => ({ useLocale: () => ({ t, locale: 'es-AR' }) }));
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ usuario: { id: 'persona-inventada-1', rol } }) }));
vi.mock('../../../context/PermisosContext', () => ({ usePermisos: () => ({ puede: () => true, cargado: true }) }));
vi.mock('../../../context/ModalidadesContext', () => ({ useModalidades: () => ({ tieneModalidad: () => true }) }));
vi.mock('../../../context/ConfirmacionContext', () => ({ useConfirmarDestructivo: () => async () => null }));
vi.mock('../../../hooks/usePrestadoraActual', () => ({ usePrestadoraActual: () => 'prestadora-inventada' }));
vi.mock('../../../hooks/useListaDeOpciones', () => ({ useListaDeOpciones: () => lista({ mono: 'Monotributo' }) }));
vi.mock('../../../hooks/useExperienciaClinica', () => ({ useExperienciaClinica: () => lista({ alzheimer: 'Alzheimer' }) }));
vi.mock('../../../hooks/usePaises', () => ({ usePaises: () => ({ paises: [], nombreDe: (c) => (c === 'AR' ? 'Argentina' : c) }) }));
vi.mock('../../../lib/supabaseClient', () => ({ supabase: {} }));

const { PerfilTab } = await import('../PerfilTab.jsx');
const { DatosDeLaPostulacion, DistanciaMaxima, TipoDeServicioAceptado } = await import('../DatosDeLaPostulacion.jsx');

const ASISTENTE = {
  id: 'asistente-inventado', nombre: 'Ana', apellido: 'Inventada', estado: 'activo', fecha_alta: '2026-01-02',
  especialidades: [], zonas: [], disponibilidad: [], tipo_asistente: null,
  fecha_nacimiento: '1990-03-04', nacionalidad: 'AR', situacion_fiscal: 'mono', obra_social: 'Obra inventada',
  experiencia_clinica: ['alzheimer'], estudios: [{ titulo: 'Título inventado', institucion: 'Escuela', anio: 2010 }],
  experiencia_laboral: [{ puesto: 'Puesto inventado', lugar: 'Lugar', desde: '2020-01', hasta: '2021-02' }],
  disponible_con_retiro: true, disponible_sin_retiro: false, distancia_maxima_km: 15,
};
const DATOS = [
  t.clientes.fecha_nacimiento, 'Obra inventada', 'Argentina', 'Monotributo', 'Alzheimer', 'Título inventado',
  'Puesto inventado', '15 km', t.postulaciones.tipo_servicio_con_retiro,
];

const legajo = () =>
  renderToStaticMarkup(
    <StaticRouter location="/asistentes/x">
      <PerfilTab asistente={ASISTENTE} onActualizado={() => {}} documentosDelAsistente={{ documentos: [], estado: 'listo', recargar: () => {} }} />
    </StaticRouter>,
  ).replace(/\u00a0/g, ' ');

beforeEach(() => {
  rol = 'admin_prestadora';
});

describe('los datos de la postulación en el Legajo', () => {
  it('la administración los ve', () => {
    const html = legajo();
    for (const dato of DATOS) expect(html).toContain(dato);
  });

  it('el Coordinador no los ve, aunque lleguen', () => {
    rol = 'coordinador';
    const html = legajo();
    expect(html).toContain(t.asistentes.fecha_alta);
    for (const dato of DATOS) expect(html).not.toContain(dato);
  });

  it('sin datos no dibuja nada', () => {
    const vacio = { id: 'x', estudios: [], experiencia_laboral: null, distancia_maxima_km: null };
    expect(renderToStaticMarkup(
      <>
        <DatosDeLaPostulacion asistente={vacio} nombreDelPais={(c) => c} />
        <TipoDeServicioAceptado asistente={vacio} />
        <DistanciaMaxima asistente={vacio} />
      </>,
    )).toBe('');
  });
});
