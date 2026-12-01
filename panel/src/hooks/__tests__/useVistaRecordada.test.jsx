// La vista que cada persona dejó puesta en una pantalla vuelve la próxima vez que entra.
//
// UNA PRUEBA QUE NO PUEDE FALLAR NO PRUEBA NADA: si la clave dejara de llevar a la persona, la
// segunda prueba falla (dos personas comparten lo guardado); si lo guardado se aceptara sin
// mirar el tipo, falla la cuarta; si un almacenamiento ausente rompiera la pantalla, falla la
// quinta; y si el gancho no leyera lo guardado al dibujarse, falla la última.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { claveDeLaVista, leerVista, guardarVista, useVistaRecordada } from '../useVistaRecordada';

let usuario = { id: 'persona-inventada-1' };
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ usuario }) }));

function almacenamientoFalso() {
  const datos = new Map();
  return {
    getItem: (k) => (datos.has(k) ? datos.get(k) : null),
    setItem: (k, v) => datos.set(k, String(v)),
    removeItem: (k) => datos.delete(k),
  };
}

const INICIALES = { busqueda: '', estado: 'todos', marcados: [] };
let windowAnterior;

beforeEach(() => {
  windowAnterior = globalThis.window;
  globalThis.window = { localStorage: almacenamientoFalso() };
  usuario = { id: 'persona-inventada-1' };
});
afterEach(() => {
  globalThis.window = windowAnterior;
});

describe('useVistaRecordada', () => {
  it('sin persona o sin pantalla no hay clave, y no se guarda nada', () => {
    expect(claveDeLaVista('servicios', null)).toBeNull();
    expect(claveDeLaVista('', 'x')).toBeNull();
    guardarVista(null, { estado: 'vigente' });
    expect(leerVista(null, INICIALES)).toEqual(INICIALES);
  });

  it('la clave separa pantalla y persona', () => {
    const a = claveDeLaVista('servicios', 'uno');
    const b = claveDeLaVista('servicios', 'dos');
    const c = claveDeLaVista('clientes', 'uno');
    expect(new Set([a, b, c]).size).toBe(3);
    guardarVista(a, { ...INICIALES, estado: 'vigente' });
    expect(leerVista(a, INICIALES).estado).toBe('vigente');
    expect(leerVista(b, INICIALES).estado).toBe('todos');
  });

  it('lo guardado vuelve tal cual', () => {
    const clave = claveDeLaVista('servicios', 'uno');
    guardarVista(clave, { busqueda: 'Pérez', estado: 'de_baja', marcados: ['a'] });
    expect(leerVista(clave, INICIALES)).toEqual({ busqueda: 'Pérez', estado: 'de_baja', marcados: ['a'] });
  });

  it('descarta claves desconocidas, tipos cambiados y texto roto', () => {
    const clave = claveDeLaVista('servicios', 'uno');
    window.localStorage.setItem(clave, JSON.stringify({ estado: 3, marcados: 'x', vieja: 'y', busqueda: 'ok' }));
    expect(leerVista(clave, INICIALES)).toEqual({ busqueda: 'ok', estado: 'todos', marcados: [] });
    window.localStorage.setItem(clave, '{roto');
    expect(leerVista(clave, INICIALES)).toEqual(INICIALES);
  });

  it('sin almacenamiento disponible la pantalla sigue andando', () => {
    globalThis.window = {
      get localStorage() {
        throw new Error('bloqueado');
      },
    };
    const clave = claveDeLaVista('servicios', 'uno');
    expect(() => guardarVista(clave, INICIALES)).not.toThrow();
    expect(leerVista(clave, INICIALES)).toEqual(INICIALES);
  });

  it('el gancho arranca con lo que la persona dejó guardado y avisa que hay filtros', () => {
    guardarVista(claveDeLaVista('servicios', usuario.id), { ...INICIALES, estado: 'de_baja' });
    function Prueba() {
      const { f, hayFiltros } = useVistaRecordada('servicios', INICIALES);
      return <p>{`${f.estado}|${hayFiltros}`}</p>;
    }
    expect(renderToStaticMarkup(<Prueba />)).toBe('<p>de_baja|true</p>');
    usuario = { id: 'persona-inventada-2' };
    expect(renderToStaticMarkup(<Prueba />)).toBe('<p>todos|false</p>');
  });
});
