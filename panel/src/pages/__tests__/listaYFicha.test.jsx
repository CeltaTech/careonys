// Servicios y Clientes: la lista a la izquierda y, al abrir uno, su ficha a la derecha.
//
// UNA PRUEBA QUE NO PUEDE FALLAR NO PRUEBA NADA: si la dirección con un identificador dejara de
// abrir la ficha, fallan la segunda y la cuarta; si la lista se dibujara angosta sin ficha
// abierta, fallan la primera y la tercera; y si la ficha reemplazara a la lista en vez de ir al
// lado, falla la comprobación de que la lista sigue en la página. Se dibujan las pantallas reales
// con las rutas reales y el catálogo de textos real.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { Routes, Route } from 'react-router-dom';
import { T } from '../../i18n/translations.js';
import { Servicios } from '../Servicios';
import { ServicioDetalle } from '../servicios/ServicioDetalle';
import { Clientes } from '../Clientes';
import { ClienteDetalle } from '../clientes/ClienteDetalle';

vi.mock('../../i18n/LocaleContext', () => ({
  useLocale: () => ({ t: T['es-AR'], locale: 'es-AR' }),
}));
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ usuario: { id: 'persona-inventada-1', rol: 'admin_prestadora' } }),
}));
vi.mock('../../context/PermisosContext', () => ({
  usePermisos: () => ({ puede: () => false, cargado: true }),
}));
vi.mock('../../context/ModalidadesContext', () => ({
  useModalidades: () => ({ tieneModalidad: () => true }),
}));
vi.mock('../../context/ConfirmacionContext', () => ({
  useConfirmarDestructivo: () => async () => null,
}));
vi.mock('../../hooks/usePrestadoraActual', () => ({ usePrestadoraActual: () => 'prestadora-inventada' }));
vi.mock('../../hooks/useCatalogoDeLugares', () => ({ useCatalogoDeLugares: () => ({ lugares: [] }) }));
vi.mock('../../lib/supabaseClient', () => ({ supabase: {} }));

let windowAnterior;
beforeEach(() => {
  windowAnterior = globalThis.window;
  const datos = new Map();
  globalThis.window = {
    localStorage: {
      getItem: (k) => (datos.has(k) ? datos.get(k) : null),
      setItem: (k, v) => datos.set(k, String(v)),
      removeItem: (k) => datos.delete(k),
    },
  };
});
afterEach(() => {
  globalThis.window = windowAnterior;
});

function dibujar(direccion, seccion, Lista, Detalle) {
  return renderToStaticMarkup(
    <StaticRouter location={direccion}>
      <Routes>
        <Route path={seccion} element={<Lista />} />
        <Route path={`${seccion}/:id`} element={<Detalle />} />
      </Routes>
    </StaticRouter>,
  );
}

describe('lista y ficha', () => {
  it('Servicios sin ficha abierta muestra la lista sola', () => {
    const html = dibujar('/servicios', 'servicios', Servicios, ServicioDetalle);
    expect(html).toContain('lista-ficha-lista');
    expect(html).not.toContain('lista-ficha-abierta');
    expect(html).not.toContain('lista-ficha-ficha');
  });

  it('la dirección de un Servicio abre su ficha al lado de la lista', () => {
    expect(ServicioDetalle).toBe(Servicios);
    const html = dibujar('/servicios/servicio-inventado', 'servicios', Servicios, ServicioDetalle);
    expect(html).toContain('lista-ficha-abierta');
    expect(html).toContain('lista-ficha-lista');
    expect(html).toContain('lista-ficha-ficha');
  });

  it('Clientes sin ficha abierta muestra la lista sola', () => {
    const html = dibujar('/clientes', 'clientes', Clientes, ClienteDetalle);
    expect(html).toContain('lista-ficha-lista');
    expect(html).not.toContain('lista-ficha-abierta');
    expect(html).not.toContain('lista-ficha-ficha');
  });

  it('la dirección de un Cliente abre su ficha al lado de la lista', () => {
    expect(ClienteDetalle).toBe(Clientes);
    const html = dibujar('/clientes/cliente-inventado', 'clientes', Clientes, ClienteDetalle);
    expect(html).toContain('lista-ficha-abierta');
    expect(html).toContain('lista-ficha-lista');
    expect(html).toContain('lista-ficha-ficha');
  });
});
